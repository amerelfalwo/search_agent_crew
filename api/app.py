from __future__ import annotations

import asyncio
import json
import logging
import os
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncGenerator, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse

from api.chat import run_chat_clarification
from api.runner import RunExecutor, SerializedRunWorker, run_real_crew_pipeline
from api.schemas import (
    ApiErrorResponse,
    ChatClarifyRequest,
    ChatClarifyResponse,
    CreateRunRequest,
    RunCreatedResponse,
    RunDetailResponse,
    RunListResponse,
    RunProgressEvent,
)
from api.store import RunStore

load_dotenv()

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)


def _error_response(
    status_code: int,
    code: str,
    message: str,
    details: Optional[dict] = None,
    trace_id: Optional[str] = None,
) -> JSONResponse:
    tid = trace_id or f"trc-{uuid.uuid4().hex[:8]}"
    payload = ApiErrorResponse(
        code=code, message=message, details=details, traceId=tid
    )
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(),
        headers={"x-trace-id": tid},
    )


def create_app(
    data_dir: Optional[Path] = None,
    executor: RunExecutor = run_real_crew_pipeline,
) -> FastAPI:
    resolved_dir = data_dir or Path(os.getenv("RUNS_DATA_DIR", "data/runs"))
    store = RunStore(resolved_dir)
    worker = SerializedRunWorker(store=store, executor=executor)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
        worker.start()
        try:
            yield
        finally:
            worker.stop()

    app = FastAPI(
        title="E-Commerce Search & Web Report Crew API",
        version="1.0.0",
        description="FastAPI HTTP wrapper around ProductSearchCrew with live SSE progress and persistent run history.",
        lifespan=lifespan,
    )

    cors_raw = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000",
    )
    allow_origins = [origin.strip() for origin in cors_raw.split(",") if origin.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept"],
    )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return _error_response(
            status_code=422,
            code="VALIDATION_ERROR",
            message="بيانات الطلب غير صالحة. يرجى التحقق من استعلام البحث.",
            details={"errors": exc.errors()},
        )

    @app.get("/healthz", tags=["health"])
    async def healthz() -> dict[str, object]:
        return {
            "status": "ok",
            "groq_configured": bool(os.getenv("GROQ_API_KEY")),
        }

    @app.post(
        "/api/v1/chat/clarify",
        response_model=ChatClarifyResponse,
        operation_id="clarifySearchChat",
        responses={422: {"model": ApiErrorResponse}, 502: {"model": ApiErrorResponse}},
    )
    async def clarify_search_chat(
        payload: ChatClarifyRequest,
    ) -> ChatClarifyResponse | JSONResponse:
        try:
            return await asyncio.to_thread(run_chat_clarification, payload.messages)
        except Exception as exc:
            return _error_response(
                status_code=502,
                code="CHAT_CLARIFY_FAILED",
                message=str(exc) or "تعذّر التواصل مع مساعد تحديد البحث. يرجى المحاولة مجددًا.",
            )

    @app.post(
        "/api/v1/runs",
        response_model=RunCreatedResponse,
        status_code=202,
        operation_id="createSearchRun",
        responses={422: {"model": ApiErrorResponse}},
    )
    async def create_search_run(payload: CreateRunRequest) -> RunCreatedResponse:
        clean_query = payload.query.strip()
        if len(clean_query) < 2:
            raise RequestValidationError(
                [{"loc": ["body", "query"], "msg": "Query too short", "type": "value_error"}]
            )
        run = store.create_run(clean_query)
        worker.enqueue(run.run_id, run.query)
        return RunCreatedResponse(
            run_id=run.run_id,
            query=run.query,
            status=run.status,
            created_at=run.created_at,
        )

    @app.get(
        "/api/v1/runs",
        response_model=RunListResponse,
        operation_id="listSearchRuns",
    )
    async def list_search_runs(
        limit: int = Query(default=20, ge=1, le=100),
    ) -> RunListResponse:
        return RunListResponse(runs=store.list_runs(limit=limit))

    @app.delete(
        "/api/v1/runs",
        operation_id="clearSearchRuns",
    )
    async def clear_search_runs() -> dict[str, int]:
        deleted = store.clear_runs()
        return {"deleted": deleted}

    @app.delete(
        "/api/v1/runs/{run_id}",
        response_model=None,
        operation_id="deleteSearchRun",
        responses={404: {"model": ApiErrorResponse}},
    )
    async def delete_search_run(run_id: str) -> dict[str, bool] | JSONResponse:
        removed = store.delete_run(run_id)
        if not removed:
            return _error_response(
                status_code=404,
                code="RUN_NOT_FOUND",
                message="لم يتم العثور على عملية البحث المطلوبة.",
            )
        return {"deleted": True}

    @app.get(
        "/api/v1/runs/{run_id}",
        response_model=RunDetailResponse,
        operation_id="getSearchRun",
        responses={404: {"model": ApiErrorResponse}},
    )
    async def get_search_run(run_id: str) -> RunDetailResponse | JSONResponse:
        run = store.get_run(run_id)
        if not run:
            return _error_response(
                status_code=404,
                code="RUN_NOT_FOUND",
                message="لم يتم العثور على عملية البحث المطلوبة.",
            )
        return run

    @app.get(
        "/api/v1/runs/{run_id}/events",
        response_model=None,
        operation_id="streamRunProgress",
        responses={
            200: {
                "content": {
                    "text/event-stream": {
                        "schema": {"$ref": "#/components/schemas/RunProgressEvent"}
                    }
                }
            },
            404: {"model": ApiErrorResponse},
        },
    )
    async def stream_run_progress(
        run_id: str, request: Request
    ) -> StreamingResponse | JSONResponse:
        initial_run = store.get_run(run_id)
        if not initial_run:
            return _error_response(
                status_code=404,
                code="RUN_NOT_FOUND",
                message="لم يتم العثور على عملية البحث المطلوبة.",
            )

        loop = asyncio.get_running_loop()
        event_queue = store.subscribe(run_id, loop)

        async def event_generator() -> AsyncGenerator[str, None]:
            try:
                snapshot = RunProgressEvent(event="snapshot", run=initial_run)
                yield f"data: {snapshot.model_dump_json()}\n\n"
                if initial_run.status in ("completed", "failed"):
                    return

                while True:
                    if await request.is_disconnected():
                        break
                    try:
                        next_event = await asyncio.wait_for(
                            event_queue.get(), timeout=15.0
                        )
                        yield f"data: {next_event.model_dump_json()}\n\n"
                        if next_event.run.status in ("completed", "failed"):
                            break
                    except asyncio.TimeoutError:
                        # Periodic SSE keep-alive prevents proxy/browser idle disconnects during Groq pacing
                        yield ": keep-alive\n\n"
            finally:
                store.unsubscribe(run_id, loop, event_queue)

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.get(
        "/api/v1/runs/{run_id}/report",
        response_model=None,
        operation_id="downloadRunReport",
        responses={
            200: {"content": {"text/html": {"schema": {"type": "string"}}}},
            404: {"model": ApiErrorResponse},
        },
    )
    async def download_run_report(run_id: str) -> HTMLResponse | JSONResponse:
        run = store.get_run(run_id)
        report_path = store.get_report_path(run_id)
        if not run or not run.report_available or not report_path.exists():
            return _error_response(
                status_code=404,
                code="REPORT_NOT_AVAILABLE",
                message="تقرير HTML غير متاح لهذا التشغيل.",
            )
        html_content = report_path.read_text(encoding="utf-8")
        return HTMLResponse(
            content=html_content,
            headers={
                "Content-Disposition": f'attachment; filename="report-{run_id}.html"',
                "X-Content-Type-Options": "nosniff",
            },
        )

    def custom_openapi() -> dict:
        if app.openapi_schema:
            return app.openapi_schema
        schema = get_openapi(
            title=app.title,
            version=app.version,
            description=app.description,
            routes=app.routes,
        )
        components = schema.setdefault("components", {}).setdefault("schemas", {})
        event_schema = RunProgressEvent.model_json_schema(
            ref_template="#/components/schemas/{model}"
        )
        for name, definition in event_schema.pop("$defs", {}).items():
            components.setdefault(name, definition)
        components["RunProgressEvent"] = event_schema
        app.openapi_schema = schema
        return app.openapi_schema

    app.openapi = custom_openapi  # type: ignore[method-assign]

    return app


app = create_app()


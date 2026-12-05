from __future__ import annotations

import asyncio
import json
import shutil
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional

from api.schemas import (
    ApiErrorResponse,
    ProgressEventName,
    RunDetailResponse,
    RunProgressEvent,
    RunSummary,
    StageProgress,
    StoreId,
    StoreProgress,
)

ALL_STORES: tuple[StoreId, ...] = (StoreId.amazon, StoreId.noon, StoreId.jumia)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def create_initial_stages() -> list[StageProgress]:
    return [
        StageProgress(key="extract_keywords", status="pending"),
        StageProgress(key="search_products", status="pending"),
        StageProgress(key="scrape_products", status="pending"),
        StageProgress(key="generate_report", status="pending"),
    ]


def create_initial_store_statuses() -> list[StoreProgress]:
    return [
        StoreProgress(store=store, status="pending", found_count=0)
        for store in ALL_STORES
    ]


class RunStore:
    """Thread-safe JSON-backed run repository with asyncio SSE pub/sub notifications."""

    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._data_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._runs: dict[str, RunDetailResponse] = {}
        self._subscribers: dict[
            str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[RunProgressEvent]]]
        ] = {}
        self._load_existing_runs()

    def _run_dir(self, run_id: str) -> Path:
        safe_id = "".join(ch for ch in run_id if ch.isalnum() or ch in ("-", "_"))
        return self._data_dir / safe_id

    def get_run_dir(self, run_id: str) -> Path:
        run_dir = self._run_dir(run_id)
        run_dir.mkdir(parents=True, exist_ok=True)
        return run_dir

    def get_report_path(self, run_id: str) -> Path:
        return self._run_dir(run_id) / "report.html"

    def _persist(self, run: RunDetailResponse) -> None:
        run_dir = self.get_run_dir(run.run_id)
        tmp_file = run_dir / "run.json.tmp"
        target_file = run_dir / "run.json"
        tmp_file.write_text(run.model_dump_json(indent=2), encoding="utf-8")
        tmp_file.replace(target_file)

    def _load_existing_runs(self) -> None:
        for run_file in self._data_dir.glob("*/run.json"):
            try:
                raw = json.loads(run_file.read_text(encoding="utf-8"))
                run = RunDetailResponse.model_validate(raw)
                # Recover stale active runs after a hard container restart
                if run.status in ("queued", "running"):
                    run.status = "failed"
                    run.updated_at = utc_now_iso()
                    run.error = run.error or ApiErrorResponse(
                        code="SERVER_RESTARTED",
                        message="توقّف التشغيل بسبب إعادة تشغيل الخادم. يمكنك بدء بحث جديد.",
                    )
                    run = RunDetailResponse.model_validate(run.model_dump())
                    self._persist(run)
                self._runs[run.run_id] = run
            except Exception:
                continue

    def create_run(self, query: str) -> RunDetailResponse:
        now = utc_now_iso()
        run_id = f"run-{uuid.uuid4().hex[:10]}"
        run = RunDetailResponse(
            run_id=run_id,
            query=query.strip(),
            status="queued",
            created_at=now,
            updated_at=now,
            completed_at=None,
            stages=create_initial_stages(),
            store_statuses=create_initial_store_statuses(),
            keywords=None,
            search_results=None,
            extracted=None,
            report_available=False,
            error=None,
        )
        with self._lock:
            self._runs[run_id] = run
            self._persist(run)
        return run.model_copy(deep=True)

    def get_run(self, run_id: str) -> Optional[RunDetailResponse]:
        with self._lock:
            run = self._runs.get(run_id)
            return run.model_copy(deep=True) if run else None

    def list_runs(self, limit: int = 20) -> list[RunSummary]:
        with self._lock:
            ordered = sorted(
                self._runs.values(),
                key=lambda r: r.created_at,
                reverse=True,
            )[:limit]
            summaries: list[RunSummary] = []
            for r in ordered:
                product_count = len(r.extracted.products) if r.extracted else 0
                failed_stores = (
                    list(r.extracted.failed_stores)
                    if r.extracted
                    else [
                        s.store.value
                        for s in r.store_statuses
                        if s.status in ("failed", "zero_results")
                    ]
                )
                summaries.append(
                    RunSummary(
                        run_id=r.run_id,
                        query=r.query,
                        status=r.status,
                        created_at=r.created_at,
                        completed_at=r.completed_at,
                        product_count=product_count,
                        failed_stores=failed_stores,
                        report_available=r.report_available,
                        currency=r.keywords.currency if r.keywords else None,
                        budget=r.keywords.budget if r.keywords else None,
                    )
                )
            return summaries

    def update_run(
        self,
        run_id: str,
        mutator: Callable[[RunDetailResponse], None],
        event_name: ProgressEventName = "stage_update",
    ) -> Optional[RunDetailResponse]:
        with self._lock:
            current = self._runs.get(run_id)
            if not current:
                return None
            updated = current.model_copy(deep=True)
            mutator(updated)
            updated.updated_at = utc_now_iso()
            self._runs[run_id] = updated
            self._persist(updated)
            snapshot = updated.model_copy(deep=True)
            subscribers = list(self._subscribers.get(run_id, set()))

        event = RunProgressEvent(event=event_name, run=snapshot)
        for loop, queue in subscribers:
            if not loop.is_closed():
                loop.call_soon_threadsafe(self._enqueue_nowait, queue, event)

        return snapshot

    @staticmethod
    def _enqueue_nowait(
        queue: asyncio.Queue[RunProgressEvent], event: RunProgressEvent
    ) -> None:
        try:
            queue.put_nowait(event)
        except asyncio.QueueFull:
            try:
                queue.get_nowait()
                queue.put_nowait(event)
            except Exception:
                pass

    def subscribe(
        self, run_id: str, loop: asyncio.AbstractEventLoop
    ) -> asyncio.Queue[RunProgressEvent]:
        queue: asyncio.Queue[RunProgressEvent] = asyncio.Queue(maxsize=32)
        with self._lock:
            self._subscribers.setdefault(run_id, set()).add((loop, queue))
        return queue

    def unsubscribe(
        self,
        run_id: str,
        loop: asyncio.AbstractEventLoop,
        queue: asyncio.Queue[RunProgressEvent],
    ) -> None:
        with self._lock:
            listeners = self._subscribers.get(run_id)
            if listeners:
                listeners.discard((loop, queue))
                if not listeners:
                    self._subscribers.pop(run_id, None)

    def delete_run(self, run_id: str) -> bool:
        with self._lock:
            run = self._runs.get(run_id)
            if not run:
                return False
            self._runs.pop(run_id, None)
            self._subscribers.pop(run_id, None)
            run_dir = self._run_dir(run_id)
            if run_dir.exists():
                shutil.rmtree(run_dir, ignore_errors=True)
            return True

    def clear_runs(self) -> int:
        with self._lock:
            removable = [
                rid
                for rid, r in self._runs.items()
                if r.status not in ("queued", "running")
            ]
            for rid in removable:
                self._runs.pop(rid, None)
                self._subscribers.pop(rid, None)
                run_dir = self._run_dir(rid)
                if run_dir.exists():
                    shutil.rmtree(run_dir, ignore_errors=True)
            return len(removable)


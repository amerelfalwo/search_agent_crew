from __future__ import annotations

import json
import logging
import os
import queue
import re
import threading
import uuid
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import urlparse

from api.schemas import (
    AllExtractedProducts,
    ApiErrorResponse,
    PipelineStageKey,
    RunDetailResponse,
    RunStatus,
    SearchResults,
    StageStatus,
    StoreId,
    StoreProgress,
    SuggestedKeywords,
)
from api.store import ALL_STORES, RunStore, utc_now_iso

logger = logging.getLogger("search_crew_api.runner")


def clean_html_report(raw_html: str) -> str:
    """Strip markdown code fences and any stray LLM text appended after </html>."""
    cleaned = raw_html.replace("```html", "").replace("```", "").strip()
    end_match = re.search(r"</html>", cleaned, flags=re.IGNORECASE)
    if end_match:
        cleaned = cleaned[: end_match.end()]
    return cleaned


def is_valid_http_url(url: str) -> bool:
    try:
        parsed = urlparse((url or "").strip())
        return parsed.scheme in ("http", "https") and bool(parsed.netloc) and "." in parsed.netloc
    except Exception:
        return False


def _normalize_store(store: str, url: str = "") -> Optional[StoreId]:
    combined = f"{store} {url}".lower()
    if "amazon" in combined:
        return StoreId.amazon
    if "noon" in combined:
        return StoreId.noon
    if "jumia" in combined:
        return StoreId.jumia
    return None


def _parse_pydantic_output(task_output: Any, file_path: Path, model_cls: type) -> Optional[Any]:
    # 1. Prefer Pydantic object or json_dict directly from CrewAI TaskOutput
    pydantic_obj = getattr(task_output, "pydantic", None)
    if pydantic_obj is not None:
        try:
            return model_cls.model_validate(pydantic_obj.model_dump())
        except Exception:
            pass

    json_dict = getattr(task_output, "json_dict", None)
    if isinstance(json_dict, dict):
        try:
            return model_cls.model_validate(json_dict)
        except Exception:
            pass

    # 2. Fallback to the isolated output_file written by CrewAI
    if file_path.exists():
        try:
            data = json.loads(file_path.read_text(encoding="utf-8"))
            return model_cls.model_validate(data)
        except Exception:
            pass

    # 3. Last resort: parse raw JSON payload if TaskOutput.raw is valid JSON
    raw_text = getattr(task_output, "raw", None)
    if isinstance(raw_text, str) and raw_text.strip():
        try:
            cleaned = raw_text.replace("```json", "").replace("```", "").strip()
            return model_cls.model_validate_json(cleaned)
        except Exception:
            pass

    return None


def _set_stage(
    run: RunDetailResponse,
    key: PipelineStageKey,
    status: str,
    message: Optional[str] = None,
) -> None:
    now = utc_now_iso()
    stage_status = StageStatus(status)
    for stage in run.stages:
        if stage.key == key:
            stage.status = stage_status
            if stage_status == StageStatus.running and not stage.started_at:
                stage.started_at = now
            if stage_status in (StageStatus.completed, StageStatus.failed):
                stage.completed_at = now
            if message is not None:
                stage.message = message
            break


def run_real_crew_pipeline(run_id: str, query: str, store: RunStore) -> None:
    """
    Wraps the existing src.ProductSearchCrew without modifying any file in src/.
    Redirects each task's output_file into the isolated per-run directory and attaches
    completion callbacks to stream real-time progress across all 4 stages.
    """
    from dotenv import load_dotenv

    load_dotenv(override=True)
    if not os.getenv("GROQ_API_KEY"):
        raise RuntimeError(
            "مفتاح GROQ_API_KEY غير مضبوط في البيئة (.env). أضف المفتاح ثم أعد التشغيل."
        )

    from src import ProductSearchCrew
    from src.tools.custom_tools import url_registry

    # Reset in-memory URLRegistry before each serialized run without modifying src/
    url_registry.approved_urls.clear()

    run_dir = store.get_run_dir(run_id)
    step1_file = run_dir / "step_1_keywords.json"
    step2_file = run_dir / "step_2_search_results.json"
    step3_file = run_dir / "step_3_extracted_products.json"
    report_file = store.get_report_path(run_id)

    def mark_running(run: RunDetailResponse) -> None:
        run.status = RunStatus.running
        _set_stage(
            run,
            "extract_keywords",
            "running",
            "جارٍ تحليل الاستعلام وتحديد الكلمات المفتاحية والعملة...",
        )

    store.update_run(run_id, mark_running, event_name="stage_update")

    crew_wrapper = ProductSearchCrew()
    crew = crew_wrapper.crew()

    # Map tasks by order: [extract_keywords, search_products, scrape_products, generate_report]
    output_targets = [step1_file, step2_file, step3_file, report_file]
    for task, target in zip(crew.tasks, output_targets):
        task.output_file = str(target)

    def on_stage1_done(task_output: Any) -> None:
        keywords = _parse_pydantic_output(task_output, step1_file, SuggestedKeywords)

        def mutate(run: RunDetailResponse) -> None:
            run.keywords = keywords
            kw_summary = (
                f"تم استخراج {len(keywords.keywords)} كلمات مفتاحية ({keywords.currency})"
                if keywords
                else "تم تحليل الاستعلام"
            )
            _set_stage(run, "extract_keywords", "completed", kw_summary)
            _set_stage(
                run,
                "search_products",
                "running",
                "جارٍ البحث المنفصل في Amazon.eg وNoon وJumia...",
            )
            run.store_statuses = [
                StoreProgress(store=s, status="searching", found_count=0)
                for s in ALL_STORES
            ]

        store.update_run(run_id, mutate, event_name="stage_update")

    def on_stage2_done(task_output: Any) -> None:
        search_results = _parse_pydantic_output(task_output, step2_file, SearchResults)
        counts: dict[StoreId, int] = {s: 0 for s in ALL_STORES}
        if search_results:
            for item in search_results.results:
                normalized = _normalize_store(item.store, item.url)
                if normalized and is_valid_http_url(item.url):
                    counts[normalized] += 1

        def mutate(run: RunDetailResponse) -> None:
            run.search_results = search_results
            total_urls = sum(counts.values())
            _set_stage(
                run,
                "search_products",
                "completed",
                f"تم تسجيل {total_urls} روابط معتمدة في URLRegistry",
            )
            _set_stage(
                run,
                "scrape_products",
                "running",
                "جارٍ استخراج المواصفات والأسعار من الصفحات المعتمدة...",
            )
            run.store_statuses = [
                StoreProgress(
                    store=s,
                    status="ok" if counts[s] > 0 else "zero_results",
                    found_count=counts[s],
                    message=(
                        None
                        if counts[s] > 0
                        else "لم يُرجِع البحث روابط مطابقة في هذا المتجر."
                    ),
                )
                for s in ALL_STORES
            ]

        store.update_run(run_id, mutate, event_name="store_update")

    def on_stage3_done(task_output: Any) -> None:
        extracted = _parse_pydantic_output(task_output, step3_file, AllExtractedProducts)
        if extracted:
            valid_products = [
                p for p in extracted.products if is_valid_http_url(p.page_url)
            ]
            # Derive failed stores accurately from both LLM output and actual 0-product stores
            store_product_counts: dict[StoreId, int] = {s: 0 for s in ALL_STORES}
            for prod in valid_products:
                norm = _normalize_store(prod.store_name, prod.page_url)
                if norm:
                    store_product_counts[norm] += 1

            failed_set = {s.lower() for s in extracted.failed_stores}
            for s in ALL_STORES:
                if store_product_counts[s] == 0:
                    failed_set.add(s.value)

            sanitized_extracted = AllExtractedProducts(
                products=valid_products,
                failed_stores=sorted(failed_set),
            )
        else:
            sanitized_extracted = AllExtractedProducts(
                products=[], failed_stores=list(ALL_STORES)
            )

        def mutate(run: RunDetailResponse) -> None:
            run.extracted = sanitized_extracted
            _set_stage(
                run,
                "scrape_products",
                "completed",
                f"تم استخراج تفاصيل {len(sanitized_extracted.products)} منتج موثّق المصدر",
            )
            _set_stage(
                run,
                "generate_report",
                "running",
                "جارٍ توليد تقرير HTML النهائي...",
            )
            failed_lower = {s.lower() for s in sanitized_extracted.failed_stores}
            updated_statuses: list[StoreProgress] = []
            for prev in run.store_statuses:
                count_for_store = sum(
                    1
                    for p in sanitized_extracted.products
                    if _normalize_store(p.store_name, p.page_url) == prev.store
                )
                if count_for_store > 0:
                    updated_statuses.append(
                        StoreProgress(
                            store=prev.store,
                            status="ok",
                            found_count=count_for_store,
                            message=None,
                        )
                    )
                elif prev.store.value in failed_lower:
                    updated_statuses.append(
                        StoreProgress(
                            store=prev.store,
                            status="zero_results",
                            found_count=0,
                            message=prev.message
                            or "لم يتم استخراج منتجات صالحة من هذا المتجر.",
                        )
                    )
                else:
                    updated_statuses.append(prev)
            run.store_statuses = updated_statuses

        store.update_run(run_id, mutate, event_name="stage_update")

    def on_stage4_done(task_output: Any) -> None:
        report_ready = False
        if report_file.exists():
            cleaned = clean_html_report(report_file.read_text(encoding="utf-8"))
            if cleaned:
                report_file.write_text(cleaned, encoding="utf-8")
                report_ready = True
        else:
            raw_html = getattr(task_output, "raw", "")
            if isinstance(raw_html, str) and raw_html.strip():
                cleaned = clean_html_report(raw_html)
                if cleaned:
                    report_file.write_text(cleaned, encoding="utf-8")
                    report_ready = True

        def mutate(run: RunDetailResponse) -> None:
            run.report_available = report_ready
            _set_stage(
                run,
                "generate_report",
                "completed",
                "تقرير HTML جاهز للتحميل" if report_ready else "اكتمل تجهيز النتائج",
            )

        store.update_run(run_id, mutate, event_name="stage_update")

    callbacks = [on_stage1_done, on_stage2_done, on_stage3_done, on_stage4_done]
    for task, cb in zip(crew.tasks, callbacks):
        task.callback = cb

    crew.kickoff(inputs={"user_query": query})

    # Ensure final report cleanup and completed status even if a callback didn't fire
    final_report_ready = report_file.exists() and report_file.stat().st_size > 0
    if final_report_ready:
        cleaned = clean_html_report(report_file.read_text(encoding="utf-8"))
        report_file.write_text(cleaned, encoding="utf-8")

    def finalize(run: RunDetailResponse) -> None:
        run.status = RunStatus.completed
        run.completed_at = utc_now_iso()
        run.report_available = final_report_ready
        if run.extracted is None:
            fallback_extracted = _parse_pydantic_output(None, step3_file, AllExtractedProducts)
            run.extracted = fallback_extracted or AllExtractedProducts(
                products=[], failed_stores=[]
            )
        for st in run.stages:
            if st.status != StageStatus.completed:
                st.status = StageStatus.completed
                st.completed_at = st.completed_at or utc_now_iso()

    store.update_run(run_id, finalize, event_name="completed")


RunExecutor = Callable[[str, str, RunStore], None]


class SerializedRunWorker:
    """
    Processes Crew runs strictly sequentially (FIFO) in a dedicated daemon thread
    so global URLRegistry and Groq Free Tier rate limits are never contended.
    """

    def __init__(
        self,
        store: RunStore,
        executor: RunExecutor = run_real_crew_pipeline,
    ) -> None:
        self._store = store
        self._executor = executor
        self._queue: queue.Queue[Optional[tuple[str, str]]] = queue.Queue()
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(
            target=self._loop, name="crew-run-worker", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        self._queue.put(None)
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def enqueue(self, run_id: str, query: str) -> None:
        self.start()
        self._queue.put((run_id, query))

    def _loop(self) -> None:
        while True:
            item = self._queue.get()
            if item is None:
                self._queue.task_done()
                break

            run_id, query = item
            try:
                logger.info(
                    json.dumps(
                        {"event": "run_started", "run_id": run_id, "query": query},
                        ensure_ascii=False,
                    )
                )
                self._executor(run_id, query, self._store)
                logger.info(
                    json.dumps({"event": "run_completed", "run_id": run_id})
                )
            except Exception as exc:
                trace_id = f"trc-{uuid.uuid4().hex[:8]}"
                logger.exception(
                    json.dumps(
                        {
                            "event": "run_failed",
                            "run_id": run_id,
                            "traceId": trace_id,
                            "error": str(exc),
                        },
                        ensure_ascii=False,
                    )
                )

                def mark_failed(run: RunDetailResponse) -> None:
                    run.status = RunStatus.failed
                    run.completed_at = utc_now_iso()
                    for st in run.stages:
                        if st.status == StageStatus.running:
                            st.status = StageStatus.failed
                            st.completed_at = utc_now_iso()
                            st.message = "توقّفت هذه المرحلة بسبب خطأ في التنفيذ."
                    run.error = ApiErrorResponse(
                        code="CREW_EXECUTION_FAILED",
                        message=str(exc)
                        or "تعذّر إكمال عملية البحث عبر الوكلاء. يرجى المحاولة لاحقًا.",
                        traceId=trace_id,
                    )

                self._store.update_run(run_id, mark_failed, event_name="failed")
            finally:
                self._queue.task_done()


from __future__ import annotations

from enum import Enum
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

from src.models import (
    AllExtractedProducts,
    ExtractedProduct,
    ProductSpec,
    ProductURL,
    SearchResults,
    SuggestedKeywords,
)


class StoreId(str, Enum):
    amazon = "amazon"
    noon = "noon"
    jumia = "jumia"


class RunStatus(str, Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"


class PipelineStageKey(str, Enum):
    extract_keywords = "extract_keywords"
    search_products = "search_products"
    scrape_products = "scrape_products"
    generate_report = "generate_report"


class StageStatus(str, Enum):
    pending = "pending"
    running = "running"
    completed = "completed"
    failed = "failed"


class StoreSearchStatus(str, Enum):
    pending = "pending"
    searching = "searching"
    ok = "ok"
    zero_results = "zero_results"
    failed = "failed"


class ProgressEventName(str, Enum):
    snapshot = "snapshot"
    stage_update = "stage_update"
    store_update = "store_update"
    completed = "completed"
    failed = "failed"


class ApiErrorResponse(BaseModel):
    code: str
    message: str
    details: Optional[dict[str, Any]] = None
    traceId: Optional[str] = None


class CreateRunRequest(BaseModel):
    query: str = Field(
        ...,
        min_length=2,
        max_length=300,
        description="User search query in Arabic or English",
    )


class RunCreatedResponse(BaseModel):
    run_id: str
    query: str
    status: RunStatus
    created_at: str


class StageProgress(BaseModel):
    key: PipelineStageKey
    status: StageStatus
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    message: Optional[str] = None


class StoreProgress(BaseModel):
    store: StoreId
    status: StoreSearchStatus
    found_count: int = Field(..., ge=0)
    message: Optional[str] = None


class RunSummary(BaseModel):
    run_id: str
    query: str
    status: RunStatus
    created_at: str
    completed_at: Optional[str] = None
    product_count: int = Field(..., ge=0)
    failed_stores: list[str]
    report_available: bool
    currency: Optional[str] = None
    budget: Optional[float] = None


class RunListResponse(BaseModel):
    runs: list[RunSummary]


class RunDetailResponse(BaseModel):
    run_id: str
    query: str
    status: RunStatus
    created_at: str
    updated_at: Optional[str] = None
    completed_at: Optional[str] = None
    stages: list[StageProgress]
    store_statuses: list[StoreProgress]
    keywords: Optional[SuggestedKeywords] = None
    search_results: Optional[SearchResults] = None
    extracted: Optional[AllExtractedProducts] = None
    report_available: bool
    error: Optional[ApiErrorResponse] = None


class RunProgressEvent(BaseModel):
    event: ProgressEventName
    run: RunDetailResponse


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=2000)


class ChatClarifyRequest(BaseModel):
    messages: list[ChatMessage] = Field(..., min_length=1, max_length=30)


class ChatClarifyResponse(BaseModel):
    reply: str
    ready_to_search: bool
    refined_query: Optional[str] = None
    suggested_chips: list[str]
    collected_details: dict[str, str]


__all__ = [
    "AllExtractedProducts",
    "ApiErrorResponse",
    "ChatClarifyRequest",
    "ChatClarifyResponse",
    "ChatMessage",
    "CreateRunRequest",
    "ExtractedProduct",
    "PipelineStageKey",
    "ProductSpec",
    "ProductURL",
    "ProgressEventName",
    "RunCreatedResponse",
    "RunDetailResponse",
    "RunListResponse",
    "RunProgressEvent",
    "RunStatus",
    "RunSummary",
    "SearchResults",
    "StageProgress",
    "StageStatus",
    "StoreId",
    "StoreProgress",
    "StoreSearchStatus",
    "SuggestedKeywords",
]


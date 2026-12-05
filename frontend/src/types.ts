export type StoreId = "amazon" | "noon" | "jumia";
export type RunStatus = "queued" | "running" | "completed" | "failed";
export type PipelineStageKey =
  | "extract_keywords"
  | "search_products"
  | "scrape_products"
  | "generate_report";
export type StageStatus = "pending" | "running" | "completed" | "failed";
export type StoreSearchStatus =
  | "pending"
  | "searching"
  | "ok"
  | "zero_results"
  | "failed";

export interface ApiErrorResponse {
  code: string;
  message: string;
  details?: Record<string, unknown> | null;
  traceId?: string | null;
}

export interface RunCreatedResponse {
  run_id: string;
  query: string;
  status: RunStatus;
  created_at: string;
}

export interface StageProgress {
  key: PipelineStageKey;
  status: StageStatus;
  started_at?: string | null;
  completed_at?: string | null;
  message?: string | null;
}

export interface StoreProgress {
  store: StoreId;
  status: StoreSearchStatus;
  found_count: number;
  message?: string | null;
}

export interface SuggestedKeywords {
  keywords: string[];
  currency: string;
  budget?: number | null;
}

export interface ProductSpec {
  specification_name: string;
  specification_value: string;
}

export interface ExtractedProduct {
  page_url: string;
  store_name: string;
  product_title: string;
  price: number;
  currency: string;
  specs?: ProductSpec[];
  rating?: string | null;
  availability?: string | null;
}

export interface AllExtractedProducts {
  products: ExtractedProduct[];
  failed_stores: string[];
}

export interface RunSummary {
  run_id: string;
  query: string;
  status: RunStatus;
  created_at: string;
  completed_at?: string | null;
  product_count: number;
  failed_stores: string[];
  report_available: boolean;
  currency?: string | null;
  budget?: number | null;
}

export interface RunListResponse {
  runs: RunSummary[];
}

export interface RunDetailResponse {
  run_id: string;
  query: string;
  status: RunStatus;
  created_at: string;
  updated_at?: string | null;
  completed_at?: string | null;
  stages: StageProgress[];
  store_statuses: StoreProgress[];
  keywords?: SuggestedKeywords | null;
  extracted?: AllExtractedProducts | null;
  report_available: boolean;
  error?: ApiErrorResponse | null;
}

export interface RunProgressEvent {
  event: "snapshot" | "stage_update" | "store_update" | "completed" | "failed";
  run: RunDetailResponse;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatClarifyResponse {
  reply: string;
  ready_to_search: boolean;
  refined_query?: string | null;
  suggested_chips: string[];
  collected_details: Record<string, string>;
}


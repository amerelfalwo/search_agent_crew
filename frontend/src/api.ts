import type {
  ApiErrorResponse,
  ChatClarifyResponse,
  ChatMessage,
  RunCreatedResponse,
  RunDetailResponse,
  RunListResponse,
  RunProgressEvent,
  StoreId,
} from "./types";

const BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  traceId?: string | null;

  constructor(
    status: number,
    code: string,
    message: string,
    traceId?: string | null,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.traceId = traceId;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let errBody: Partial<ApiErrorResponse> = {};
    try {
      errBody = (await res.json()) as Partial<ApiErrorResponse>;
    } catch {
      // fallback to status text
    }
    throw new ApiError(
      res.status,
      errBody.code || `HTTP_${res.status}`,
      errBody.message || "تعذّر الاتصال بالخادم. تأكد من تشغيل FastAPI.",
      errBody.traceId,
    );
  }

  return (await res.json()) as T;
}

export function clarifySearchChat(
  messages: ChatMessage[],
): Promise<ChatClarifyResponse> {
  return requestJson<ChatClarifyResponse>("/api/v1/chat/clarify", {
    method: "POST",
    body: JSON.stringify({ messages }),
  });
}

export function createRun(query: string): Promise<RunCreatedResponse> {
  return requestJson<RunCreatedResponse>("/api/v1/runs", {
    method: "POST",
    body: JSON.stringify({ query }),
  });
}

export function listRuns(limit = 30): Promise<RunListResponse> {
  return requestJson<RunListResponse>(`/api/v1/runs?limit=${limit}`);
}

export function getRun(runId: string): Promise<RunDetailResponse> {
  return requestJson<RunDetailResponse>(
    `/api/v1/runs/${encodeURIComponent(runId)}`,
  );
}

export function clearRuns(): Promise<{ deleted: number }> {
  return requestJson<{ deleted: number }>("/api/v1/runs", {
    method: "DELETE",
  });
}

export function deleteRun(runId: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(
    `/api/v1/runs/${encodeURIComponent(runId)}`,
    { method: "DELETE" },
  );
}

export function subscribeRunEvents(
  runId: string,
  onEvent: (event: RunProgressEvent) => void,
  onError: () => void,
): () => void {
  const source = new EventSource(
    `${BASE_URL}/api/v1/runs/${encodeURIComponent(runId)}/events`,
  );

  source.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as RunProgressEvent;
      onEvent(parsed);
      if (parsed.run.status === "completed" || parsed.run.status === "failed") {
        source.close();
      }
    } catch {
      // ignore malformed keep-alive or partial chunk
    }
  };

  source.onerror = () => {
    source.close();
    onError();
  };

  return () => source.close();
}

export async function downloadReport(runId: string): Promise<void> {
  const res = await fetch(
    `${BASE_URL}/api/v1/runs/${encodeURIComponent(runId)}/report`,
  );
  if (!res.ok) {
    throw new ApiError(
      res.status,
      "REPORT_ERROR",
      "تقرير HTML غير متاح لهذا التشغيل حاليًا.",
    );
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `report-${runId}.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function isValidSourceUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      Boolean(parsed.hostname) &&
      parsed.hostname.includes(".")
    );
  } catch {
    return false;
  }
}

export function normalizeStore(
  storeName: string | undefined,
  url?: string,
): StoreId | "other" {
  const combined = `${storeName ?? ""} ${url ?? ""}`.toLowerCase();
  if (combined.includes("amazon")) return "amazon";
  if (combined.includes("noon")) return "noon";
  if (combined.includes("jumia")) return "jumia";
  return "other";
}

export function getStoreLabel(store: string): string {
  const lower = store.toLowerCase();
  if (lower.includes("amazon")) return "Amazon.eg";
  if (lower.includes("noon")) return "Noon";
  if (lower.includes("jumia")) return "Jumia";
  return store;
}

export function parseRating(rating?: string | null): number | null {
  if (!rating) return null;
  const match = rating.match(/(\d+(?:\.\d+)?)/);
  if (!match?.[1]) return null;
  const val = Number.parseFloat(match[1]);
  return Number.isFinite(val) && val >= 0 && val <= 5 ? val : null;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("ar-EG", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}


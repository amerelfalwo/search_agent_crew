import { ArrowLeft, RefreshCw } from "lucide-react";
import { formatDateTime, getStoreLabel } from "../api";
import type { RunStatus, RunSummary } from "../types";

const STATUS_BADGE: Record<RunStatus, { label: string; className: string }> = {
  queued: { label: "في الانتظار", className: "bg-slate-100 text-slate-700" },
  running: { label: "قيد التنفيذ", className: "bg-teal-100 text-teal-800" },
  completed: {
    label: "مكتمل",
    className: "bg-emerald-100 text-emerald-800",
  },
  failed: { label: "فشل", className: "bg-red-100 text-red-700" },
};

interface HistoryViewProps {
  runs: RunSummary[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenRun: (runId: string) => void;
  onNewSearch: () => void;
}

export function HistoryView({
  runs,
  loading,
  error,
  onRefresh,
  onOpenRun,
  onNewSearch,
}: HistoryViewProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">سجل عمليات البحث</h1>
          <p className="text-sm text-slate-600">
            أعد فتح أي عملية سابقة أو تابع تشغيلًا ما زال قيد العمل.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          تحديث
        </button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {loading && runs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          جارٍ تحميل السجل...
        </div>
      ) : runs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            لا توجد عمليات بحث محفوظة حتى الآن.
          </p>
          <button
            type="button"
            onClick={onNewSearch}
            className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            ابدأ أول عملية بحث
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {runs.map((run) => {
            const badge = STATUS_BADGE[run.status];
            const isActive = run.status === "queued" || run.status === "running";
            return (
              <article
                key={run.run_id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">
                      {run.query}
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>التاريخ: {formatDateTime(run.created_at)}</span>
                    <span>المنتجات: {run.product_count}</span>
                    {run.budget != null ? (
                      <span>
                        الميزانية: {run.budget.toLocaleString("en-EG")}{" "}
                        {run.currency || "EGP"}
                      </span>
                    ) : null}
                    {run.failed_stores.length > 0 ? (
                      <span className="text-amber-700">
                        متاجر بلا نتائج:{" "}
                        {run.failed_stores.map(getStoreLabel).join("، ")}
                      </span>
                    ) : null}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenRun(run.run_id)}
                  className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                    isActive
                      ? "bg-teal-700 text-white hover:bg-teal-800"
                      : "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  {isActive ? "متابعة التقدم" : "فتح النتائج"}
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}


import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  FileText,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { formatDateTime, getStoreLabel } from "../api";
import type { RunStatus, RunSummary } from "../types";

const STATUS_BADGE: Record<RunStatus, { label: string; className: string }> = {
  queued: {
    label: "في الانتظار",
    className: "bg-[#f5f5f7] text-[#6e6e73]",
  },
  running: {
    label: "قيد التنفيذ",
    className: "bg-[#0071e3]/10 text-[#0071e3]",
  },
  completed: {
    label: "مكتمل",
    className: "bg-[#34c759]/12 text-[#248a3d]",
  },
  failed: {
    label: "فشل",
    className: "bg-red-50 text-red-600",
  },
};

interface HistoryViewProps {
  runs: RunSummary[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onClearAll: () => Promise<void>;
  onDeleteRun: (runId: string) => Promise<void>;
  onOpenRun: (runId: string) => void;
  onNewSearch: () => void;
}

export function HistoryView({
  runs,
  loading,
  error,
  onRefresh,
  onClearAll,
  onDeleteRun,
  onOpenRun,
  onNewSearch,
}: HistoryViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const completedCount = runs.filter((r) => r.status === "completed").length;
  const activeCount = runs.filter(
    (r) => r.status === "queued" || r.status === "running",
  ).length;
  const totalProducts = runs.reduce((acc, r) => acc + r.product_count, 0);
  const removableCount = runs.length - activeCount;

  async function handleConfirmClear() {
    setClearing(true);
    try {
      await onClearAll();
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  }

  async function handleDeleteSingle(runId: string) {
    setDeletingId(runId);
    try {
      await onDeleteRun(runId);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-[24px] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onNewSearch}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0071e3] hover:underline"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            العودة للمتجر والمساعد
          </button>
          <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f] sm:text-3xl">
            سجل البحث.{" "}
            <span className="text-[#6e6e73]">كل مقارناتك السابقة.</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#f5f5f7] px-4 py-2 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.08] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            تحديث
          </button>

          {removableCount > 0 ? (
            confirmClear ? (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2 py-1 ring-1 ring-red-200">
                <button
                  type="button"
                  onClick={() => void handleConfirmClear()}
                  disabled={clearing}
                  className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                >
                  {clearing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Trash2 className="h-3 w-3" />
                  )}
                  تأكيد التفريغ ({removableCount})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  disabled={clearing}
                  className="rounded-full px-2.5 py-1 text-xs font-medium text-[#6e6e73] hover:text-[#1d1d1f]"
                >
                  إلغاء
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-4 py-2 text-xs font-medium text-red-600 transition hover:bg-red-600 hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                تفريغ السجل
              </button>
            )
          ) : null}
        </div>
      </div>

      {/* Summary KPI Strip */}
      {runs.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
            <p className="text-[11px] font-medium text-[#6e6e73]">
              إجمالي العمليات
            </p>
            <p className="mt-1 text-2xl font-bold text-[#1d1d1f] tabular-nums">
              {runs.length}
            </p>
          </div>
          <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
            <p className="text-[11px] font-medium text-[#6e6e73]">مكتملة</p>
            <p className="mt-1 text-2xl font-bold text-[#248a3d] tabular-nums">
              {completedCount}
            </p>
          </div>
          <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
            <p className="text-[11px] font-medium text-[#6e6e73]">قيد التنفيذ</p>
            <p className="mt-1 text-2xl font-bold text-[#0071e3] tabular-nums">
              {activeCount}
            </p>
          </div>
          <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
            <p className="text-[11px] font-medium text-[#6e6e73]">
              منتجات موثّقة
            </p>
            <p className="mt-1 text-2xl font-bold text-[#1d1d1f] tabular-nums">
              {totalProducts}
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="rounded-[20px] bg-red-50 p-4 text-sm text-red-600 ring-1 ring-red-200">
          {error}
        </div>
      ) : null}

      {loading && runs.length === 0 ? (
        <div className="rounded-[24px] bg-white p-12 text-center text-sm text-[#6e6e73] shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          جارٍ تحميل السجل...
        </div>
      ) : runs.length === 0 ? (
        <div className="rounded-[24px] bg-white p-14 text-center shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#1d1d1f]">
            <Search className="h-6 w-6" />
          </div>
          <p className="text-base font-semibold text-[#1d1d1f]">
            السجل فارغ حاليًا
          </p>
          <p className="mt-1 text-xs text-[#6e6e73]">
            ابدأ محادثة بحث في المتجر وسيتم حفظ جميع نتائجك هنا تلقائيًا.
          </p>
          <button
            type="button"
            onClick={onNewSearch}
            className="mt-6 rounded-full bg-[#0071e3] px-6 py-2.5 text-xs font-medium text-white transition hover:bg-[#0077ed]"
          >
            ابدأ عملية بحث جديدة
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {runs.map((run) => {
            const badge = STATUS_BADGE[run.status];
            const isActive = run.status === "queued" || run.status === "running";
            const isDeleting = deletingId === run.run_id;

            return (
              <article
                key={run.run_id}
                className="animate-fade-slide-up flex flex-col justify-between gap-4 rounded-[22px] bg-white p-5 shadow-[0_2px_16px_rgba(0,0,0,0.04)] transition duration-200 hover:shadow-[0_10px_28px_rgba(0,0,0,0.07)] sm:flex-row sm:items-center"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-[#1d1d1f]">
                      {run.query}
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    {run.report_available ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-medium text-[#1d1d1f]">
                        <FileText className="h-3 w-3 text-[#0071e3]" />
                        تقرير HTML
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#6e6e73]">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatDateTime(run.created_at)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#1d1d1f]">
                      <Package className="h-3.5 w-3.5 text-[#0071e3]" />
                      {run.product_count} منتج
                    </span>
                    {run.budget != null ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#1d1d1f]">
                        <Wallet className="h-3.5 w-3.5 text-[#0071e3]" />
                        {run.budget.toLocaleString("en-EG")}{" "}
                        {run.currency || "EGP"}
                      </span>
                    ) : null}
                    {run.failed_stores.length > 0 ? (
                      <span className="text-[#86868b]">
                        بلا نتائج:{" "}
                        {run.failed_stores.map(getStoreLabel).join("، ")}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenRun(run.run_id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-2 text-xs font-medium transition ${
                      isActive
                        ? "bg-[#0071e3] text-white hover:bg-[#0077ed]"
                        : "bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#0071e3] hover:text-white"
                    }`}
                  >
                    {isActive ? "متابعة التقدم" : "عرض النتائج"}
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>

                  {!isActive ? (
                    <button
                      type="button"
                      aria-label="حذف العملية"
                      onClick={() => void handleDeleteSingle(run.run_id)}
                      disabled={isDeleting}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f5f5f7] text-[#6e6e73] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

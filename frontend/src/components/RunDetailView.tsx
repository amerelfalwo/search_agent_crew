import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  History,
  Lightbulb,
  Loader2,
  ShieldCheck,
  Sparkles,
  Tag,
  XCircle,
} from "lucide-react";
import {
  downloadReport,
  getRun,
  getStoreLabel,
  isValidSourceUrl,
  normalizeStore,
  parseRating,
  subscribeRunEvents,
} from "../api";
import type {
  ExtractedProduct,
  PipelineStageKey,
  RunDetailResponse,
  StoreId,
} from "../types";

const STAGE_LABELS: Record<PipelineStageKey, string> = {
  extract_keywords: "استخراج الكلمات المفتاحية",
  search_products: "البحث في المتاجر التلاتة",
  scrape_products: "كشط وتحليل المواصفات",
  generate_report: "توليد التقرير والمقارنة",
};

const WAITING_TIPS = [
  {
    title: "كيف نحميك من الروابط الوهمية؟",
    body: "كل رابط يمر عبر سجل URLRegistry؛ أي منتج بدون رابط صفحة حقيقي ومطابق لنطاق المتجر يُستبعد تلقائيًا قبل عرضه لك.",
  },
  {
    title: "تحقق من الضمان قبل الشراء",
    body: "راجع دائمًا خانة «يُباع بواسطة» والضمان المحلي عند فتح صفحة المنتج في Amazon.eg أو Noon أو Jumia.",
  },
  {
    title: "قارن المواصفات بوضوح",
    body: "بعد اكتمال البحث يمكنك التبديل إلى «جدول المقارنة» لمراجعة كل المواصفات التقنية جنبًا إلى جنب.",
  },
  {
    title: "أربع مراحل متخصصة",
    body: "النظام يعمل عبر 4 وكلاء بالتتابع: فهم الاستعلام، البحث المنفصل في 3 متاجر، استخراج الأسعار، ثم بناء التقرير.",
  },
  {
    title: "تصفّح بحرية أثناء الانتظار",
    body: "التشغيل محفوظ على الخادم؛ يمكنك الرجوع إلى هذه الصفحة في أي لحظة من قسم السجل.",
  },
];

type SortKey = "price_asc" | "price_desc" | "rating_desc";

interface RunDetailViewProps {
  runId: string;
  onBack: () => void;
  onOpenHistory: () => void;
  onRunFinished: () => void;
}

export function RunDetailView({
  runId,
  onBack,
  onOpenHistory,
  onRunFinished,
}: RunDetailViewProps) {
  const [run, setRun] = useState<RunDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const [storeFilter, setStoreFilter] = useState<StoreId | "all">("all");
  const [maxPrice, setMaxPrice] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("price_asc");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>(
    {},
  );
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tipIndex, setTipIndex] = useState(0);

  const isActive = run?.status === "queued" || run?.status === "running";

  useEffect(() => {
    let cancelled = false;
    let pollTimer: number | undefined;
    let unsubscribe: (() => void) | undefined;

    setLoading(true);
    setError(null);

    async function loadInitial() {
      try {
        const data = await getRun(runId);
        if (cancelled) return;
        setRun(data);
        setLoading(false);

        if (data.status === "queued" || data.status === "running") {
          const startPolling = () => {
            if (pollTimer !== undefined || cancelled) return;
            pollTimer = window.setInterval(async () => {
              try {
                const latest = await getRun(runId);
                if (cancelled) return;
                setRun(latest);
                if (
                  latest.status === "completed" ||
                  latest.status === "failed"
                ) {
                  window.clearInterval(pollTimer);
                  pollTimer = undefined;
                  onRunFinished();
                }
              } catch {
                // retry on next tick
              }
            }, 5000);
          };

          unsubscribe = subscribeRunEvents(
            runId,
            (evt) => {
              if (cancelled) return;
              setRun(evt.run);
              if (
                evt.run.status === "completed" ||
                evt.run.status === "failed"
              ) {
                onRunFinished();
              }
            },
            startPolling,
          );
        }
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "تعذّر تحميل تفاصيل التشغيل.",
        );
        setLoading(false);
      }
    }

    void loadInitial();

    return () => {
      cancelled = true;
      unsubscribe?.();
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
    };
  }, [runId, onRunFinished]);

  useEffect(() => {
    if (!run || !isActive) return;
    const startMs = Date.parse(run.created_at) || Date.now();
    const update = () =>
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [run, isActive]);

  useEffect(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => {
      setTipIndex((prev) => (prev + 1) % WAITING_TIPS.length);
    }, 12000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  const verifiedProducts = useMemo<ExtractedProduct[]>(() => {
    const raw = run?.extracted?.products ?? [];
    return raw.filter(
      (p) => Boolean(p?.product_title?.trim()) && isValidSourceUrl(p?.page_url),
    );
  }, [run]);

  const priceStats = useMemo(() => {
    const priced = verifiedProducts.filter((p) => p.price > 0);
    if (priced.length === 0) {
      return { min: null as number | null, avg: null as number | null, minStore: null as string | null, currency: "EGP" };
    }
    const sorted = [...priced].sort((a, b) => a.price - b.price);
    const cheapest = sorted[0]!;
    const avg = Math.round(
      priced.reduce((sum, p) => sum + p.price, 0) / priced.length,
    );
    return {
      min: cheapest.price,
      avg,
      minStore: getStoreLabel(cheapest.store_name),
      currency: cheapest.currency || run?.keywords?.currency || "EGP",
    };
  }, [verifiedProducts, run]);

  const lowestPrice = verifiedProducts.filter((p) => p.price > 0).length >= 2 ? priceStats.min : null;
  const runBudget = run?.keywords?.budget ?? null;

  const filteredProducts = useMemo(() => {
    const limit = maxPrice.trim() ? Number.parseFloat(maxPrice) : null;
    const items = verifiedProducts.filter((product) => {
      if (storeFilter !== "all") {
        if (normalizeStore(product.store_name, product.page_url) !== storeFilter)
          return false;
      }
      if (limit !== null && Number.isFinite(limit) && product.price > limit) {
        return false;
      }
      return true;
    });

    return [...items].sort((a, b) => {
      if (sortBy === "price_asc") return a.price - b.price;
      if (sortBy === "price_desc") return b.price - a.price;
      const ra = parseRating(a.rating) ?? -1;
      const rb = parseRating(b.rating) ?? -1;
      return rb - ra;
    });
  }, [verifiedProducts, storeFilter, maxPrice, sortBy]);

  const specNames = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of filteredProducts) {
      for (const s of p.specs ?? []) {
        const label = s.specification_name?.trim();
        if (label && !seen.has(label.toLowerCase())) {
          seen.set(label.toLowerCase(), label);
        }
      }
    }
    return Array.from(seen.values());
  }, [filteredProducts]);

  const progressPct = useMemo(() => {
    if (!run) return 0;
    if (run.status === "completed") return 100;
    const completed = run.stages.filter((s) => s.status === "completed").length;
    const running = run.stages.some((s) => s.status === "running") ? 1 : 0;
    return Math.min(95, Math.max(10, completed * 24 + running * 12));
  }, [run]);

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadReport(runId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر تحميل تقرير HTML.");
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-[24px] bg-white p-14 text-center shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-[#0071e3]" />
        <p className="text-sm font-medium text-[#6e6e73]">
          جارٍ تحميل حالة التشغيل...
        </p>
      </div>
    );
  }

  if (error && !run) {
    return (
      <div className="space-y-4 rounded-[24px] bg-white p-6 ring-1 ring-red-200">
        <p className="text-sm font-semibold text-red-600">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="rounded-full bg-[#0071e3] px-5 py-2 text-xs font-medium text-white hover:bg-[#0077ed]"
        >
          العودة للمتجر
        </button>
      </div>
    );
  }

  if (!run) return null;

  const activeStage = run.stages.find((s) => s.status === "running");
  const problematicStores = run.store_statuses.filter(
    (s) => s.status === "failed" || s.status === "zero_results",
  );
  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const currentTip = WAITING_TIPS[tipIndex] ?? WAITING_TIPS[0];

  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (progressPct / 100) * ringCircumference;

  return (
    <div className="space-y-7">
      {/* Apple-style Run Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-[24px] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0071e3] hover:underline"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            العودة للمتجر
          </button>
          <h1 className="text-xl font-bold tracking-tight text-[#1d1d1f] sm:text-2xl">
            {run.query}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6e6e73]">
            <span>
              المعرّف:{" "}
              <code dir="ltr" className="rounded-md bg-[#f5f5f7] px-2 py-0.5">
                {run.run_id}
              </code>
            </span>
            {run.keywords?.budget ? (
              <span className="rounded-full bg-[#f5f5f7] px-3 py-0.5 font-semibold text-[#1d1d1f]">
                الميزانية: {run.keywords.budget.toLocaleString("en-EG")}{" "}
                {run.keywords.currency || "EGP"}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#f5f5f7] px-4 py-2.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.08]"
          >
            <History className="h-3.5 w-3.5" />
            سجل البحث
          </button>

          {run.report_available ? (
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center gap-2 rounded-full bg-[#0071e3] px-5 py-2.5 text-xs font-medium text-white transition hover:bg-[#0077ed] disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              {downloading ? "جارٍ التحميل..." : "تحميل تقرير HTML"}
            </button>
          ) : null}
        </div>
      </div>

      {/* Apple Dark Keynote Interactive Waiting Hub */}
      {isActive ? (
        <section className="animate-fade-slide-up overflow-hidden rounded-[28px] bg-[#1d1d1f] p-6 text-white shadow-[0_20px_60px_rgba(0,0,0,0.18)] sm:p-8">
          <div className="grid items-center gap-6 lg:grid-cols-12">
            {/* Apple Watch Style Progress Ring */}
            <div className="flex flex-col items-center justify-center lg:col-span-3">
              <div className="relative flex h-28 w-28 items-center justify-center">
                <span className="animate-pulse-ring absolute inset-2 rounded-full bg-[#2997ff]/20" />
                <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={ringRadius}
                    fill="none"
                    stroke="#2997ff"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-700"
                  />
                </svg>
                <div className="animate-orbit-slow pointer-events-none absolute inset-0">
                  <span className="absolute top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-[#30d158] shadow-[0_0_10px_#30d158]" />
                </div>
                <div className="absolute flex flex-col items-center">
                  <span className="text-xl font-bold tabular-nums">
                    {progressPct}%
                  </span>
                  <span className="font-mono text-[11px] text-[#a1a1a6]">
                    {String(mins).padStart(2, "0")}:
                    {String(secs).padStart(2, "0")}
                  </span>
                </div>
              </div>
            </div>

            {/* Live Status & Extracted Keywords */}
            <div className="space-y-3 lg:col-span-5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-[#2997ff]">
                <Sparkles className="h-3.5 w-3.5" />
                {activeStage
                  ? STAGE_LABELS[activeStage.key]
                  : "جارٍ تجهيز الوكلاء..."}
              </div>

              <h2 className="text-base font-semibold leading-snug text-white sm:text-lg">
                {activeStage?.message ||
                  "يتم الآن البحث في المتاجر ومقارنة الأسعار والمواصفات..."}
              </h2>

              {run.keywords && run.keywords.keywords.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#a1a1a6]">
                    <Tag className="h-3 w-3" />
                    كلمات البحث:
                  </span>
                  {run.keywords.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="rounded-full bg-white/12 px-3 py-0.5 text-xs font-medium text-[#f5f5f7]"
                    >
                      {kw}
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="pt-1">
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-white/20"
                >
                  <History className="h-3.5 w-3.5" />
                  تصفح السجل أثناء الانتظار
                </button>
              </div>
            </div>

            {/* Interactive Tips Card */}
            <div className="rounded-[20px] border border-white/10 bg-white/[0.06] p-4 backdrop-blur-xl lg:col-span-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#f5f5f7]">
                  <Lightbulb className="h-3.5 w-3.5 text-[#2997ff]" />
                  معلومة ({tipIndex + 1}/{WAITING_TIPS.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="السابق"
                    onClick={() =>
                      setTipIndex(
                        (prev) =>
                          (prev - 1 + WAITING_TIPS.length) %
                          WAITING_TIPS.length,
                      )
                    }
                    className="rounded-full bg-white/10 p-1 text-white transition hover:bg-white/20"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="التالي"
                    onClick={() =>
                      setTipIndex((prev) => (prev + 1) % WAITING_TIPS.length)
                    }
                    className="rounded-full bg-white/10 p-1 text-white transition hover:bg-white/20"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-xs font-semibold text-white">
                {currentTip.title}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#a1a1a6]">
                {currentTip.body}
              </p>

              <div className="mt-3 flex items-center gap-1.5">
                {WAITING_TIPS.map((t, idx) => (
                  <button
                    key={t.title}
                    type="button"
                    aria-label={`نصيحة ${idx + 1}`}
                    onClick={() => setTipIndex(idx)}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === tipIndex
                        ? "w-5 bg-[#2997ff]"
                        : "w-1.5 bg-white/25 hover:bg-white/45"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Error banner */}
      {run.status === "failed" && run.error ? (
        <div className="rounded-[22px] bg-red-50 p-5 text-sm text-red-700 ring-1 ring-red-200">
          <p className="font-semibold">تعذّر إكمال عملية البحث</p>
          <p className="mt-1 text-xs leading-relaxed">{run.error.message}</p>
        </div>
      ) : null}

      {/* 4-Stage Pipeline Cards */}
      <section className="rounded-[24px] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
        <h2 className="mb-4 text-sm font-bold text-[#1d1d1f]">مراحل التنفيذ</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {run.stages.map((stage, idx) => (
            <div
              key={stage.key}
              className={`rounded-2xl p-4 transition ${
                stage.status === "running"
                  ? "bg-[#f5f5f7] ring-2 ring-[#0071e3]"
                  : "bg-[#f5f5f7]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                      stage.status === "completed"
                        ? "bg-[#34c759] text-white"
                        : stage.status === "running"
                          ? "bg-[#0071e3] text-white"
                          : stage.status === "failed"
                            ? "bg-red-500 text-white"
                            : "bg-black/10 text-[#6e6e73]"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="text-xs font-semibold text-[#1d1d1f]">
                    {STAGE_LABELS[stage.key]}
                  </span>
                </div>

                {stage.status === "completed" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34c759]" />
                ) : stage.status === "running" ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0071e3]" />
                ) : stage.status === "failed" ? (
                  <XCircle className="h-4 w-4 shrink-0 text-red-500" />
                ) : (
                  <Clock className="h-4 w-4 shrink-0 text-[#86868b]" />
                )}
              </div>

              {stage.message ? (
                <p className="mt-2 text-xs leading-relaxed text-[#6e6e73]">
                  {stage.message}
                </p>
              ) : null}

              {stage.status === "running" ? (
                <div className="animate-shimmer mt-2.5 h-1 w-full rounded-full" />
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* Store Statuses */}
      <section className="rounded-[24px] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
        <h2 className="mb-4 text-sm font-bold text-[#1d1d1f]">حالة المتاجر</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {run.store_statuses.map((st) => (
            <div
              key={st.store}
              className="flex items-center justify-between rounded-2xl bg-[#f5f5f7] px-4 py-3.5"
            >
              <div>
                <p className="text-sm font-semibold text-[#1d1d1f]">
                  {getStoreLabel(st.store)}
                </p>
                <p className="mt-0.5 text-xs text-[#6e6e73]">
                  {st.status === "ok"
                    ? `${st.found_count} نتائج موثّقة`
                    : st.status === "searching"
                      ? "جارٍ البحث..."
                      : st.status === "zero_results"
                        ? "صفر نتائج"
                        : st.status === "failed"
                          ? "تعذّر الجلب"
                          : "في الانتظار"}
                </p>
              </div>

              {st.status === "searching" ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0071e3]" />
              ) : (
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    st.status === "ok"
                      ? "bg-[#34c759]"
                      : st.status === "zero_results" || st.status === "failed"
                        ? "bg-amber-500"
                        : "bg-black/15"
                  }`}
                />
              )}
            </div>
          ))}
        </div>

        {problematicStores.length > 0 ? (
          <div className="mt-4 flex items-start gap-2 rounded-2xl bg-[#f5f5f7] px-4 py-3 text-xs text-[#6e6e73]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              ملاحظة: لم تتوفر منتجات من{" "}
              <strong className="font-semibold text-[#1d1d1f]">
                {problematicStores
                  .map((s) => getStoreLabel(s.store))
                  .join("، ")}
              </strong>{" "}
              في هذا التشغيل.
            </span>
          </div>
        ) : null}
      </section>

      {/* Results Section */}
      {run.status === "completed" || verifiedProducts.length > 0 ? (
        <section className="space-y-5">
          {/* Complete Results Summary KPIs */}
          {verifiedProducts.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
                <p className="text-[11px] font-medium text-[#6e6e73]">
                  المنتجات الموثّقة
                </p>
                <p className="mt-1 text-2xl font-bold text-[#1d1d1f] tabular-nums">
                  {verifiedProducts.length}
                </p>
                <p className="mt-0.5 text-[11px] text-[#86868b]">
                  بكل الروابط الأصلية
                </p>
              </div>

              <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
                <p className="text-[11px] font-medium text-[#6e6e73]">
                  أقل سعر موجود
                </p>
                <p className="mt-1 text-xl font-bold text-[#0071e3] tabular-nums">
                  {priceStats.min !== null
                    ? `${priceStats.min.toLocaleString("en-EG")} ${priceStats.currency}`
                    : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-[#86868b]">
                  {priceStats.minStore ? `في ${priceStats.minStore}` : "—"}
                </p>
              </div>

              <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
                <p className="text-[11px] font-medium text-[#6e6e73]">
                  متوسط السعر
                </p>
                <p className="mt-1 text-xl font-bold text-[#1d1d1f] tabular-nums">
                  {priceStats.avg !== null
                    ? `${priceStats.avg.toLocaleString("en-EG")} ${priceStats.currency}`
                    : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-[#86868b]">
                  عبر جميع النتائج
                </p>
              </div>

              <div className="rounded-[20px] bg-white p-4 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
                <p className="text-[11px] font-medium text-[#6e6e73]">
                  الميزانية المستهدفة
                </p>
                <p className="mt-1 text-xl font-bold text-[#1d1d1f] tabular-nums">
                  {runBudget !== null
                    ? `${runBudget.toLocaleString("en-EG")} ${priceStats.currency}`
                    : "مفتوحة"}
                </p>
                <p className="mt-0.5 text-[11px] text-[#86868b]">
                  {runBudget !== null
                    ? `${verifiedProducts.filter((p) => p.price > 0 && p.price <= runBudget).length} منتج ضمن الميزانية`
                    : "بدون حد أقصى"}
                </p>
              </div>
            </div>
          ) : null}

          {/* Apple Segmented Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-white p-4 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="فلترة بالمتجر"
                value={storeFilter}
                onChange={(e) =>
                  setStoreFilter(e.target.value as StoreId | "all")
                }
                className="rounded-full bg-[#f5f5f7] px-4 py-2 text-xs font-medium text-[#1d1d1f] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/30"
              >
                <option value="all">كل المتاجر ({verifiedProducts.length})</option>
                <option value="amazon">Amazon.eg</option>
                <option value="noon">Noon</option>
                <option value="jumia">Jumia</option>
              </select>

              <input
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="أقصى سعر..."
                className="w-32 rounded-full bg-[#f5f5f7] px-4 py-2 text-xs text-[#1d1d1f] placeholder:text-[#86868b] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/30"
              />

              <select
                aria-label="الترتيب"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="rounded-full bg-[#f5f5f7] px-4 py-2 text-xs font-medium text-[#1d1d1f] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/30"
              >
                <option value="price_asc">الأقل سعرًا</option>
                <option value="price_desc">الأعلى سعرًا</option>
                <option value="rating_desc">الأعلى تقييمًا</option>
              </select>
            </div>

            {/* Apple Segmented Control */}
            <div className="inline-flex rounded-full bg-[#f5f5f7] p-1 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={`rounded-full px-4 py-1.5 font-medium transition ${
                  viewMode === "cards"
                    ? "bg-white text-[#1d1d1f] shadow-xs"
                    : "text-[#6e6e73] hover:text-[#1d1d1f]"
                }`}
              >
                المنتجات ({filteredProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`rounded-full px-4 py-1.5 font-medium transition ${
                  viewMode === "table"
                    ? "bg-white text-[#1d1d1f] shadow-xs"
                    : "text-[#6e6e73] hover:text-[#1d1d1f]"
                }`}
              >
                جدول المقارنة
              </button>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-[24px] bg-white p-12 text-center text-sm text-[#6e6e73] shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
              لا توجد منتجات مطابقة للفلاتر الحالية.
            </div>
          ) : viewMode === "cards" ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProducts.map((product) => {
                const cardKey = `${product.page_url}-${product.product_title}`;
                const isBestPrice =
                  lowestPrice !== null && product.price === lowestPrice;
                const withinBudget =
                  runBudget !== null && product.price > 0
                    ? product.price <= runBudget
                    : null;
                const allSpecs = product.specs ?? [];
                const isExpanded = Boolean(expandedCards[cardKey]);
                const visibleSpecs = isExpanded ? allSpecs : allSpecs.slice(0, 5);
                let sourceHost = "";
                try {
                  sourceHost = new URL(product.page_url).hostname.replace(
                    /^www\./,
                    "",
                  );
                } catch {
                  sourceHost = product.store_name;
                }

                return (
                  <article
                    key={cardKey}
                    className="animate-fade-slide-up flex flex-col justify-between rounded-[24px] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)] transition duration-300 hover:shadow-[0_14px_36px_rgba(0,0,0,0.08)]"
                  >
                    <div className="space-y-3.5">
                      {/* Store + Verified Source + Host */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-[#f5f5f7] px-3 py-0.5 font-semibold text-[#1d1d1f]">
                            {getStoreLabel(product.store_name)}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#248a3d]">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            موثّق
                          </span>
                        </div>

                        <span
                          dir="ltr"
                          className="text-[11px] text-[#86868b]"
                        >
                          {sourceHost}
                        </span>
                      </div>

                      {/* Badges: Best Price + Budget Fit */}
                      {isBestPrice || withinBudget !== null ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isBestPrice ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#0071e3]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#0071e3]">
                              <Award className="h-3.5 w-3.5" />
                              أفضل سعر
                            </span>
                          ) : null}
                          {withinBudget === true ? (
                            <span className="rounded-full bg-[#34c759]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#248a3d]">
                              ضمن الميزانية
                            </span>
                          ) : withinBudget === false ? (
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                              أعلى من الميزانية
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Full Clear Product Title */}
                      <h3
                        dir="auto"
                        title={product.product_title}
                        className="line-clamp-3 text-[15px] font-semibold leading-snug text-[#1d1d1f]"
                      >
                        {product.product_title}
                      </h3>

                      {/* Price + Rating + Availability Block */}
                      <div className="rounded-2xl bg-[#f5f5f7] p-3.5 space-y-2">
                        <p className="text-2xl font-bold tracking-tight text-[#1d1d1f] tabular-nums">
                          {product.price > 0
                            ? `${product.price.toLocaleString("en-EG")} ${product.currency || "EGP"}`
                            : "السعر في صفحة المتجر"}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-[#1d1d1f]">
                            التقييم: {product.rating ? `★ ${product.rating}` : "غير متوفر"}
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-[#6e6e73]">
                            التوافر: {product.availability || "راجع صفحة المتجر"}
                          </span>
                        </div>
                      </div>

                      {/* Complete Specs List with Expand Toggle */}
                      {allSpecs.length > 0 ? (
                        <div className="space-y-2 border-t border-black/[0.06] pt-3">
                          <p className="text-[11px] font-semibold text-[#6e6e73]">
                            المواصفات المستخرجة ({allSpecs.length})
                          </p>
                          <dl className="space-y-1.5 text-xs">
                            {visibleSpecs.map((spec, idx) => (
                              <div
                                key={`${spec.specification_name}-${idx}`}
                                className="flex items-start justify-between gap-3"
                              >
                                <dt className="shrink-0 text-[#6e6e73]">
                                  {spec.specification_name}
                                </dt>
                                <dd
                                  dir="auto"
                                  className="text-left font-medium text-[#1d1d1f]"
                                >
                                  {spec.specification_value}
                                </dd>
                              </div>
                            ))}
                          </dl>

                          {allSpecs.length > 5 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCards((prev) => ({
                                  ...prev,
                                  [cardKey]: !prev[cardKey],
                                }))
                              }
                              className="text-xs font-medium text-[#0071e3] hover:underline"
                            >
                              {isExpanded
                                ? "إخفاء المواصفات الإضافية"
                                : `عرض كل المواصفات (+${allSpecs.length - 5})`}
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <p className="border-t border-black/[0.06] pt-3 text-xs text-[#86868b]">
                          المواصفات التفصيلية متاحة مباشرة على صفحة المنتج
                          الأصلية.
                        </p>
                      )}
                    </div>

                    <a
                      href={product.page_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0071e3] px-4 py-2.5 text-xs font-medium text-white transition hover:bg-[#0077ed]"
                    >
                      عرض وشراء من {getStoreLabel(product.store_name)}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[24px] bg-white shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-black/[0.08] bg-[#f5f5f7]/60 text-[#6e6e73]">
                  <tr>
                    <th className="p-4 font-semibold">المواصفة</th>
                    {filteredProducts.map((p) => (
                      <th
                        key={p.page_url}
                        className="min-w-48 p-4 font-semibold"
                      >
                        <div className="space-y-1.5">
                          <span className="inline-block rounded-full bg-[#f5f5f7] px-2.5 py-0.5 text-[11px] font-semibold text-[#1d1d1f]">
                            {getStoreLabel(p.store_name)}
                          </span>
                          <p
                            dir="auto"
                            className="line-clamp-2 font-semibold text-[#1d1d1f]"
                          >
                            {p.product_title}
                          </p>
                          <a
                            href={p.page_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-[#0071e3] hover:underline"
                          >
                            رابط المصدر
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06]">
                  <tr>
                    <td className="p-4 font-semibold text-[#1d1d1f]">السعر</td>
                    {filteredProducts.map((p) => (
                      <td
                        key={`${p.page_url}-price`}
                        className="p-4 text-sm font-bold text-[#1d1d1f]"
                      >
                        {p.price > 0
                          ? `${p.price.toLocaleString("en-EG")} ${p.currency || "EGP"}`
                          : "غير متوفر"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-4 font-medium text-[#6e6e73]">التقييم</td>
                    {filteredProducts.map((p) => (
                      <td key={`${p.page_url}-rating`} className="p-4">
                        {p.rating ? `★ ${p.rating}` : "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-4 font-medium text-[#6e6e73]">التوافر</td>
                    {filteredProducts.map((p) => (
                      <td key={`${p.page_url}-avail`} className="p-4">
                        {p.availability || "—"}
                      </td>
                    ))}
                  </tr>
                  {specNames.map((specName) => (
                    <tr key={specName} className="hover:bg-[#f5f5f7]/50">
                      <td className="p-4 font-medium text-[#6e6e73]">
                        {specName}
                      </td>
                      {filteredProducts.map((p) => {
                        const found = (p.specs ?? []).find(
                          (s) =>
                            s.specification_name?.trim().toLowerCase() ===
                            specName.toLowerCase(),
                        );
                        return (
                          <td
                            key={`${p.page_url}-${specName}`}
                            dir="auto"
                            className="p-4 text-[#1d1d1f]"
                          >
                            {found?.specification_value || "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

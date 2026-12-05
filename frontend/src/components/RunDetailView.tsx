import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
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
  extract_keywords: "1. استخراج الكلمات المفتاحية",
  search_products: "2. البحث في المتاجر",
  scrape_products: "3. كشط تفاصيل المنتجات",
  generate_report: "4. توليد التقرير",
};

type SortKey = "price_asc" | "price_desc" | "rating_desc";

interface RunDetailViewProps {
  runId: string;
  onBack: () => void;
  onRunFinished: () => void;
}

export function RunDetailView({
  runId,
  onBack,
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
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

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

  // Enforce URLRegistry invariant: never display any product without a valid HTTP(S) page_url
  const verifiedProducts = useMemo<ExtractedProduct[]>(() => {
    const raw = run?.extracted?.products ?? [];
    return raw.filter(
      (p) => Boolean(p?.product_title?.trim()) && isValidSourceUrl(p?.page_url),
    );
  }, [run]);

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

  async function handleDownload() {
    setDownloading(true);
    try {
      await downloadReport(runId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "تعذّر تحميل تقرير HTML.",
      );
    } finally {
      setDownloading(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
        <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-teal-700" />
        جارٍ تحميل حالة التشغيل...
      </div>
    );
  }

  if (error && !run) {
    return (
      <div className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-6">
        <p className="text-sm font-medium text-red-800">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-medium text-red-800 hover:bg-red-50"
        >
          العودة للبحث
        </button>
      </div>
    );
  }

  if (!run) return null;

  const problematicStores = run.store_statuses.filter(
    (s) => s.status === "failed" || s.status === "zero_results",
  );
  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            بحث جديد
          </button>
          <h1 className="text-lg font-bold text-slate-900">{run.query}</h1>
          <p className="text-xs text-slate-500">
            معرّف التشغيل: <span dir="ltr">{run.run_id}</span>
          </p>
        </div>

        {run.report_available ? (
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            {downloading ? "جارٍ التحميل..." : "تحميل تقرير HTML"}
          </button>
        ) : null}
      </div>

      {/* Long-run reassurance banner */}
      {isActive ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900">
          <div className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-700" />
            <span>
              التشغيل شغّال بحد سرعة Groq المجاني (طلبان/دقيقة) وقد يستغرق
              بضع دقائق. يمكنك ترك الصفحة والرجوع لها لاحقًا من السجل.
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 font-mono text-xs text-teal-900">
            <Clock className="h-3.5 w-3.5" />
            {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
          </span>
        </div>
      ) : null}

      {/* Error banner */}
      {run.status === "failed" && run.error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">تعذّر إكمال عملية البحث</p>
          <p className="mt-1 text-xs">{run.error.message}</p>
        </div>
      ) : null}

      {/* 4-stage pipeline stepper */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">
          مراحل الوكلاء (4 خطوات)
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {run.stages.map((stage) => (
            <div
              key={stage.key}
              className={`rounded-lg border p-3.5 ${
                stage.status === "running"
                  ? "border-teal-500 bg-teal-50/50"
                  : stage.status === "completed"
                    ? "border-emerald-200 bg-emerald-50/40"
                    : stage.status === "failed"
                      ? "border-red-200 bg-red-50/50"
                      : "border-slate-200 bg-slate-50/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">
                  {STAGE_LABELS[stage.key]}
                </span>
                {stage.status === "completed" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : stage.status === "running" ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-700" />
                ) : stage.status === "failed" ? (
                  <XCircle className="h-4 w-4 shrink-0 text-red-600" />
                ) : (
                  <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                )}
              </div>
              {stage.message ? (
                <p className="mt-1.5 text-xs text-slate-600">{stage.message}</p>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* Store statuses */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">
          حالة المتاجر
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {run.store_statuses.map((st) => (
            <div
              key={st.store}
              className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {getStoreLabel(st.store)}
                </p>
                <p className="text-xs text-slate-500">
                  {st.status === "ok"
                    ? `${st.found_count} نتائج`
                    : st.status === "searching"
                      ? "جارٍ البحث..."
                      : st.status === "zero_results"
                        ? "صفر نتائج"
                        : st.status === "failed"
                          ? "تعذّر الجلب"
                          : "في الانتظار"}
                </p>
              </div>
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  st.status === "ok"
                    ? "bg-emerald-500"
                    : st.status === "searching"
                      ? "bg-teal-500"
                      : st.status === "zero_results" || st.status === "failed"
                        ? "bg-amber-500"
                        : "bg-slate-300"
                }`}
              />
            </div>
          ))}
        </div>

        {problematicStores.length > 0 ? (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              تنبيه: لم تتوفر منتجات من{" "}
              <strong>
                {problematicStores
                  .map((s) => getStoreLabel(s.store))
                  .join("، ")}
              </strong>{" "}
              في هذا التشغيل.
            </span>
          </div>
        ) : null}
      </section>

      {/* Results section */}
      {run.status === "completed" || verifiedProducts.length > 0 ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="فلترة بالمتجر"
                value={storeFilter}
                onChange={(e) =>
                  setStoreFilter(e.target.value as StoreId | "all")
                }
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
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
                className="w-32 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-800"
              />

              <select
                aria-label="الترتيب"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
              >
                <option value="price_asc">الأقل سعرًا</option>
                <option value="price_desc">الأعلى سعرًا</option>
                <option value="rating_desc">الأعلى تقييمًا</option>
              </select>
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={`rounded-md px-3 py-1 font-medium ${
                  viewMode === "cards"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                المنتجات ({filteredProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`rounded-md px-3 py-1 font-medium ${
                  viewMode === "table"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                جدول المقارنة
              </button>
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              لا توجد منتجات مطابقة للفلاتر الحالية.
            </div>
          ) : viewMode === "cards" ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProducts.map((product) => (
                <article
                  key={`${product.page_url}-${product.product_title}`}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-800">
                        {getStoreLabel(product.store_name)}
                      </span>
                      {product.rating ? (
                        <span className="text-slate-600">
                          ★ {product.rating}
                        </span>
                      ) : null}
                    </div>

                    <h3
                      dir="auto"
                      className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900"
                    >
                      {product.product_title}
                    </h3>

                    <p className="text-lg font-bold text-teal-800">
                      {product.price > 0
                        ? `${product.price.toLocaleString("en-EG")} ${product.currency || "EGP"}`
                        : "السعر في صفحة المتجر"}
                    </p>

                    {product.availability ? (
                      <p className="text-xs text-slate-600">
                        التوافر: {product.availability}
                      </p>
                    ) : null}

                    {(product.specs ?? []).length > 0 ? (
                      <dl className="space-y-1 border-t border-slate-100 pt-2.5 text-xs">
                        {(product.specs ?? []).slice(0, 4).map((spec, idx) => (
                          <div
                            key={`${spec.specification_name}-${idx}`}
                            className="flex justify-between gap-2"
                          >
                            <dt className="text-slate-500">
                              {spec.specification_name}
                            </dt>
                            <dd
                              dir="auto"
                              className="truncate font-medium text-slate-800"
                            >
                              {spec.specification_value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </div>

                  <a
                    href={product.page_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-700 px-3 py-2 text-xs font-semibold text-teal-800 transition hover:bg-teal-700 hover:text-white"
                  >
                    زيارة صفحة المنتج
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </article>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <tr>
                    <th className="p-3 font-semibold">المواصفة</th>
                    {filteredProducts.map((p) => (
                      <th
                        key={p.page_url}
                        className="min-w-44 p-3 font-semibold"
                      >
                        <div className="space-y-1">
                          <span className="text-slate-500">
                            {getStoreLabel(p.store_name)}
                          </span>
                          <p dir="auto" className="line-clamp-2 text-slate-900">
                            {p.product_title}
                          </p>
                          <a
                            href={p.page_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-teal-700 hover:underline"
                          >
                            رابط المصدر
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="p-3 font-medium text-slate-700">السعر</td>
                    {filteredProducts.map((p) => (
                      <td
                        key={`${p.page_url}-price`}
                        className="p-3 font-semibold text-teal-800"
                      >
                        {p.price > 0
                          ? `${p.price.toLocaleString("en-EG")} ${p.currency || "EGP"}`
                          : "غير متوفر"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-3 font-medium text-slate-700">التقييم</td>
                    {filteredProducts.map((p) => (
                      <td key={`${p.page_url}-rating`} className="p-3">
                        {p.rating || "—"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-3 font-medium text-slate-700">التوافر</td>
                    {filteredProducts.map((p) => (
                      <td key={`${p.page_url}-avail`} className="p-3">
                        {p.availability || "—"}
                      </td>
                    ))}
                  </tr>
                  {specNames.map((specName) => (
                    <tr key={specName}>
                      <td className="p-3 font-medium text-slate-700">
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
                            className="p-3 text-slate-700"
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


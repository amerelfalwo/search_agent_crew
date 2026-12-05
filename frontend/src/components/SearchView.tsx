import { useState, type FormEvent } from "react";
import { ArrowLeft, Clock, Loader2, Search } from "lucide-react";
import { createRun } from "../api";
import type { RunSummary } from "../types";

const QUICK_EXAMPLES = [
  "لابتوب تحت 50000 جنيه",
  "سماعة بلوتوث عازلة للضوضاء تحت 5000 جنيه",
  "شاشة قيمنج 27 بوصة 144Hz",
  "موبايل سامسونج في حدود 15000 جنيه",
];

interface SearchViewProps {
  activeRuns: RunSummary[];
  onRunCreated: (runId: string) => void;
  onOpenRun: (runId: string) => void;
}

export function SearchView({
  activeRuns,
  onRunCreated,
  onOpenRun,
}: SearchViewProps) {
  const [query, setQuery] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError("اكتب استعلام بحث واضح (حرفين على الأقل).");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const created = await createRun(trimmed);
      onRunCreated(created.run_id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "حدث خطأ غير متوقع أثناء بدء البحث.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-slate-900">
            ابحث وقارن المنتجات في المتاجر المصرية
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            يبحث النظام عبر 4 وكلاء ذكاء اصطناعي في{" "}
            <strong className="font-semibold text-slate-800">Amazon.eg</strong>{" "}
            و<strong className="font-semibold text-slate-800">Noon</strong> و
            <strong className="font-semibold text-slate-800">Jumia</strong> مع
            عرض الرابط الأصلي الموثّق لكل منتج.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="مثال: لابتوب تحت 50000 جنيه للبرمجة"
                disabled={submitting}
                className="w-full rounded-lg border border-slate-300 bg-white py-3 pr-10 pl-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:opacity-60"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  جارٍ البدء...
                </>
              ) : (
                "ابدأ البحث"
              )}
            </button>
          </div>

          {error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </p>
          ) : null}
        </form>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="mb-2.5 text-xs font-medium text-slate-500">
            أمثلة سريعة:
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setQuery(example);
                  setError(null);
                }}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 transition hover:border-teal-600 hover:bg-teal-50 hover:text-teal-800"
              >
                {example}
              </button>
            ))}
          </div>
        </div>
      </section>

      {activeRuns.length > 0 ? (
        <section className="rounded-xl border border-teal-200 bg-teal-50/60 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-teal-900">
            <Clock className="h-4 w-4" />
            عمليات بحث قيد التنفيذ حاليًا
          </div>
          <div className="space-y-2">
            {activeRuns.map((run) => (
              <div
                key={run.run_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200/80 bg-white px-3.5 py-2.5"
              >
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {run.query}
                  </p>
                  <p className="text-xs text-slate-500">
                    {run.status === "queued" ? "في قائمة الانتظار" : "جارٍ التنفيذ"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenRun(run.run_id)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                >
                  متابعة التقدم
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}


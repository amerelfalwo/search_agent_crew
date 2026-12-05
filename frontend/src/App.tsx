import { useCallback, useEffect, useState } from "react";
import { History, Search } from "lucide-react";
import { listRuns } from "./api";
import { HistoryView } from "./components/HistoryView";
import { RunDetailView } from "./components/RunDetailView";
import { SearchView } from "./components/SearchView";
import type { RunSummary } from "./types";

type Route =
  | { page: "search" }
  | { page: "history" }
  | { page: "run"; runId: string };

function parseHash(): Route {
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "/history") return { page: "history" };
  const match = hash.match(/^\/runs\/(.+)$/);
  if (match?.[1]) {
    return { page: "run", runId: decodeURIComponent(match[1]) };
  }
  return { page: "search" };
}

function navigateTo(hash: string) {
  window.location.hash = hash;
}

export function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const refreshRuns = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await listRuns();
      setRuns(data.runs);
    } catch (err) {
      setHistoryError(
        err instanceof Error
          ? err.message
          : "تعذّر الاتصال بالباك إند (FastAPI).",
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    void refreshRuns();
  }, [refreshRuns]);

  const activeRuns = runs.filter(
    (r) => r.status === "queued" || r.status === "running",
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => navigateTo("/")}
            className="text-right"
          >
            <span className="block text-sm font-bold text-slate-900">
              باحث المنتجات الذكي
            </span>
            <span className="block text-[11px] text-slate-500">
              Amazon.eg · Noon · Jumia
            </span>
          </button>

          <nav className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo("/")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                route.page === "search"
                  ? "bg-teal-700 text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              بحث جديد
            </button>

            <button
              type="button"
              onClick={() => {
                navigateTo("/history");
                void refreshRuns();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                route.page === "history"
                  ? "bg-teal-700 text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              السجل
              {runs.length > 0 ? (
                <span className="rounded-full bg-slate-200/80 px-1.5 text-[11px] text-slate-800">
                  {runs.length}
                </span>
              ) : null}
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {route.page === "search" ? (
          <SearchView
            activeRuns={activeRuns}
            onRunCreated={(id) => {
              void refreshRuns();
              navigateTo(`/runs/${encodeURIComponent(id)}`);
            }}
            onOpenRun={(id) => navigateTo(`/runs/${encodeURIComponent(id)}`)}
          />
        ) : route.page === "history" ? (
          <HistoryView
            runs={runs}
            loading={historyLoading}
            error={historyError}
            onRefresh={() => void refreshRuns()}
            onOpenRun={(id) => navigateTo(`/runs/${encodeURIComponent(id)}`)}
            onNewSearch={() => navigateTo("/")}
          />
        ) : (
          <RunDetailView
            runId={route.runId}
            onBack={() => navigateTo("/")}
            onRunFinished={() => void refreshRuns()}
          />
        )}
      </main>
    </div>
  );
}


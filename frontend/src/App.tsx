import { useCallback, useEffect, useState } from "react";
import { clearRuns, deleteRun, listRuns } from "./api";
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

  const handleClearHistory = useCallback(async () => {
    setHistoryError(null);
    try {
      await clearRuns();
      await refreshRuns();
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : "تعذّر تفريغ السجل.",
      );
    }
  }, [refreshRuns]);

  const handleDeleteRun = useCallback(
    async (runId: string) => {
      setHistoryError(null);
      try {
        await deleteRun(runId);
        await refreshRuns();
      } catch (err) {
        setHistoryError(
          err instanceof Error ? err.message : "تعذّر حذف العملية.",
        );
      }
    },
    [refreshRuns],
  );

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
    <div className="flex min-h-screen flex-col bg-[#f5f5f7] text-[#1d1d1f]">
      <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {route.page === "search" ? (
          <SearchView
            activeRuns={activeRuns}
            historyCount={runs.length}
            onOpenHistory={() => {
              navigateTo("/history");
              void refreshRuns();
            }}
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
            onClearAll={handleClearHistory}
            onDeleteRun={handleDeleteRun}
            onOpenRun={(id) => navigateTo(`/runs/${encodeURIComponent(id)}`)}
            onNewSearch={() => navigateTo("/")}
          />
        ) : (
          <RunDetailView
            runId={route.runId}
            onBack={() => navigateTo("/")}
            onOpenHistory={() => {
              navigateTo("/history");
              void refreshRuns();
            }}
            onRunFinished={() => void refreshRuns()}
          />
        )}
      </main>

      <footer className="mt-10 border-t border-black/[0.08] bg-[#f5f5f7]">
        <div className="mx-auto flex max-w-[1160px] flex-col items-center justify-between gap-2 px-4 py-6 text-[11px] text-[#6e6e73] sm:flex-row sm:px-6">
          <p>
            سوقك الذكي — مقارنة فورية بين Amazon.eg وNoon Egypt وJumia Egypt.
          </p>
          <p>جميع الروابط يتم التحقق منها تلقائيًا عبر URLRegistry قبل العرض.</p>
        </div>
      </footer>
    </div>
  );
}

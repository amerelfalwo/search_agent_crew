import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Clock,
  Cpu,
  FileText,
  Headphones,
  History,
  Laptop,
  Loader2,
  Monitor,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Store,
  Watch,
} from "lucide-react";
import { clarifySearchChat, createRun } from "../api";
import type { ChatMessage, RunSummary } from "../types";

const APPLE_CATEGORIES = [
  {
    name: "لابتوبات وكمبيوتر",
    tagline: "أداء استثنائي للعمل والبرمجة.",
    prompt: "عايز لابتوب بمواصفات ممتازة",
    icon: Laptop,
  },
  {
    name: "موبايلات ذكية",
    tagline: "أقوى الهواتف بأفضل سعر.",
    prompt: "عايز موبايل كويس وأداء عالي",
    icon: Smartphone,
  },
  {
    name: "شاشات قيمنج",
    tagline: "دقة فائقة وسلاسة 144Hz.",
    prompt: "بدور على شاشة قيمنج 27 بوصة",
    icon: Monitor,
  },
  {
    name: "سماعات وصوتيات",
    tagline: "عزل ضوضاء وصوت نقي.",
    prompt: "محتاج سماعة بلوتوث عازلة للضوضاء",
    icon: Headphones,
  },
  {
    name: "ساعات ذكية",
    tagline: "رفيقك اليومي للرياضة والصحة.",
    prompt: "عايز ساعة ذكية سمارت واتش",
    icon: Watch,
  },
  {
    name: "إكسسوارات تقنية",
    tagline: "كيبورد، ماوس، وهاردات سريعة.",
    prompt: "بدور على إكسسوارات كمبيوتر وكيبورد ميكانيكال",
    icon: Cpu,
  },
];

const APPLE_VALUES = [
  {
    title: "مقارنة شاملة من 3 متاجر.",
    desc: "Amazon.eg وNoon وJumia في مكان واحد بدون تشتّت.",
    icon: Store,
  },
  {
    title: "روابط أصلية موثّقة.",
    desc: "فحص تلقائي عبر URLRegistry يمنع أي منتج أو رابط وهمي.",
    icon: ShieldCheck,
  },
  {
    title: "جدول مواصفات دقيق.",
    desc: "قارن السعر والتقييم والمواصفات التقنية بنظرة واحدة.",
    icon: SlidersHorizontal,
  },
  {
    title: "تقرير جاهز للتحميل.",
    desc: "احفظ نتيجة المقارنة الكاملة كملف HTML أنيق بضغطة زر.",
    icon: FileText,
  },
];

const WELCOME_MESSAGE: ChatMessage = {
  role: "assistant",
  content:
    "أهلًا بك. أخبرني بما تبحث عنه اليوم، وسأسألك سؤالين سريعين عن الميزانية والمواصفات لأجهّز لك أدق مقارنة.",
};

interface SearchViewProps {
  activeRuns: RunSummary[];
  historyCount: number;
  onOpenHistory: () => void;
  onRunCreated: (runId: string) => void;
  onOpenRun: (runId: string) => void;
}

export function SearchView({
  activeRuns,
  historyCount,
  onOpenHistory,
  onRunCreated,
  onOpenRun,
}: SearchViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [startingSearch, setStartingSearch] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [readyToSearch, setReadyToSearch] = useState(false);
  const [refinedQuery, setRefinedQuery] = useState("");
  const [suggestedChips, setSuggestedChips] = useState<string[]>([
    "لابتوب تحت 40,000 جنيه",
    "شاشة قيمنج 144Hz",
    "سماعة ANC",
    "موبايل في حدود 15,000 جنيه",
  ]);
  const [collectedDetails, setCollectedDetails] = useState<
    Record<string, string>
  >({});

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const chatSectionRef = useRef<HTMLElement | null>(null);
  const hasUserMessages = messages.some((m) => m.role === "user");

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    }
  }, [messages, thinking, readyToSearch]);

  async function sendMessage(rawText: string) {
    const text = rawText.trim();
    if (!text || thinking || startingSearch) return;

    setError(null);
    const nextUserMsg: ChatMessage = { role: "user", content: text };
    const updatedMessages = [...messages, nextUserMsg];
    setMessages(updatedMessages);
    setInput("");
    setThinking(true);

    const apiMessages = updatedMessages.slice(1);

    try {
      const res = await clarifySearchChat(apiMessages);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: res.reply },
      ]);
      setCollectedDetails(res.collected_details || {});
      setSuggestedChips(res.suggested_chips || []);
      if (res.refined_query) {
        setRefinedQuery(res.refined_query);
      }
      setReadyToSearch(Boolean(res.ready_to_search));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "تعذّر التواصل مع المساعد. جرّب مرة أخرى.",
      );
    } finally {
      setThinking(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  async function handleStartSearch(overrideQuery?: string) {
    const fallbackFromUser = messages
      .filter((m) => m.role === "user")
      .map((m) => m.content)
      .join(" — ");
    const finalQuery = (
      overrideQuery ??
      (refinedQuery.trim() || fallbackFromUser)
    ).trim();

    if (finalQuery.length < 2) {
      setError("اكتب ما تبحث عنه أولًا.");
      return;
    }

    setError(null);
    setStartingSearch(true);
    try {
      const created = await createRun(finalQuery);
      onRunCreated(created.run_id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "حدث خطأ غير متوقع أثناء بدء البحث.",
      );
    } finally {
      setStartingSearch(false);
    }
  }

  function handleReset() {
    setMessages([WELCOME_MESSAGE]);
    setInput("");
    setError(null);
    setReadyToSearch(false);
    setRefinedQuery("");
    setSuggestedChips([
      "لابتوب تحت 40,000 جنيه",
      "شاشة قيمنج 144Hz",
      "سماعة ANC",
      "موبايل في حدود 15,000 جنيه",
    ]);
    setCollectedDetails({});
  }

  function handleCategoryClick(prompt: string) {
    chatSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
    void sendMessage(prompt);
  }

  const detailEntries = Object.entries(collectedDetails);
  const readinessPct = readyToSearch
    ? 100
    : Math.min(85, detailEntries.length * 28 + (hasUserMessages ? 15 : 0));

  return (
    <div className="space-y-12">
      {/* Active background runs pill banner */}
      {activeRuns.length > 0 ? (
        <section className="animate-fade-slide-up rounded-[22px] bg-white p-4 shadow-[0_2px_16px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.05]">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-[#1d1d1f]">
            <span className="relative flex h-2 w-2">
              <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#0071e3]" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#0071e3]" />
            </span>
            عمليات بحث نشطة الآن
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {activeRuns.map((run) => (
              <div
                key={run.run_id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-[#f5f5f7] px-4 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#1d1d1f]">
                    {run.query}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#6e6e73]">
                    <Clock className="h-3 w-3" />
                    {run.status === "queued"
                      ? "في قائمة الانتظار"
                      : "جارٍ المقارنة الآن..."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenRun(run.run_id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#0077ed]"
                >
                  متابعة
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ============================================================
          APPLE KEYNOTE HERO WITH BACKGROUND IMAGE + GLASS CHAT INSIDE
         ============================================================ */}
      <section
        ref={chatSectionRef}
        className="relative overflow-hidden rounded-[28px] bg-black shadow-[0_24px_70px_rgba(0,0,0,0.18)]"
      >
        {/* Apple Keynote Studio Background */}
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/apple-hero.jpg')" }}
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/55 to-black/80"
          aria-hidden="true"
        />

        <div className="relative z-10 grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-12 lg:p-12">
          {/* Apple Keynote Typography Column */}
          <div className="space-y-6 text-white lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-[#f5f5f7] backdrop-blur-md ring-1 ring-white/15">
                <Sparkles className="h-3 w-3 text-[#2997ff]" />
                سوقك الذكي · AI
              </div>

              <button
                type="button"
                onClick={onOpenHistory}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-md ring-1 ring-white/15 transition hover:bg-white/22"
              >
                <History className="h-3.5 w-3.5" />
                سجل البحث
                {historyCount > 0 ? (
                  <span className="rounded-full bg-[#2997ff] px-1.5 py-0.2 text-[10px] font-bold text-white">
                    {historyCount}
                  </span>
                ) : null}
              </button>
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl font-bold leading-[1.15] tracking-tight text-white sm:text-4xl lg:text-[42px]">
                الطريقة الأذكى
                <span className="block text-[#a1a1a6]">للتسوق في مصر.</span>
              </h1>
              <p className="text-sm leading-relaxed text-[#d2d2d7] sm:text-base">
                حدّد احتياجك وميزانيتك في ثوانٍ عبر المحادثة، وسنقارن لك أفضل
                المنتجات الموثّقة من Amazon.eg وNoon وJumia.
              </p>
            </div>

            {/* Minimalist Live Summary Glass Pill Box */}
            <div className="rounded-[20px] border border-white/12 bg-white/[0.07] p-4 backdrop-blur-xl">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">ملخص طلبك</span>
                <span className="text-[#2997ff] font-semibold tabular-nums">
                  {readinessPct}%
                </span>
              </div>

              <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-[#2997ff] transition-all duration-500"
                  style={{ width: `${Math.max(8, readinessPct)}%` }}
                />
              </div>

              {detailEntries.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {detailEntries.map(([key, val]) => (
                    <span
                      key={key}
                      className="animate-fade-slide-up rounded-full bg-white/12 px-3 py-1 text-xs text-white"
                    >
                      <span className="text-[#a1a1a6]">{key}:</span>{" "}
                      <span className="font-semibold">{val}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-[#a1a1a6]">
                  تظهر مواصفاتك وميزانيتك هنا تلقائيًا أثناء المحادثة.
                </p>
              )}
            </div>
          </div>

          {/* Embedded Apple iMessage-Style Frosted Glass Chat */}
          <div className="lg:col-span-7">
            <div className="flex flex-col overflow-hidden rounded-[24px] border border-white/25 bg-white/92 shadow-[0_24px_80px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
              {/* macOS / iOS Sheet Header */}
              <div className="flex items-center justify-between border-b border-black/[0.07] bg-white/75 px-5 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-[#1d1d1f]">
                    مساعد سوقك الذكي
                  </p>
                  <p className="text-[11px] text-[#6e6e73]">
                    إجابات فورية · مقارنة دقيقة
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {hasUserMessages && !readyToSearch ? (
                    <button
                      type="button"
                      onClick={() => void handleStartSearch()}
                      disabled={thinking || startingSearch}
                      className="inline-flex items-center gap-1 rounded-full bg-[#0071e3] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#0077ed] disabled:opacity-50"
                    >
                      <Search className="h-3.5 w-3.5" />
                      ابحث الآن
                    </button>
                  ) : null}

                  {hasUserMessages ? (
                    <button
                      type="button"
                      onClick={handleReset}
                      disabled={thinking || startingSearch}
                      className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-3 py-1.5 text-xs font-medium text-[#1d1d1f] transition hover:bg-black/[0.09] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      جديد
                    </button>
                  ) : null}
                </div>
              </div>

              {/* iMessage-Style Conversation Stream */}
              <div
                ref={messagesContainerRef}
                className="max-h-[360px] min-h-[260px] space-y-3 overflow-y-auto px-5 py-4"
              >
                {messages.map((msg, idx) => {
                  const isUser = msg.role === "user";
                  return (
                    <div
                      key={idx}
                      className={`animate-fade-slide-up flex ${
                        isUser ? "justify-start" : "justify-end"
                      }`}
                    >
                      <div
                        className={`max-w-[82%] rounded-[20px] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                          isUser
                            ? "rounded-br-md bg-[#0071e3] text-white"
                            : "rounded-bl-md bg-[#e9e9eb] text-[#1d1d1f]"
                        }`}
                      >
                        {msg.content}
                      </div>
                    </div>
                  );
                })}

                {thinking ? (
                  <div className="animate-fade-slide-up flex justify-end">
                    <div className="inline-flex items-center gap-1.5 rounded-[20px] rounded-bl-md bg-[#e9e9eb] px-4 py-3">
                      <span className="h-2 w-2 rounded-full bg-[#86868b] animate-typing-dot" />
                      <span
                        className="h-2 w-2 rounded-full bg-[#86868b] animate-typing-dot"
                        style={{ animationDelay: "0.18s" }}
                      />
                      <span
                        className="h-2 w-2 rounded-full bg-[#86868b] animate-typing-dot"
                        style={{ animationDelay: "0.36s" }}
                      />
                    </div>
                  </div>
                ) : null}

                {/* Ready-to-Search Apple Card */}
                {readyToSearch ? (
                  <div className="animate-fade-slide-up space-y-3 rounded-[20px] bg-[#f5f5f7] p-4 ring-1 ring-black/[0.08]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f]">
                        <CheckCircle2 className="h-4 w-4 text-[#34c759]" />
                        استعلام البحث جاهز
                      </span>
                      <span className="text-[11px] text-[#6e6e73]">
                        يمكنك التعديل قبل البدء
                      </span>
                    </div>

                    <textarea
                      rows={2}
                      value={refinedQuery}
                      onChange={(e) => setRefinedQuery(e.target.value)}
                      disabled={startingSearch}
                      className="w-full rounded-2xl border border-black/10 bg-white p-3 text-xs font-medium text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20"
                    />

                    <button
                      type="button"
                      onClick={() => void handleStartSearch(refinedQuery)}
                      disabled={startingSearch}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#0071e3] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#0077ed] disabled:opacity-60"
                    >
                      {startingSearch ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          جارٍ بدء البحث...
                        </>
                      ) : (
                        <>
                          <Search className="h-4 w-4" />
                          ابدأ البحث والمقارنة
                        </>
                      )}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Apple Pill Suggestion Chips */}
              {suggestedChips.length > 0 && !thinking && !startingSearch ? (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-black/[0.06] bg-white/60 px-4 py-2.5">
                  {suggestedChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => void sendMessage(chip)}
                      className="rounded-full bg-[#f5f5f7] px-3 py-1.5 text-xs font-medium text-[#1d1d1f] ring-1 ring-black/[0.06] transition hover:bg-[#0071e3] hover:text-white hover:ring-[#0071e3]"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              ) : null}

              {error ? (
                <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-600">
                  {error}
                </div>
              ) : null}

              {/* iOS-Style Pill Input Bar */}
              <form
                onSubmit={handleFormSubmit}
                className="flex items-center gap-2 border-t border-black/[0.07] bg-white px-4 py-3"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    hasUserMessages
                      ? "اكتب رسالتك..."
                      : "اكتب المنتج الذي تبحث عنه..."
                  }
                  disabled={thinking || startingSearch}
                  className="flex-1 rounded-full border border-black/15 bg-[#f5f5f7] px-4 py-2.5 text-sm text-[#1d1d1f] placeholder:text-[#86868b] transition focus:border-[#0071e3] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071e3]/20 disabled:opacity-60"
                />
                <button
                  type="submit"
                  aria-label="إرسال"
                  disabled={thinking || startingSearch || !input.trim()}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0071e3] text-white transition hover:bg-[#0077ed] disabled:cursor-not-allowed disabled:bg-black/15"
                >
                  <ArrowUp className="h-5 w-5 stroke-[2.25]" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================
          APPLE STORE TWO-TONE HEADLINE + CATEGORIES BENTO GRID
         ============================================================ */}
      <section className="space-y-5">
        <h2 className="text-2xl font-bold tracking-tight text-[#1d1d1f] sm:text-[28px]">
          استكشف الأقسام.{" "}
          <span className="text-[#6e6e73]">اختر ما يناسبك لتبدأ فورًا.</span>
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {APPLE_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.name}
                type="button"
                onClick={() => handleCategoryClick(cat.prompt)}
                className="group flex flex-col justify-between rounded-[24px] bg-white p-6 text-right shadow-[0_2px_16px_rgba(0,0,0,0.04)] transition duration-300 hover:scale-[1.015] hover:shadow-[0_12px_32px_rgba(0,0,0,0.08)]"
              >
                <div className="flex items-start justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f7] text-[#1d1d1f] transition group-hover:bg-[#1d1d1f] group-hover:text-white">
                    <Icon className="h-6 w-6 stroke-[1.75]" />
                  </div>
                  <span className="inline-flex items-center gap-0.5 text-xs font-medium text-[#0071e3]">
                    تسوّق
                    <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
                  </span>
                </div>

                <div className="mt-6 space-y-1">
                  <h3 className="text-lg font-bold tracking-tight text-[#1d1d1f]">
                    {cat.name}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#6e6e73]">
                    {cat.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ============================================================
          APPLE STORE VALUE PROPOSITION CARDS
         ============================================================ */}
      <section className="space-y-5">
        <h2 className="text-2xl font-bold tracking-tight text-[#1d1d1f] sm:text-[28px]">
          لماذا سوقك الذكي.{" "}
          <span className="text-[#6e6e73]">شفافية وسرعة في كل خطوة.</span>
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {APPLE_VALUES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-[24px] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.04)]"
              >
                <Icon className="h-7 w-7 stroke-[1.75] text-[#0071e3]" />
                <h3 className="mt-4 text-sm font-bold text-[#1d1d1f]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#6e6e73]">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

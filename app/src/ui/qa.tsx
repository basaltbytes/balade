/** Selection affordance, section indicator, and clarification thread panel. */

import { useEffect, useId, useState, type FormEvent } from "react";
import type { QaAnchor, QaThread } from "../contract";
import { useRenderEffect } from "../ui/render-runtime";
import { ensureLangs, withHighlightFallback } from "../highlight/shiki";
import { BlockView } from "../widgets";
import { mergeClasses } from "./class-names";
import { Octicon } from "./octicon";
import { useQa } from "./qa-context";
import { useStrings } from "./strings";
import { useNavigation } from "./navigation-context";

interface SelectionTarget {
  readonly anchor: QaAnchor;
  readonly left: number;
  readonly top: number;
}

export function SelectionAsk() {
  const { root } = useNavigation();
  const qa = useQa();
  const strings = useStrings();
  const [target, setTarget] = useState<SelectionTarget | null>(null);

  useEffect(() => {
    const element = root.current;
    if (!qa.available || element === null) return;
    const capture = (): void => {
      const selection = root.current?.ownerDocument.getSelection();
      if (selection === undefined || selection === null || selection.isCollapsed) {
        setTarget(null);
        return;
      }
      const anchorNode = selection.anchorNode;
      const focusNode = selection.focusNode;
      if (anchorNode === null || focusNode === null) {
        setTarget(null);
        return;
      }
      const anchorElement = anchorNode instanceof Element ? anchorNode : anchorNode.parentElement;
      const focusElement = focusNode instanceof Element ? focusNode : focusNode.parentElement;
      const section = anchorElement?.closest<HTMLElement>("[data-balade-section]");
      if (
        section === undefined ||
        section === null ||
        focusElement === null ||
        !element.contains(section) ||
        !section.contains(focusElement) ||
        section.closest("[data-qa-panel]") !== null
      ) {
        setTarget(null);
        return;
      }
      const excerpt = selection.toString().replace(/\s+/gu, " ").trim().slice(0, 2_000);
      if (excerpt === "") {
        setTarget(null);
        return;
      }
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      const sectionId = section.dataset.baladeSection;
      if (sectionId === undefined) return;
      setTarget({
        anchor: { sectionId, excerpt },
        left: Math.min(rect.right - bounds.left, bounds.width),
        top: rect.bottom - bounds.top + 8,
      });
    };
    element.addEventListener("mouseup", capture);
    return () => element.removeEventListener("mouseup", capture);
  }, [qa.available, root]);

  if (target === null) return null;
  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        qa.openComposer(target.anchor);
        setTarget(null);
        const selection = root.current?.ownerDocument.getSelection();
        if (selection?.anchorNode && root.current?.contains(selection.anchorNode))
          selection.removeAllRanges();
      }}
      style={{ left: target.left, top: target.top }}
      className="absolute z-40 -translate-x-full rounded-md border border-primary bg-background px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-lg hover:bg-muted cursor-pointer"
    >
      <span className="inline-flex items-center gap-1.5">
        <Octicon name="question" size={14} />
        {strings.qa.askAgent}
      </span>
    </button>
  );
}

export function QaIndicator({ sectionId }: { sectionId: string }) {
  const qa = useQa();
  const strings = useStrings();
  const threads = qa.threadsFor(sectionId);
  if (!qa.available || threads.length === 0) return null;
  const exchanges = threads.reduce(
    (count, thread) => count + thread.turns.length + (thread.status === "answered" ? 0 : 1),
    0,
  );
  const latest = threads.at(-1);
  const preview = latestQuestion(latest);
  return (
    <span className="group relative">
      <button
        type="button"
        onClick={() => qa.openSection(sectionId)}
        aria-label={strings.qa.exchanges(exchanges)}
        className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] text-secondary-foreground hover:border-primary hover:text-foreground cursor-pointer"
      >
        <Octicon name="question" size={12} />
        {exchanges}
      </button>
      <span className="pointer-events-none absolute right-0 top-full z-30 mt-2 hidden w-64 rounded-md border border-border bg-background p-2.5 text-left text-[11.5px] font-normal text-muted-foreground shadow-lg group-hover:block">
        {preview}
      </span>
    </span>
  );
}

function latestQuestion(thread: QaThread | undefined): string {
  if (thread === undefined) return "";
  if (thread.status === "pending") return thread.pending.question;
  if (thread.status === "failed") return thread.failed.question;
  return thread.turns.at(-1)?.question ?? "";
}

export function QaPanel({
  layout = "drawer",
  className,
}: {
  layout?: "inline" | "drawer";
  className?: string | undefined;
}) {
  const qa = useQa();
  const strings = useStrings();
  const panel = qa.panel;
  useAnswerLanguages(qa.state.threads);
  if (!qa.available || (panel._tag === "Closed" && layout === "drawer")) return null;

  const sectionId =
    panel._tag === "Closed"
      ? null
      : panel._tag === "Composer"
        ? panel.anchor.sectionId
        : panel.sectionId;
  const activeThreadId = panel._tag === "Thread" ? panel.threadId : null;
  const anchoredThreads = sectionId === null ? qa.state.threads : qa.threadsFor(sectionId);
  const threads =
    activeThreadId === null
      ? anchoredThreads
      : [...anchoredThreads].sort(
          (left, right) => Number(right.id === activeThreadId) - Number(left.id === activeThreadId),
        );

  return (
    <div
      className={mergeClasses(
        layout === "drawer" ? "absolute inset-0 z-50" : "relative",
        className,
      )}
      data-qa-panel
    >
      {layout === "drawer" && (
        <button
          type="button"
          aria-label={strings.qa.close}
          onClick={qa.close}
          className="absolute inset-0 bg-black/35 cursor-default"
        />
      )}
      <aside
        className={
          layout === "drawer"
            ? "absolute right-0 top-0 h-full w-full max-w-[620px] overflow-y-auto border-l border-border bg-background shadow-2xl"
            : "border border-border rounded-lg bg-background"
        }
      >
        <header className="sticky top-0 z-10 flex items-center border-b border-border bg-background px-5 py-4">
          <div>
            <h2 className="text-[17px] font-semibold">{strings.qa.title}</h2>
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{sectionId}</p>
          </div>
          <button
            type="button"
            onClick={qa.close}
            aria-label={strings.qa.close}
            className="ml-auto rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <Octicon name="x" size={18} />
          </button>
        </header>

        <div className="space-y-5 p-5">
          {qa.failure._tag !== "None" && (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-[12.5px] text-destructive">
              {qa.failure._tag === "SetupFailed"
                ? strings.qa.setupFailed
                : qa.failure._tag === "GenerationChanged"
                  ? strings.qa.generationChanged
                  : strings.qa.unavailable}
            </p>
          )}
          {panel._tag === "Composer" && <QuestionForm anchor={panel.anchor} />}
          {threads.map((thread) => (
            <Thread key={thread.id} thread={thread} active={thread.id === activeThreadId} />
          ))}
        </div>
      </aside>
    </div>
  );
}

function QuestionForm({ anchor }: { anchor: QaAnchor }) {
  const inputId = useId();
  const qa = useQa();
  const strings = useStrings();
  const [question, setQuestion] = useState("");
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const value = question.trim();
    if (value === "") return;
    qa.ask({ kind: "new", anchor, question: value });
  };
  return (
    <form onSubmit={submit} className="rounded-lg border border-primary/50 bg-muted/30 p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {strings.qa.selectedPassage}
      </p>
      <blockquote className="mt-2 border-l-2 border-primary pl-3 text-[13px] text-secondary-foreground">
        {anchor.excerpt}
      </blockquote>
      <label className="mt-4 block text-[12px] font-medium" htmlFor={inputId}>
        {strings.qa.questionLabel}
      </label>
      <textarea
        id={inputId}
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        placeholder={strings.qa.questionPlaceholder}
        rows={3}
        autoFocus
        className="mt-1.5 w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-[13px] outline-none focus:border-primary"
      />
      <AgentSetupNotice />
      <div className="mt-3 flex justify-end">
        <SubmitButton disabled={question.trim() === ""} />
      </div>
    </form>
  );
}

function Thread({ thread, active }: { thread: QaThread; active: boolean }) {
  const strings = useStrings();
  return (
    <article
      data-qa-thread={thread.id}
      className={`rounded-lg border p-4 ${active ? "border-primary/60" : "border-border"}`}
    >
      <blockquote className="mb-4 border-l-2 border-border pl-3 text-[12px] text-muted-foreground">
        {thread.anchor.excerpt}
      </blockquote>
      <div className="space-y-5">
        {thread.turns.map((turn) => (
          <div key={turn.id}>
            <p className="rounded-md bg-muted px-3 py-2 text-[13px] font-medium">{turn.question}</p>
            <div className="mt-3 text-[13px]">
              {turn.answer.map((block, index) => (
                <BlockView key={index} block={block} />
              ))}
            </div>
          </div>
        ))}
        {thread.status === "pending" && (
          <div>
            <p className="rounded-md bg-muted px-3 py-2 text-[13px] font-medium">
              {thread.pending.question}
            </p>
            <p className="mt-2 text-[12px] text-muted-foreground">{strings.qa.pending}</p>
          </div>
        )}
        {thread.status === "failed" && (
          <div>
            <p className="rounded-md bg-muted px-3 py-2 text-[13px] font-medium">
              {thread.failed.question}
            </p>
            <p className="mt-2 text-[12px] text-destructive">{strings.qa.failed}</p>
          </div>
        )}
      </div>
      {thread.status !== "pending" && <FollowUp thread={thread} />}
    </article>
  );
}

function FollowUp({ thread }: { thread: Exclude<QaThread, { status: "pending" }> }) {
  const inputId = useId();
  const qa = useQa();
  const strings = useStrings();
  const [question, setQuestion] = useState("");
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const value = question.trim();
    if (value === "") return;
    qa.ask({ kind: "follow-up", threadId: thread.id, question: value });
  };
  return (
    <form onSubmit={submit} className="mt-5 border-t border-border pt-4">
      <label className="text-[12px] font-medium" htmlFor={inputId}>
        {strings.qa.followUp}
      </label>
      <textarea
        id={inputId}
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        placeholder={strings.qa.followUpPlaceholder}
        rows={2}
        className="mt-1.5 w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-[13px] outline-none focus:border-primary"
      />
      <AgentSetupNotice />
      <div className="mt-2 flex justify-end">
        <SubmitButton disabled={question.trim() === ""} />
      </div>
    </form>
  );
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const qa = useQa();
  const strings = useStrings();
  const busy = qa.request._tag === "SettingUp" || qa.request._tag === "Asking";
  const label =
    qa.request._tag === "SettingUp"
      ? strings.qa.setupWaiting
      : qa.request._tag === "Asking"
        ? strings.qa.submitting
        : qa.agent._tag === "SetupRequired"
          ? strings.qa.setupAndAsk
          : strings.qa.submit;
  return (
    <button
      type="submit"
      disabled={disabled || busy || qa.agent._tag === "Checking"}
      className="rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer disabled:cursor-default"
    >
      {label}
    </button>
  );
}

function AgentSetupNotice() {
  const qa = useQa();
  const strings = useStrings();
  if (qa.agent._tag !== "SetupRequired") return null;
  return (
    <p className="mt-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-[12px] text-secondary-foreground">
      {strings.qa.setupRequired}
    </p>
  );
}

function useAnswerLanguages(threads: readonly QaThread[]): void {
  const runAppEffect = useRenderEffect();
  useEffect(() => {
    const languages = new Set<string>();
    for (const thread of threads) {
      for (const turn of thread.turns) {
        for (const block of turn.answer) if (block.b === "code") languages.add(block.lang);
      }
    }
    if (languages.size === 0) return;
    return runAppEffect(
      ensureLangs([...languages]).pipe(withHighlightFallback(undefined)),
      () => undefined,
    );
  }, [threads, runAppEffect]);
}

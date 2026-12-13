// ask: questions an agent or the Director puts to the person, each starting on its guess, so sending as-is confirms
// them; another option or your own words correct it.
//
// Laid out by what's being asked (Shane 11-10: "the formatting and layout issues and the focus ends up taking away with
// how to respond"):
//   - questions about something to see, hear or read (a cut, stills to compare, a script): the content on the left,
//     scrolling on its own, and the questions in a column on the right that stays put, Send at its foot;
//   - one script or document to approve: the document full view, and the answer a composer under it (notes typed
//     there, or the suggested answer as the one button);
//   - questions whose content is all their options' own examples (takes to hear, stills or clips to compare, a line
//     to read under each): one page, each example inside its option's card, picked there, Send at the page's foot
//     (Shane 11-13: "forms like this look terrible with two forms here ... clean and single page ... preview and
//     watch and listen and read examples attached to an answer and select them appropriately"). The options were
//     drawn twice, as cards on the left and as a list on the right;
//   - questions alone: one column.
// Content with several pieces to look at (a storyboard's frames, stills, a script) opens on a canvas to pan and zoom
// (AskCanvas.tsx); the switch above it goes back to the page, and the choice is kept (Shane 11-10: "build both and see
// what works").
import { type CSSProperties, type ReactNode, useMemo, useRef, useState } from "react";
import Sent from "~icons/solar/plain-linear";
import { useDirector } from "@/director/director";
import { cn } from "@/lib/cn";
import { copy, type Acts } from "@/menus/ObjectMenu";
import type { AskItem, Comment, Question } from "@/model/types";
import { mediaUrl } from "@/model/data";
import { useNav } from "@/nav";
import { useStore } from "@/store";
import { Button, Segmented } from "@/ui/primitives";
import { ResizeEdge, usePanelWidth } from "@/ui/resize";
import { PinLayer } from "../blocks/PinLayer";
import { DockSlot, Toolbar, useCommonTools } from "../blocks/Toolbar";
import { useDetail } from "../context";
import { AskCanvas } from "./AskCanvas";
import { askView } from "./askLayout";
import { PreviewChoice, QuestionPreview } from "./AskPreview";
import { ProsePage, ScriptPage } from "./Script";

/** How an ask is laid out (see the top of this file). */
export function askLayout(questions: Question[]): "doc" | "split" | "one" | "form" {
  if (questions.length === 1 && questions[0].preview?.kind === "read" && !questions[0].previews && !questions[0].images) return "doc";
  // something of a question's own to read or watch beside the answers: side by side
  if (questions.some((q) => q.preview)) return "split";
  return questions.some((q) => q.previews || q.images) ? "one" : "form";
}

/** An option that means "I'll write it": picking it puts the cursor in the words box instead of sending. */
export const writesOwn = (o: string) => /\b(notes?|type (them|it)|my own words|revis(e|ions)|changes)\b/i.test(o);

/** The person's comments pinned in the document, as words to send with the answer. */
export function pinnedWords(comments: Comment[]): string {
  return comments
    .filter((c) => !c.resolved && c.author.kind === "person" && c.text.trim())
    .map((c) => (c.pin?.kind === "place" && c.pin.part ? `On “${c.pin.part}”: ${c.text.trim()}` : c.text.trim()))
    .join("\n");
}

export function Ask({ item }: { item: AskItem }) {
  const { byId, answerTaste, answerPoster } = useStore();
  const live = (byId.get(item.id) ?? item) as AskItem;
  const sent = !!live.answers;
  // the answers column beside the questions, on a wide window only (under it on a narrow one): the person sets its width
  const answersPanel = usePanelWidth("ask-answers", 380, 320, 640);
  const replaced = [...byId.values()].some((i) => i.replaces === item.id);
  const { answer, pick, dealAgain } = useDirector(item.project);
  const { open } = useNav();
  const [dealing, setDealing] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>(() => live.answers ?? Object.fromEntries(item.questions.map((q) => [q.key, q.guess])));
  const [other, setOther] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const common = useCommonTools({ pick: false });
  const said = live.notes.filter((n) => n.author.kind === "agent");
  const note = said[0]?.text;
  // a taste proposal's outcome: what the Director wrote, once answered
  const outcome = live.taste && sent && said.length > 1 ? said[said.length - 1].text : undefined;
  const layout = useMemo(() => askLayout(item.questions), [item.questions]);
  const [view, setView] = useState<"page" | "canvas">(() => {
    try {
      const kept = localStorage.getItem("raea:ask-view");
      if (kept === "page" || kept === "canvas") return kept;
    } catch {}
    return askView(item.questions);
  });
  const pickView = (v: "page" | "canvas") => {
    setView(v);
    try {
      localStorage.setItem("raea:ask-view", v);
    } catch {}
  };
  // a session outside raea suggests its first choice; the Director guesses
  const guessTag = live.by ? "suggested" : "raea's guess";
  // the questions are numbered only when there are several: a lone question's "1" counted nothing (11-16, a real ask)
  const many = item.questions.length > 1;
  const ideaOf = (name: string) => live.direction?.directions.find((x) => x.name === name)?.idea;
  const value = (key: string) => (other[key]?.trim() ? other[key].trim() : picked[key]);
  const choose = (key: string, o: string) => (setPicked((p) => ({ ...p, [key]: o })), setOther((p) => ({ ...p, [key]: "" })));

  const send = (over?: Record<string, string>) => {
    setBusy(true);
    setError(undefined);
    const answers = { ...Object.fromEntries(item.questions.map((q) => [q.key, value(q.key)])), ...over };
    // the person's pins in what they read go with what they answered
    const pins = pinnedWords(live.comments ?? []);
    if (pins && layout !== "form") {
      const k = item.questions[0].key;
      answers[k] = `${answers[k]}\n\n${pins}`;
    }
    // asked from outside raea (`raea show --question`): the answers go to its poster's inbox
    const sending = live.by
      ? answerPoster(live.id, answers)
      : live.taste
        ? answerTaste(live.id, answers.rule)
        : live.direction
          ? pick(live, answers.direction)
          : answer(live, answers);
    sending.catch((e: Error) => (setError(e.message), setBusy(false)));
  };
  const sendLabel = live.direction ? "Pick this direction" : live.by ? `Send to ${live.by.name}` : "Send answers";
  const status = sent ? (
    <span className="flex items-center gap-1.5 text-xs text-ink-2" data-testid="answers-sent">
      <Sent className="size-3.5 text-[var(--st-done)]" /> Sent to {live.by?.name ?? "raea"}
    </span>
  ) : replaced ? (
    <span className="text-xs text-ink-3">A new deal replaces this one</span>
  ) : null;
  const dealButton = live.direction && !sent && !replaced && (
    <Button
      disabled={busy || dealing}
      data-testid="deal-again"
      onClick={() => {
        setDealing(true);
        dealAgain(live)
          .then((next) => open(next.id))
          .catch((e: Error) => setError(e.message))
          .finally(() => setDealing(false));
      }}
    >
      {dealing ? "Dealing…" : "Deal again"}
    </Button>
  );

  if (layout === "doc") return <DocAsk item={live} q={item.questions[0]} note={note} sent={sent} replaced={replaced} busy={busy} error={error} status={status} common={common} other={other[item.questions[0].key] ?? ""} setOther={(t) => setOther((p) => ({ ...p, [item.questions[0].key]: t }))} send={send} guessTag={guessTag} />;

  // the questions, as a form: each its choices as words, and a box for your own
  const form = (
    <ol className="space-y-7">
      {item.questions.map((q, n) => (
        <li key={q.key} data-testid={`question-${q.key}`}>
          <p className="text-sm font-medium text-ink">
            {many && <span className="tabular mr-2 font-mono text-xs text-ink-4">{n + 1}</span>}
            {q.ask}
          </p>
          {layout === "form" && q.preview && <QuestionPreview preview={q.preview} />}
          <div role="radiogroup" aria-label={q.ask} className="mt-3 flex flex-col gap-1.5">
            {[...new Set([q.guess, ...q.options])].map((o) => {
              const on = !other[q.key]?.trim() && picked[q.key] === o;
              return (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={sent}
                  onClick={() => choose(q.key, o)}
                  className={cn(
                    "flex items-baseline gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors duration-150",
                    on ? "border-accent/70 bg-accent-soft text-ink" : "border-line text-ink-2 hover:border-line-strong",
                    sent && !on && "opacity-50",
                  )}
                >
                  <span className="flex-1">{o}</span>
                  {o === q.guess && <span className="shrink-0 text-2xs text-ink-4">{guessTag}</span>}
                </button>
              );
            })}
            {!sent && (
              <input
                value={other[q.key] ?? ""}
                onChange={(e) => setOther((p) => ({ ...p, [q.key]: e.target.value }))}
                placeholder="Or in your own words"
                data-testid={`other-${q.key}`}
                className="h-9 rounded-md border border-dashed border-line bg-transparent px-3 text-sm text-ink placeholder:text-ink-4 focus:border-line-strong focus:outline-none"
              />
            )}
            {sent && live.answers?.[q.key] && !q.options.includes(live.answers[q.key]) && live.answers[q.key] !== q.guess && (
              <p className="rounded-md border border-accent/70 bg-accent-soft px-3 py-2 text-sm whitespace-pre-line text-ink">{live.answers[q.key]}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
  const foot = (
    <div className="space-y-2">
      {outcome && (
        <p className="text-sm text-ink-2" data-testid="taste-outcome">
          {outcome}
        </p>
      )}
      {error && <p className="text-xs text-fail">raea couldn't answer: {error}</p>}
      {status ?? (
        <div className="flex items-center gap-2">
          {dealButton}
          <Button variant="primary" className="ml-auto" disabled={busy || dealing} data-testid="send-answers" onClick={() => send()}>
            {sendLabel}
          </Button>
        </div>
      )}
    </div>
  );

  // a plain form has no toolbar: the form is the tool (Shane 11-14: "dont need toolbar for this if its just a form")
  if (layout === "form")
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex-1 overflow-auto">
          <PinLayer className="mx-auto max-w-[640px] px-6 pt-8 pb-24" testid="ask-card">
            {note && <p className="mb-6 text-sm text-ink-2">{note}</p>}
            {form}
            <div className="mt-8 border-t border-line pt-4">{foot}</div>
          </PinLayer>
        </div>
      </div>
    );

  // one page: each question with its options as cards, an option's example inside its card
  if (layout === "one" && view === "page")
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ask-card" data-layout="one">
        <div className="relative min-h-0 flex-1 overflow-y-auto" data-testid="ask-content" data-view="page">
          <div className="absolute top-3 right-3 z-20 rounded-lg bg-side shadow-sm">
            <Segmented label="Show as" value={view} onChange={pickView} options={[{ value: "page" as const, label: "Page" }, { value: "canvas" as const, label: "Canvas" }]} testid="ask-view" />
          </div>
          <PinLayer className="mx-auto max-w-[820px] px-6 pt-14 pb-10" testid="ask-form">
            {note && <p className="mb-8 text-sm leading-relaxed text-ink-2">{note}</p>}
            <ol className="space-y-10">
              {item.questions.map((q, n) => (
                <Asked
                  key={q.key}
                  q={q}
                  n={many ? n : undefined}
                  picked={!other[q.key]?.trim() ? picked[q.key] : undefined}
                  other={other[q.key] ?? ""}
                  answered={sent ? live.answers?.[q.key] : undefined}
                  sent={sent}
                  guessTag={guessTag}
                  ideaOf={ideaOf}
                  onPick={(o) => choose(q.key, o)}
                  onOther={(t) => setOther((p) => ({ ...p, [q.key]: t }))}
                />
              ))}
            </ol>
          </PinLayer>
          {/* Send stays in sight under a long page */}
          <div className="sticky bottom-0 z-10 border-t border-line bg-ground/95 backdrop-blur">
            <div className="mx-auto max-w-[820px] px-6 py-3">{foot}</div>
          </div>
        </div>
        <Toolbar common={common} />
      </div>
    );

  // split: what's being judged on the left, the questions on the right, each scrolling on its own
  return (
    // the window's page has no container queries: the columns follow the window's width
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ask-card" data-layout="split">
      <div className="flex min-h-0 flex-1 flex-col overflow-auto lg:flex-row lg:overflow-hidden">
        {/* the questions and their toolbar, floating at their bottom centre, clear of the answers beside them */}
        <div className="relative flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
          <div className={cn("relative min-w-0 lg:min-h-0 lg:flex-1", view === "canvas" ? "min-h-[70vh] lg:min-h-0" : "lg:overflow-y-auto")} data-testid="ask-content" data-view={view}>
            <div className="absolute top-3 right-3 z-20 rounded-lg bg-side shadow-sm">
              <Segmented label="Show as" value={view} onChange={pickView} options={[{ value: "page" as const, label: "Page" }, { value: "canvas" as const, label: "Canvas" }]} testid="ask-view" />
            </div>
            {view === "canvas" ? (
              <AskCanvas questions={item.questions} picked={(k) => (!other[k]?.trim() ? picked[k] : undefined)} sent={sent} guessTag={guessTag} ideaOf={ideaOf} onPick={choose} />
            ) : (
              <PinLayer className="mx-auto max-w-[1040px] space-y-10 px-6 pt-14 pb-24">
                {item.questions.map((q, n) => (
                  <Seen key={q.key} q={q} n={many ? n : undefined} picked={!other[q.key]?.trim() ? picked[q.key] : undefined} sent={sent} guessTag={guessTag} ideaOf={ideaOf} onPick={(o) => choose(q.key, o)} />
                ))}
              </PinLayer>
            )}
          </div>
          <DockSlot />
        </div>
        <aside className="flex shrink-0 flex-col border-line lg:relative lg:w-[var(--panel-w)] lg:border-l" style={{ "--panel-w": `${answersPanel.width}px` } as CSSProperties} aria-label="Your answers" data-testid="ask-form">
          <ResizeEdge panel={answersPanel} side="left" label="Resize answers" className="max-lg:hidden" />
          <div className="min-h-0 flex-1 px-5 py-6 lg:overflow-y-auto">
            {note && <p className="mb-6 text-sm leading-relaxed text-ink-2">{note}</p>}
            {form}
          </div>
          <div className="shrink-0 border-t border-line px-5 py-3">{foot}</div>
        </aside>
      </div>
      <Toolbar common={common} />
    </div>
  );
}

/** One question on the one-page form: its words, then its options as cards, each holding its own example (a take to
 *  hear, a clip or a still to see, a text to read) and picked by its dot or, for a still, the card; an option with
 *  no example is a plain row. Pictures stand side by side; sounds and texts one under the other, full width, so a
 *  player never sits over its option's name. Then a box for the person's own words. */
function Asked({ q, n, picked, other, answered, sent, guessTag, ideaOf, onPick: pick, onOther }: { q: Question; n?: number; picked?: string; other: string; answered?: string; sent: boolean; guessTag: string; ideaOf: (o: string) => string | undefined; onPick: (o: string) => void; onOther: (t: string) => void }) {
  const { tool } = useDetail();
  const onPick = (o: string) => tool !== "comment" && pick(o);
  const optionActs = (o: string): Acts => ({ pick: { run: () => pick(o), label: `Pick ${o}`, disabled: sent ? "Already sent" : picked === o ? "Picked" : undefined }, "copy-name": copy(o, "Copied the name") });
  const options = [...new Set([q.guess, ...q.options])];
  const pictured = (o: string) => q.images?.[o] ?? (q.previews?.[o]?.kind === "still" ? q.previews[o].media : undefined);
  // pictures compare side by side; anything heard or read takes the page's width
  const sideBySide = options.length > 1 && options.every((o) => pictured(o) || q.previews?.[o]?.kind === "video");
  return (
    <li data-testid={`question-${q.key}`}>
      <p className="text-sm font-medium text-ink">
        {n !== undefined && <span className="tabular mr-2 font-mono text-xs text-ink-4">{n + 1}</span>}
        {q.ask}
      </p>
      <div role="radiogroup" aria-label={q.ask} className={cn("mt-3 grid gap-2", sideBySide ? "grid-cols-1 gap-3 md:grid-cols-2" : "grid-cols-1")} data-testid={`seen-${q.key}`}>
        {options.map((o) => {
          const on = picked === o;
          const preview = q.previews?.[o];
          const image = pictured(o);
          if (image)
            return (
              <PinLayer key={o} scope={`${q.key}:${o}`} name={o} acts={optionActs(o)}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={sent}
                  data-testid={`pick-${o}`}
                  onClick={() => onPick(o)}
                  className={cn("block w-full overflow-hidden rounded-lg border text-left transition-colors duration-150", on ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-strong", sent && !on && "opacity-40")}
                >
                  <img src={mediaUrl(image)} alt={`${o}: a frame rendered by raea`} className="max-h-[60vh] w-full bg-raised object-contain" />
                  <span className="flex items-baseline gap-2 px-3 pt-2.5 pb-3 text-sm text-ink">
                    <span className={cn("size-3 shrink-0 self-center rounded-full border", on ? "border-accent bg-accent" : "border-line-strong")} aria-hidden />
                    <span className="flex-1 font-medium">{o}</span>
                    {o === q.guess && <span className="shrink-0 text-2xs text-ink-4">{guessTag}</span>}
                  </span>
                  {ideaOf(o) && <span className="block px-3 pb-3 text-xs text-ink-3">{ideaOf(o)}</span>}
                </button>
              </PinLayer>
            );
          if (preview)
            return (
              <PinLayer key={o} scope={`${q.key}:${o}`} name={o} cover={preview.kind !== "read"} acts={optionActs(o)}>
                <PreviewChoice label={o} preview={preview} on={on} sent={sent} tag={o === q.guess ? guessTag : undefined} onPick={() => onPick(o)} />
              </PinLayer>
            );
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={sent}
              data-testid={`pick-${o}`}
              onClick={() => onPick(o)}
              className={cn("flex items-baseline gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors duration-150", on ? "border-accent/70 bg-accent-soft text-ink" : "border-line text-ink-2 hover:border-line-strong", sent && !on && "opacity-50")}
            >
              <span className={cn("size-3 shrink-0 self-center rounded-full border", on ? "border-accent bg-accent" : "border-line-strong")} aria-hidden />
              <span className="flex-1">{o}</span>
              {o === q.guess && <span className="shrink-0 text-2xs text-ink-4">{guessTag}</span>}
            </button>
          );
        })}
      </div>
      {!sent && (
        <input
          value={other}
          onChange={(e) => onOther(e.target.value)}
          placeholder="Or in your own words"
          data-testid={`other-${q.key}`}
          className="mt-2 h-9 w-full rounded-md border border-dashed border-line bg-transparent px-3 text-sm text-ink placeholder:text-ink-4 focus:border-line-strong focus:outline-none"
        />
      )}
      {answered && !options.includes(answered) && <p className="mt-2 rounded-md border border-accent/70 bg-accent-soft px-3 py-2 text-sm whitespace-pre-line text-ink">{answered}</p>}
    </li>
  );
}

/** One question's content, to look at while answering: its own preview, and its options' (stills to compare, takes to
 *  hear), each picked by a click. Numbered as the form's question is. */
function Seen({ q, n, picked, sent, guessTag, ideaOf, onPick: pick }: { q: Question; n?: number; picked?: string; sent: boolean; guessTag: string; ideaOf: (o: string) => string | undefined; onPick: (o: string) => void }) {
  // Comment on: a click pins a note on the card, it doesn't pick
  const { tool } = useDetail();
  const onPick = (o: string) => tool !== "comment" && pick(o);
  // an option's right-click menu (menus/catalog.ts "place"): Pick it, whatever the tool, and copy its name
  const optionActs = (o: string): Acts => ({ pick: { run: () => pick(o), label: `Pick ${o}`, disabled: sent ? "Already sent" : picked === o ? "Picked" : undefined }, "copy-name": copy(o, "Copied the name") });
  const options = [...new Set([q.guess, ...q.options])].filter((o) => q.previews?.[o] || q.images?.[o]);
  if (!q.preview && !options.length) return null;
  return (
    <section data-testid={`seen-${q.key}`}>
      <h3 className="mb-3 flex items-baseline gap-2 text-sm text-ink-2">
        {n !== undefined && <span className="tabular font-mono text-xs text-ink-4">{n + 1}</span>}
        <span className="line-clamp-2">{q.ask}</span>
      </h3>
      {/* each piece takes its own comments, as its card on the canvas does (AskCanvas.tsx: the same scope), so a note
          made in either view is in both */}
      {q.preview && (
        <PinLayer scope={`${q.key}:`} name={q.preview.name} cover={q.preview.kind === "video" || q.preview.kind === "sound"}>
          <QuestionPreview preview={q.preview} />
        </PinLayer>
      )}
      {options.length > 0 && (
        <div className={cn("mt-3 grid gap-3", options.length > 1 && "grid-cols-1 md:grid-cols-2 2xl:grid-cols-3")}>
          {options.map((o) => {
            const on = picked === o;
            const preview = q.previews?.[o];
            const image = q.images?.[o] ?? (preview?.kind === "still" ? preview.media : undefined);
            if (preview && preview.kind !== "still")
              return (
                <PinLayer key={o} scope={`${q.key}:${o}`} name={o} cover={preview.kind !== "read"} acts={optionActs(o)}>
                  <PreviewChoice label={o} preview={preview} on={on} sent={sent} tag={o === q.guess ? guessTag : undefined} onPick={() => onPick(o)} />
                </PinLayer>
              );
            return (
              <PinLayer key={o} scope={`${q.key}:${o}`} name={o} acts={optionActs(o)}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                disabled={sent}
                data-testid={`pick-${o}`}
                onClick={() => onPick(o)}
                className={cn("block w-full overflow-hidden rounded-lg border text-left transition-colors duration-150", on ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-strong", sent && !on && "opacity-40")}
              >
                <img src={mediaUrl(image!)} alt={`${o}: a frame rendered by raea`} className="max-h-[60vh] w-full bg-raised object-contain" />
                <span className="flex items-baseline gap-2 px-3 pt-2.5 pb-3 text-sm text-ink">
                  <span className="flex-1 font-medium">{o}</span>
                  {o === q.guess && <span className="shrink-0 text-2xs text-ink-4">{guessTag}</span>}
                </span>
                {ideaOf(o) && <span className="block px-3 pb-3 text-xs text-ink-3">{ideaOf(o)}</span>}
              </button>
              </PinLayer>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** One script or document to approve: it full view, with comments pinned in it (C), and a composer under it. Typed
 *  words are the answer ("Send notes"); with none, the suggested answer is the one button. An option that means "I'll
 *  write them" puts the cursor in the box. */
function DocAsk({ item, q, note, sent, replaced, busy, error, status, common, other, setOther, send, guessTag }: { item: AskItem; q: Question; note?: string; sent: boolean; replaced: boolean; busy: boolean; error?: string; status: ReactNode; common: ReturnType<typeof useCommonTools>; other: string; setOther: (t: string) => void; send: (over?: Record<string, string>) => void; guessTag: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const p = q.preview!;
  const typed = other.trim();
  const pins = (item.comments ?? []).filter((c) => !c.resolved && c.author.kind === "person").length;
  const options = [...new Set([q.guess, ...q.options])];
  const answered = item.answers?.[q.key];
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ask-card" data-layout="doc">
      {/* the document and its toolbar, floating at its bottom centre, over the page and not the composer */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto bg-ground" data-testid="ask-content">
          <PinLayer>
            <article className="px-8 pt-10 pb-24">{p.script ? <ScriptPage script={p.script} /> : <ProsePage text={p.text ?? ""} />}</article>
          </PinLayer>
        </div>
        <DockSlot />
      </div>
      <div className="shrink-0 border-t border-line bg-side px-4 py-3" data-testid="ask-form">
        <div className="mx-auto max-w-[760px]">
          <p className="mb-2 text-sm text-ink" data-testid={`question-${q.key}`}>
            {q.ask}
          </p>
          {note && <p className="mb-2 text-xs text-ink-3">{note}</p>}
          {sent ? (
            <div className="space-y-2">
              {answered && <p className="rounded-md border border-line bg-ground px-3 py-2 text-sm whitespace-pre-line text-ink-2">{answered}</p>}
              {status}
            </div>
          ) : replaced ? (
            status
          ) : (
            <>
              <textarea
                ref={box}
                value={other}
                onChange={(e) => setOther(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || !typed) return;
                  e.preventDefault();
                  send();
                }}
                rows={typed ? Math.min(8, Math.max(2, other.split("\n").length + 1)) : 2}
                placeholder={`Notes for ${item.by?.name ?? "raea"}, or none to answer with a button`}
                aria-label="Your notes"
                data-testid={`other-${q.key}`}
                className="block w-full resize-none rounded-lg border border-line bg-ground px-3 py-2 text-sm text-ink placeholder:text-ink-4 focus:border-line-strong focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-2xs text-ink-4">{pins ? `${pins} comment${pins === 1 ? "" : "s"} pinned in it go${pins === 1 ? "es" : ""} too` : "C pins a comment to a line"}</span>
                <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  {error && <span className="text-xs text-fail">{error}</span>}
                  {typed ? (
                    <Button variant="primary" disabled={busy} data-testid="send-answers" onClick={() => send()}>
                      Send notes
                    </Button>
                  ) : (
                    options.map((o) =>
                      writesOwn(o) ? (
                        <Button key={o} disabled={busy} onClick={() => box.current?.focus()} data-testid={`pick-${o}`}>
                          {o}
                        </Button>
                      ) : (
                        <Button key={o} variant={o === q.guess ? "primary" : undefined} disabled={busy} title={o === q.guess ? guessTag : undefined} data-testid={o === q.guess ? "send-answers" : `pick-${o}`} onClick={() => send({ [q.key]: o })}>
                          {o}
                        </Button>
                      ),
                    )
                  )}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
      <Toolbar common={common} />
    </div>
  );
}

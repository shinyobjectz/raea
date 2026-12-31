import type { JSX } from "@solidjs/web";
import { createSignal, For, omit } from "solid-js";
import type { IconName } from "../core/icons.ts";
import { type Ink, type Point, path, shape, type Tool } from "../core/ink.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { Say } from "./say.tsx";
import "../css/markup.css";

export type { Ink } from "../core/ink.ts";

type OwnMarks = { ink: Ink };
export type MarksProps = OwnMarks & Omit<JSX.IntrinsicElements["svg"], keyof OwnMarks>;
/** Lines on a picture, yellow with a dark edge so they show on anything. It covers whatever it's in. */
export const Marks = (p: MarksProps) => (
  <svg
    viewBox="0 0 1 1"
    preserveAspectRatio="none"
    aria-hidden="true"
    {...omit(p, "ink")}
    class={["raea raea-marks", p.class]}
  >
    <For each={["edge", "line"]}>{(c) => <path class={c} d={path(p.ink)} />}</For>
  </svg>
);

const TOOLS: [Tool, string, IconName][] = [
  ["box", "Box", "square"],
  ["arrow", "Arrow", "arrow"],
  ["pen", "Pen", "pen"],
];
type Own = {
  /** the picture's width over its height */
  ratio: number;
  /** before the words: who's saying it */
  lead?: JSX.Element;
  /** shown while nothing's written, as "Comment at 0:04" */
  placeholder?: string;
  /** what was said, and what was drawn. It may be drawn without a word */
  onSend: (text: string, ink: Ink) => unknown;
  words?: Partial<Record<Tool, string>> & {
    /** what's drawn on, for somebody who can't see it */
    picture?: string;
    tools?: string;
    undo?: string;
    comment?: string;
    send?: string;
    /** what a drawing without a word says */
    look?: string;
  };
};
export type MarkupProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** Drawing on a picture: a press is a spot and a drag is a shape, and what it's about is said right there. It covers
 *  whatever it's in. */
export function Markup(p: MarkupProps) {
  const [tool, setTool] = createSignal<Tool>("box"),
    [drawn, setDrawn] = createSignal<Ink[]>([]),
    [now, setNow] = createSignal<Point[]>([]);
  let field!: HTMLInputElement;
  const at = (e: PointerEvent): Point => {
      const r = (e.currentTarget as Element).getBoundingClientRect(),
        share = (n: number) => +Math.max(0.005, Math.min(0.995, n)).toFixed(4);
      return [share((e.clientX - r.left) / r.width), share((e.clientY - r.top) / r.height)];
    },
    ink = () => [...drawn(), ...(now().length ? [shape(tool(), now(), p.ratio)] : [])].flat(),
    // the words go under the last mark while there's room there
    low = () => Math.max(0, ...(drawn().at(-1)?.flat() ?? []).map((q) => q[1]));
  return (
    <div
      {...omit(p, "ratio", "lead", "placeholder", "onSend", "words")}
      class={["raea raea-markup", p.class]}
    >
      <div
        class="draw"
        role="img"
        aria-label={p.words?.picture ?? "Mark the picture"}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setNow([at(e)]);
        }}
        onPointerMove={(e) => {
          const q = at(e);
          if (now().length) setNow((l) => [...l, q]);
        }}
        onPointerUp={() => {
          // a press that began somewhere else
          if (!now().length) return;
          const made = shape(tool(), now(), p.ratio);
          setDrawn((l) => [...l, made]);
          setNow([]);
          field.focus();
        }}
      >
        <Marks ink={ink()} />
      </div>
      <div class="tools" role="toolbar" aria-label={p.words?.tools ?? "Markup"}>
        <For each={TOOLS}>
          {([is, name, icon]) => (
            <IconButton
              icon={icon}
              label={p.words?.[is] ?? name}
              value={tool() === is}
              onClick={() => setTool(is)}
            />
          )}
        </For>
        <IconButton
          icon="undo"
          label={p.words?.undo ?? "Undo"}
          disabled={!drawn().length}
          onClick={() => setDrawn((l) => l.slice(0, -1))}
        />
      </div>
      <Say
        data-away={now().length ? "" : undefined}
        style={low() && low() < 0.8 ? { top: `calc(${low() * 100}% + 14px)` } : { bottom: "12px" }}
        lead={p.lead}
        label={p.words?.comment ?? "Comment"}
        placeholder={p.placeholder}
        words={{ send: p.words?.send }}
        allowEmpty={drawn().length > 0}
        ref={(f) => {
          field = f;
          queueMicrotask(() => f.focus());
        }}
        onSend={(text) => p.onSend(text || (p.words?.look ?? "Look here"), ink())}
      />
    </div>
  );
}

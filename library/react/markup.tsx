"use client";
import {
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { IconName } from "../core/icons.ts";
import { type Ink, type Point, path, shape, type Tool } from "../core/ink.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
import { Say } from "./say.tsx";
import "../css/markup.css";

export type { Ink } from "../core/ink.ts";

type OwnMarks = { ink: Ink };
export type MarksProps = OwnMarks & Omit<ComponentProps<"svg">, keyof OwnMarks | "children">;
/** Lines on a picture, yellow with a dark edge so they show on anything. It covers whatever it's in. */
export const Marks = ({ ink, className, ...rest }: MarksProps) => (
  <svg
    viewBox="0 0 1 1"
    preserveAspectRatio="none"
    aria-hidden="true"
    {...rest}
    className={cx("raea raea-marks", className)}
  >
    {["edge", "line"].map((c) => (
      <path key={c} className={c} d={path(ink)} />
    ))}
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
  lead?: ReactNode;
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
export type MarkupProps = Own & Omit<ComponentProps<"div">, keyof Own | "children">;
/** Drawing on a picture: a press is a spot and a drag is a shape, and what it's about is said right there. It covers
 *  whatever it's in. */
export function Markup({
  ratio,
  lead,
  placeholder,
  onSend,
  words,
  className,
  ...rest
}: MarkupProps) {
  const [tool, setTool] = useState<Tool>("box"),
    [drawn, setDrawn] = useState<Ink[]>([]),
    [now, setNow] = useState<Point[]>([]),
    // all of them, because a drag can end before the last ones are drawn
    along = useRef<Point[]>([]),
    field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const at = (e: PointerEvent): Point => {
      const r = e.currentTarget.getBoundingClientRect(),
        share = (n: number) => +Math.max(0.005, Math.min(0.995, n)).toFixed(4);
      return [share((e.clientX - r.left) / r.width), share((e.clientY - r.top) / r.height)];
    },
    go = (l: Point[]) => {
      along.current = l;
      setNow(l);
    },
    ink = [...drawn, ...(now.length ? [shape(tool, now, ratio)] : [])].flat(),
    // the words go under the last mark while there's room there
    low = Math.max(0, ...(drawn.at(-1)?.flat() ?? []).map((q) => q[1]));
  return (
    <div {...rest} className={cx("raea raea-markup", className)}>
      <div
        className="draw"
        role="img"
        aria-label={words?.picture ?? "Mark the picture"}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          go([at(e)]);
        }}
        onPointerMove={(e) => {
          if (along.current.length) go([...along.current, at(e)]);
        }}
        onPointerUp={() => {
          // a press that began somewhere else
          if (!along.current.length) return;
          const made = shape(tool, along.current, ratio);
          setDrawn((l) => [...l, made]);
          go([]);
          field.current?.focus();
        }}
      >
        <Marks ink={ink} />
      </div>
      <div className="tools" role="toolbar" aria-label={words?.tools ?? "Markup"}>
        {TOOLS.map(([is, name, icon]) => (
          <IconButton
            key={is}
            icon={icon}
            label={words?.[is] ?? name}
            value={tool === is}
            onClick={() => setTool(is)}
          />
        ))}
        <IconButton
          icon="undo"
          label={words?.undo ?? "Undo"}
          disabled={!drawn.length}
          onClick={() => setDrawn((l) => l.slice(0, -1))}
        />
      </div>
      <Say
        data-away={now.length ? "" : undefined}
        style={low && low < 0.8 ? { top: `calc(${low * 100}% + 14px)` } : { bottom: "12px" }}
        lead={lead}
        label={words?.comment ?? "Comment"}
        placeholder={placeholder}
        words={{ send: words?.send }}
        allowEmpty={drawn.length > 0}
        ref={field}
        onSend={(text) => onSend(text || (words?.look ?? "Look here"), ink)}
      />
    </div>
  );
}

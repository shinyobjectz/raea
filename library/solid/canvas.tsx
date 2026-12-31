import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, omit, onCleanup, Show, untrack } from "solid-js";
import { ARROWS, typing } from "../core/keys.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { call } from "./call.ts";
import "../css/canvas.css";

type Own = {
  /** how large what's on it is, in pixels */
  width: number;
  height: number;
  /** how much of each side something else floats over, which is left free */
  clear?: { top?: number; right?: number; bottom?: number; left?: number };
  /** how far across it is what has to stay in sight, where it's too wide to show whole */
  at?: number;
  /** pressing picks what has a `data-part`, and dragging draws a box, where it would move about otherwise */
  picking?: boolean;
  onPick?: (part: string) => void;
  /** a box was drawn, in what's on it's own pixels */
  onBox?: (box: { x: number; y: number; width: number; height: number }) => void;
  /** what's on it, each with its own place */
  children: JSX.Element;
  words?: { further?: string; all?: string; closer?: string };
};
export type CanvasProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
const OWN = [
  "width",
  "height",
  "clear",
  "at",
  "picking",
  "onPick",
  "onBox",
  "children",
  "words",
] as const;
/** Something without edges, to drag about and come closer to. It fits what's on it until someone moves it. From any
 *  button that's in it, the arrow keys move it too. */
export function Canvas(p: CanvasProps) {
  let box!: HTMLDivElement,
    from: [number, number] | undefined,
    // the press that ends a box isn't a press on what's under it
    boxed = false;
  const [round, setRound] = createSignal<[number, number, number, number]>(),
    /** a place on the page, as a place on the drawing */
    place = (e: PointerEvent): [number, number] => {
      const r = box.getBoundingClientRect(),
        { x, y, z } = view();
      return [(e.clientX - r.left - x) / z, (e.clientY - r.top - y) / z];
    },
    letGo = (e: PointerEvent) => {
      hands.delete(e.pointerId);
      // one that's cancelled, as when the page is scrolled instead, isn't a box
      const l = e.type === "pointerup" && round();
      if (l) p.onBox?.({ x: l[0], y: l[1], width: l[2] - l[0], height: l[3] - l[1] });
      from = undefined;
      setRound();
    };
  const [view, setView] = createSignal({ x: 0, y: 0, z: 1 }),
    [moved, setMoved] = createSignal(false),
    [gliding, setGliding] = createSignal(true),
    fit = () => {
      const { top = 24, right = 0, bottom = 24, left = 0 } = p.clear ?? {},
        w = box.clientWidth - left - right,
        h = box.clientHeight - top - bottom,
        z = Math.min(1, (w - 48) / p.width, h / p.height),
        // too small to read is worse than having to scroll
        by = Math.max(z, 0.6);
      setView({
        z: by,
        x:
          left +
          (p.width * by < w
            ? (w - p.width * by) / 2
            : p.at === undefined
              ? 24
              : Math.max(w - p.width * by - 24, Math.min(24, w / 2 - p.at * by))),
        y: top + Math.max(0, (h - p.height * by) / 2),
      });
    },
    zoom = (by: number, at?: [number, number]) =>
      setView((v) => {
        const [x, y] = at ?? [box.clientWidth / 2, box.clientHeight / 2],
          z = Math.max(0.25, Math.min(1.5, v.z * by));
        return { z, x: x - ((x - v.x) * z) / v.z, y: y - ((y - v.y) * z) / v.z };
      }),
    hands = new Map<number, [number, number]>();
  const again = new ResizeObserver(() => !moved() && fit());
  onCleanup(() => again.disconnect());
  createEffect(
    () => [p.width, p.height, p.at, p.clear],
    () => {
      if (!untrack(moved)) fit();
    },
  );
  const point = (e: MouseEvent) => {
    if (!p.picking) return;
    e.stopPropagation();
    const part = (e.target as Element).closest<HTMLElement | SVGElement>("[data-part]");
    if (part && !boxed) p.onPick?.(part.dataset.part!);
    boxed = false;
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    setGliding(false);
    setMoved(true);
    const r = box.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey)
      zoom(Math.exp(-e.deltaY / 200), [e.clientX - r.left, e.clientY - r.top]);
    else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
  };
  return (
    <div
      {...omit(p, ...OWN)}
      class={["raea raea-canvas", p.class]}
      data-picking={p.picking ? "" : undefined}
      onKeyDown={(e) => {
        call(p.onKeyDown, e);
        const by = ARROWS[e.key];
        if (!by || e.defaultPrevented || typing(e)) return;
        e.preventDefault();
        setGliding(true);
        setMoved(true);
        setView((v) => ({ ...v, x: v.x - 64 * by[0], y: v.y - 64 * by[1] }));
      }}
    >
      <div
        ref={(d) => {
          box = d;
          again.observe(d);
          d.addEventListener("wheel", wheel, { passive: false });
          // before what's pressed hears of it, so nothing opens while pointing
          d.addEventListener("click", point, true);
        }}
        class="view"
        style={{ "--x": `${view().x}px`, "--y": `${view().y}px`, "--z": view().z }}
        onPointerDown={(e) => {
          if (e.button) return;
          boxed = false;
          hands.set(e.pointerId, [e.clientX, e.clientY]);
          if (p.picking && hands.size === 1) from = place(e);
        }}
        onPointerMove={(e) => {
          const was = hands.get(e.pointerId);
          if (!was) return;
          const dx = e.clientX - was[0],
            dy = e.clientY - was[1];
          // a press that wavers is still a press
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
            if (Math.hypot(dx, dy) < 6) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setGliding(false);
            setMoved(true);
          }
          if (from && hands.size === 1) {
            const [x, y] = place(e);
            boxed = true;
            return setRound([
              Math.min(x, from[0]),
              Math.min(y, from[1]),
              Math.max(x, from[0]),
              Math.max(y, from[1]),
            ]);
          }
          const other = [...hands].find(([id]) => id !== e.pointerId)?.[1];
          hands.set(e.pointerId, [e.clientX, e.clientY]);
          if (other) {
            const far = (q: [number, number]) => Math.hypot(q[0] - other[0], q[1] - other[1]) || 1;
            zoom(far([e.clientX, e.clientY]) / far(was));
          } else setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        }}
        onPointerUp={letGo}
        onPointerCancel={letGo}
      >
        <div
          class="world"
          data-gliding={gliding() ? "" : undefined}
          style={{ width: `${p.width}px`, height: `${p.height}px` }}
        >
          {p.children}
          <Show when={round()}>
            {(r) => (
              <i
                class="lasso"
                style={{
                  left: `${r()[0]}px`,
                  top: `${r()[1]}px`,
                  width: `${r()[2] - r()[0]}px`,
                  height: `${r()[3] - r()[1]}px`,
                }}
              />
            )}
          </Show>
        </div>
      </div>
      <span class="closer">
        <IconButton
          icon="minus"
          label={p.words?.further ?? "Further"}
          onClick={() => (setGliding(true), setMoved(true), zoom(0.8))}
        />
        <IconButton
          icon="wide"
          label={p.words?.all ?? "See all of it"}
          onClick={() => {
            setGliding(true);
            setMoved(false);
            fit();
          }}
        />
        <IconButton
          icon="plus"
          label={p.words?.closer ?? "Closer"}
          onClick={() => (setGliding(true), setMoved(true), zoom(1.25))}
        />
      </span>
    </div>
  );
}

"use client";
import {
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ARROWS, typing } from "../core/keys.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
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
  children: ReactNode;
  words?: { further?: string; all?: string; closer?: string };
};
export type CanvasProps = Own & Omit<ComponentProps<"div">, keyof Own>;
type Spot = [x: number, y: number];
type Lasso = [left: number, top: number, right: number, bottom: number];
/** Something without edges, to drag about and come closer to. It fits what's on it until someone moves it. From any
 *  button that's in it, the arrow keys move it too. */
export function Canvas({
  width,
  height,
  clear: { top = 24, right = 0, bottom = 24, left = 0 } = {},
  at,
  picking,
  onPick,
  onBox,
  children,
  words,
  onKeyDown,
  className,
  ...rest
}: CanvasProps) {
  const box = useRef<HTMLDivElement>(null),
    hands = useRef(new Map<number, Spot>()),
    from = useRef<Spot>(undefined),
    // the press that ends a box isn't a press on what's under it
    boxed = useRef(false),
    // the box as it is, because a drag can end before the last of it is drawn
    last = useRef<Lasso>(undefined),
    [round, setRound] = useState<Lasso>(),
    [view, setView] = useState({ x: 0, y: 0, z: 1 }),
    [moved, setMoved] = useState(false),
    [gliding, setGliding] = useState(true);
  const draw = (l?: Lasso) => {
      last.current = l;
      setRound(l);
    },
    /** a place on the page, as a place on the drawing */
    place = (e: PointerEvent): Spot => {
      const r = box.current!.getBoundingClientRect();
      return [(e.clientX - r.left - view.x) / view.z, (e.clientY - r.top - view.y) / view.z];
    },
    letGo = (e: PointerEvent) => {
      hands.current.delete(e.pointerId);
      // one that's cancelled, as when the page is scrolled instead, isn't a box
      const l = e.type === "pointerup" && last.current;
      if (l) onBox?.({ x: l[0], y: l[1], width: l[2] - l[0], height: l[3] - l[1] });
      from.current = undefined;
      draw();
    },
    zoom = (by: number, at?: Spot) =>
      setView((v) => {
        const [x, y] = at ?? [box.current!.clientWidth / 2, box.current!.clientHeight / 2],
          z = Math.max(0.25, Math.min(1.5, v.z * by));
        return { z, x: x - ((x - v.x) * z) / v.z, y: y - ((y - v.y) * z) / v.z };
      }),
    byHand = (glides: boolean) => {
      setGliding(glides);
      setMoved(true);
    };
  // it fits until it's moved, and again once all of it is asked for
  useLayoutEffect(() => {
    if (moved) return;
    const el = box.current!,
      fit = () => {
        const w = el.clientWidth - left - right,
          h = el.clientHeight - top - bottom,
          // too small to read is worse than having to scroll
          z = Math.max(Math.min(1, (w - 48) / width, h / height), 0.6);
        setView({
          z,
          x:
            left +
            (width * z < w
              ? (w - width * z) / 2
              : at === undefined
                ? 24
                : Math.max(w - width * z - 24, Math.min(24, w / 2 - at * z))),
          y: top + Math.max(0, (h - height * z) / 2),
        });
      };
    fit();
    const again = new ResizeObserver(fit);
    again.observe(el);
    return () => again.disconnect();
  }, [moved, width, height, at, top, right, bottom, left]);
  // React listens for the wheel without being able to stop the page from going along
  useEffect(() => {
    const el = box.current!,
      wheel = (e: WheelEvent) => {
        e.preventDefault();
        byHand(false);
        const r = el.getBoundingClientRect();
        if (e.ctrlKey || e.metaKey)
          zoom(Math.exp(-e.deltaY / 200), [e.clientX - r.left, e.clientY - r.top]);
        else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  // before what's pressed hears of it, so nothing opens while pointing
  const point = (e: MouseEvent) => {
    if (!picking) return;
    e.stopPropagation();
    const part = (e.target as Element).closest<HTMLElement | SVGElement>("[data-part]");
    if (part && !boxed.current) onPick?.(part.dataset.part!);
    boxed.current = false;
  };
  return (
    <div
      {...rest}
      className={cx("raea raea-canvas", className)}
      data-picking={picking ? "" : undefined}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        const by = ARROWS[e.key];
        if (!by || e.defaultPrevented || typing(e)) return;
        e.preventDefault();
        byHand(true);
        setView((v) => ({ ...v, x: v.x - 64 * by[0], y: v.y - 64 * by[1] }));
      }}
    >
      <div
        ref={box}
        className="view"
        style={{ "--x": `${view.x}px`, "--y": `${view.y}px`, "--z": view.z } as CSSProperties}
        onClickCapture={point}
        onPointerDown={(e) => {
          if (e.button) return;
          boxed.current = false;
          hands.current.set(e.pointerId, [e.clientX, e.clientY]);
          if (picking && hands.current.size === 1) from.current = place(e);
        }}
        onPointerMove={(e) => {
          const was = hands.current.get(e.pointerId);
          if (!was) return;
          const dx = e.clientX - was[0],
            dy = e.clientY - was[1];
          // a press that wavers is still a press
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
            if (Math.hypot(dx, dy) < 6) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            byHand(false);
          }
          if (from.current && hands.current.size === 1) {
            const [x, y] = place(e),
              [a, b] = from.current;
            boxed.current = true;
            return draw([Math.min(x, a), Math.min(y, b), Math.max(x, a), Math.max(y, b)]);
          }
          const other = [...hands.current].find(([id]) => id !== e.pointerId)?.[1];
          hands.current.set(e.pointerId, [e.clientX, e.clientY]);
          if (other) {
            const far = (q: Spot) => Math.hypot(q[0] - other[0], q[1] - other[1]) || 1;
            zoom(far([e.clientX, e.clientY]) / far(was));
          } else setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        }}
        onPointerUp={letGo}
        onPointerCancel={letGo}
      >
        <div className="world" data-gliding={gliding ? "" : undefined} style={{ width, height }}>
          {children}
          {round && (
            <i
              className="lasso"
              style={{
                left: round[0],
                top: round[1],
                width: round[2] - round[0],
                height: round[3] - round[1],
              }}
            />
          )}
        </div>
      </div>
      <span className="closer">
        <IconButton
          icon="minus"
          label={words?.further ?? "Further"}
          onClick={() => {
            byHand(true);
            zoom(0.8);
          }}
        />
        <IconButton
          icon="wide"
          label={words?.all ?? "See all of it"}
          onClick={() => {
            setGliding(true);
            setMoved(false);
          }}
        />
        <IconButton
          icon="plus"
          label={words?.closer ?? "Closer"}
          onClick={() => {
            byHand(true);
            zoom(1.25);
          }}
        />
      </span>
    </div>
  );
}

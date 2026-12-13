// The preview's picture (raea docs/preview.feature PV4): a picture the moment the page draws, then the engine's stage
// playing the thing live over it. The picture first is the still the store has of it, as it is or, edited since, as
// it was; with none, the scene is said to be building, and when the stage can't show it (it failed, or a browser has
// no stage) a still is rendered. Once it is live, a still of it as it is now is made for the next time it opens.
//
// On the stage, the toolbar (src/tools): Select outlines what's under the pointer (a 3D part or an element) and a click
// picks it; Move the view (3D) turns a free camera about the scene and the wheel moves it in and out; Comment pins a
// note to the point clicked, where the preview keeps notes; Back to its camera; and plugins' tools, which get the
// pointer on the picture and draw over it. The time bar is there only when time is part of the thing.
import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import Pause from "~icons/solar/pause-bold";
import Play from "~icons/solar/play-bold";
import { Fader } from "@/hardware/Fader";
import { cn } from "@/lib/cn";
import { timecode } from "@/lib/format";
import { Dock, type DockTool } from "@/tools/Dock";
import { Marks } from "@/tools/Marks";
import { BUILT_IN, isOn, offer, type Surface } from "@/tools/model";
import { usePluginRun, usePluginTools } from "@/tools/PluginTool";
import { useToolState } from "@/tools/state";
import { IconButton } from "@/ui/primitives";
import { type Acts, copy, ObjectMenu } from "@/menus/ObjectMenu";
import { HostImg } from "./HostImg";
import { mark, marks } from "./marks";
import {
  dollied,
  type Orbit,
  type Picked,
  sees,
  turned,
  useStage,
} from "./stage";

export interface Shown {
  /** what the stage plays: a composition's file, or a wrapper's (host/preview/views.ts) */
  file?: string;
  size: [number, number];
  fps: number;
  frames: number;
  timed: boolean;
  three: boolean;
  /** changes when the file is written again, to open it again */
  rev?: unknown;
  props?: Record<string, unknown>;
  /** the file is a wrapper the host wrote for this preview (host/preview/views.ts): removed once the stage has it */
  wrapper?: { workspace: string; project: string };
}

const boxStyle = (
  r: [number, number, number, number],
  [w, h]: [number, number],
) => ({
  left: `${(r[0] / w) * 100}%`,
  top: `${(r[1] / h) * 100}%`,
  width: `${(r[2] / w) * 100}%`,
  height: `${(r[3] / h) * 100}%`,
});
const nameOf = (p: Picked) =>
  p.name ||
  (typeof p.props?.name === "string" ? p.props.name : "") ||
  p.text?.slice(0, 32) ||
  p.owner.split(" ")[0] ||
  p.kind;
const partOf = (p: Picked | null) =>
  p
    ? {
        ...(p.name || p.text ? { name: nameOf(p) } : {}),
        ...(p.key ? { key: p.key } : {}),
        ...(p.point ? { point: p.point } : {}),
      }
    : undefined;

/** A note's pin: a point in the scene's space, drawn where that point is on the stage now. */
export interface StagePin {
  id: string;
  point: [number, number, number];
  label?: string;
  on?: boolean;
}

export function PreviewStage({
  shown,
  poster,
  make,
  selected,
  onSelect,
  pins,
  onPin,
  bar,
  onLive,
  onView,
  fit,
  shows,
  project,
  onNote,
  compose,
  onFailed,
  onBlank,
}: {
  /** frame what is drawn once it is live (a model: its view's camera was placed from the file's numbers, which a rigged
   *  model's bind pose gets wrong); "aim": turn to it as well, whatever the camera was on (a component is a part of a
   *  scene, drawn where it stands in its film's world, which the stage's camera may not be looking at) */
  fit?: boolean | "aim";
  shown: Shown;
  /** the picture before it is live: the store's still (have=1&stale=1 asks for one only if it has it) */
  poster?: string;
  /** the still made when there is none (the poster's URL without have): shown when the stage can't, and asked for
   *  once it is live so the next open has a picture */
  make?: string;
  selected: Picked | null;
  onSelect: (p: Picked | null) => void;
  pins?: StagePin[];
  onPin?: (id: string) => void;
  /** more of the bar, on its right */
  bar?: ReactNode;
  /** the stage has drawn it */
  onLive?: () => void;
  /** the free camera moved (null: back on its own) */
  onView?: (o: Orbit | null) => void;
  /** what it is, for the tools plugins offer on it */
  shows: "composition" | "component" | "model";
  /** the project it is in: plugins' tools are offered with it */
  project?: { id: string; name: string };
  /** Comment: a note pinned to the point clicked, given the pick there; null, clicked off every part: a note on the whole */
  onNote?: (p: Picked | null) => void;
  /** a plugin tool's words for the preview's composer */
  compose?: (text: string) => void;
  /** the stage couldn't open it (an error before its first frame): the page may show something else in its place */
  onFailed?: (message: string) => void;
  /** called once when, a moment after it is live, nothing answers a pick anywhere across the stage: it draws nothing
   *  that can be pointed at alone (a part that only lights its world, one whose moment comes later, a part looked up
   *  by a name nothing gives) */
  onBlank?: () => void;
}) {
  const [w, h] = shown.size;
  const wrapper = shown.wrapper;
  const stage = useStage(shown.file, shown.size, {
    frames: shown.timed ? shown.frames : 1,
    rev: shown.rev,
    props: shown.props,
    autoplay: shown.timed,
    onOpened: (file) =>
      void (
        wrapper &&
        fetch("/host/view", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...wrapper, done: file }),
        }).catch(() => {})
      ),
  });
  const tools = useToolState("pick");
  const mode = tools.state.mode;
  const [hover, setHover] = useState<Picked | null>(null);
  const [orbit, setOrbit] = useState<Orbit | null>(null);
  const drag = useRef<{ x: number; y: number; from: Orbit } | null>(null);
  const asked = useRef(0);
  const live = stage.can && stage.ready && !stage.error;
  // failed before its first frame (not a prop set wrong on a piece that was drawing): said once per file
  const drew = useRef<string | null>(null);
  if (live && shown.file) drew.current = shown.file;
  const failed = useRef(onFailed);
  failed.current = onFailed;
  const blank = useRef(onBlank);
  blank.current = onBlank;
  useEffect(() => {
    if (stage.error && shown.file && drew.current !== shown.file)
      failed.current?.(stage.error);
  }, [stage.error, shown.file]);
  // nothing to point at: a grid across the stage asked at once, a moment after it is live (after its camera is aimed)
  useEffect(() => {
    if (!live || !shown.file || !blank.current) return;
    let up = true;
    const t = setTimeout(() => {
      const xs = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9];
      const ys = [0.15, 0.3, 0.5, 0.7, 0.85];
      void Promise.all(
        ys.flatMap((fy) => xs.map((fx) => stage.pickAt(fx * w, fy * h))),
      ).then((got) => up && got.every((p) => !p) && blank.current?.());
    }, 1500);
    return () => {
      up = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time a thing goes live
  }, [live, shown.file]);
  // the picture before it is live: the store's still (ok, or old: of an earlier state of the file), none, or the one
  // rendered because the stage can't show it
  const [still, setStill] = useState<"wait" | "ok" | "old" | "none">(
    poster ? "wait" : "none",
  );
  useEffect(() => setStill(poster ? "wait" : "none"), [poster]);
  const render = still === "none" && !!make && (!stage.can || !!stage.error);
  // while this stage is opening, the host draws no new stills beside it (host/preview/proxies.ts hold): they share
  // the GPU, and a still of a heavy scene took the seconds the person was waiting through. Let go once it is live,
  // it failed, or the page moves on.
  const opening = stage.can && !!shown.file && !stage.ready && !stage.error;
  // and how long it took is told to the host when it is live (proxies' opened: the app's own record of its opens)
  const timed = useRef<{ file: string; at: number } | null>(null);
  useEffect(() => {
    if (!opening) return;
    const tell = (body: Record<string, unknown>) =>
      void fetch("/host/proxies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => {});
    tell({ op: "hold", ms: 45_000 });
    mark("show");
    if (shown.file && timed.current?.file !== shown.file)
      timed.current = { file: shown.file, at: performance.now() };
    return () => tell({ op: "hold", ms: 0 });
  }, [opening, shown.file]);
  useEffect(() => {
    const a = timed.current;
    if (!live || !a || a.file !== shown.file) return;
    timed.current = null;
    void fetch("/host/proxies", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "opened",
        file: a.file,
        ms: performance.now() - a.at,
        three: shown.three,
        steps: (mark("live"), marks()),
      }),
    }).catch(() => {});
  }, [live, shown.file, shown.three]);
  // live with no still of it as it is: one is made a few seconds on, for the next time it opens
  useEffect(() => {
    if (!live || !make || (still !== "none" && still !== "old")) return;
    const t = setTimeout(() => void fetch(make).catch(() => {}), 4000);
    return () => clearTimeout(t);
  }, [live, make, still]);
  const told = useRef(onLive);
  told.current = onLive;
  useEffect(() => {
    if (live) told.current?.();
  }, [live, shown.file]);
  // a model framed by what the stage really draws: the camera its view was written with stands at the distance the
  // file's numbers gave, and when the drawn thing is another size (a skinned mesh under a scaled armature) it is moved
  // to where the thing fills the frame. That is then where "its own camera" is: Back returns to it.
  const home = useRef<Orbit | null>(null);
  useEffect(() => {
    home.current = null;
    if (!live || !fit || !shown.three) return;
    let up = true;
    void stage.view().then(async (o) => {
      if (!up || !o || o.free || !o.radius) return;
      const want = (o.radius / Math.sin(0.3)) * 1.08;
      if (fit === "aim") {
        // a camera of its own already on it (the middle of what's drawn in the frame) and not so far off it's a
        // speck: left where its author put it. The whole drawn extent is a loose sphere (a row's 14 m floor framed
        // from 28 m put the row in a strip, and the clicks meant for its floor met nothing)
        const mid = (await stage.locate([], [o.target]))?.points[0];
        if (!up) return;
        if (sees(mid, w, h) && o.distance <= want * 1.5) return;
        home.current = { ...o, distance: want, free: false };
        void stage.view({
          yaw: o.yaw,
          pitch: o.pitch,
          distance: want,
          target: o.target,
        });
        return;
      }
      // only out to a thing that is bigger than its view took it for: one that reads smaller may be shaped by morph
      // targets, which the view's own numbers count and this measure doesn't
      if (want < o.distance * 1.2) return;
      home.current = { ...o, distance: want, free: false };
      void stage.view({
        yaw: o.yaw,
        pitch: o.pitch,
        distance: want,
        target: o.target,
      });
    });
    return () => void (up = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time a thing goes live
  }, [live, fit, shown.file]);
  // the selection's box and the pins, where their part and points are now: they follow a turn of the camera, a prop
  // moved, the frame playing on
  const [at, setAt] = useState<{
    box: [number, number, number, number] | null;
    pins: ([number, number] | null)[];
  }>({ box: null, pins: [] });
  // a part is followed by its key, or by its entity when it has none (a loaded model's own mesh)
  const followed = selected?.part
    ? (selected.key ?? selected.entity_key ?? null)
    : null;
  const follow = JSON.stringify([followed, (pins ?? []).map((p) => p.point)]);
  useEffect(() => {
    const key = followed;
    const points = (pins ?? []).map((p) => p.point);
    setAt({ box: selected?.stage ?? null, pins: [] });
    if (!live || (!key && !points.length)) return;
    let up = true;
    const read = () =>
      stage.locate(key ? [key] : [], points).then((l) => {
        if (up && l)
          setAt({
            box: key ? l.parts[0] : (selected?.stage ?? null),
            pins: l.points,
          });
      });
    void read();
    const t = setInterval(read, 120);
    return () => ((up = false), clearInterval(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, live]);

  // a new thing starts from its own camera, with nothing picked and Select on
  useEffect(() => {
    setOrbit(null);
    setHover(null);
    tools.setMode("pick");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.file]);

  const own = async () => orbit ?? home.current ?? (await stage.view());
  const look = (o: Orbit) => {
    setOrbit(o);
    onView?.(o);
    void stage.view({
      yaw: o.yaw,
      pitch: o.pitch,
      distance: o.distance,
      target: o.target,
    });
  };
  const reset = () => {
    setOrbit(null);
    onView?.(null);
    const h = home.current;
    void stage.view(
      h
        ? { yaw: h.yaw, pitch: h.pitch, distance: h.distance, target: h.target }
        : null,
    );
  };

  // the toolbar: the built-in tools this picture takes, and the plugins' for what it is
  const plugins = usePluginTools(project ? shows : "");
  const surface: Surface = {
    live,
    three: shown.three,
    parts: true,
    notes: !!onNote,
    moved: !!orbit?.free,
    shows,
  };
  const offered = offer(
    [
      ...BUILT_IN.filter((t) => t.id !== "outlines"),
      ...(project ? plugins.specs : []),
    ],
    surface,
  );
  const active = mode?.startsWith("plugin:")
    ? (plugins.byId.get(mode) ?? null)
    : null;
  const run = usePluginRun(active?.runs === "stage" ? active : null, {
    project: project ?? { id: "", name: "" },
    compose,
    done: () => tools.setMode("pick"),
  });
  const dock: DockTool[] = offered.map((t) => ({
    ...t,
    on: isOn(tools.state, t),
    run: () => (t.id === "home" ? reset() : tools.press(t)),
  }));
  // Escape: a tool other than Select gives way to it first; the page's own Escape (back) comes after. In the capture
  // phase and added once: added again on each change of tool, it ran after the page's and the page went back first.
  const toolsNow = useRef(tools);
  toolsNow.current = tools;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        toolsNow.current.escape()
      )
        e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const where = (e: {
    clientX: number;
    clientY: number;
    currentTarget: Element;
  }) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - r.left) / r.width) * w,
      ((e.clientY - r.top) / r.height) * h,
    ] as const;
  };
  const plugin = active?.runs === "stage";
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!live) return;
    if (drag.current) {
      const r = e.currentTarget.getBoundingClientRect();
      return look(
        turned(
          drag.current.from,
          e.clientX - drag.current.x,
          e.clientY - drag.current.y,
          r.width,
          r.height,
        ),
      );
    }
    const now = Date.now();
    const [x, y] = where(e);
    if (plugin) {
      if (now - asked.current < 30) return;
      asked.current = now;
      return run.send({
        kind: "move",
        x: x / w,
        y: y / h,
        size: [w, h],
        ...(e.shiftKey && { shift: true }),
      });
    }
    if (mode !== "pick" && mode !== "comment") return;
    // one ask in flight, the latest point: a pick is a ray through every mesh
    if (now - asked.current < 70) return;
    asked.current = now;
    void stage.pick(x, y).then((p) => setHover(p));
  };
  const onDown = async (e: PointerEvent<HTMLDivElement>) => {
    // a right press is the part's menu, not a pick
    if (!live || e.button === 2) return;
    if (mode === "orbit" || (shown.three && e.altKey)) {
      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);
      const from = await own();
      if (from) drag.current = { x: e.clientX, y: e.clientY, from };
      return;
    }
    const [x, y] = where(e);
    const shift = e.shiftKey;
    // Comment answers the press at once, with the note box (a stage's first pick of a heavy scene can take a moment);
    // the pin follows when the pick does
    if (mode === "comment" && onNote && !plugin) onNote(null);
    // Alt-less click picks the front; a part behind an element is its `under`
    const p = await stage.pick(x, y);
    if (plugin)
      return run.send({
        kind: "down",
        x: x / w,
        y: y / h,
        size: [w, h],
        ...(shift && { shift: true }),
        ...(p && { part: partOf(p) }),
      });
    // Comment: on a part, a note pinned to the point clicked; off every part, a note on the whole picture (as opened)
    if (mode === "comment" && onNote) {
      onSelect(p);
      return p && onNote(p);
    }
    onSelect(p);
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (!live || !plugin) return;
    const [x, y] = where(e);
    run.send({
      kind: "up",
      x: x / w,
      y: y / h,
      size: [w, h],
      ...(e.shiftKey && { shift: true }),
    });
  };
  const onWheel = async (e: React.WheelEvent<HTMLDivElement>) => {
    if (!live || !shown.three) return;
    const from = await own();
    if (from) look(dollied(from, e.deltaY));
  };

  // a right-click's part: what the pointer was over at once, then the pick at that point
  const [menuPart, setMenuPart] = useState<Picked | null>(null);
  const onMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!live || plugin) return;
    setMenuPart(hover);
    const [x, y] = where(e);
    void stage.pick(x, y).then((p) => setMenuPart(p));
  };
  const acts: Acts =
    live && !plugin
      ? {
          select: menuPart && {
            run: () => onSelect(menuPart),
            label: `Select ${nameOf(menuPart)}`,
          },
          comment:
            menuPart && onNote
              ? { run: () => (onSelect(menuPart), onNote(menuPart)) }
              : null,
          "copy-name": menuPart && copy(nameOf(menuPart), "Copied the name"),
          "copy-place": menuPart?.key
            ? copy(menuPart.key.split(/[#|]/)[0], "Copied the place")
            : null,
          // always there while live, so the menu is on the stage before a right-click's pick says what's under it
          "reset-view": {
            run: reset,
            disabled: orbit?.free ? undefined : "On its own camera",
          },
        }
      : {};

  const seconds = stage.frame / shown.fps;
  const total = shown.frames / shown.fps;
  // what a pick is, for telling two apart: its key, else its entity (a keyless part), else its page element
  const which = (p: Picked) => p.key ?? p.entity_key ?? `#${p.id}`;
  const out =
    hover &&
    hover.stage &&
    (mode === "pick" || mode === "comment") &&
    (!selected || which(hover) !== which(selected))
      ? hover
      : null;
  const pointer = !live
    ? undefined
    : mode === "orbit"
      ? "cursor-grab active:cursor-grabbing"
      : plugin
        ? undefined
        : mode === "comment"
          ? "cursor-cell"
          : "cursor-crosshair";
  const posterImg = poster && !render ? poster : render ? make : undefined;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        className="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-stage p-6 pb-16 [container-type:size]"
        data-testid="preview-stage"
        data-live={live}
        data-three={shown.three}
        data-still={render ? "rendering" : still}
      >
        <div
          className="relative max-h-full max-w-full overflow-hidden rounded-md bg-[repeating-conic-gradient(var(--color-hover)_0_25%,transparent_0_50%)] bg-[length:24px_24px] ring-1 ring-line"
          style={{
            aspectRatio: `${w} / ${h}`,
            width: `min(100cqw, 100cqh * ${w / h})`,
          }}
        >
          {posterImg &&
            (posterImg.includes("/host/") ? (
              <HostImg
                key={posterImg}
                src={posterImg}
                alt=""
                onState={(s) =>
                  !render &&
                  setStill((v) =>
                    s === "none" ? "none" : v === "old" ? "old" : "ok",
                  )
                }
                onOld={() => setStill("old")}
                className={cn(
                  "absolute inset-0 size-full object-contain",
                  live && "opacity-0",
                )}
                data-testid="preview-poster"
              />
            ) : (
              <img
                src={posterImg}
                alt=""
                onLoad={() => setStill("ok")}
                onError={() => setStill("none")}
                className={cn(
                  "absolute inset-0 size-full object-contain",
                  live && "opacity-0",
                )}
                data-testid="preview-poster"
              />
            ))}
          {stage.can && shown.file && (
            <img
              data-raea-stage=""
              alt=""
              className={cn(
                "absolute inset-0 size-full object-contain",
                !live && "opacity-0",
              )}
              data-testid="preview-live"
            />
          )}
          {!live && !stage.error && (still === "none" || render) && (
            <span
              className="pointer-events-none absolute inset-0 grid place-items-center"
              data-testid="preview-building"
            >
              <span className="flex items-center gap-2 rounded-md border border-line bg-overlay/90 px-2.5 py-1 text-2xs text-ink-3">
                <span
                  className="size-1.5 animate-pulse rounded-full bg-accent"
                  aria-hidden
                />
                {render
                  ? "Rendering a still"
                  : shown.three
                    ? "Building the scene"
                    : "Opening"}
              </span>
            </span>
          )}
          {!live && still === "old" && stage.can && !stage.error && (
            <span
              className="pointer-events-none absolute top-2 left-2 rounded-md border border-line bg-overlay/90 px-2 py-0.5 text-2xs text-ink-3"
              data-testid="preview-earlier"
            >
              An earlier picture · opening it as it is now
            </span>
          )}
          <ObjectMenu surface="stage-part" acts={acts} asChild>
            <div
              className={cn("absolute inset-0", pointer)}
              style={
                plugin && run.cursor
                  ? { cursor: run.cursor }
                  : plugin && live
                    ? { cursor: "crosshair" }
                    : undefined
              }
              onContextMenu={onMenu}
              onPointerMove={onMove}
              onPointerDown={onDown}
              onPointerUp={onUp}
              onPointerCancel={() => (drag.current = null)}
              onPointerLeave={() => setHover(null)}
              onWheel={onWheel}
              onDoubleClick={() => mode === "orbit" && reset()}
              data-testid="preview-surface"
            >
              {out?.stage && (
                <span
                  className="pointer-events-none absolute rounded-[3px] ring-1 ring-accent/70"
                  style={boxStyle(out.stage, shown.size)}
                  data-testid="preview-hover"
                >
                  <span className="absolute bottom-full left-0 mb-0.5 max-w-48 truncate rounded-sm bg-accent px-1 text-[10px] leading-4 text-white">
                    {nameOf(out)}
                  </span>
                </span>
              )}
              {selected && at.box && (
                <span
                  className="pointer-events-none absolute rounded-[3px] ring-2 ring-accent"
                  style={boxStyle(at.box, shown.size)}
                  data-testid="preview-selected"
                />
              )}
              {(pins ?? []).map((p, i) => {
                const xy = at.pins[i];
                return xy ? (
                  <button
                    key={p.id}
                    type="button"
                    title={p.label}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => (e.stopPropagation(), onPin?.(p.id))}
                    className={cn(
                      "absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-stage bg-accent transition-[width,height] duration-150",
                      p.on && "size-4",
                    )}
                    style={{
                      left: `${(xy[0] / w) * 100}%`,
                      top: `${(xy[1] / h) * 100}%`,
                    }}
                    data-testid={`preview-pin-${p.id}`}
                  />
                ) : null;
              })}
              {plugin && <Marks marks={run.marks} />}
            </div>
          </ObjectMenu>
        </div>
        {stage.error && (
          <p
            className="absolute right-6 bottom-16 left-6 max-h-[40%] overflow-y-auto rounded-md border border-fail/40 bg-overlay px-3 py-2 text-xs text-fail"
            data-testid="preview-error"
          >
            {stage.error}
          </p>
        )}
        <Dock tools={dock} panel={run.panel} />
      </div>
      {/* a bar only with something in it: a still that opens live has none */}
      {(shown.timed || !stage.can || !!bar) && (
        <div
          className="flex h-11 shrink-0 items-center gap-2 border-t border-line px-3"
          data-testid="preview-bar"
        >
          {shown.timed && (
            <>
              <IconButton
                kit
                label={stage.playing ? "Pause" : "Play"}
                kbd="Space"
                onClick={() => stage.play(!stage.playing)}
                disabled={!live}
                why={live ? undefined : "Plays in the raea app"}
                data-testid="preview-play"
              >
                {stage.playing ? <Pause /> : <Play />}
              </IconButton>
              <span
                className={cn(
                  "min-w-0 flex-1",
                  !live && "pointer-events-none opacity-40",
                )}
              >
                <Fader
                  label="Time"
                  value={Math.min(stage.frame, shown.frames - 1)}
                  range={{
                    min: 0,
                    max: Math.max(1, shown.frames - 1),
                    step: 1,
                    default: 0,
                  }}
                  onChange={(f) => (stage.play(false), stage.seek(f))}
                  testid="preview-time"
                />
              </span>
              <span className="tabular shrink-0 text-right font-mono text-2xs whitespace-nowrap text-ink-3">
                {timecode(seconds, true)} / {timecode(total, true)}
              </span>
            </>
          )}
          {!shown.timed && !stage.can && (
            <span className="text-2xs text-ink-4">
              A still: it plays in the raea app
            </span>
          )}
          <span className="ml-auto flex items-center gap-1">{bar}</span>
        </div>
      )}
    </div>
  );
}

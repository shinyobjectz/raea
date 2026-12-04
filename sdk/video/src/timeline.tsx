// AbsoluteFill, Sequence, Series, Loop and Freeze (spec: "Sequence shifts time and limits it").
import { Children, Fragment, cloneElement, isValidElement, useContext, useRef, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { ClockContext, LocalTimeContext, TimeBaseContext, timeBase, useClockState, useLocalTime, type LocalTime, type TimeBase } from "@raea/app/clock";
// assets stays in raea until it moves to @raea/asset (docs/sdk.feature S1d)
import { isGeneratedAsset } from "@raea/asset/assets";
import { Audio, MediaEndContext, Video, type VideoProps } from "./media";
import { snapChains, type ClipSpan } from "./snap";

export interface AbsoluteFillProps {
  /** merged over the fill's own style (absolute, inset 0, a flex column) */
  style?: CSSProperties;
  /** Tailwind or CSS classes */
  className?: string;
  /** what fills it */
  children?: ReactNode;
  [attr: string]: unknown;
}

const FILL_BASE: CSSProperties = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  display: "flex",
  flexDirection: "column",
};

/** A box over the whole of its parent, laid out as a flex column; `style` is merged over that. The talking clips placed
 *  in it are moved off words first (snapPlaced). */
export function AbsoluteFill({ style, children, ...rest }: AbsoluteFillProps) {
  const fps = useContext(ClockContext)?.config.fps;
  return (
    <div {...rest} style={{ ...FILL_BASE, ...style }}>
      {fps ? snapPlaced(children, fps) : children}
    </div>
  );
}

/** Calls `f` on each <Video> element placed in `node` as an edit places its clips: through arrays, fragments,
 *  AbsoluteFill and plain elements, and Sequence, Series and Series.Sequence, whose lengths bound it (`len`, frames).
 *  A Video made inside a component of your own isn't reached: that component hasn't run yet. Answers the node with
 *  each Video `f` gave back, the same node where nothing changed. */
function placed(node: ReactNode, len: number, f: (el: ReactElement<VideoProps>, len: number) => ReactElement): ReactNode {
  if (Array.isArray(node)) {
    let changed = false;
    const out = node.map((c) => {
      const n = placed(c, len, f);
      changed ||= n !== c;
      return n;
    });
    return changed ? out : node;
  }
  if (!isValidElement(node)) return node;
  const t = node.type;
  const p = node.props as { children?: ReactNode; from?: number; durationInFrames?: number };
  if (t === Video) return f(node as ReactElement<VideoProps>, len);
  let inner = len;
  if (t === Sequence) inner = Math.min(p.durationInFrames ?? Infinity, len - (p.from ?? 0));
  else if (t === SeriesSequence) inner = p.durationInFrames ?? Infinity;
  else if (!(t === Fragment || t === AbsoluteFill || t === SeriesImpl || typeof t === "string")) return node;
  if (p.children === undefined) return node;
  const kids = placed(p.children, inner, f);
  return kids === p.children ? node : cloneElement(node as ReactElement<{ children?: ReactNode }>, { children: kids });
}

/** `children` with the talking clips placed in them moved off words (snap.ts): each <Video> found as an edit places
 *  it (`placed`), with sound at its own speed and no `snap` of its own, is moved in its take together with the clips
 *  of the same take that play on from it, and marked done (snap false), so a fill inside this one leaves it be. */
export function snapPlaced(children: ReactNode, fps: number): ReactNode {
  const found: { el: ReactElement<VideoProps>; span: ClipSpan }[] = [];
  const snappable = (v: VideoProps) =>
    v.snap === undefined && !v.muted && !v.loop && v.speedCurve === undefined && (v.playbackRate ?? 1) === 1 && typeof v.src === "string" && v.src !== "";
  placed(children, Infinity, (el, len) => {
    const v = el.props;
    if (snappable(v)) {
      const from = v.startFrom ?? v.trimBefore ?? 0;
      const end = v.endAt ?? v.trimAfter;
      found.push({ el, span: { src: v.src, in: from / fps, out: Math.min(end ?? Infinity, from + len) / fps } });
    }
    return el;
  });
  if (!found.length) return children;
  const by = snapChains(found.map((x) => x.span), 1.01 / fps, (i) => found[i].el.props.name ?? found[i].span.src.split("/").pop()!);
  const moved = new Map(found.map((x, i) => [x.el, by[i]]));
  return placed(children, Infinity, (el) => {
    const d = moved.get(el);
    if (d === undefined) return el;
    if (d === 0) return cloneElement(el, { snap: false });
    const v = el.props;
    const from = v.startFrom ?? v.trimBefore ?? 0;
    const end = v.endAt ?? v.trimAfter;
    return cloneElement(el, {
      snap: false,
      startFrom: from + d * fps,
      endAt: end === undefined ? undefined : end + d * fps,
      trimBefore: undefined,
      trimAfter: undefined,
      "data-raea-snapped": d,
    } as Partial<VideoProps>);
  });
}

export type SequenceLayout = "absolute-fill" | "none";

export interface SequenceProps {
  /** the parent frame its frame 0 falls on (0) */
  from?: number;
  /** how many frames it shows its children (forever by default) */
  durationInFrames?: number;
  /** its label in the timeline and the render manifest (`data-sequence`) */
  name?: string;
  /** "absolute-fill" (default) wraps the children in a full-size box; "none" adds no box */
  layout?: SequenceLayout;
  /** the width its children see, px (the parent's by default) */
  width?: number;
  /** the height its children see, px (the parent's by default) */
  height?: number;
  /** the wrapping box's style */
  style?: CSSProperties;
  /** the wrapping box's classes */
  className?: string;
  /** what plays in it, at its own local time */
  children?: ReactNode;
}

function checkDuration(owner: string, d: number): void {
  if (d === Infinity) return;
  if (!Number.isInteger(d) || d < 0) {
    throw new RangeError(`${owner}: durationInFrames must be a whole number of frames (0 or more) or Infinity, got ${d}`);
  }
}

function checkFinite(owner: string, name: string, v: number): void {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new RangeError(`${owner}: ${name} must be a finite number, got ${v}`);
}

/** Wraps children in the box a layout asks for, under a new local time. */
function Shifted(props: {
  owner: string;
  time: LocalTime;
  base: TimeBase;
  layout: SequenceLayout;
  style?: CSSProperties;
  className?: string;
  label?: string;
  /** the composition frame after its last, when it ends (`raea world`'s Shot, docs/direction.feature DR1) */
  end?: number;
  /** the composition frame its media stops at, when not `end` (a Loop pass's end): a fadeOut ends there */
  stops?: number;
  children?: ReactNode;
}) {
  const { owner, time, base, layout, style, className, label, end, stops = end, children } = props;
  if (layout !== "absolute-fill" && layout !== "none") {
    throw new RangeError(`${owner}: layout must be "absolute-fill" or "none", got "${layout}"`);
  }
  if (layout === "none" && (style !== undefined || className !== undefined)) {
    throw new Error(`${owner}: style and className need a box, so they can't be used with layout="none"`);
  }
  // layout "none": the children as they are (a Fragment around them was one more element a frame for each Sequence).
  // data-raea-start: the box's absolute start frame, where the engine runs its CSS animations from (so a frame comes
  // out the same rendered alone or after the ones before it)
  const inner =
    layout === "absolute-fill" ? (
      <AbsoluteFill style={style} className={className} data-sequence={label} data-raea-start={time.origin} data-raea-end={end}>
        {children}
      </AbsoluteFill>
    ) : (
      children
    );
  return (
    <TimeBaseContext.Provider value={base}>
      <LocalTimeContext.Provider value={time}>{stops === undefined ? inner : <StopsAt end={stops}>{inner}</StopsAt>}</LocalTimeContext.Provider>
    </TimeBaseContext.Provider>
  );
}

/** Media under it stops at composition frame `end`, or sooner where an outer one does (media.tsx fadedOut) */
function StopsAt(props: { end: number; children?: ReactNode }) {
  const outer = useContext(MediaEndContext);
  return <MediaEndContext.Provider value={Math.min(outer, props.end)}>{props.children}</MediaEndContext.Provider>;
}

/** The same LocalTime object as last render when nothing in it changed (a Freeze's subtree, a held frame). */
function useStableTime(frame: number, origin: number, width: number, height: number, duration: number): LocalTime {
  const r = useRef<LocalTime | null>(null);
  const p = r.current;
  if (p && p.frame === frame && p.origin === origin && p.width === width && p.height === height && p.duration === duration) return p;
  return (r.current = { frame, origin, width, height, duration });
}

/** Sequences retimed as the piece plays, by their `name`: a timeline's edit on the stage before the file it wrote is
 *  opened again (docs/timeline.feature TL13a). Their `from` and `durationInFrames` here stand over the written ones. */
const retimed = new Map<string, { from: number; durationInFrames: number }>();

/** The sequences retimed now, by name (none: all as written). What the stage's props carry as `__raeaSequences`. */
export function retime(by: unknown): void {
  retimed.clear();
  if (!by || typeof by !== "object") return;
  for (const [name, t] of Object.entries(by as Record<string, { from?: unknown; durationInFrames?: unknown }>)) {
    const from = Number(t?.from), durationInFrames = Number(t?.durationInFrames);
    if (Number.isFinite(from) && Number.isInteger(durationInFrames) && durationInFrames >= 0) retimed.set(name, { from, durationInFrames });
  }
}

/** Shifts time by `from` and shows its children only for `durationInFrames` frames. */
export function Sequence(props: SequenceProps) {
  // (looked up only while something is retimed: a game renders hundreds of sound cues a frame)
  const over = retimed.size && props.name !== undefined ? retimed.get(props.name) : undefined;
  const { from = 0, durationInFrames = Infinity } = over ?? props;
  const { name, layout = "absolute-fill", width, height, style, className } = props;
  checkFinite("Sequence", "from", from);
  checkDuration("Sequence", durationInFrames);
  const parent = useLocalTime("Sequence");
  const pbase = useContext(TimeBaseContext);
  const r = useRef<LocalTime | null>(null);
  const f = parent.frame;
  if (durationInFrames === 0 || f < from || f >= from + durationInFrames) return null;
  // a sound cue (a game's: a Sequence without an end around one generated sound) whose sound has ended: <Audio> would
  // give nothing, by the same rule (media.tsx), so nothing is rendered for it at all. Every cue a game ever played
  // stayed rendered each frame, ~1 KB of garbage a frame apiece (lightspeed Z3: 39 of pong's 48 KB a frame)
  const c = props.children as any;
  if (isValidElement(c) && c.type === Audio) {
    const a = c.props as any;
    if (isGeneratedAsset(a.src) && !a.loop && a.endAt === undefined && a.trimAfter === undefined) {
      const rate = a.playbackRate ?? 1;
      if (rate > 0 && ((a.startFrom ?? a.trimBefore ?? 0) + (f - from) * rate) / useClockState("Sequence").config.fps >= a.src.seconds) return null;
    }
  }
  // (checked without arrays: a game's sound cues are Sequences, hundreds rendered a frame)
  if (width !== undefined && (!Number.isInteger(width) || width <= 0)) throw new RangeError(`Sequence: width must be a positive integer, got ${width}`);
  if (height !== undefined && (!Number.isInteger(height) || height <= 0)) throw new RangeError(`Sequence: height must be a positive integer, got ${height}`);
  const p = r.current;
  const w = width ?? parent.width;
  const h = height ?? parent.height;
  // its length: its own, cut where its parent's ends (unbounded, what's left of the parent's)
  const d = Math.min(durationInFrames, parent.duration - from);
  const time: LocalTime =
    p && p.frame === f - from && p.origin === parent.origin + from && p.width === w && p.height === h && p.duration === d
      ? p
      : (r.current = { frame: f - from, origin: parent.origin + from, width: w, height: h, duration: d });
  const base = timeBase(pbase.origin + from, pbase.freeze === null ? null : pbase.freeze - from);
  // no box: the new time around the children here, as Shifted would put it (a game's sound cues, a component less each)
  if (layout === "none" && style === undefined && className === undefined) {
    return (
      <TimeBaseContext.Provider value={base}>
        <LocalTimeContext.Provider value={time}>{durationInFrames === Infinity ? props.children : <StopsAt end={time.origin + durationInFrames}>{props.children}</StopsAt>}</LocalTimeContext.Provider>
      </TimeBaseContext.Provider>
    );
  }
  return (
    <Shifted owner="Sequence" time={time} base={base} layout={layout} style={style} className={className} label={name} end={durationInFrames === Infinity ? undefined : time.origin + durationInFrames}>
      {props.children}
    </Shifted>
  );
}

export interface SeriesSequenceProps extends Omit<SequenceProps, "from" | "layout"> {
  /** frames from the previous slot's end to this one's start (0); negative overlaps */
  offset?: number;
}

/** A slot in a Series; it only has meaning as a direct child of <Series>. */
function SeriesSequence(_props: SeriesSequenceProps): ReactElement {
  throw new Error("Series.Sequence must be a direct child of <Series>");
}

function flatten(children: ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  Children.forEach(children, (child) => {
    if (isValidElement(child) && child.type === Fragment) {
      out.push(...flatten((child.props as { children?: ReactNode }).children));
    } else if (child !== null && child !== undefined && typeof child !== "boolean") {
      out.push(child);
    }
  });
  return out;
}

export interface SeriesProps {
  /** the Series.Sequence slots, played back to back */
  children?: ReactNode;
}

/** Plays its Series.Sequence children back to back, each shifted by its own offset; the talking clips in them are moved
 *  off words first (snapPlaced). */
function SeriesImpl({ children: given }: SeriesProps) {
  const fps = useContext(ClockContext)?.config.fps;
  const children = fps ? snapPlaced(given, fps) : given;
  const slots = flatten(children);
  let start = 0;
  const placed: ReactNode[] = [];
  slots.forEach((child, i) => {
    if (!isValidElement(child) || child.type !== SeriesSequence) {
      throw new Error(`Series: child ${i + 1} is not a <Series.Sequence>; only those may go inside a Series`);
    }
    const { offset = 0, durationInFrames, children: slotChildren, ...rest } = child.props as SeriesSequenceProps;
    checkFinite("Series.Sequence", "offset", offset);
    if (durationInFrames === undefined || durationInFrames === Infinity) {
      if (i !== slots.length - 1) {
        throw new RangeError(`Series: only the last Series.Sequence may be unbounded, but child ${i + 1} is`);
      }
    }
    const d = durationInFrames ?? Infinity;
    checkDuration("Series.Sequence", d);
    const from = start + offset;
    placed.push(
      <Sequence key={child.key ?? i} {...rest} from={from} durationInFrames={d} layout="absolute-fill">
        {slotChildren}
      </Sequence>,
    );
    start = from + d;
  });
  return <Fragment>{placed}</Fragment>;
}

export const Series = Object.assign(SeriesImpl, { Sequence: SeriesSequence });

export interface LoopProps {
  /** the length of one loop, in frames */
  durationInFrames: number;
  /** how many times it plays (forever by default) */
  times?: number;
  /** its label in the timeline and the render manifest */
  name?: string;
  /** "absolute-fill" (default) or "none", as a Sequence's */
  layout?: SequenceLayout;
  /** the wrapping box's style */
  style?: CSSProperties;
  /** the wrapping box's classes */
  className?: string;
  /** what loops */
  children?: ReactNode;
}

/** Repeats its children every `durationInFrames` frames, `times` times (forever by default). */
export function Loop(props: LoopProps) {
  const { durationInFrames, times = Infinity, name, layout = "absolute-fill", style, className } = props;
  if (!Number.isInteger(durationInFrames) || durationInFrames <= 0) {
    throw new RangeError(`Loop: durationInFrames must be a positive integer, got ${durationInFrames}`);
  }
  if (times !== Infinity && (!Number.isInteger(times) || times < 0)) {
    throw new RangeError(`Loop: times must be a non-negative integer or Infinity, got ${times}`);
  }
  const parent = useLocalTime("Loop");
  const pbase = useContext(TimeBaseContext);
  const r = useRef<LocalTime | null>(null);
  const f = parent.frame;
  if (f < 0 || f >= times * durationInFrames) return null;
  const pass = Math.floor(f / durationInFrames);
  const lf = f - pass * durationInFrames;
  const lo = parent.origin + pass * durationInFrames;
  const p = r.current;
  // its children's length is one pass
  const time: LocalTime =
    p && p.frame === lf && p.origin === lo && p.width === parent.width && p.height === parent.height && p.duration === durationInFrames
      ? p
      : (r.current = { frame: lf, origin: lo, width: parent.width, height: parent.height, duration: durationInFrames });
  const base = timeBase(pbase.origin + pass * durationInFrames, pbase.freeze === null ? null : pbase.freeze - pass * durationInFrames);
  return (
    <Shifted owner="Loop" time={time} base={base} layout={layout} style={style} className={className} label={name} stops={lo + durationInFrames}>
      {props.children}
    </Shifted>
  );
}

export interface FreezeProps {
  /** the frame its children see, whatever the parent's frame */
  frame: number;
  /** what's held */
  children?: ReactNode;
}

/** Shows its children as they are at `frame`, whatever the parent's frame. */
export function Freeze(props: FreezeProps) {
  checkFinite("Freeze", "frame", props.frame);
  const parent = useLocalTime("Freeze");
  const pbase = useContext(TimeBaseContext);
  const time = useStableTime(props.frame, parent.origin, parent.width, parent.height, parent.duration);
  return (
    <TimeBaseContext.Provider value={timeBase(pbase.origin, props.frame)}>
      <LocalTimeContext.Provider value={time}>{props.children}</LocalTimeContext.Provider>
    </TimeBaseContext.Provider>
  );
}

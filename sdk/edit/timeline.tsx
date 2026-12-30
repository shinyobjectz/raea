// The cut in a scene, and what's tied to it. Things are tied to words, stretches of a source or picks, and where those
// are in the finished video is asked of the cut each time: nobody writes it down.
import { For } from "solid-js";
import { Part, useFrame } from "../index";
import { pixels, world, type VideoProps } from "../scene";
import type { Shader, Values } from "../shader";
import type { Loaded } from "./commands";
import { type Cut as Worked, end, onFrames, plays, RATE, sourceAt, spans } from "./cut";
import { type Box, type Spot, spot, turns } from "./look";

export const project = (): Loaded => {
  const p = (globalThis as any).raea?.project;
  if (!p) throw new Error("this needs a project with footage in it: raea add FILE");
  return p;
};
const frame = (samples: number) => Math.ceil((samples * world.fps) / RATE - 1e-6);
/** Puts the cut on the film's frames, and says how many it takes. */
export function cutFrames(fps: number) {
  const p = project();
  p.cut = onFrames(p.cut, fps);
  return Math.round((p.cut.length * fps) / RATE);
}

type Placed = Pick<VideoProps, "position" | "zoom" | "origin">;
/** What the frame is on: whoever is talking, or a thing by name ("dog"), kept in the middle as it moves with `follow`. */
export type Framing = Placed & { on?: string; follow?: boolean };
export type Now = {
  pick: number;
  source: number /** in the source's own time */;
  seconds: number /** how many times this pick has been cut into by now */;
  jump: number;
};
/** How to hold a stretch so whoever it's about is in it: in the middle, their eyes a third of the way down, as far as the
 *  footage reaches. A zoom goes in on them. */
function about(who: Box | undefined, [w, h]: [number, number], [W, H]: [number, number]): Placed {
  if (!who) return {};
  const k = Math.max(W / w, H / h),
    within = (n: number) => Math.min(Math.max(n, 0), 1),
    spare = (at: number, all: number, box: number, want: number) =>
      all * k - box > 1 ? within((at * all * k - box * want) / (all * k - box)) : 0.5;
  const x = spare(who.x, w, W, 0.5),
    y = spare(who.y, h, H, 0.36);
  return {
    position: [x, y],
    origin: [
      within((who.x * w * k - x * (w * k - W)) / W),
      within((who.y * h * k - y * (h * k - H)) / H),
    ],
  };
}
/** Where something is at a moment, with the shake of being looked at now and then taken out. */
function along(s: Spot | undefined, at: number): Box | undefined {
  if (!s || s.path.length < 2) return s;
  const sum = { x: 0, y: 0, w: 0, h: 0 };
  let all = 0;
  for (const p of s.path) {
    const near = Math.exp(-(((p.at - at) / (0.5 * RATE)) ** 2) / 2) + 1e-9;
    all += near;
    for (const k of ["x", "y", "w", "h"] as const) sum[k] += p[k] * near;
  }
  return { x: sum.x / all, y: sum.y / all, w: sum.w / all, h: sum.h / all };
}
/** The footage and its sound, as cut. It's framed on whoever is talking; what `frame` says goes over that, for the whole
 *  cut or asked at each moment. */
export function Cut(props: {
  frame?: Framing | ((now: Now) => Framing);
  volume?: number;
  style?: VideoProps["style"] /** on the footage alone, under everything else */;
  shader?: Shader;
  values?: Values | ((now: Now) => Values);
}) {
  const { cut, files } = project(),
    at = useFrame();
  const pictures = cut.pictures
    .map((p) => ({ ...p, first: frame(p.start), frames: frame(end(p)) - frame(p.start) }))
    .filter((p) => p.frames > 0 && files.get(p.source)!.width);
  const talks = turns(pictures, (id) => files.get(id)!);
  // where one part carries straight on from another there's no cut to hear
  const heard = cut.parts.reduce<typeof cut.parts>((l, p) => {
    const last = l.at(-1);
    if (last && last.source === p.source && last.to === p.from) last.to = p.to;
    else l.push({ ...p });
    return l;
  }, []);
  return (
    <>
      <For each={heard}>
        {(p) => {
          const pick = cut.picks.find((k) => k.id === p.pick)!,
            first = Math.floor((p.start * world.fps) / RATE);
          return (
            <Part from={first} frames={Math.ceil((end(p) * world.fps) / RATE) - first}>
              <sound
                voice
                volume={props.volume}
                src={files.get(p.source)!.path}
                stretch={{
                  at: p.start,
                  from: p.from,
                  to: p.to,
                  whole: [Math.min(pick.from, p.from), Math.max(pick.to, p.to)],
                }}
              />
            </Part>
          );
        }}
      </For>
      <For each={pictures}>
        {(p, i) => {
          const file = files.get(p.source)!,
            inside = p.from + (p.first * RATE) / world.fps - p.start,
            jump = cut.pictures.filter((q) => q.pick === p.pick && q.start < p.start).length;
          const size: [number, number] = [
              pixels(props.style?.width, world.W),
              pixels(props.style?.height, world.H),
            ],
            talk = talks[i()];
          const time = () => inside + ((at() - p.first) * RATE) / world.fps,
            asked = (): Now => ({ pick: p.pick, source: p.source, seconds: time() / RATE, jump });
          const held = (): Placed => {
            const now = time(),
              { on, follow, ...rest } =
                (typeof props.frame === "function" ? props.frame(asked()) : props.frame) ?? {},
              who = (talk.find((t) => now < t.to) ?? talk.at(-1))?.who,
              spotted = on ? (spot(file.things, on, p.from, p.to) ?? who) : who;
            return {
              ...about(follow ? along(spotted, now) : spotted, [file.width, file.height], size),
              ...rest,
            };
          };
          return (
            <Part from={p.first} frames={i() === pictures.length - 1 ? Infinity : p.frames}>
              <video
                src={file.path}
                start={inside / RATE}
                volume={0}
                position={held().position}
                zoom={held().zoom}
                origin={held().origin}
                style={props.style}
                shader={props.shader}
                values={typeof props.values === "function" ? props.values(asked()) : props.values}
              />
            </Part>
          );
        }}
      </For>
    </>
  );
}

/** When a pick is on: from its first part to its last. */
const showing = (cut: Worked, pick: number): [number, number][] => {
  const all = cut.picks.find((k) => k.id === pick)?.over ? cut.pictures : cut.parts,
    l = all.filter((p) => p.pick === pick);
  return l.length ? [[l[0].start, end(l.at(-1)!)]] : [];
};
export type Shown = { from: number; frames: number; text: string };
/** When something is on, in frames, once for every time it is: "212" or "212-240" for words, "212-" from a word to the end
 *  of its pick, "s2:1.5-4" for seconds of a source, "p7" for a pick. */
export function when(of: string): Shown[] {
  const { cut, named } = project(),
    n = named(of),
    out: { from: number; to: number; text: string }[] = [];
  if (n.ids) {
    const ids = new Set(n.ids);
    let was = -2;
    cut.words.filter(plays).forEach((w, i) => {
      if (!ids.has(w.id)) return;
      const last = out.at(-1),
        to = n.on ? showing(cut, w.pick)[0][1] : w.to;
      if (last && was === i - 1) {
        last.to = to;
        last.text += ` ${w.text}`;
      } else out.push({ from: w.from, to, text: w.text });
      was = i;
    });
  } else
    for (const [from, to] of n.pick
      ? showing(cut, n.pick)
      : n.spans.flatMap((r) => spans(cut.parts, r)).sort((a, b) => a[0] - b[0])) {
      const last = out.at(-1);
      if (last && last.to >= from) last.to = Math.max(to, last.to);
      else out.push({ from, to, text: of });
    }
  return out.map(({ from, to, text }) => ({
    from: frame(from),
    frames: Math.max(1, frame(to) - frame(from)),
    text,
  }));
}
/** There for as long as something is on, with its own clock, `before` seconds early and `after` seconds more; one
 *  that lasts to the end of the cut lasts to the end of the film. If what it's
 *  tied to has been cut the render stops and says so, unless it's `optional`. */
export function During(props: {
  of: string;
  before?: number;
  after?: number;
  optional?: boolean;
  children: any;
}) {
  const shown = when(props.of),
    last = cutFrames(world.fps);
  world.ties.push({
    of: props.of,
    shown,
    lost: !shown.length && !props.optional ? project().gone(props.of) : undefined,
  });
  return (
    <For each={shown}>
      {(s) => {
        const from = Math.max(0, s.from - Math.round((props.before ?? 0) * world.fps)),
          end = s.from + s.frames,
          to = end >= last ? Infinity : end + Math.round((props.after ?? 0) * world.fps);
        return (
          <Part from={from} frames={to - from}>
            {props.children}
          </Part>
        );
      }}
    </For>
  );
}

export type Line = {
  text: string;
  words: { id: number; text: string; from: number; to: number }[];
  pick: number /** where it starts, in its source's own time */;
  source: number;
  seconds: number;
  frames: number;
};
/** So that `raea check` knows a caption from other words. */
const marked = (el: any) => {
  if (el?.el) el.caption = true;
  return el;
};
/** What's said, a line at a time: a new one after a pause, a full stop, or a cut to somewhere else, and otherwise of up to
 *  `words` words, shared out so none is left alone. A line stays `after` seconds more, but never into the next shot. */
export function Captions(props: {
  words?: number;
  pause?: number;
  after?: number;
  of?: string;
  children: (line: Line) => any;
}) {
  const { cut } = project(),
    only = props.of ? when(props.of) : undefined,
    most = Math.max(1, props.words ?? 5),
    ends = (w: { text: string }, by: RegExp) => by.test(w.text);
  const words = cut.words
      .filter(plays)
      .map((w) => ({ ...w, first: frame(w.from), last: Math.max(frame(w.from) + 1, frame(w.to)) }))
      .filter((w) => !only || only.some((o) => w.first >= o.from && w.first < o.from + o.frames)),
    groups: (typeof words)[] = [];
  words.forEach((w, i) => {
    const was = words[i - 1];
    if (
      !was ||
      was.pick !== w.pick ||
      (w.from - was.to) / RATE > (props.pause ?? 0.4) ||
      ends(was, /[.!?…]["”']?$/)
    )
      groups.push([w]);
    else groups.at(-1)!.push(w);
  });
  const lines = groups.flatMap((g) => {
    const at: (typeof words)[] = [[]];
    g.forEach((w, i) => {
      at.at(-1)!.push(w);
      if (at.at(-1)!.length > 2 && ends(w, /[,;:]$/) && g.length - i > 2) at.push([]);
    });
    return at.flatMap((l) => {
      const n = Math.ceil(l.length / most);
      return Array.from({ length: n }, (_, k) =>
        l.slice(Math.round((k * l.length) / n), Math.round(((k + 1) * l.length) / n)),
      );
    });
  });
  const shown = lines.map((l, i) => {
    const from = l[0].first,
      shot = cut.parts.findLast((p) => p.pick === l[0].pick)!,
      to = Math.min(
        lines[i + 1]?.[0].first ?? Infinity,
        l.at(-1)!.last + Math.round((props.after ?? 0.25) * world.fps),
        frame(end(shot)),
      );
    return {
      text: l.map((w) => w.text).join(" "),
      words: l.map((w) => ({ id: w.id, text: w.text, from: w.first - from, to: w.last - from })),
      pick: l[0].pick,
      source: l[0].source,
      seconds: sourceAt(cut, l[0].from)!.at / RATE,
      from,
      frames: Math.max(1, to - from),
    };
  });
  return (
    <For each={shown}>
      {(l) => (
        <Part from={l.from} frames={l.frames}>
          {marked(props.children(l))}
        </Part>
      )}
    </For>
  );
}

/** How loud the footage is at this frame, 0 to 1. */
export function useLoudness() {
  const f = useFrame(),
    { cut, files } = project();
  return () => {
    const here = sourceAt(cut, Math.round((world.frame * RATE) / world.fps));
    f();
    if (!here) return 0;
    const { level } = files.get(here.part.source)!,
      i = Math.floor(here.at / 240);
    let sum = 0,
      n = 0;
    for (let k = i - 3; k <= i + 3; k++)
      if (level[k] !== undefined) {
        sum += level[k];
        n++;
      }
    return n ? Math.min(Math.max((sum / n + 55) / 45, 0), 1) : 0;
  };
}

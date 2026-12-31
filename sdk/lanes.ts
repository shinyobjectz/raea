// What a film is made of, for its timeline: the words, the footage and pictures, and the sounds in it, each by a name and
// from when to when it's there. It's read off the film as it's run through before it's drawn.
import { probe } from "./ffmpeg.ts";
import type { Bar } from "./live";
import { basename } from "./path.ts";
import { type El, type Heard, world } from "./scene";

/** What only changes how some of a line looks. */
const INLINE = /^(#|span|b|i|em|strong|a|small|mark|u|br)$/;
/** A line without its numbers: one that counts is the same line all along. */
const still = (name: string) => name.replace(/\d+([.,]\d+)*/g, "0");
/** What's there for less than this is on its way to being something else, as words are while they're typed. */
const BRIEF = 0.25;
const hidden = ({ props: { style } }: El) =>
  style?.display === "none" ||
  style?.visibility === "hidden" ||
  Number(style?.opacity ?? 1) <= 0.01;
const text = (el: El): string =>
  hidden(el) ? "" : (el.text ?? el.children.map(text).join(" ")).replace(/\s+/g, " ");
/** The lines on a page, each as the one element that has all of it, though each of its words may have an element too. */
function* lines(el: El): Generator<[El, string]> {
  if (hidden(el)) return;
  const kids = el.children.filter((c) => !hidden(c)),
    words = kids.map((c) => text(c).trim()).filter(Boolean);
  if (!words.length) return;
  if (
    kids.every((c) => INLINE.test(c.el)) ||
    (words.length > 1 && words.every((w) => !w.includes(" ")))
  )
    yield [el, words.join(" ")];
  else for (const c of kids) yield* lines(c);
}
function* pictures(el: El): Generator<[El, string]> {
  if (hidden(el)) return;
  if (el.el === "img" && typeof el.props.src === "string" && !el.props.src.startsWith("data:"))
    yield [el, basename(el.props.src)];
  for (const c of el.children) yield* pictures(c);
}

/** Looks at a film a frame at a time, as it's run through. */
export function lanes() {
  const bars: Bar[] = [],
    open = new Map<object, Bar>(),
    long = new Map<Bar, Heard>();
  const is = (of: object, lane: Bar["lane"], name: string) => {
    const f = world.frame;
    let had = open.get(of);
    // a film may make a thing anew with each frame: it's still the one that was there
    if (had?.to !== f && had?.to !== f + 1)
      for (const [was, b] of open)
        if (b.to === f && b.lane === lane && still(b.name) === still(name)) {
          open.delete(was);
          open.set(of, (had = b));
          break;
        }
    if (had?.to === f) {
      had.to = f + 1;
      if (had.name === name) return had;
      if (
        name.startsWith(had.name) ||
        still(name) === still(had.name) ||
        had.to - had.from <= BRIEF * world.fps
      ) {
        had.name = name;
        return had;
      }
      // it says something else from here on
      had.to = f;
    }
    const bar = { lane, name, from: f, to: f + 1 };
    open.set(of, bar);
    bars.push(bar);
    return bar;
  };
  return {
    see() {
      for (const [of, b] of open) if (b.to < world.frame) open.delete(of);
      const footage = new Set<object>();
      for (const c of world.clips) {
        footage.add(c.props);
        is(c, "picture", basename(c.props.src));
      }
      for (const { el } of world.surfaces) {
        for (const [of, name] of lines(el)) is(of, "words", name);
        for (const [of, name] of pictures(el)) is(of, "picture", name);
      }
      // footage has its own sound with it
      for (const h of world.sounds)
        if (!footage.has(h.props)) {
          const { src } = h.props;
          long.set(is(h, "sound", typeof src === "string" ? basename(src) : "Music"), h);
        }
    },
    /** All of it, in the order it comes. A sound is over when its file is, however long it's held. */
    async all() {
      await Promise.all(
        [...long].map(async ([bar, { props }]) => {
          if (typeof props.src !== "string" || props.loop || props.stretch) return;
          const is = await probe(props.src).catch(() => {});
          if (is?.seconds)
            bar.to = Math.min(
              bar.to,
              bar.from + Math.max(1, Math.ceil((is.seconds - (props.start ?? 0)) * world.fps)),
            );
        }),
      );
      return bars.map((b) => ({ ...b, name: b.name.slice(0, 80) }));
    },
  };
}

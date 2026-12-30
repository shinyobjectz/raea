// Plays a video that's still being made. The server says what the film is, and the page draws it itself. Where it can't, or
// not fast enough, the server makes it in pieces: they go into the picture as they come, and one that has changed takes the
// old one's place while it plays.
import { HOME } from "./api.ts";
import type { Bar, Heard, Piece } from "../sdk/live.ts";
import { type Site, unpack } from "../sdk/player/player.ts";
import { type Drawn, drawn, draws, type Says } from "./drawn.ts";

export type State = {
  /** what the video element plays: nothing yet, if it couldn't be made since it was opened */
  url: string;
  /** how long it is, in seconds */
  length: number;
  /** the stretches that are there as they are now, in seconds */
  ready: [from: number, to: number][];
  /** what it's made of, in seconds */
  bars?: Bar[];
  /** nothing's left to make */
  done: boolean;
  /** the page draws it itself, so there's nothing to wait for */
  drawn?: Drawn;
  wrong?: string;
};
/** Seconds kept ahead of what's playing, and behind it: a browser holds only so much. */
const AHEAD = 24,
  BEHIND = 8;

/** Fills a video element for as long as it's watched, and says how far it is: nothing, while there's no film to make. Gives
 *  what ends that. */
export function live(
  video: HTMLVideoElement,
  { space, project, of }: { space: string; project: string; of: string },
  say: (is: State | undefined) => void,
  /** where it's drawn, and who hears how that goes */
  into: HTMLElement,
  says: Omit<Says, "fails">,
) {
  const Source = (globalThis as any).ManagedMediaSource ?? globalThis.MediaSource;
  // a browser that can't be given a video in parts shows the last one that was made
  if (!Source) return () => {};
  const media: MediaSource = new Source(),
    at = `${HOME}api/${encodeURIComponent(space)}`,
    asks = `project=${encodeURIComponent(project)}&in=${encodeURIComponent(of)}`,
    heard = new EventSource(`${at}/live?${asks}`),
    /** what's made, by name */
    there = new Set<string>(),
    /** what's in the picture, by where it begins */
    has = new Map<number, Piece>();
  let film: Extract<Heard, { film: any }>["film"] | undefined,
    picture: SourceBuffer | undefined,
    sound: SourceBuffer | undefined,
    sounds = "",
    state: State = { url: "", length: 0, ready: [], done: false },
    busy = false,
    over = false;
  const opened = new Promise((go) => media.addEventListener("sourceopen", go, { once: true })),
    url = URL.createObjectURL(media);
  // an iPhone streams to nothing else meanwhile
  video.disableRemotePlayback = true;

  const tell = (more: Partial<State> = {}) => {
      const ready: State["ready"] = [];
      for (const p of film?.pieces ?? []) {
        if (!there.has(p.name)) continue;
        const [from, to] = [p.from / film!.fps, p.to / film!.fps];
        if (ready.at(-1)?.[1] === from) ready.at(-1)![1] = to;
        else ready.push([from, to]);
      }
      state = { ...state, ...more, ready };
      say(state);
    },
    /** One change to what a buffer holds, to its end. */
    does = async (b: SourceBuffer, change: () => void) => {
      const ended = new Promise((go) => b.addEventListener("updateend", go, { once: true }));
      change();
      await ended;
    },
    bytes = async (name: string) => {
      const r = await fetch(`${at}/pieces/${name}`);
      if (!r.ok) throw new Error("A part of it didn’t come. Open it again.");
      return r.arrayBuffer();
    },
    /** the kind of H.264 it is, as the piece itself says */
    kind = (piece: ArrayBuffer) => {
      const b = new Uint8Array(piece, 0, Math.min(piece.byteLength, 4096)),
        i = b.findIndex(
          (_, i) => b[i] === 97 && b[i + 1] === 118 && b[i + 2] === 99 && b[i + 3] === 67,
        );
      return [...b.subarray(i + 5, i + 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
    };
  /** The piece that's wanted most: the one that's playing, then those after it. */
  const wanted = () => {
    const now = video.currentTime,
      { fps, pieces } = film!;
    return pieces.find((p) => {
      const is = has.get(p.from);
      return (
        p.to / fps > now &&
        p.from / fps < now + AHEAD &&
        there.has(p.name) &&
        !(is?.name === p.name && is.to === p.to)
      );
    });
  };
  /** Fits the length, which can't be less than what's held. */
  const fits = async () => {
    const long = film!.pieces.at(-1)!.to / film!.fps;
    if (long === media.duration) return;
    if (long < media.duration)
      for (const b of [picture, sound])
        if (b?.buffered.length) await does(b, () => b.remove(long, Infinity));
    for (const [from, p] of has) if (p.to / film!.fps > long) has.delete(from);
    media.duration = long;
  };
  let engine = "",
    newest = 0,
    own: Drawn | undefined;
  /** Leaves it to the pieces, from where it was. */
  const undraw = () => {
    own?.end();
    own = undefined;
    if (state.drawn) tell({ drawn: undefined });
    void fill();
  };
  async function draw(n: number) {
    newest = n;
    if (!draws()) return;
    const r = n ? await fetch(`${at}/live/film?${asks}`).catch(() => undefined) : undefined,
      site: Site | undefined = r?.ok ? JSON.parse(await r.text(), unpack) : undefined;
    if (over || n !== newest) return;
    // one that's been asked for too late has another coming after it
    if (n && !site) return;
    if (!site) return undraw();
    if (own && engine !== site.engine) undraw();
    engine = site.engine;
    const first = !own,
      d = (own ??= drawn(into, site, { ...says, fails: undraw }));
    try {
      await d.load(site, first ? video.currentTime : undefined);
      if (own === d) tell({ url, drawn: d, length: d.duration, wrong: undefined });
    } catch {
      // never the last one for this one: the pieces have what it is, and the server says what's wrong
      if (own === d) undraw();
    }
  }
  async function fill() {
    if (busy || over || own || !film) return;
    busy = true;
    try {
      await opened;
      while (!over && !own) {
        const p = wanted(),
          b = p && (await bytes(p.name));
        if (!picture) {
          if (!b) break;
          // both have to be known of before either has anything in it
          picture = media.addSourceBuffer(`video/mp4; codecs="avc1.${kind(b)}"`);
          if (film.sound) sound = media.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
        }
        if (sound && film.sound && film.sound !== sounds && there.has(film.sound)) {
          const { sound: name } = film,
            all = await bytes(name);
          if (sounds) await does(sound, () => sound!.remove(0, Infinity));
          await does(sound, () => sound!.appendBuffer(all));
          sounds = name;
        }
        if (!p || !b) break;
        // it may be another film by now
        if (!film.pieces.some((q) => q.from === p.from && q.name === p.name)) continue;
        const { fps } = film,
          [from, to] = [p.from / fps, p.to / fps];
        await fits();
        const old = video.currentTime - BEHIND;
        if (old > 1 && picture.buffered.length && picture.buffered.start(0) < old - 4) {
          await does(picture, () => picture!.remove(0, old));
          for (const [k, q] of has) if (q.from / fps < old) has.delete(k);
        }
        picture.timestampOffset = from;
        await does(picture, () => picture!.appendBuffer(b));
        for (const [k, q] of has) if (q.from < p.to && q.to > p.from) has.delete(k);
        has.set(p.from, p);
        // a browser shows nothing of what comes where it stands until it's moved
        if (video.paused && video.currentTime >= from && video.currentTime < to)
          video.currentTime = Math.max(from, video.currentTime);
      }
    } catch (e: any) {
      if (!over) tell({ wrong: e.message });
    }
    busy = false;
  }
  heard.onmessage = (e) => {
    const is: Heard = JSON.parse(e.data);
    if ("none" in is) {
      undraw();
      return say(undefined);
    }
    if ("site" in is) return void draw(is.site);
    if ("film" in is) {
      film = is.film;
      const { fps, pieces, bars } = film;
      tell({
        bars: bars.map((b) => ({ ...b, from: b.from / fps, to: b.to / fps })),
        url,
        length: pieces.at(-1)!.to / fps,
        done: false,
        wrong: undefined,
      });
    } else if ("there" in is) {
      there.add(is.there);
      tell();
    } else tell("wrong" in is ? { wrong: is.wrong, done: true } : { done: true });
    void fill();
  };
  const more = () => void fill();
  video.addEventListener("timeupdate", more);
  video.addEventListener("seeking", more);
  return () => {
    over = true;
    own?.end();
    heard.close();
    video.removeEventListener("timeupdate", more);
    video.removeEventListener("seeking", more);
    URL.revokeObjectURL(url);
  };
}

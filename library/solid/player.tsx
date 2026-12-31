import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, omit, Show } from "solid-js";
import { clock } from "../core/clock.ts";
import { ARROWS } from "../core/keys.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { Face } from "./face.tsx";
import { Icon } from "./icon.tsx";
import "../css/player.css";

/** A moment of the video, or the stretch from one to another, in seconds. */
export type Part = [from: number, to: number];
/** What plays: all that's asked of a video element, so something drawn by the page can stand in for one. */
export type Screen = {
  /** where it is, in seconds. Setting it moves it */
  currentTime: number;
  /** how long it is, in seconds */
  duration: number;
  paused: boolean;
  muted: boolean;
  play: () => Promise<void>;
  pause: () => void;
  /** its width over its height */
  ratio: number;
};
export type PlayerHandle = {
  seek: (seconds: number) => void;
  toggle: () => void;
  pause: () => void;
  /** the video element, for whatever fills it */
  video: HTMLVideoElement;
  /** what a `screen` of your own tells it: another frame's there, and it plays or it doesn't */
  moved: () => void;
  plays: (is: boolean) => void;
};
type Words = {
  play?: string;
  pause?: string;
  /** the video couldn't be loaded */
  gone?: string;
  /** the line it goes along */
  where?: string;
  comment?: (at: string) => string;
  mark?: string;
  stopMarking?: string;
  stretch?: string;
  soundOn?: string;
  soundOff?: string;
  full?: string;
};
type Own<Id extends string | number> = {
  src?: string;
  poster?: string;
  /** Which video it is. Another `src` of the same one goes on from where the last was, and any other starts over */
  of?: string;
  /** its width over its height, until the video itself says: 9 / 16 unless you say */
  ratio?: number;
  /** where it is, in seconds. Another one moves the video there */
  value: number;
  onChange: (seconds: number) => void;
  /** the comments on it, as faces on its timeline. One with an `until` is about all from there to there */
  marks?: { id: Id; at: number; until?: number; photo?: string }[];
  onMark?: (id: Id) => void;
  /** what's being drawn on, if something is */
  part?: Part;
  /** Somebody begins to mark it up, says how much of it that's about, or stops. Without it there's no pen */
  onPart?: (part?: Part) => void;
  /** it was pressed twice: to see it by itself */
  onAlone?: () => void;
  controller?: (handle: PlayerHandle) => void;
  /** what plays in place of the video, while there's something */
  screen?: Screen;
  /** where that's drawn: over the video, and under its button */
  under?: JSX.Element;
  /** what stands under its controls, as wide as they are: what it's made of, say */
  foot?: JSX.Element;
  /** the stretches that are there already, of one that's made while it's watched */
  ready?: Part[];
  /** what lies over the picture */
  children?: (ratio: number) => JSX.Element;
  words?: Words;
};
const OWN = [
  ...(["src", "poster", "of", "ratio", "value", "onChange", "marks", "onMark", "part"] as const),
  ...(["onPart", "onAlone", "controller", "screen", "under", "foot", "ready", "children"] as const),
  "words",
] as const;
export type PlayerProps<Id extends string | number = string | number> = Own<Id> &
  Omit<JSX.IntrinsicElements["div"], keyof Own<Id>>;
const KEYS = "ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight";
/** A video with what was said of it on its timeline. It keeps playing, or stays paused, when it's given another `src`. */
export function Player<Id extends string | number>(p: PlayerProps<Id>) {
  let video!: HTMLVideoElement,
    glance!: HTMLVideoElement,
    want = false,
    from = 0,
    place = { of: p.of, at: 0 },
    // what it last said, which comes back as its `value`
    said = 0;
  const [length, setLength] = createSignal(0),
    [shape, setShape] = createSignal<number>(),
    [playing, setPlaying] = createSignal(false),
    [quiet, setQuiet] = createSignal(false),
    [gone, setGone] = createSignal(false),
    /** where on the timeline is being pointed at */
    [peek, setPeek] = createSignal<number>();
  const on = () => p.screen ?? video,
    say = (s: number) => {
      said = s;
      p.onChange(s);
    },
    within = (s: number) => Math.max(0, Math.min((on().duration || 1) - 0.01, s)),
    moved = () => {
      if (on() === video && !video.readyState) return;
      place = { of: p.of, at: on().currentTime };
      say(place.at);
    },
    seek = (s: number) => {
      on().currentTime = within(s);
      say(on().currentTime);
    },
    play = () =>
      void on()
        .play()
        .catch(() => {}),
    toggle = () => {
      want = on().paused;
      if (want) play();
      else on().pause();
    },
    pause = () => {
      want = false;
      on().pause();
    },
    tick = () => {
      if (!video.isConnected || on() !== video || video.paused) return;
      moved();
      requestAnimationFrame(tick);
    };
  // whoever has it says where it should be. While it plays, what it said a moment ago may come back late
  createEffect(
    () => p.value,
    (to) => {
      if (to === said) return;
      said = to;
      if (!p.screen && !video.readyState) place = { of: p.of, at: to };
      else if (on().paused || Math.abs(to - on().currentTime) > 0.25) on().currentTime = within(to);
    },
  );
  // from one to the other it goes on where it was
  createEffect(
    () => p.screen,
    (screen, was?: Screen) => {
      const from = was ?? (screen && video);
      if (!from) return;
      if (screen) {
        video.pause();
        setShape(screen.ratio);
        setLength(screen.duration);
      } else if (was) video.currentTime = place.at;
      if (want) play();
    },
  );
  createEffect(
    () => [p.screen, quiet()] as const,
    ([screen, is]) => {
      if (screen) screen.muted = is;
    },
  );
  // a browser doesn't fetch it for a video that isn't on the page yet, so it's said once more
  createEffect(
    () => p.poster,
    (poster) => {
      if (poster) video.poster = poster;
    },
  );
  const share = (s: number) => `${Math.min(1, s / (length() || 1)) * 100}%`,
    ratio = () => shape() ?? p.ratio ?? 9 / 16,
    /** the moment that's pointed at */
    at = (e: PointerEvent) => {
      const r = (e.currentTarget as Element).getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * length();
    },
    drag = (e: PointerEvent, first = false) => {
      const el = e.currentTarget as Element,
        s = at(e);
      if (!first && !el.hasPointerCapture(e.pointerId)) return;
      if (first) {
        el.setPointerCapture(e.pointerId);
        from = s;
      }
      seek(s);
      p.onPart?.([Math.min(from, s), Math.max(from, s)]);
    },
    /** the arrows move the stretch that's marked, and with Shift only its end */
    nudge = (e: KeyboardEvent) => {
      const by = p.part && ARROWS[e.key]?.[0];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      const [a, b] = p.part!,
        end = within(+(b + by / 10).toFixed(2)),
        start = e.shiftKey ? a : within(+(a + by / 10).toFixed(2));
      seek(e.shiftKey ? end : start);
      p.onPart?.([start, Math.max(start, end)]);
    };
  return (
    <div {...omit(p, ...OWN)} class={["raea raea-player", p.class]}>
      <div class="picture" style={{ "--wide": ratio() }}>
        <div>
          <video
            ref={(v) => {
              video = v;
              p.controller?.({ seek, toggle, pause, video, moved, plays: setPlaying });
            }}
            src={p.src}
            poster={p.poster}
            loop
            playsinline
            muted={quiet()}
            preload="auto"
            onLoadedMetadata={() => {
              setGone(false);
              setShape(video.videoWidth / video.videoHeight || undefined);
              if (place.at && place.of === p.of)
                video.currentTime = Math.min(place.at, (video.duration || Infinity) - 0.1);
              if (want) play();
            }}
            onDurationChange={() => on() === video && setLength(video.duration || 0)}
            // a browser may leave a video black until it's moved
            onLoadedData={() => !want && seek(video.currentTime)}
            onEmptied={() => say(0)}
            onError={() => setGone(!p.ready)}
            onSeeked={moved}
            onPlay={() => {
              setPlaying(true);
              tick();
            }}
            onPause={() => on() === video && setPlaying(false)}
          />
          {p.under}
          <Show when={!p.part}>
            <button
              type="button"
              class="play"
              data-playing={playing() ? "" : undefined}
              aria-label={playing() ? (p.words?.pause ?? "Pause") : (p.words?.play ?? "Play")}
              onClick={toggle}
              onDblClick={() => p.onAlone?.()}
            >
              <span>
                <Icon name={playing() ? "pause" : "play"} />
              </span>
            </button>
          </Show>
          <Show when={gone()}>
            <p>{p.words?.gone ?? "This video didn’t load."}</p>
          </Show>
          {p.children?.(ratio())}
        </div>
      </div>
      <div class="controls" onKeyDown={nudge}>
        <time>{clock(p.value)}</time>
        <span
          class="track"
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse" || !length() || p.ready) return;
            const s = at(e);
            setPeek(s);
            // a frame at a time: the next is asked for once this one's there
            if (glance && !glance.seeking) glance.currentTime = s;
          }}
          onPointerLeave={() => setPeek()}
        >
          <Show when={peek() !== undefined && !p.part}>
            <span class="glance" style={{ left: share(peek()!), "--wide": ratio() }}>
              <video
                ref={glance}
                src={p.src}
                muted
                preload="auto"
                onSeeked={() =>
                  Math.abs(glance.currentTime - (peek() ?? 0)) > 0.2 &&
                  (glance.currentTime = peek()!)
                }
              />
              {clock(peek()!)}
            </span>
          </Show>
          <i class="line">
            <For each={p.ready ?? []} keyed={false}>
              {(x) => (
                <i class="there" style={{ left: share(x()[0]), width: share(x()[1] - x()[0]) }} />
              )}
            </For>
            <i style={{ width: share(p.value) }} />
          </i>
          <For each={(p.marks ?? []).filter((m) => m.until)} keyed={(m) => m.id}>
            {(m) => (
              <i class="span" style={{ left: share(m().at), width: share(m().until! - m().at) }} />
            )}
          </For>
          <Show
            when={p.part}
            fallback={
              <>
                <input
                  type="range"
                  aria-label={p.words?.where ?? "Where it is"}
                  min="0"
                  max={length() || 1}
                  step="0.01"
                  value={p.value}
                  onInput={(e) => seek(+e.currentTarget.value)}
                />
                <i class="knob" style={{ left: share(p.value) }} />
                <For each={p.marks ?? []} keyed={(m) => m.id}>
                  {(m) => (
                    <button
                      type="button"
                      class="mark"
                      aria-label={
                        p.words?.comment?.(clock(m().at)) ?? `Comment at ${clock(m().at)}`
                      }
                      style={{ left: share(m().at) }}
                      onClick={() => p.onMark?.(m().id)}
                    >
                      <Face photo={m().photo} />
                    </button>
                  )}
                </For>
              </>
            }
          >
            {(x) => (
              <span
                class="stretch"
                data-tip={p.words?.stretch ?? "Drag to cover a stretch"}
                onPointerDown={(e) => drag(e, true)}
                onPointerMove={(e) => drag(e)}
              >
                <i style={{ left: share(x()[0]), width: share(x()[1] - x()[0]) }} />
              </span>
            )}
          </Show>
        </span>
        <time>{clock(length())}</time>
        <Show when={p.onPart}>
          <IconButton
            icon="pen"
            label={
              p.part
                ? (p.words?.stopMarking ?? "Stop marking")
                : (p.words?.mark ?? "Mark up the video")
            }
            value={!!p.part}
            aria-keyshortcuts={p.part ? KEYS : undefined}
            onClick={() => {
              if (p.part) return p.onPart!();
              pause();
              p.onPart!([p.value, p.value]);
            }}
          />
        </Show>
        <IconButton
          icon={quiet() ? "mute" : "loud"}
          label={quiet() ? (p.words?.soundOn ?? "Sound on") : (p.words?.soundOff ?? "Sound off")}
          onClick={() => setQuiet(!quiet())}
        />
        <IconButton
          icon="wide"
          label={p.words?.full ?? "Full screen"}
          onClick={() =>
            void (p.screen ? video.parentElement! : video).requestFullscreen().catch(() => {})
          }
        />
      </div>
      {p.foot}
    </div>
  );
}

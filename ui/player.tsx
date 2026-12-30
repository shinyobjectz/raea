// The one player. It keeps playing, or stays paused, as you go from video to video, and while the one that's on is changed.
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { Screen } from "./drawn.ts";
import { Lanes } from "./lanes.tsx";
import { live, type State } from "./live.ts";
import { clock, Face, Icon, IconButton } from "./parts.tsx";

/** A moment of the video, or the stretch from one to another, in seconds. */
export type Part = [from: number, to: number];
export type Handle = { seek: (s: number) => void; toggle: () => void; pause: () => void };
export function Player(p: {
  src?: string;
  /** which video it is: another version of the same one goes on from where the last was */
  of?: string;
  /** a project's video as it is now instead, made while it's watched */
  live?: { space: string; project: string; of: string };
  /** what's here while there's neither */
  before?: JSX.Element;
  poster?: string;
  /** its width over its height, until the video itself says */
  wide: number;
  /** the comments on it, as faces on its timeline */
  marks: { id: number; who: string; at: number; until?: number }[];
  onMark: (id: number) => void;
  now: number;
  onNow: (s: number) => void;
  /** what's being drawn on, if something is */
  part?: Part;
  onPart: (x?: Part) => void;
  onAlone: () => void;
  ref: (h: Handle) => void;
  /** what's over the picture */
  children: (wide: number) => JSX.Element;
}) {
  let video!: HTMLVideoElement,
    into!: HTMLDivElement,
    want = false,
    from = 0,
    place = { of: p.of, at: 0 };
  const [length, setLength] = createSignal(0),
    [shape, setShape] = createSignal<number>(),
    [playing, setPlaying] = createSignal(false),
    [quiet, setQuiet] = createSignal(false),
    [gone, setGone] = createSignal(false),
    /** how far a live one is */
    [made, setMade] = createSignal<State>(),
    /** it waits for what comes next */
    [stuck, setStuck] = createSignal(false),
    /** where on the timeline is being pointed at */
    [peek, setPeek] = createSignal<number>();
  let glance!: HTMLVideoElement;
  /** What plays: the video, or the film as the page draws it. */
  const on = (): Screen => made()?.drawn ?? video,
    stands = () => {
      if (on() === video && !video.readyState) return;
      place = { of: p.of, at: on().currentTime };
      p.onNow(place.at);
    },
    seek = (s: number) => {
      on().currentTime = Math.max(0, Math.min((on().duration || 1) - 0.01, s));
      p.onNow(on().currentTime);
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
      stands();
      requestAnimationFrame(tick);
    };
  p.ref({ seek, toggle, pause });
  // the same one however often the page reads its project again
  const watched = createMemo(() => p.live && JSON.stringify(p.live));
  createEffect(watched, (is) => {
    setMade();
    if (!is) return;
    return live(video, JSON.parse(is), setMade, into, { frame: stands, plays: setPlaying });
  });
  // from one to the other it goes on where it was
  createEffect(
    () => made()?.drawn,
    (drawn, was?: Screen) => {
      const from = was ?? (drawn && video);
      if (!from) return;
      if (drawn) {
        video.pause();
        setShape(drawn.wide);
        setLength(drawn.duration);
      } else if (was) video.currentTime = place.at;
      if (want) play();
    },
  );
  createEffect(
    () => [made()?.drawn, quiet()] as const,
    ([drawn, is]) => {
      if (drawn) drawn.muted = is;
    },
  );
  const share = (s: number) => `${Math.min(1, s / (length() || 1)) * 100}%`,
    wide = () => shape() ?? p.wide,
    drag = (e: PointerEvent, first = false) => {
      const el = e.currentTarget as Element;
      if (!first && !el.hasPointerCapture(e.pointerId)) return;
      const r = el.getBoundingClientRect(),
        s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * length();
      if (first) {
        el.setPointerCapture(e.pointerId);
        from = s;
      }
      seek(s);
      p.onPart([Math.min(from, s), Math.max(from, s)]);
    };
  return (
    <>
      <Show when={!made()?.url && !p.src}>{p.before}</Show>
      <div class="player stack" hidden={!made()?.url && !p.src}>
        <div class="picture">
          <div style={{ "--wide": wide() }}>
            <video
              ref={video}
              src={made()?.url || p.src}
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
              onEmptied={() => p.onNow(0)}
              onError={() => setGone(!made()?.url)}
              onWaiting={() => setStuck(true)}
              onCanPlay={() => setStuck(false)}
              onSeeked={stands}
              onPlay={() => {
                setPlaying(true);
                tick();
              }}
              onPause={() => on() === video && setPlaying(false)}
            />
            <div class="drawn" ref={into} hidden={!made()?.drawn} />
            <Show when={!p.part}>
              <button
                type="button"
                class={["play middle", { playing: playing() }]}
                aria-label={playing() ? "Pause" : "Play"}
                onClick={toggle}
                onDblClick={() => p.onAlone()}
              >
                <span class="middle">
                  <Icon name={playing() ? "pause" : "play"} />
                </span>
              </button>
            </Show>
            <Show when={gone()}>
              <p>This video didn’t load.</p>
            </Show>
            <Show when={made()}>
              {(is) => (
                <span
                  class={[
                    "now",
                    {
                      busy: !is().done && !is().drawn,
                      wrong: !!is().wrong,
                      stuck: !is().drawn && (stuck() || !is().ready.length),
                    },
                  ]}
                >
                  {is().wrong
                    ? "Can’t be made yet"
                    : is().done || is().drawn
                      ? "Up to date"
                      : "Updating"}
                </span>
              )}
            </Show>
            <Show when={made()?.wrong}>{(why) => <p>{why()}</p>}</Show>
            {p.children(wide())}
          </div>
        </div>
        <div class="controls across">
          <time>{clock(p.now)}</time>
          <span
            class="track across"
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse" || !length() || made()) return;
              const r = e.currentTarget.getBoundingClientRect(),
                s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * length();
              setPeek(s);
              // a frame at a time: the next is asked for once this one's there
              if (glance && !glance.seeking) glance.currentTime = s;
            }}
            onPointerLeave={() => setPeek()}
          >
            <Show when={peek() !== undefined && !p.part}>
              <span class="glance" style={{ left: share(peek()!), "--wide": wide() }}>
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
              <For each={made()?.ready ?? []} keyed={false}>
                {(x) => (
                  <i class="there" style={{ left: share(x()[0]), width: share(x()[1] - x()[0]) }} />
                )}
              </For>
              <i style={{ width: share(p.now) }} />
            </i>
            <For each={p.marks.filter((m) => m.until)} keyed={(m) => m.id}>
              {(m) => (
                <i
                  class="span"
                  style={{ left: share(m().at), width: share(m().until! - m().at) }}
                />
              )}
            </For>
            <Show
              when={p.part}
              fallback={
                <>
                  <input
                    type="range"
                    aria-label="Where it is"
                    min="0"
                    max={length() || 1}
                    step="0.01"
                    value={p.now}
                    onInput={(e) => seek(+e.currentTarget.value)}
                  />
                  <i class="knob" style={{ left: share(p.now) }} />
                  <For each={p.marks} keyed={(m) => m.id}>
                    {(m) => (
                      <button
                        type="button"
                        class="said"
                        aria-label={`Comment at ${clock(m().at)}`}
                        style={{ left: share(m().at) }}
                        onClick={() => p.onMark(m().id)}
                      >
                        <Face who={m().who} />
                      </button>
                    )}
                  </For>
                </>
              }
            >
              {(x) => (
                <span
                  class="stretch"
                  data-tip="Drag to cover a stretch"
                  onPointerDown={(e) => drag(e, true)}
                  onPointerMove={(e) => drag(e)}
                >
                  <i style={{ left: share(x()[0]), width: share(x()[1] - x()[0]) }} />
                </span>
              )}
            </Show>
          </span>
          <time>{clock(length())}</time>
          <IconButton
            icon="pen"
            name={p.part ? "Stop marking" : "Mark up the video"}
            on={!!p.part}
            onClick={() => {
              if (p.part) return p.onPart();
              pause();
              p.onPart([p.now, p.now]);
            }}
          />
          <IconButton
            icon={quiet() ? "mute" : "loud"}
            name={quiet() ? "Sound on" : "Sound off"}
            onClick={() => setQuiet(!quiet())}
          />
          <IconButton
            icon="wide"
            name="Full screen"
            onClick={() =>
              void (made()?.drawn ? into.parentElement! : video).requestFullscreen().catch(() => {})
            }
          />
        </div>
        <Show when={made()?.bars?.length ? made()!.bars : undefined}>
          {(bars) => <Lanes of={bars()} length={length()} now={p.now} onSeek={seek} />}
        </Show>
      </div>
    </>
  );
}

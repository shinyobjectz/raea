"use client";
import {
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { clock } from "../core/clock.ts";
import { ARROWS } from "../core/keys.ts";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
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
  /** called once, with what moves it from outside */
  controller?: (handle: PlayerHandle) => void;
  /** what plays in place of the video, while there's something */
  screen?: Screen;
  /** where that's drawn: over the video, and under its button */
  under?: ReactNode;
  /** what stands under its controls, as wide as they are: what it's made of, say */
  foot?: ReactNode;
  /** the stretches that are there already, of one that's made while it's watched */
  ready?: Part[];
  /** what lies over the picture */
  children?: (ratio: number) => ReactNode;
  words?: Words;
};
export type PlayerProps<Id extends string | number = string | number> = Own<Id> &
  Omit<ComponentProps<"div">, keyof Own<Id>>;
const KEYS = "ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight";
/** A video with what was said of it on its timeline. It keeps playing, or stays paused, when it's given another `src`. */
export function Player<Id extends string | number>(p: PlayerProps<Id>) {
  const {
    src,
    poster,
    of,
    ratio: first = 9 / 16,
    value,
    onChange,
    marks = [],
    onMark,
    part,
    onPart,
    onAlone,
    controller,
    screen,
    under,
    foot,
    ready,
    children,
    words,
    className,
    ...rest
  } = p;
  const box = useRef<HTMLVideoElement>(null),
    glance = useRef<HTMLVideoElement>(null),
    want = useRef(false),
    from = useRef(0),
    place = useRef({ of, at: 0 }),
    // what it last said, which comes back as its `value`
    said = useRef(0),
    was = useRef<Screen>(undefined),
    // what a frame or the handle calls later goes by what's asked for then
    its = useRef(p);
  const [length, setLength] = useState(0),
    [shape, setShape] = useState<number>(),
    [playing, setPlaying] = useState(false),
    [quiet, setQuiet] = useState(false),
    [gone, setGone] = useState(false),
    /** where on the timeline is being pointed at */
    [peek, setPeek] = useState<number>();
  const on = () => its.current.screen ?? box.current!,
    say = (s: number) => {
      said.current = s;
      its.current.onChange(s);
    },
    within = (s: number) => Math.max(0, Math.min((on().duration || 1) - 0.01, s)),
    moved = () => {
      if (on() === box.current && !box.current.readyState) return;
      place.current = { of: its.current.of, at: on().currentTime };
      say(place.current.at);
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
      want.current = on().paused;
      if (want.current) play();
      else on().pause();
    },
    pause = () => {
      want.current = false;
      on().pause();
    },
    tick = () => {
      const video = box.current;
      if (!video || on() !== video || video.paused) return;
      moved();
      requestAnimationFrame(tick);
    };
  useLayoutEffect(() => {
    its.current = p;
  });
  useLayoutEffect(() => {
    controller?.({ seek, toggle, pause, video: box.current!, moved, plays: setPlaying });
  }, []);
  // whoever has it says where it should be. While it plays, what it said a moment ago may come back late
  useLayoutEffect(() => {
    if (value === said.current) return;
    said.current = value;
    if (!screen && !box.current!.readyState) place.current = { of, at: value };
    else if (on().paused || Math.abs(value - on().currentTime) > 0.25)
      on().currentTime = within(value);
  }, [value]);
  // from one to the other it goes on where it was
  useEffect(() => {
    const video = box.current!,
      last = was.current;
    if (screen === last) return;
    was.current = screen;
    if (screen) {
      video.pause();
      setShape(screen.ratio);
      setLength(screen.duration);
    } else video.currentTime = place.current.at;
    if (want.current) play();
  }, [screen]);
  useEffect(() => {
    if (screen) screen.muted = quiet;
  }, [screen, quiet]);
  const share = (s: number) => `${Math.min(1, s / (length || 1)) * 100}%`,
    stretch = ([a, b]: Part) => ({ left: share(a), width: share(b - a) }),
    ratio = shape ?? first,
    wide = { "--wide": ratio } as CSSProperties,
    /** the moment that's pointed at */
    at = (e: PointerEvent) => {
      const r = e.currentTarget.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * length;
    },
    drag = (e: PointerEvent, begins = false) => {
      const el = e.currentTarget,
        s = at(e);
      if (!begins && !el.hasPointerCapture(e.pointerId)) return;
      if (begins) {
        el.setPointerCapture(e.pointerId);
        from.current = s;
      }
      seek(s);
      onPart?.([Math.min(from.current, s), Math.max(from.current, s)]);
    },
    /** the arrows move the stretch that's marked, and with Shift only its end */
    nudge = (e: KeyboardEvent) => {
      const by = part && ARROWS[e.key]?.[0];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      const [a, b] = part,
        end = within(+(b + by / 10).toFixed(2)),
        start = e.shiftKey ? a : within(+(a + by / 10).toFixed(2));
      seek(e.shiftKey ? end : start);
      onPart?.([start, Math.max(start, end)]);
    };
  return (
    <div {...rest} className={cx("raea raea-player", className)}>
      <div className="picture" style={wide}>
        <div>
          <video
            ref={box}
            src={src}
            poster={poster}
            loop
            playsInline
            muted={quiet}
            preload="auto"
            onLoadedMetadata={(e) => {
              const video = e.currentTarget,
                { of: whose, at } = place.current;
              setGone(false);
              setShape(video.videoWidth / video.videoHeight || undefined);
              if (at && whose === of)
                video.currentTime = Math.min(at, (video.duration || Infinity) - 0.1);
              if (want.current) play();
            }}
            onDurationChange={(e) => !screen && setLength(e.currentTarget.duration || 0)}
            // a browser may leave a video black until it's moved
            onLoadedData={(e) => !want.current && seek(e.currentTarget.currentTime)}
            onEmptied={() => say(0)}
            onError={() => setGone(!ready)}
            onSeeked={moved}
            onPlay={() => {
              setPlaying(true);
              tick();
            }}
            onPause={() => !screen && setPlaying(false)}
          />
          {under}
          {!part && (
            <button
              type="button"
              className="play"
              data-playing={playing ? "" : undefined}
              aria-label={playing ? (words?.pause ?? "Pause") : (words?.play ?? "Play")}
              onClick={toggle}
              onDoubleClick={() => onAlone?.()}
            >
              <span>
                <Icon name={playing ? "pause" : "play"} />
              </span>
            </button>
          )}
          {gone && <p>{words?.gone ?? "This video didn’t load."}</p>}
          {children?.(ratio)}
        </div>
      </div>
      <div className="controls" onKeyDown={nudge}>
        <time>{clock(value)}</time>
        <span
          className="track"
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse" || !length || ready) return;
            const s = at(e);
            setPeek(s);
            // a frame at a time: the next is asked for once this one's there
            if (glance.current && !glance.current.seeking) glance.current.currentTime = s;
          }}
          onPointerLeave={() => setPeek(undefined)}
        >
          {peek !== undefined && !part && (
            <span className="glance" style={{ ...wide, left: share(peek) }}>
              <video
                ref={glance}
                src={src}
                muted
                preload="auto"
                onSeeked={(e) => {
                  if (Math.abs(e.currentTarget.currentTime - peek) > 0.2)
                    e.currentTarget.currentTime = peek;
                }}
              />
              {clock(peek)}
            </span>
          )}
          <i className="line">
            {ready?.map((x, i) => (
              <i key={i} className="there" style={stretch(x)} />
            ))}
            <i style={{ width: share(value) }} />
          </i>
          {marks
            .filter((m) => m.until)
            .map((m) => (
              <i key={m.id} className="span" style={stretch([m.at, m.until!])} />
            ))}
          {part ? (
            <span
              className="stretch"
              data-tip={words?.stretch ?? "Drag to cover a stretch"}
              onPointerDown={(e) => drag(e, true)}
              onPointerMove={(e) => drag(e)}
            >
              <i style={stretch(part)} />
            </span>
          ) : (
            <>
              <input
                type="range"
                aria-label={words?.where ?? "Where it is"}
                min="0"
                max={length || 1}
                step="0.01"
                value={value}
                onChange={(e) => seek(+e.currentTarget.value)}
              />
              <i className="knob" style={{ left: share(value) }} />
              {marks.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="mark"
                  aria-label={words?.comment?.(clock(m.at)) ?? `Comment at ${clock(m.at)}`}
                  style={{ left: share(m.at) }}
                  onClick={() => onMark?.(m.id)}
                >
                  <Face photo={m.photo} />
                </button>
              ))}
            </>
          )}
        </span>
        <time>{clock(length)}</time>
        {onPart && (
          <IconButton
            icon="pen"
            label={
              part ? (words?.stopMarking ?? "Stop marking") : (words?.mark ?? "Mark up the video")
            }
            value={!!part}
            aria-keyshortcuts={part ? KEYS : undefined}
            onClick={() => {
              if (part) return onPart();
              pause();
              onPart([value, value]);
            }}
          />
        )}
        <IconButton
          icon={quiet ? "mute" : "loud"}
          label={quiet ? (words?.soundOn ?? "Sound on") : (words?.soundOff ?? "Sound off")}
          onClick={() => setQuiet(!quiet)}
        />
        <IconButton
          icon="wide"
          label={words?.full ?? "Full screen"}
          onClick={() =>
            void (screen ? box.current!.parentElement! : box.current!)
              .requestFullscreen()
              .catch(() => {})
          }
        />
      </div>
      {foot}
    </div>
  );
}

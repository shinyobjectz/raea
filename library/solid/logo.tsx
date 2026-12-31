// A logo is framed by frame.ts from what's in the picture, so a tile, a bare mark and a word sit together as one set.
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, omit, Show } from "solid-js";
import { type Framed, look } from "../core/frame.ts";
import "../css/base.css";
import "../css/logo.css";

const seen = new Map<string, Framed>();

/** The picture itself, framed, over all of what it's in. One from another address that can't be read is shown whole. */
export const Mark = (p: { src: string; onNone?: () => void }) => {
  const [looked, setLooked] = createSignal(0),
    is = createMemo(() => {
      looked();
      return seen.get(p.src);
    });
  return (
    <span class="raea-mark" data-there={is() ? "" : undefined} style={{ background: is()?.on }}>
      <img
        src={p.src}
        alt=""
        data-whole={is() && !is()!.how ? "" : undefined}
        style={{ transform: is()?.how }}
        loading="lazy"
        onError={() => p.onNone?.()}
        onLoad={(e) => {
          seen.set(p.src, look(e.currentTarget));
          setLooked((n) => n + 1);
        }}
      />
    </span>
  );
};

type Own = {
  src?: string;
  /** whose it is: its first letter stands in while there's no picture, unless there are children */
  name?: string;
  /** in pixels: 24, unless it's in something that says otherwise */
  size?: number;
  style?: JSX.CSSProperties;
};
export type LogoProps = Own & Omit<JSX.IntrinsicElements["span"], keyof Own>;
/** A brand's mark, on its own ground. */
export function Logo(p: LogoProps) {
  const [none, setNone] = createSignal<string>();
  return (
    <span
      {...omit(p, "src", "name", "size", "children")}
      class={["raea raea-logo", p.class]}
      style={{ "--size": p.size && `${p.size}px`, ...p.style }}
    >
      <Show when={p.src !== none() && p.src} fallback={p.children ?? p.name?.[0]?.toUpperCase()}>
        {(src) => <Mark src={src()} onNone={() => setNone(src())} />}
      </Show>
    </span>
  );
}

/** The light a picture throws on what's behind it, in its own colours. */
export const Glow = (p: { src: string }) => <img class="raea-glow" src={p.src} alt="" />;

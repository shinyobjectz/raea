"use client";
// A logo is framed by frame.ts from what's in the picture, so a tile, a bare mark and a word sit together as one set.
import { type ComponentProps, type CSSProperties, useEffect, useRef, useState } from "react";
import { type Framed, look } from "../core/frame.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/logo.css";

const seen = new Map<string, Framed>();

/** The picture itself, framed, over all of what it's in. One from another address that can't be read is shown whole. */
export function Mark({ src, onNone }: { src: string; onNone?: () => void }) {
  const [, setLooked] = useState(0),
    is = seen.get(src),
    img = useRef<HTMLImageElement>(null),
    see = () => {
      seen.set(src, look(img.current!));
      setLooked((n) => n + 1);
    };
  // one that came with the page may be here before React is, and then says nothing
  useEffect(() => {
    if (!seen.has(src) && img.current!.complete && img.current!.naturalWidth) see();
  }, []);
  return (
    <span className="raea-mark" data-there={is ? "" : undefined} style={{ background: is?.on }}>
      <img
        ref={img}
        src={src}
        alt=""
        data-whole={is && !is.how ? "" : undefined}
        style={{ transform: is?.how }}
        loading="lazy"
        onError={() => onNone?.()}
        onLoad={see}
      />
    </span>
  );
}

type Own = {
  src?: string;
  /** whose it is: its first letter stands in while there's no picture, unless there are children */
  name?: string;
  /** in pixels: 24, unless it's in something that says otherwise */
  size?: number;
};
export type LogoProps = Own & Omit<ComponentProps<"span">, keyof Own>;
/** A brand's mark, on its own ground. */
export function Logo({ src, name, size, className, style, children, ...rest }: LogoProps) {
  const [none, setNone] = useState<string>();
  return (
    <span
      {...rest}
      className={cx("raea raea-logo", className)}
      style={{ "--size": size && `${size}px`, ...style } as CSSProperties}
    >
      {src && src !== none ? (
        <Mark src={src} onNone={() => setNone(src)} />
      ) : (
        (children ?? name?.[0]?.toUpperCase())
      )}
    </span>
  );
}

/** The light a picture throws on what's behind it, in its own colours. */
export const Glow = ({ src }: { src: string }) => <img className="raea-glow" src={src} alt="" />;

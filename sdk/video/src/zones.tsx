// The app's UI zones: the strips of a frame a social app draws its own buttons, captions and bars over (12-04, round
// 22: up to 54 texts a render pass landed there, each a floor error found only after minutes of rendering). These are
// the floor's own numbers, apps/check/text/src/lib.rs `zones`, so text kept out of them here passes `raea check` and
// `raea goal check` there; change both together.
//
//   uiZones(1080, 1920)   { top: 220, right: 140, bottom: 420, left: 60 }: how far in from each edge text keeps
//   <SafeArea>            a layer inset by them: what is placed inside it is clear of the zones
//   <Region>              keeps its bands out of them too (region.tsx)
import type { CSSProperties, ReactNode } from "react";
import { useClockState } from "@raea/app/clock";

/** The platform the cut is for: each draws its UI in a different place. None: the strictest of them, which is what the
 *  floor checks when the brief names no platform. */
export type UiPlatform = "tiktok" | "reels" | "shorts";
/** The frame's shape; by default the nearest to its width over height. */
export type UiShape = "9:16" | "4:5" | "1:1" | "16:9";

/** How far in from each edge of the frame the app's UI reaches, in the composition's px. */
export interface UiZones {
  /** the status bar and the app's top tabs */
  top: number;
  /** the like, comment and share buttons */
  right: number;
  /** the app's own caption, sound name and bar */
  bottom: number;
  /** the edge's margin */
  left: number;
}

export interface UiZoneOptions {
  /** the platform's own zones (tiktok, reels, shorts); none: the strictest */
  platform?: UiPlatform;
  /** the shape to take the zones of; by default the nearest to width / height */
  shape?: UiShape;
}

/** The zones, as [top, right, bottom, left] at 1080 wide (lib.rs's table) */
const TABLE: Record<string, [number, number, number, number]> = {
  "9:16 tiktok": [108, 120, 320, 60],
  "9:16 reels": [210, 84, 310, 60],
  "9:16 shorts": [120, 96, 300, 60],
  "9:16": [220, 140, 420, 60],
  "4:5": [110, 60, 170, 60],
  "1:1": [70, 60, 120, 60],
};

/** The app's UI zones of a `width` x `height` frame: how far in from each edge its text keeps, in px. The floor's
 *  numbers (apps/check/text/src/lib.rs `zones`), scaled with the width. */
export function uiZones(width: number, height: number, o: UiZoneOptions = {}): UiZones {
  if (!(width > 0) || !(height > 0)) throw new RangeError(`uiZones: give the frame's width and height in px, got ${width} x ${height}`);
  const r = width / height;
  const shape = o.shape ?? (r < 0.7 ? "9:16" : r < 0.9 ? "4:5" : r < 1.2 ? "1:1" : "16:9");
  if (shape === "16:9") {
    const v = (120 * height) / 1080;
    const h = (60 * width) / 1920;
    return { top: v, right: h, bottom: v, left: h };
  }
  const z = (shape === "9:16" && o.platform && TABLE[`9:16 ${o.platform}`]) || TABLE[shape];
  if (!z) throw new RangeError(`uiZones: shape must be 9:16, 4:5, 1:1 or 16:9, got "${shape}"`);
  const s = width / 1080;
  return { top: z[0] * s, right: z[1] * s, bottom: z[2] * s, left: z[3] * s };
}

/** The app's UI zones of the composition being rendered (its width and height). */
export function useUiZones(o: UiZoneOptions = {}): UiZones {
  const { width, height } = useClockState("useUiZones").config;
  return uiZones(width, height, o);
}

export interface SafeAreaProps extends UiZoneOptions {
  /** merged over the layer's own placement */
  style?: CSSProperties;
  /** Tailwind or CSS classes */
  className?: string;
  /** what goes inside: placed in the layer, which keeps clear of the app's UI */
  children?: ReactNode;
}

/** A layer over the whole frame but the app's UI zones: text and captions placed inside it (absolutely, or in its
 *  flex column) are clear of them. Its top, right, bottom and left are the zones, as CSS custom properties --ui-top,
 *  --ui-right, --ui-bottom and --ui-left on it. */
export function SafeArea({ platform, shape, style, className, children }: SafeAreaProps) {
  const { width, height } = useClockState("SafeArea").config;
  const z = uiZones(width, height, { platform, shape });
  const px = (n: number) => `${+n.toFixed(3)}px`;
  const box = {
    "--ui-top": px(z.top),
    "--ui-right": px(z.right),
    "--ui-bottom": px(z.bottom),
    "--ui-left": px(z.left),
    display: "flex",
    flexDirection: "column",
    ...style,
    position: "absolute",
    left: z.left,
    top: z.top,
    width: width - z.left - z.right,
    height: height - z.top - z.bottom,
  } as CSSProperties;
  return (
    <div data-safe-area={platform ?? "any"} className={className} style={box}>
      {children}
    </div>
  );
}

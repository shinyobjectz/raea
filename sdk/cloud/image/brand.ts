// components/brand.ts: the brand template every composed cut takes, read from the project's brand files, never typed per
// cut: brand/brand.json (`raea brand SITE` writes it: colours by role, fonts, the CTA button, the logos in media/brand/;
// prep writes {} when there's none) and brand/brand.css's --brand-* variables, which raea loads with every page. One
// template, so every cut of a project looks the same: fonts, colours, the caption style, the logo, the end card and the
// app's safe zones.
import KIT from "../brand/brand.json";

type Logo = { file: string; type?: string; on?: "light" | "dark" | "any"; width?: number | null; height?: number | null };
type Kit = {
  name?: string;
  palette?: { accent?: string | null; surface?: string | null; text_on_surface?: string | null; text_on_accent?: string | null; primary?: string | null };
  button?: { bg?: string | null; color?: string | null; radius?: number | null } | null;
  logos?: Logo[];
  radius?: number | null;
};
const kit = (KIT ?? {}) as Kit;

/** a CSS colour's 0-255 channels (#rgb, #rrggbb, rgb(...), rgba(...)); null for anything else (a var(), a name) */
export function rgbOf(c: string): [number, number, number] | null {
  const h = c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i)?.[1];
  if (h) return (h.length === 3 ? [...h].map((x) => parseInt(x + x, 16)) : [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))) as [number, number, number];
  const m = c.match(/^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

const lum = (c: [number, number, number]) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast of two colours */
export const contrast = (a: [number, number, number], b: [number, number, number]) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

/** text on `bg` that reads: `fg` where it's 4.5:1 or better, else white or black, whichever reads better. A colour
 *  either can't be read as (a var()) leaves `fg` as it is. 12-05: Elfster's CTA, in its kit's button colours, was 2.5:1 */
export function readable(bg: string, fg: string): string {
  const b = rgbOf(bg);
  if (!b) return fg;
  const f = rgbOf(fg);
  if (f && contrast(b, f) >= 4.5) return fg;
  return contrast(b, [255, 255, 255]) >= contrast(b, [0, 0, 0]) ? "#ffffff" : "#000000";
}

/** the brand's colours, as CSS: the kit's, else brand.css's variables, else neutral */
export const COLORS = {
  surface: kit.palette?.surface ?? "var(--brand-background, #101010)",
  text: kit.palette?.text_on_surface ?? "var(--brand-text, #ffffff)",
  accent: kit.palette?.accent ?? "var(--brand-accent, #ffd23f)",
  onAccent: readable(kit.palette?.accent ?? "", kit.palette?.text_on_accent ?? "var(--brand-background, #101010)"),
  button: kit.button?.bg ?? kit.palette?.accent ?? "var(--brand-accent, #ffd23f)",
  buttonText: readable(kit.button?.bg ?? kit.palette?.accent ?? "", kit.button?.color ?? kit.palette?.text_on_accent ?? "var(--brand-background, #101010)"),
};
export const FONTS = {
  heading: "var(--brand-font-heading, var(--brand-font, inherit))",
  body: "var(--brand-font, inherit)",
};
export const RADIUS = kit.button?.radius ?? kit.radius ?? 14;

/** the brand's logo for a background: one made for it ("light" for a light one), else any; null when the kit has none */
export function logo(on: "light" | "dark" = "dark"): string | null {
  const ls = kit.logos ?? [];
  const l = ls.find((x) => x.on === on) ?? ls.find((x) => !x.on || x.on === "any") ?? ls[0];
  return l?.file ?? null;
}

/** the caption style every cut takes: the brand's heading font, white with a shadow, the word being said and the key
 *  words in the accent */
// white with a yellow lit word, on raea's dark caption plate: never the website's text and accent colours, which are
// dark on light (12-05, Dutch's kit: --brand-text and --brand-accent both #000, black words on the black plate)
export const CAPTION = { size: 84, accent: "#ffd400", color: "#fff" };

/** the app's UI zones (its header, buttons, caption and bar), px at this size: the same table raea's check and Region
 *  hold text to (the box image's sdk/video zones.ts), so nothing placed here lands where the check says it can't */
export function zones(width: number, height: number): { top: number; right: number; bottom: number; left: number } {
  const r = width / height;
  const s = width / 1080;
  if (r < 0.7) return { top: 220 * s, right: 140 * s, bottom: 420 * s, left: 60 * s };
  if (r < 0.9) return { top: 110 * s, right: 60 * s, bottom: 170 * s, left: 60 * s };
  if (r < 1.2) return { top: 70 * s, right: 60 * s, bottom: 120 * s, left: 60 * s };
  return { top: (120 * height) / 1080, right: (60 * width) / 1920, bottom: (120 * height) / 1080, left: (60 * width) / 1920 };
}

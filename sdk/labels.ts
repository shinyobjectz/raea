// Words in a drawing. What paints a drawing has no letters, so its words are set as the page's own are, where the drawing has
// them: on their baseline, turned and sized as it is, over what comes before them in it and under what comes after.
import type { Node } from "@takumi-rs/core";
import { type Moved, moved } from "./draw";
import type { El } from "./scene";

/** What's only used by something else in a drawing. */
export const ASIDE =
  /^(defs|clipPath|mask|pattern|marker|symbol|filter|linearGradient|radialGradient)$/;
const DRAWN = /^(path|circle|ellipse|rect|line|polygon|polyline|use|image)$/;
const PASSED =
  /^(fill|fillOpacity|stroke|strokeWidth|paintOrder|textAnchor|dominantBaseline|letterSpacing|font(Family|Size|Weight|Style))$/;
/** How far under where they're said to be the baseline is, by the size of the letters. */
const UNDER: Record<string, number> = { middle: 0.22, central: 0.35, hanging: 0.74 };
const camel = (k: string) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const said = ({ props }: El): Record<string, any> =>
  Object.fromEntries(
    [...Object.entries(props), ...Object.entries(props.style ?? {})]
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [camel(k), v]),
  );

export type Label = { at: Moved; seen: number; pieces: Piece[] };
type Piece = { x: number; y: number; runs: { text: string; is: Record<string, any> }[] };
/** The words of a drawing, and how many of them each thing in it is over. Nothing, for a drawing with no words. */
export function labels(svg: El) {
  const all: Label[] = [],
    over = new Map<El, number>();
  const walk = (el: El, at: Moved | undefined, seen: number, was: Record<string, any>) => {
    if (el.text !== undefined || ASIDE.test(el.el)) return;
    const is = said(el),
      now = { ...was };
    for (const k of Object.keys(is)) if (PASSED.test(k)) now[k] = is[k];
    if (el !== svg) {
      seen *= +(is.opacity ?? 1);
      at =
        at && el.el !== "svg" && !is.translate && !is.rotate && !is.scale
          ? moved(at, is.transform)
          : undefined;
    }
    if (DRAWN.test(el.el)) over.set(el, all.length);
    if (el.el !== "text") return el.children.forEach((c) => walk(c, at, seen, now));
    if (!at)
      throw new Error(
        'words in an <svg> are moved by a transform of their own or of a <g>, as in transform="translate(40 80) rotate(10)"',
      );
    all.push({ at, seen, pieces: pieces(el, now) });
  };
  walk(svg, [1, 0, 0, 1, 0, 0], 1, {});
  return all.length ? { all, over } : undefined;
}
/** A number, where an attribute has one as text. */
const number = (v: any) => (/^-?[\d.]+$/.test(`${v}`) ? +v : v);
const size = (is: Record<string, any>) => parseFloat(is.fontSize ?? 16);
function pieces(text: El, is: Record<string, any>) {
  const out: Piece[] = [];
  let [x, y] = [0, 0];
  const far = (v: any, by: number) =>
    /em$/.test(`${v}`) ? parseFloat(v) * by : parseFloat(v ?? 0);
  const read = (el: El, was: Record<string, any>) => {
    if (el.text !== undefined) {
      if (el.text) out.at(-1)!.runs.push({ text: el.text, is: was });
      return;
    }
    if (!/^(text|tspan)$/.test(el.el))
      throw new Error(
        `a <${el.el}> isn't drawn in a <text>: a <tspan> is, and words in lines of their own`,
      );
    const own = said(el),
      now = { ...was };
    if (own.textLength)
      throw new Error(
        "words in an <svg> have no textLength: give them a fontSize or letterSpacing",
      );
    for (const k of Object.keys(own)) if (PASSED.test(k)) now[k] = own[k];
    if (/^url/.test(`${now.fill}`))
      throw new Error("words in an <svg> are one colour: give them a fill that is");
    if (el === text || ["x", "y", "dx", "dy"].some((k) => own[k] !== undefined)) {
      x = parseFloat(own.x ?? x) + far(own.dx, size(now));
      y = parseFloat(own.y ?? y) + far(own.dy, size(now));
      out.push({ x, y, runs: [] });
    }
    el.children.forEach((c) => read(c, now));
  };
  read(text, is);
  return out.filter((p) => p.runs.length);
}

/** A label as the page has it, `m` being where the drawing itself is on it. */
export function set({ at, seen, pieces }: Label, [k, , , , dx, dy]: Moved): Node[] {
  const [a, b, c, d, e, f] = at;
  return pieces.flatMap(({ x, y, runs }) => {
    const { is } = runs[0],
      high = size(is) * 3, // more than any letter
      down = y + (UNDER[is.dominantBaseline] ?? 0) * size(is),
      across = { middle: "-50%", end: "-100%" }[is.textAnchor as string],
      line = (stroked: boolean, filled: boolean): Node =>
        ({
          type: "container",
          style: {
            position: "absolute",
            display: "block",
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            opacity: seen,
            transform: `matrix(${a * k}, ${b * k}, ${c * k}, ${d * k}, ${(a * x + c * down + e) * k + dx}, ${(b * x + d * down + f) * k + dy})`,
            transformOrigin: "0 0",
          },
          children: [
            {
              type: "container",
              style: {
                position: "absolute",
                display: "flex",
                alignItems: "baseline",
                left: 0,
                top: -high,
                width: "max-content",
                whiteSpace: "pre",
                ...(across && { transform: `translateX(${across})` }),
              },
              children: [
                // it stands on the baseline, and so do they
                { type: "container", style: { display: "block", width: 0, height: high } },
                {
                  type: "container",
                  style: { display: "block" },
                  children: runs.map(({ text, is }) => ({
                    type: "container",
                    style: {
                      display: "inline",
                      fontSize: size(is),
                      ...(is.fontFamily && { fontFamily: is.fontFamily }),
                      ...(is.fontWeight && { fontWeight: number(is.fontWeight) }),
                      ...(is.fontStyle && { fontStyle: is.fontStyle }),
                      ...(is.letterSpacing && { letterSpacing: number(is.letterSpacing) }),
                      color: !filled || is.fill === "none" ? "transparent" : (is.fill ?? "black"),
                      ...(stroked && {
                        WebkitTextStroke: `${parseFloat(is.strokeWidth ?? 1)}px ${is.stroke}`,
                      }),
                    },
                    children: [{ type: "text", text }],
                  })),
                },
              ],
            },
          ],
        }) as Node,
      stroked = !!is.stroke && is.stroke !== "none";
    // a line round the letters is over them, or under where that's asked for
    return stroked && /^stroke/.test(`${is.paintOrder}`)
      ? [line(true, false), line(false, true)]
      : [line(stroked, true)];
  });
}

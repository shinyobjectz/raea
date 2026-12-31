// Page elements to pixels, by Takumi: boxes, text and pictures styled as CSS styles them, with no browser. It has only the
// film's own fonts, so every computer draws the same.
import { type Node, Renderer } from "@takumi-rs/core";
import { readFileSync } from "node:fs";
import { type Box, length, type Moved, moved, outside } from "./draw";
import { ASIDE, type Label, labels, set } from "./labels";
import { type El, world } from "./scene";

const painter = new Renderer(),
  files = new Map<string, Buffer>();
/** The names of the fonts there are to draw with. */
export const families = new Set<string>();
/** The family in each font's file. */
const inFile = new Map<string, string>();
/** A film's fonts, one after another: words with no font of their own are in the first of them. */
export const fonts = async (files: string[] = []) => {
  for (const f of files) await font(f);
};
export const font = async (file: string) => {
  if (typeof file !== "string")
    throw new Error(
      'fonts takes the files themselves: import face from "./its-file.woff2", and fonts: [face]. A font goes by the name that\'s in its file',
    );
  for (const f of await painter.registerFont(readFileSync(file))) {
    families.add(f.name.toLowerCase());
    inFile.set(file, f.name);
  }
};

const plain: Record<string, object> = {
  span: {},
  b: { fontWeight: 700 },
  i: { fontStyle: "italic" },
};
const dots = (v: any) => (/^-?[\d.]+(px)?$/.test(`${v}`) ? parseFloat(v) : Number.NaN);
/** How wide an element is, by how wide there's `room` for in what it's in. Not a number where that's only known once it's laid out. */
function wide(is: any = {}, room: number): number {
  if (is.width !== undefined)
    return /%$/.test(is.width) ? (room * parseFloat(is.width)) / 100 : dots(is.width);
  if (is.position !== "absolute") return room;
  const side = (k: string) => dots(is[k] ?? is.inset);
  return room - side("left") - side("right");
}
/** How large a drawing is. As in a browser, one that says nothing is as wide as there's room for, and keeps its shape; where that isn't
 *  known it's as large as its own measure. */
function sized({ props: { style = {}, ...props } }: El, room: number) {
  const [, , w, h] = `${props.viewBox ?? ""}`.split(/[\s,]+/).map(Number),
    size = (n: any) => (n === undefined || n === "auto" || /[^\d.]/.test(`${n}`) ? n : +n),
    given = { width: size(style.width ?? props.width), height: size(style.height ?? props.height) };
  if (!w || !h) return { width: given.width ?? "100%", height: given.height ?? "100%" };
  if (given.width === undefined && given.height !== undefined) {
    const high = dots(given.height);
    return { ...given, width: high ? (high * w) / h : w };
  }
  const { left = 0 } = style.position === "absolute" ? style : {},
    is = given.width === undefined ? room - (dots(left) || 0) : wide(given, room);
  return is > 0
    ? { width: is, height: given.height ?? (is * h) / w }
    : { width: given.width ?? w, height: given.height ?? h };
}
function node(el: El, images: Set<string>, reach: { by: number }, room: number): Node {
  if (el.text !== undefined) return { type: "text", text: el.text };
  const full =
    el.el === "video"
      ? { position: "absolute", left: 0, top: 0, width: world.W, height: world.H }
      : {};
  const { opacity, scale, rotate, translate, ...rest } = el.props.style ?? {},
    style = (el as any).surface ? rest : el.props.style;
  // how far ink goes past the boxes: shadows, outlines and overhanging letters
  const far = [style?.textShadow, style?.boxShadow, style?.filter, style?.WebkitTextStroke].map(
    (v) =>
      Math.max(
        0,
        ...`${v ?? ""}`
          .split(/,(?![^(]*\))/)
          .map((one) => (one.match(/-?[\d.]+(?=px)/g) ?? []).reduce((n, x) => n + Math.abs(+x), 0)),
      ),
  );
  reach.by = Math.max(reach.by, Math.max(...far) + (parseFloat(style?.fontSize) || 0) * 0.3);
  if (el.el === "svg") {
    const its = sized(el, room),
      as = { display: "block", ...style, ...its },
      words = labels(el);
    const drawn = (only?: number): Node[] => {
      layer = words && { over: words.over, only: only!, drew: 0 };
      const src = `svg:${written(el)}`,
        none = layer && !layer.drew;
      layer = undefined;
      if (none) return [];
      images.add(src);
      const whole = { position: "absolute", display: "block", left: 0, top: 0, width: "100%" };
      return [{ type: "image", src, style: words ? { ...whole, height: "100%" } : as } as Node];
    };
    if (!words) return drawn()[0];
    const at = placed(el, its);
    return {
      type: "container",
      style: { position: "relative", overflow: "hidden", ...as },
      children: [
        ...words.all.flatMap((l: Label, i) => [...drawn(i), ...set(l, at)]),
        ...drawn(words.all.length),
      ],
    } as Node;
  }
  if (el.el !== "img") {
    const all = { ...full, ...style } as any,
      // a row shares its room out, and one with a margin of its own inside has less
      inner =
        /flex|grid/.test(all.display) || /padding|border(?!Radius)/.test(Object.keys(all).join());
    return {
      type: "container",
      style: { ...(plain[el.el] ?? { display: "block" }), ...full, ...style },
      children: el.children.map((c) =>
        node(
          c,
          images,
          reach,
          inner && c.props?.style?.position !== "absolute" ? Number.NaN : wide(all, room),
        ),
      ),
    } as Node;
  }
  images.add(el.props.src);
  return { type: "image", src: el.props.src, style: { display: "block", ...style } } as Node;
}
const dashed = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`),
  safe = (v: unknown) =>
    `${v}`.replace(/[&<>"]/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[c]};`),
  // the few that are written as a script writes them
  AS_IS =
    /^(viewBox|preserveAspectRatio|markerWidth|markerHeight|refX|refY|stdDeviation|baseFrequency|numOctaves|(gradient|pattern|clipPath|mask|filter|marker|primitive)(Units|Transform|ContentUnits))$/;
const SHAPES = /^(path|circle|ellipse|rect|line|polygon|polyline)$/;
/** A path of straight strokes, each by itself: there's no inside to fill. */
const STROKES =
  /^(\s*m[\s,]*[-+.\d]+[\s,]*[-+.\d]+[\s,]*(l[\s,]*[-+.\d]+[\s,]*[-+.\d]+|[hv][\s,]*[-+.\d]+))+\s*$/i;
/** What comes down to a part of a drawing: its colours and its line's width, and where it is, while that's known. */
type Over = {
  fill?: unknown;
  stroke?: unknown;
  wide?: number;
  at?: Moved;
  seen?: Box;
  clear?: boolean;
  aside?: string;
};
/** Where a part is still told from what it's in: a pattern or a clip has a place of its own. */
const PLACED = /^(svg|g|a|path|circle|ellipse|rect|line|polygon|polyline)$/;
/** How much of its own measure a drawing shows, when that's known to be all it's as large as. */
function shown(el: El): Box | undefined {
  const [x, y, w, h] = `${el.props.viewBox ?? ""}`.split(/[\s,]+/).map(Number),
    { width = el.props.width ?? w, height = el.props.height ?? h } = el.props.style ?? {},
    [W, H] = [width, height].map((n) => (/^[\d.]+(px)?$/.test(`${n}`) ? parseFloat(n) : NaN));
  // one that's wider for its height than that shows more at its sides
  return Math.abs(W * h - H * w) <= w + h ? [x, y, x + w, y + h] : undefined;
}
/** How a drawing's own measure becomes the page's, for its words. */
function placed(el: El, { width, height }: { width: any; height: any }): Moved {
  const [x, y, w, h] = `${el.props.viewBox ?? ""}`.split(/[\s,]+/).map(Number),
    [W, H] = [dots(width), dots(height)];
  if (!h) return [1, 0, 0, 1, 0, 0];
  if (!(W > 0 && H > 0) || !/^(xMidYMid( meet)?)?$/.test(el.props.preserveAspectRatio ?? ""))
    throw new Error(
      "an <svg> with words in it has a width and a height in numbers, or none but its viewBox, and no preserveAspectRatio",
    );
  const k = Math.min(W / w, H / h);
  return [k, 0, 0, k, (W - w * k) / 2 - x * k, (H - h * k) / 2 - y * k];
}
/** While a drawing with words is written: which of its layers this is, and what's in which. */
let layer: { over: Map<El, number>; only: number; drew: number } | undefined;
/** A drawing, as its file would have it. */
function written(el: El, over: Over = {}): string {
  if (el.text !== undefined) return safe(el.text);
  if (el.el === "text") {
    if (layer && !over.aside) return "";
    throw new Error(`words can't be in a drawing's ${over.aside}: put them in the drawing itself`);
  }
  if (layer?.over.has(el)) {
    if (layer.over.get(el) !== layer.only) return "";
    layer.drew++;
  }
  const { style, children: _, ref: __, pathLength: whole, ...props } = el.props,
    is: Record<string, any> = {},
    css: string[] = [];
  for (const [k, v] of Object.entries(props))
    if (v !== undefined && !/^on[A-Z]/.test(k)) is[AS_IS.test(k) ? k : dashed(k)] = v;
  for (const [k, v] of Object.entries(style ?? {}))
    if (/^(fill|stroke|stop|color)/.test(k) || (el.el !== "svg" && /^(opacity|clip|visib)/.test(k)))
      is[dashed(k)] = v;
    else if (el.el !== "svg") css.push(`${dashed(k)}:${v}`);
  const by = whole ? length(el.el, props) / +whole : 1;
  if (by !== 1)
    for (const k of ["stroke-dasharray", "stroke-dashoffset"])
      if (is[k] !== undefined) is[k] = `${is[k]}`.replace(/[\d.]+(e-?\d+)?/g, (n) => `${+n * by}`);
  if (el.el === "line" || (el.el === "path" && STROKES.test(is.d))) is.fill = "none";
  const paint = { fill: is.fill ?? over.fill, stroke: is.stroke ?? over.stroke },
    clear = +(is.opacity ?? 1);
  if (clear <= 0) return "";
  // one with a name may be drawn again somewhere else
  const placed =
      PLACED.test(el.el) &&
      !["id", "filter", "marker-start", "marker-mid", "marker-end"].some((k) => is[k]) &&
      !/filter|marker|transform|translate|scale|rotate/.test(css.join()),
    at = !placed
      ? undefined
      : el.el !== "svg"
        ? over.at && moved(over.at, is.transform)
        : over.at
          ? undefined
          : [1, 0, 0, 1, 0, 0],
    wide =
      Number(is["stroke-width"] ?? over.wide ?? 1) *
      Math.max(2, Number(is["stroke-miterlimit"] ?? 4) / 2),
    seen = el.el === "svg" ? shown(el) : over.seen;
  // what's see-through and out of the picture is painted on a sheet as large as all of it, to be seen by nobody
  if (
    (clear < 1 || over.clear) &&
    at &&
    seen &&
    SHAPES.test(el.el) &&
    outside(el.el, is, wide, at, seen)
  )
    return "";
  if (clear >= 1) delete is.opacity;
  else if (SHAPES.test(el.el) && (paint.fill === "none" || (paint.stroke ?? "none") === "none")) {
    // in its one colour, or it's painted on a sheet of its own as large as the whole picture
    const its = paint.fill === "none" ? "stroke-opacity" : "fill-opacity",
      now = +(is[its] ?? 1) * clear;
    if (now >= 0) {
      is[its] = now;
      delete is.opacity;
    }
  }
  if (el.el === "svg") is.xmlns = "http://www.w3.org/2000/svg";
  const all = Object.entries(is).map(([k, v]) => ` ${k}="${safe(v)}"`);
  const inner = el.children.map((c) =>
    written(c, {
      ...paint,
      wide: Number(is["stroke-width"] ?? over.wide ?? 1),
      at,
      seen,
      clear: clear < 1 || over.clear,
      aside: ASIDE.test(el.el) ? `<${el.el}>` : over.aside,
    }),
  );
  if (el.el === "g" && !inner.join("")) return "";
  return `<${el.el}${all.join("")}${css.length ? ` style="${safe(css.join(";"))}"` : ""}>${inner.join("")}</${el.el}>`;
}
const box = (style: object, ...children: Node[]) =>
  ({ type: "container", style: { display: "block", ...style }, children }) as Node;

/** What was given as itself and not as what it says now, as width: w for width: w(). */
function uncalled(el: El): string {
  const all = { ...el.props?.style },
    k = Object.keys(all).find((k) => typeof all[k] === "function");
  return k
    ? `<${el.el}>'s ${k} is a function: call it`
    : (el.children?.map(uncalled).find((s) => s) ?? "");
}
/** An element on the film's page, measured. */
async function measured(el: El) {
  const { W, H } = world,
    used = new Set<string>(),
    reach = { by: 0 },
    page = box({ position: "relative", width: W, height: H }, node(el, used, reach, W));
  const images = [...used].map((src) => ({
    src,
    // one that moves is another each time, so it isn't kept
    data: src.startsWith("svg:")
      ? new TextEncoder().encode(src.slice(4))
      : (files.get(src) ?? files.set(src, readFileSync(src)).get(src)!),
  }));
  const {
      children: [root],
    } = await painter.measure(page, { width: W, height: H, images }).catch((e) => {
      throw `${e}`.includes("typeof Function") ? new Error(uncalled(el)) : e;
    }),
    rect = (m: any) =>
      [m.transform[4], m.transform[5], m.width, m.height] as [number, number, number, number];
  return { page, images, root, rect, reach };
}
/** A line of text: where it is, the element it's in, and how far from see-through. */
export type Run = { text: string; at: [number, number, number, number]; of: El; seen: number };
/** Every line of text in an element, and where it is. */
export async function lines(el: El) {
  const { root, rect } = await measured(el),
    runs: Run[] = [];
  const read = (m: typeof root, of: El | undefined, over: number) => {
    const [a, , , d, e, f] = m.transform,
      seen =
        over *
        (of && of.el !== "svg" && !(of as any).surface ? Number(of.props.style?.opacity ?? 1) : 1),
      // its words are its own children, which are measured with it
      its = of?.el === "svg" ? undefined : of?.children,
      inner = its?.filter((c) => c.text === undefined),
      all = [inner, its].find((l) => l?.length === m.children.length);
    for (const r of m.runs)
      if (r.text.trim())
        runs.push({
          text: r.text,
          at: [e + r.x * a, f + r.y * d, r.width * a, r.height * d],
          of: of ?? el,
          seen,
        });
    m.children.forEach((c, i) => read(c, all?.[i], seen));
  };
  if (root) read(root, el, 1);
  return { box: root ? rect(root) : [0, 0, 0, 0], runs };
}
/** An element where the page puts it, its box, and the part of the page its ink covers. */
export async function paint(el: El, scale: number, pixels: boolean) {
  const { W, H } = world,
    { page, images, root, rect, reach } = await measured(el);
  if (!root) return { box: [0, 0, 0, 0], at: [] };
  // where each element is, for what a player presses
  const keep = (e: El, m: typeof root) => {
    e.box = rect(m);
    const inner = e.children.filter((c) => c.text === undefined);
    if (inner.length === m.children.length) inner.forEach((c, i) => keep(c, m.children[i]));
    else if (e.children.length === m.children.length)
      e.children.forEach((c, i) => keep(c, m.children[i]));
  };
  keep(el, root);
  if (!pixels) return { box: rect(root), at: rect(root) };
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const cover = (m: typeof root) => {
    const [a, b, c, d, e, f] = m.transform;
    for (const [x, y] of [
      [0, 0],
      [m.width, 0],
      [0, m.height],
      [m.width, m.height],
    ]) {
      const X = a * x + c * y + e,
        Y = b * x + d * y + f;
      x0 = Math.min(x0, X);
      x1 = Math.max(x1, X);
      y0 = Math.min(y0, Y);
      y1 = Math.max(y1, Y);
    }
    m.children.forEach(cover);
  };
  cover(root);
  const by = Math.ceil(reach.by);
  x0 = Math.max(Math.floor(x0) - by, -W);
  y0 = Math.max(Math.floor(y0) - by, -H);
  x1 = Math.min(Math.ceil(x1) + by, 2 * W);
  y1 = Math.min(Math.ceil(y1) + by, 2 * H);
  const w = x1 - x0,
    h = y1 - y0;
  if (w <= 0 || h <= 0) return { box: rect(root), at: [] };
  const width = Math.round(w * scale),
    height = Math.round(h * scale),
    cut = box(
      { position: "relative", width: w, height: h, overflow: "hidden" },
      box({ position: "absolute", left: -x0, top: -y0, width: W, height: H }, page),
    );
  const data = await painter.render(cut, {
    width,
    height,
    devicePixelRatio: scale,
    format: "raw",
    images,
  });
  // colours go in already multiplied by their alpha, so soft edges mix as they should
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i];
    if (a < 255) for (let k = i - 3; k < i; k++) data[k] = (data[k] * a + 127) / 255;
  }
  return { box: rect(root), at: [x0, y0, w, h], pixels: data, width, height };
}
/** The outline of every letter in some words, where it is, and the middle of the lines. */
export async function outlines(text: string, is: { font?: string; weight?: number; size: number }) {
  const font = inFile.get(is.font ?? "") ?? is.font;
  if (font && !families.has(font.toLowerCase()))
    throw new Error(`there's no font "${is.font}": import its file, and put it in fonts: [ … ]`);
  const wide = (Math.max(...text.split("\n").map((l) => l.length)) + 2) * is.size * 2,
    svg = await painter.renderSvg(
      box(
        {
          width: wide,
          fontSize: is.size,
          fontFamily: font,
          fontWeight: is.weight,
          lineHeight: 1.1,
          textAlign: "center",
          whiteSpace: "pre",
        },
        { type: "text", text },
      ),
      { width: wide, height: (text.split("\n").length + 1) * is.size * 2 },
    ),
    drawn = new Map([...svg.matchAll(/<path id="(\w+)" d="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const glyphs = [...svg.matchAll(/<use href="#(\w+)"(?: x="([-\d.]+)")?(?: y="([-\d.]+)")?/g)].map(
    ([, id, x = 0, y = 0]) => ({ d: drawn.get(id) ?? "", x: +x, y: +y }),
  );
  return { glyphs, middle: wide / 2 };
}

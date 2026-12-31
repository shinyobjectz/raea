// What's wrong with where a scene's words are, found while it's run through with nothing drawn: off the picture, over
// each other or a face, small, gone too soon, or wrapped unlike the rest.
import { info, shown } from "./footage";
import { families, lines } from "./paint";
import { CLEAR } from "./edit/say";
import type { Loaded } from "./edit/commands";
import { type El, type Surface, world } from "./scene";

type Rect = [x: number, y: number, w: number, h: number];
type Laid = {
  at: number;
  caption: boolean;
  text: string;
  rows: number;
  off?: string;
  face: boolean;
  under: boolean;
};
const meet = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));

/** Everyone's face in the frame, in the frame's own pixels. */
async function faces(files: Loaded["files"]): Promise<Rect[]> {
  const out: Rect[] = [];
  for (const c of world.clips) {
    const file = [...files.values()].find((f) => f.path === c.props.src);
    if (!file) continue;
    const [x, y, w, h] = shown(c, await info(file.path)),
      at = ((c.props.start ?? 0) + (world.frame - c.from) / world.fps) * 48000,
      W = Number(c.box?.width ?? world.W),
      H = Number(c.box?.height ?? world.H);
    for (const p of file.people)
      if (p.face && p.face.h > 0.09 && Math.abs(p.at - at) <= 12000)
        out.push([
          ((p.face.x - p.face.w / 2) * file.width - x) * (W / w),
          ((p.face.y - p.face.h / 2) * file.height - y) * (H / h),
          (p.face.w * file.width * W) / w,
          (p.face.h * file.height * H) / h,
        ]);
  }
  return out;
}

/** Words as they're read: every line that's in one element, for as long as it says the same. */
type Read = { of: El; text: string; at: Rect; line: number; from: number; to: number };
const LOOKS = 4; // times a second the words are looked at
const quoted = (t: string) => `"${t.length > 40 ? `${t.slice(0, 38)}…` : t}"`;
const area = ([, , w, h]: Rect) => Math.max(w * h, 1);
/** What's hard to read: words over words, cut off, small, or gone too soon. It looks at what's written all through a film, and
 *  not only as it comes on, as most have one page with everything in it. */
function reading() {
  const now = new Map<El, Read>(),
    faults = new Map<string, { at: number; what: string[] }>(),
    sizes = new Map<string, { at: number; high: number }>();
  const fault = (kind: string, at: number, what: string) => {
    const all = faults.get(kind) ?? faults.set(kind, { at, what: [] }).get(kind)!;
    if (!all.what.includes(what)) all.what.push(what);
  };
  // counting up is the same words, and so is a line that's being written
  const same = (a: string, b: string) => {
    const [x, y] = [a, b].map((t) => t.replace(/[\d.,:]+/g, "0"));
    return y.startsWith(x) || x.startsWith(y);
  };
  const gone = (r: Read, spoken: boolean) => {
    const words = r.text.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length,
      up = (r.to - r.from) / world.fps + 1 / LOOKS;
    if (!spoken && words > 2 && up < 0.3 + words * 0.22)
      fault("soon", r.from, `${quoted(r.text)} (${words} words in ${up.toFixed(1)} s)`);
  };
  const frame = async () => {
    const { W, H, fps } = world,
      every = Math.max(1, Math.round(fps / LOOKS));
    if (world.frame % every) return;
    const f = world.frame,
      blocks = new Map<El, Read>();
    let spoken = false;
    for (const s of world.surfaces) {
      spoken ||= !!s.clip || !!(s.el as any).caption;
      const { opacity = 1, scale, rotate, translate } = s.el.props.style ?? {};
      // what's moved as a whole by more than a shift is somewhere else than it was laid
      if (s.clip || scale !== undefined || rotate !== undefined) continue;
      const [dx = 0, dy = 0] = `${translate ?? 0}`.split(" ").map((v) => parseFloat(v) || 0);
      for (const r of (await lines(s.el)).runs) {
        const seen = r.seen * Number(opacity),
          [x, y, w, h] = r.at,
          at: Rect = [x + dx, y + dy, w, h],
          b = blocks.get(r.of);
        if (seen < 0.5 || w < 2 || h < 2) continue;
        if (!b) blocks.set(r.of, { of: r.of, text: r.text.trim(), at, line: h, from: f, to: f });
        else {
          const [X, Y] = [Math.min(b.at[0], at[0]), Math.min(b.at[1], at[1])];
          b.at = [
            X,
            Y,
            Math.max(b.at[0] + b.at[2], x + dx + w) - X,
            Math.max(b.at[1] + b.at[3], y + dy + h) - Y,
          ];
          b.text += ` ${r.text.trim()}`;
        }
        // what grows as it comes is as large as it gets
        const t = r.text.trim(),
          was = sizes.get(t);
        if (t.length > 2 && !(was && was.high >= h)) sizes.set(t, { at: was?.at ?? f, high: h });
      }
    }
    // a scene may make its page anew for every frame: then the words say which is which
    const before = new Map<Read, Read>(),
      left = new Set(now.values());
    for (const b of blocks.values()) {
      const a =
        now.get(b.of) ??
        [...left].find((a) => a.text === b.text && !blocks.has(a.of)) ??
        [...left].find((a) => a.text.length > 2 && !blocks.has(a.of) && same(a.text, b.text));
      if (!a || !same(a.text, b.text)) continue;
      left.delete(a);
      before.set(b, a);
      b.from = a.from;
    }
    for (const a of left) gone(a, spoken);
    const settled = [...blocks.values()].filter((b) => {
      const a = before.get(b);
      return b.text.length > 2 && a && Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 1;
    });
    // the letters themselves, without the room a line has over and under them
    const ink = ({ at: [x, y, w, h], line }: Read): Rect => [
      x,
      y + line * 0.25,
      w,
      h - line * 0.45,
    ];
    for (const [i, a] of settled.entries()) {
      const [x, y, w, h] = ink(a);
      if (
        meet([x, y, w, h], [0, 0, W, H]) > 0 &&
        (x < -2 || y < -2 || x + w > W + 2 || y + h > H + 2)
      )
        fault("off", a.from, quoted(a.text));
      for (const b of settled.slice(i + 1))
        if (a.text !== b.text && meet(ink(a), ink(b)) > Math.min(area(ink(a)), area(ink(b))) * 0.15)
          fault("over", f, `${quoted(a.text)} and ${quoted(b.text)}`);
    }
    for (const [b, a] of before) if (a.text.length > b.text.length) b.text = a.text;
    now.clear();
    for (const [of, b] of blocks) now.set(of, b);
  };
  const SAYS: Record<string, string> = {
    over: "words are over other words",
    small: "words are too small to read on a phone",
    soon: "words are gone before they can be read",
  };
  const found = () => {
    for (const [t, { at, high }] of sizes)
      if (high / 1.2 < Math.min(world.W, world.H) * 0.024)
        fault("small", at, `${quoted(t)} (${Math.round(high / 1.2)} px)`);
    return [...faults].map(([kind, { at, what }]) => {
      const some = `${what.slice(0, 3).join(", ")}${what.length > 3 ? ` and ${what.length - 3} more` : ""}`;
      return {
        level: "look",
        at: (at * 48000) / world.fps,
        what:
          kind === "off"
            ? `${some} run${what.length > 1 ? "" : "s"} off the picture`
            : `${SAYS[kind]}: ${some}`,
      };
    });
  };
  return { frame, found };
}
/** Call `frame` for each frame, then `found`. Each thing is looked at as it comes on, and again when it has settled. */
export function layout(files?: Loaded["files"], read = false, last = 0) {
  const born = new Map<Surface, number>(),
    laid = new Map<Surface, Laid>(),
    missing = new Map<string, number>(),
    written: string[] = [],
    SETTLED = Math.round(world.fps / 2);
  const fonts = (el: El) => {
    const name = `${el.props.style?.fontFamily ?? ""}`.split(",")[0].replace(/["']/g, "").trim();
    if (name && !families.has(name.toLowerCase()) && !missing.has(name))
      missing.set(name, world.frame);
    el.children.forEach(fonts);
  };
  const words = reading();
  const frame = async () => {
    await words.frame();
    // all that's written, twice a second and at the end
    if (read && (world.frame % SETTLED === SETTLED - 1 || world.frame === last)) {
      const now: string[] = [];
      for (const s of world.surfaces)
        if (!s.clip) now.push((await lines(s.el)).runs.map((r) => r.text).join(" "));
      written.push(now.join(" "));
    }
    for (const s of world.surfaces) {
      const age = world.frame - (born.get(s) ?? born.set(s, world.frame).get(s)!);
      if (s.clip || (age && age !== SETTLED)) continue;
      fonts(s.el);
      const { box, runs } = await lines(s.el);
      if (!runs.length) continue;
      const { W, H } = world,
        off = runs.find(
          (r) =>
            r.at[0] < -2 || r.at[1] < -2 || r.at[0] + r.at[2] > W + 2 || r.at[1] + r.at[3] > H + 2,
        ),
        small = box[2] * box[3] < (W * H) / 2 || (s.el as any).caption;
      const over =
        small && files
          ? (await faces(files)).some(
              (f) => runs.reduce((n, r) => n + meet(f, r.at), 0) > f[2] * f[3] * 0.25,
            )
          : false;
      laid.set(s, {
        at: born.get(s)!,
        caption: !!(s.el as any).caption,
        text: runs.map((r) => r.text.trim()).join(" "),
        rows: new Set(runs.map((r) => Math.round(r.at[1] / 4))).size,
        off: off?.text.trim(),
        face: over,
        under:
          H > W * 1.5 &&
          runs.some(
            ({ at: [x, y, w, h] }) =>
              // there's room over and under the letters themselves
              y + h * 0.15 < H * CLEAR.top ||
              y + h * 0.85 > H * CLEAR.bottom ||
              x < W * CLEAR.side ||
              x + w > W * (1 - CLEAR.side),
          ),
      });
    }
  };
  const found = () => {
    const out: { level: string; at: number; what: string }[] = [],
      all = [...laid.values()],
      rows = all
        .filter((l) => l.caption)
        .map((l) => l.rows)
        .sort((a, b) => a - b),
      usual = rows[rows.length >> 1];
    const say = (l: Laid, what: string) =>
      out.push({ level: "look", at: (l.at * 48000) / world.fps, what });
    for (const [name, at] of missing)
      out.push({
        level: "look",
        at: (at * 48000) / world.fps,
        what: `the film has no font "${name}", so another is drawn: import face from "./its-file.woff2", and give the film fonts: [face]`,
      });
    // said once: where one caption is, they all are
    const under = all.filter((l) => l.under && l.off === undefined),
      { W, H } = world;
    if (under.length)
      say(
        under[0],
        `"${under[0].text}"${under.length > 1 ? ` and ${under.length - 1} more` : ""} would be under TikTok's, Instagram's or YouTube's own buttons and captions in an ad: keep words between ${Math.ceil(H * CLEAR.top)} and ${Math.floor(H * CLEAR.bottom)} down, and ${Math.ceil(W * CLEAR.side)} from the sides`,
      );
    for (const l of all) {
      if (l.face) say(l, `"${l.text}" is over a face`);
      if (l.caption && l.rows > usual)
        say(l, `the caption "${l.text}" takes ${l.rows} lines, and most take ${usual}`);
    }
    return [...out, ...words.found()];
  };
  return { frame, found, written };
}

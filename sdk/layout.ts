// What's wrong with where a scene's words are, found while it's run through with nothing drawn: off the picture, wrapped
// unlike the rest, or over a face.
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
  const frame = async () => {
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
      if (l.off !== undefined) say(l, `"${l.off}" runs off the picture`);
      if (l.face) say(l, `"${l.text}" is over a face`);
      if (l.caption && l.rows > usual)
        say(l, `the caption "${l.text}" takes ${l.rows} lines, and most take ${usual}`);
    }
    return out;
  };
  return { frame, found, written };
}

// A take's faces from raea cloud's footage/faces.json, for raea cut's perception.json (native.ts perception)
import { readFileSync } from "node:fs";
import { basename, extname } from "node:path";

type Box = { x: number; y: number; w: number; h: number };

/** footage/faces.json in the project (raea cloud's prep: each take's faces about once a second, found on its farm, as
 *  shares of the take's picture, [x, y, w, h, score] each), read once. A box has no raea-perceive, so a still per clip
 *  found no face there and cost each `raea cut --append` every earlier clip's lookup again (12-05: a step of 13 cuts ran
 *  past a box's 3 minutes, and no cut on a box had a face in its perception.json) */
let facesKept: Record<string, { w?: number; h?: number; t?: number[]; s?: number[][][] }> | null | undefined;
function facesFile() {
  if (facesKept === undefined)
    try {
      facesKept = JSON.parse(readFileSync(`${process.cwd()}/footage/faces.json`, "utf8"));
    } catch {
      facesKept = null;
    }
  return facesKept;
}

/** The largest face at the sample of faces.json nearest `t` (never one more than 1.5 s away), with the take's size: a
 *  face, none there (face undefined), or null when faces.json doesn't hold the take */
export function faceKept(file: string, t: number): { face?: Box; sw: number; sh: number } | null {
  const take = facesFile()?.[basename(file, extname(file))];
  const ts = take?.t, ss = take?.s;
  if (!take || !Array.isArray(ts) || !Array.isArray(ss) || !ts.length || !take.w || !take.h) return null;
  let k = 0;
  ts.forEach((x, i) => {
    if (Math.abs(x - t) < Math.abs(ts[k] - t)) k = i;
  });
  if (Math.abs(ts[k] - t) > 1.5) return null;
  const faces = (ss[k] ?? []).filter((f) => Array.isArray(f) && f.length >= 4);
  if (!faces.length) return { sw: take.w, sh: take.h };
  const [x, y, w, h] = faces.reduce((a, b) => (b[2] * b[3] > a[2] * a[3] ? b : a));
  return { face: { x, y, w, h }, sw: take.w, sh: take.h };
}

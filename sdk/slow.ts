// How long a film will take, for whoever is about to wait for it. One frame drawn by itself says it badly: it takes a tenth
// of a second or two that it doesn't among others. So what the last films really took on this computer is kept, and a guess
// is put right by it.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { home, join } from "./path.ts";

/** What a frame of a film took by itself, and among the others, in ms. */
type Took = { film: string; chip: string; rays: boolean; alone?: number; each?: number };
/** What's being drawn, and on what. */
export type Drawn = { film: string; chip: string; rays?: boolean | number };
const KEPT = 40,
  file = () => join(home(), "took.json"),
  same = (a: Took, b: Drawn) => a.chip === b.chip && a.rays === !!b.rays;

function before(): Took[] {
  try {
    return JSON.parse(readFileSync(file(), "utf8"));
  } catch {
    return [];
  }
}
/** Keeps what a frame took, the newest film last. */
export function took(what: Drawn, ms: { alone: number } | { each: number }) {
  const all = before(),
    was = all.find((t) => t.film === what.film && same(t, what)),
    now = { film: what.film, chip: what.chip, rays: !!what.rays, ...was, ...ms },
    part = `${file()}.${process.pid}`;
  try {
    mkdirSync(home(), { recursive: true });
    writeFileSync(part, JSON.stringify([...all.filter((t) => t !== was), now].slice(-KEPT)));
    renameSync(part, file());
  } catch {} // where nothing can be kept, a guess is only what it was
}
/** What a frame will take among the others, from what it took by itself: as this film did, or else as films like it do. */
export function guess(what: Drawn, alone: number): number | undefined {
  const known = before().filter((t) => same(t, what) && t.alone && t.each),
    mine = known.filter((t) => t.film === what.film),
    parts = (mine.length ? mine : known).map((t) => t.each! / t.alone!).sort((a, b) => a - b);
  return parts.length ? alone * parts[parts.length >> 1] : undefined;
}

const lasting = (ms: number) =>
  ms < 90e3 ? `${Math.round(ms / 1000)} seconds` : `${Math.round(ms / 60e3)} minutes`;
/** What a film that takes over two minutes will take. `sure` is whether a frame's time is known, not only what one took by
 *  itself: then it has to be a slow one. */
export function slow(
  each: number,
  { rays }: { rays?: boolean | number },
  frames: number,
  sure = false,
) {
  const all = each * frames,
    fewer = typeof rays === "number" && rays > 16 && all * (16 / rays);
  return all < 120e3 || (!sure && each < 500)
    ? ""
    : `a frame takes ${(each / 1000).toFixed(each < 100 ? 2 : 1)} s, so all ${frames} take about ${lasting(all)}${fewer ? `: with rays: 16 it's about ${lasting(fewer)}` : ""}`;
}
/** Says how long is left, once, when it turns out to take half as long again as was thought. */
export function late(thought: number) {
  let said = false;
  return (each: number, left: number) => {
    if (said || each < thought * 1.5 || each * left < 120e3) return "";
    said = true;
    return `it's slower than it began: about ${lasting(each * left)} left`;
  };
}

// What a job says has to be so: the lines under "## Has to be so" in its brief.md, and in the step it's at. Those that say a
// size, a length, a rate or words in quotes are looked for in the scene by raea check. The others are for whoever made it to
// see, so it says them again.
import type { Finding } from "./project.ts";

export const hasToBe = (text: string) =>
  [...text.matchAll(/^## Has to be so\s*\n([^]*?)(?=^## |$(?![^]))/gim)].flatMap(([, list]) =>
    list.split("\n").flatMap((l) => l.match(/^\s*[-*] +(.+?)\s*$/)?.[1] ?? []),
  );
const bare = (s: string) =>
  s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, "");

/** `shown` is all that's written on the picture at one moment, for each that was looked at. */
export function unlike(
  lines: string[],
  film: { width: number; height: number; fps?: number; frames?: number; sizes?: string[] },
  shown: string[],
): Finding[] {
  const { width, height, fps = 30, frames } = film,
    sizes = new Set([`${width}x${height}`, ...(film.sizes ?? [])]),
    all = shown.map(bare),
    out: Finding[] = [];
  for (const line of lines) {
    const no = (what: string, level: Finding["level"] = "broken") =>
      out.push({ level, what: `the brief has "${line}", and ${what}` });
    const left = line
      .replace(/["“]([^"”]+)["”]/g, (_, words) => {
        if (!all.some((s) => s.includes(bare(words))))
          out.push({
            level: "look",
            what: `the brief has "${words}", and that's never on it in one piece`,
          });
        return "";
      })
      .replace(/\b(\d{3,4}) ?[x×] ?(\d{3,4})\b/g, (_, w, h) => {
        if (!sizes.has(`${w}x${h}`)) no(`it's ${[...sizes].join(" and ")}`);
        return "";
      })
      .replace(/\b(\d+(?:\.\d+)?) ?(?:fps\b|frames (?:a|per|each) second\b)/gi, (_, n) => {
        if (+n !== fps) no(`it's ${fps} fps`);
        return "";
      });
    const long = left.match(
      /^\W*(?:it'?s |lasts |exactly |between |(about|around|roughly) |(under|up to|at most|no more than|no longer than) )*(?:(\d+(?:\.\d+)?) ?(?:s|sec|seconds?)? ?(?:to|and|or|[-–]) ?)?(\d+(?:\.\d+)?) ?(?:s|sec|seconds?)(?: long)?(?: at| and)?\W*$/i,
    );
    if (long && frames) {
      const [, about, under, from, to] = long,
        spare = about ? +to / 7 : 0.1, // a tenth of a second is nobody's length, and "about" is a seventh either way
        is = frames / fps;
      if (is > +to + spare || is < (under ? 0 : +(from ?? to)) - spare)
        no(`it's ${+is.toFixed(2)} seconds`);
    }
    if (
      !long &&
      left
        .replace(/\b(it|says?|shows?|reads?|and|in|at|or|is|both|each|the|words?)\b/gi, "")
        .match(/\w/)
    )
      out.push({ level: "look", what: `see for yourself: ${line}` });
  }
  return out;
}

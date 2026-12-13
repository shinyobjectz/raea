// Compilers (docs/story.feature ST5b): a telling into raea/brief's Script (the screenplay and A/V table a composition
// times its scenes from), beats as the plain script a person writes (what story.extract reads back), and findings in
// that script's numbering (what story.revise is handed).
import type { Script } from "raea/brief";
import { analyze, type Finding } from "./checks.ts";
import { beatsOf, infoOf, type RBeat } from "./load.ts";
import { listOf, type AnyStory } from "./model.ts";
import type { Audience } from "./systems/know.ts";

type ScriptBeat = Script["scenes"][number]["beats"][number];

/** What a beat shows, in words: its own onScreen, else its events' `does`. */
export const onScreenOf = (s: AnyStory, b: RBeat): string =>
  b.onScreen ?? b.shows.map((k) => s.world[k]?.does).filter(Boolean).join(". ");

/** A telling as a Script: a scene a beat, its heading the beat's place and feeling, its payoff what it pays or answers. */
export function compileScript(s: AnyStory, telling?: string): Script & { beats: string[] } {
  const w = analyze(s, telling);
  const info = infoOf(w);
  const scenes = beatsOf(w).map(({ e, key, beat }) => {
    const a = w.must<Audience>(e, "Audience");
    const lines = (beat.says ?? []).map((l) => ({ who: l.who, says: l.says, ...(l.how ? { how: l.how } : {}) }));
    const b: ScriptBeat = { onScreen: onScreenOf(s, beat), ...(lines.length ? { lines } : {}), ...(beat.seconds ? { seconds: beat.seconds } : {}) };
    const payoff = [...listOf(beat.pays).map((p) => `pays off ${p}`), ...a.answered.map((f) => `answers ${f}`)].join("; ");
    return { heading: `${key.toUpperCase()}${beat.feel ? ` · ${beat.feel}` : ""}`, beats: [b], ...(payoff ? { payoff } : {}), beat: key };
  });
  return { title: info.title ?? "Untitled", ...(info.premise ? { logline: info.premise } : {}), scenes, beats: beatsOf(w).map((b) => b.key) };
}

type J = Record<string, any>;
const speaker = (k: string) => (k === "narrator" ? "NARRATOR" : k.replace(/([a-z])([A-Z])/g, "$1 $2").toUpperCase());

/** Beats as a script a person would write: numbered (from `from`), what's seen, who says what; no keys. */
export function scriptOf(beats: J[], from = 0): string {
  return beats.map((b, n) => [`${from + n + 1}. ${b.onScreen ?? ""}`.trimEnd(), ...(b.says ?? []).filter((l: J) => l?.says).map((l: J) => `   ${speaker(l.who)}: ${l.says}`)].join("\n")).join("\n");
}

/** Findings in the script's own numbering, for a writer with the script and not the data (zoo/fns story.revise): "beat 3",
 * "Dana's arc" or "the whole script"; one line a check, errors then the rarest first; notes left out. */
export function findingsByBeat(s: AnyStory, findings: Finding[], telling?: string): string[] {
  const beats = beatsOf(analyze(s, telling));
  const at = (about: string) => {
    let k = beats.findIndex((b) => b.key === about);
    if (k < 0) k = beats.findIndex((b) => b.beat.shows.includes(about));
    return k >= 0 ? `beat ${k + 1}` : s.agents[about] ? `${about}'s arc` : "the whole script";
  };
  // a beat's key in the words becomes its number too: the writer has the script, not the keys
  const said = (t: string) => beats.reduce((x, b, k) => x.replace(new RegExp(`\\b${b.key}\\b`, "g"), `beat ${k + 1}`), t);
  const byCheck = Map.groupBy(findings.filter((f) => f.level !== "note"), (f) => f.check);
  const lines = [...byCheck.values()].map((fs) => ({ fs, where: [...new Set(fs.map((f) => at(f.about)))] }));
  return lines.sort((a, b) => +(b.fs[0].level === "error") - +(a.fs[0].level === "error") || a.where.length - b.where.length)
    .map(({ fs, where }) => `- ${where.join(", ")}: ${said(fs[0].says)}${where.length > 1 ? ` (said of ${where[0]}; the same holds at each)` : ""}`);
}

// Compilers (docs/story.feature ST5b): a telling into raea/brief's Script (the screenplay and A/V table a composition
// times its scenes from), and beats as the plain script a person writes (what story.extract reads back).
import type { Script } from "raea/brief";
import { analyze } from "./checks.ts";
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

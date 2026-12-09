// word() and useWords(): time anchored to what's said (spec: "Time anchored to words").
import { createContext, useContext } from "react";
import { useClockState, useLocalTime, type TimelineWord } from "@raea/app/clock";
import { findPhrase, type WordOptions } from "./phrase";

export { findPhrase, type WordOptions } from "./phrase";

/** The composition frame where `phrase` is said. Call it while rendering (it reads the Clock). */
export function word(phrase: string, options?: WordOptions): number {
  return findPhrase(useClockState("word").words, phrase, options);
}

/** A <Clip>'s words, in composition frames (its own words placed where it plays): what useWords gives inside it, so
 *  <Captions> and word() under a Clip follow its take's words wherever its edges move (take.tsx) */
export const ClipWordsContext = createContext<readonly TimelineWord[] | null>(null);

/** Where a subtree's words come from: the <Clip> it's in, else the Clock's (a transcript given to the render), else none */
export function useWordSource(caller: string): { words: TimelineWord[]; source: "clip" | "clock" | "none" } {
  const clock = useClockState(caller);
  const clip = useContext(ClipWordsContext);
  const { origin } = useLocalTime(caller);
  const all = clip ?? clock.words;
  const words = all.map((w) => ({ text: w.text, from: w.from - origin, to: w.to - origin }));
  return { words, source: clip ? "clip" : clock.words.length ? "clock" : "none" };
}

/** Every word heard on the timeline, in the frames of the nearest enclosing Sequence: inside a <Clip>, its take's words
 *  as the clip plays them; elsewhere the Clock's. */
export function useWords(): TimelineWord[] {
  return useWordSource("useWords").words;
}

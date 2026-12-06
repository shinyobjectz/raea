// raea/meaning (docs/hear.feature HR4): how close words are in meaning, by EmbeddingGemma 2 on this computer
// (runtime/calls/src/text.rs). On the CPU the same words always give the same numbers, so a game's step may fold a
// similarity into its state; each text's vector is kept for the process, so asking again on every frame is a lookup.
//
//   import { similar } from "raea/meaning";
//   const [[toCfo, toPlanet]] = similar(["we cut costs by half"], ["unit economics", "the environment"]);
//
// Short words a person says are read as queries (the default); a passage of a page or a script as a document.

import { hasNative, native } from "@raea/app/native";

type Read = "query" | "document";
const call = native as unknown as (name: string, args: unknown) => unknown;

/** Whether meaning can be read here (inside raea's engine; not under plain bun). */
export function canRead(): boolean {
  return hasNative();
}

/** Each text's vector (768 numbers, unit length). */
export function embed(texts: string[], as: Read = "query"): number[][] {
  return call("text.embed", { texts, as }) as number[][];
}

/** The cosine of each of `a` against each of `b`, -1 to 1: a row per `a`. */
export function similar(a: string[], b: string[], as: Read = "query"): number[][] {
  if (!a.length || !b.length) return a.map(() => []);
  return call("text.similar", { a, b, as }) as number[][];
}

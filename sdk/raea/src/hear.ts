// raea/hear (docs/hear.feature): a game that listens to the microphone. Importing this module is what asks for it:
// when the game plays live, raea starts a listener beside it (runtime/live/src/hear.rs, `raea voice`: Silero for the
// turns, Parakeet for the words, all on this computer), and what it hears reaches each frame's input as `heard` (the
// phrases whose turn ended on that frame) and `mic` (listening, speaking, loudness). They travel as marked keys
// ("Heard:WORDS", "Mic:speaking"), so they are in the play's input log and a render of the log hears the same: read
// them in the step, from its `input`, like keys.
//
//   import { heard, mic, said } from "raea/hear";
//   function step(s, input, frame) {
//     for (const phrase of heard(input)) s = judge(s, phrase);
//     if (said(input, "next slide")) s = next(s);
//     const quiet = !mic(input).speaking;
//   }
//
// A scripted entry gives the same without a microphone: {"120": {"keys": ["Heard:we sell blankets to ghosts"]}}.
// RAEA_HEAR_FROM=FILE.wav plays a recording into the listener in the microphone's place.

import type { FrameInput } from "@raea/app/clock";

/** what raea looks for in a bundle to start the listener (hear.rs MARK) */
const LISTEN = "raea/hear:listen";
(globalThis as { __raeaHear?: string }).__raeaHear = LISTEN;

export interface Mic {
  /** the models are loaded and the microphone is open */
  ready: boolean;
  /** the person is speaking (their turn hasn't ended) */
  speaking: boolean;
  /** the microphone's loudness in dBFS, as it last came (undefined before the first) */
  level?: number;
  /** the listener failed or ended */
  off?: boolean;
}

/** The phrases heard whose turn ended on this frame, in order ([] on most frames). */
export function heard(input: FrameInput): string[] {
  (globalThis as { __raeaHear?: string }).__raeaHear ??= LISTEN;
  return input.heard ?? [];
}

/** Where the microphone stands on this frame. */
export function mic(input: FrameInput): Mic {
  return input.mic ?? { ready: false, speaking: false };
}

/** A phrase's words, lowercased, without punctuation ("Next slide, please!" -> ["next", "slide", "please"]). */
export function words(text: string): string[] {
  return text.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").split(/\s+/).filter(Boolean);
}

/** Whether a phrase heard on this frame contains `phrase`'s words in order, next to each other ("next slide"). */
export function said(input: FrameInput, phrase: string): boolean {
  const want = words(phrase);
  if (!want.length) return false;
  return heard(input).some((h) => {
    const w = words(h);
    for (let i = 0; i + want.length <= w.length; i++) if (want.every((x, j) => w[i + j] === x)) return true;
    return false;
  });
}

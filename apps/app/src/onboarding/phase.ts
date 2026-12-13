import type { Loaded, Step } from "./state"

// Where a person is in onboarding, as one named phase (Onboarding.tsx renders it). It used to be worked out inline from
// eight values (loaded, the web or not, signed in, setup, required, firstRun, the step); now it's this one pure
// function, tested as a table (phase.test.ts), and shown to agents and tests as the hidden data-testid "onb-phase"
// (its data-text is phaseName's), so a driver waits for "app" instead of inferring it from screens going away.
//
//   loading            the host or raea-api hasn't answered yet
//   finish-on-web      raea.app signed in, onboarding not finished on raea.io: it waits for raea.io
//   mac-setup-ai       finished on raea.io: this computer connects the AI picked there
//   mac-setup-agent    ... then gives it a face (A8)
//   mac-setup-project  ... then makes the first project from the answers
//   step-<step>        the in-app steps (the way in when signed out; the old in-app run on a dev host or the web)
//   app                the app itself
export type Phase =
  | { kind: "loading" }
  | { kind: "finish-on-web" }
  | { kind: "mac-setup"; part: "ai" | "agent" | "project" }
  | { kind: "step"; step: InAppStep }
  | { kind: "app" }

export type InAppStep = "welcome" | "signin" | "about" | "ai" | "agent" | "workspace" | "project" | "connect" | "plan"
const IN_APP = new Set<Step>(["welcome", "signin", "about", "ai", "agent", "workspace", "project", "connect", "plan"])

/** raea.app is used signed in: signed out, only the way in shows, whatever was saved before. */
export const gated = (l: Loaded, web: boolean) => !web && !!l.required && !l.signedIn

export function phaseOf(l: Loaded | null, step: Step, web: boolean): Phase {
  if (!l) return { kind: "loading" }
  if (!web && l.signedIn && l.setup === "web") return { kind: "finish-on-web" }
  if (!web && l.signedIn && l.setup === "mac") return { kind: "mac-setup", part: step === "project" || step === "agent" ? step : "ai" }
  const g = gated(l, web)
  if (!g && (!l.firstRun || step === "done" || step === "landed")) return { kind: "app" }
  const s = g && step !== "signin" ? "welcome" : step
  return IN_APP.has(s) ? { kind: "step", step: s as InAppStep } : { kind: "app" }
}

export function phaseName(p: Phase): string {
  return p.kind === "mac-setup" ? `mac-setup-${p.part}` : p.kind === "step" ? `step-${p.step}` : p.kind
}

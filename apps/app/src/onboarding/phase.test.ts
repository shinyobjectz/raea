import { describe, expect, it } from "vitest"
import { phaseName, phaseOf } from "./phase"
import type { Loaded, Step } from "./state"

const L = (o: Partial<Loaded>): Loaded => ({ state: {}, firstRun: true, signedIn: false, plan: "free", ...o })

describe("phaseOf", () => {
  it.each([
    ["nothing loaded yet", null, "welcome", "loading"],
    ["raea.app signed out (required): the way in", L({ required: true }), "about", "step-welcome"],
    ["... unless signing in", L({ required: true }), "signin", "step-signin"],
    ["signed in, raea.io not finished", L({ signedIn: true, required: true, setup: "web" }), "welcome", "finish-on-web"],
    ["finished on raea.io: the AI first", L({ signedIn: true, required: true, setup: "mac", firstRun: false }), "ai", "mac-setup-ai"],
    ["... then its face", L({ signedIn: true, required: true, setup: "mac", firstRun: false }), "agent", "mac-setup-agent"],
    ["... then the project", L({ signedIn: true, required: true, setup: "mac", firstRun: false }), "project", "mac-setup-project"],
    ["set up: the app", L({ signedIn: true, required: true, setup: null, firstRun: false }), "ai", "app"],
    ["a dev host's first run, at About you", L({ firstRun: true }), "about", "step-about"],
    ["a first run that reached done", L({ firstRun: true }), "done", "app"],
  ] as [string, Loaded | null, Step, string][])("%s", (_what, l, step, want) => {
    expect(phaseName(phaseOf(l, step))).toBe(want)
  })

  // the gate as Onboarding.tsx wrote it inline before (11-08), for every combination: the same answer
  function before(l: Loaded | null, step: Step): string {
    if (!l) return "loading"
    if (l.signedIn && l.setup === "web") return "finish-on-web"
    // since 11-14 (A8) the Mac's setup gives the AI a face between the two
    if (l.signedIn && l.setup === "mac") return step === "project" ? "mac-setup-project" : step === "agent" ? "mac-setup-agent" : "mac-setup-ai"
    const gated = !!l.required && !l.signedIn
    if (!gated && (!l.firstRun || step === "done" || step === "landed")) return "app"
    const s = gated && step !== "signin" ? "welcome" : step
    return ["welcome", "signin", "about", "ai", "agent", "project", "connect", "plan"].includes(s) ? `step-${s}` : "app"
  }
  it("matches the inline gate it replaced, for every combination", () => {
    const steps: Step[] = ["welcome", "signin", "about", "ai", "agent", "machine", "project", "connect", "plan", "landed", "done"]
    let n = 0
    for (const signedIn of [false, true])
      for (const required of [false, true, undefined])
        for (const firstRun of [false, true])
          for (const setup of ["web", "mac", null, undefined] as const)
            for (const step of steps) {
              const l = L({ signedIn, required, firstRun, setup })
              expect(phaseName(phaseOf(l, step)), JSON.stringify({ signedIn, required, firstRun, setup, step })).toBe(before(l, step))
              n++
            }
    expect(n).toBe(528)
  })
})

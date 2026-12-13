import { describe, expect, it } from "vitest"
import { phaseName, phaseOf } from "./phase"
import type { Loaded, Step } from "./state"

const L = (o: Partial<Loaded>): Loaded => ({ state: {}, firstRun: true, signedIn: false, plan: "free", ...o })

describe("phaseOf", () => {
  it.each([
    ["nothing loaded yet", null, "welcome", false, "loading"],
    ["raea.app signed out (required): the way in", L({ required: true }), "about", false, "step-welcome"],
    ["... unless signing in", L({ required: true }), "signin", false, "step-signin"],
    ["signed in, raea.io not finished", L({ signedIn: true, required: true, setup: "web" }), "welcome", false, "finish-on-web"],
    ["finished on raea.io: the AI first", L({ signedIn: true, required: true, setup: "mac", firstRun: false }), "ai", false, "mac-setup-ai"],
    ["... then its face", L({ signedIn: true, required: true, setup: "mac", firstRun: false }), "agent", false, "mac-setup-agent"],
    ["... then the project", L({ signedIn: true, required: true, setup: "mac", firstRun: false }), "project", false, "mac-setup-project"],
    ["set up: the app", L({ signedIn: true, required: true, setup: null, firstRun: false }), "ai", false, "app"],
    ["a dev host's first run, at About you", L({ firstRun: true }), "about", false, "step-about"],
    ["a first run that reached done", L({ firstRun: true }), "done", false, "app"],
    ["the web never waits for raea.io", L({ signedIn: true, setup: "web", firstRun: false }), "ai", true, "app"],
  ] as [string, Loaded | null, Step, boolean, string][])("%s", (_what, l, step, web, want) => {
    expect(phaseName(phaseOf(l, step, web))).toBe(want)
  })

  // the gate as Onboarding.tsx wrote it inline before (11-08), for every combination: the same answer
  function before(l: Loaded | null, step: Step, web: boolean): string {
    if (!l) return "loading"
    if (!web && l.signedIn && l.setup === "web") return "finish-on-web"
    // since 11-14 (A8) the Mac's setup gives the AI a face between the two
    if (!web && l.signedIn && l.setup === "mac") return step === "project" ? "mac-setup-project" : step === "agent" ? "mac-setup-agent" : "mac-setup-ai"
    const gated = !web && !!l.required && !l.signedIn
    if (!gated && (!l.firstRun || step === "done" || step === "landed")) return "app"
    const s = gated && step !== "signin" ? "welcome" : step
    return ["welcome", "signin", "about", "ai", "agent", "project", "connect", "plan"].includes(s) ? `step-${s}` : "app"
  }
  it("matches the inline gate it replaced, for every combination", () => {
    const steps: Step[] = ["welcome", "signin", "about", "ai", "agent", "machine", "project", "connect", "plan", "landed", "done"]
    let n = 0
    for (const web of [false, true])
      for (const signedIn of [false, true])
        for (const required of [false, true, undefined])
          for (const firstRun of [false, true])
            for (const setup of ["web", "mac", null, undefined] as const)
              for (const step of steps) {
                const l = L({ signedIn, required, firstRun, setup })
                expect(phaseName(phaseOf(l, step, web)), JSON.stringify({ web, signedIn, required, firstRun, setup, step })).toBe(before(l, step, web))
                n++
              }
    expect(n).toBe(1056)
  })
})

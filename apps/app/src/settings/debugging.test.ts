import { describe, expect, it } from "vitest"
import { report } from "./Debugging"

// What Settings -> Debugging copies for a report: the computer by its system's name. It said "mac: NAME · darwin
// VERSION" on every computer, and a Windows 10 PC's person read it as raea calling their PC a Mac (0.1.7).
describe("the debugging report", () => {
  it("names the computer by its system", () => {
    const d = {
      version: "0.1.8",
      app: true,
      host: { url: "http://127.0.0.1:5180", pid: 1, up: 30, node: "v24.22.0" },
      machine: { name: "Tradejini", system: "Windows 10.0.26300" },
      api: "https://api.raea.io",
      account: null,
      auth: { state: "signed-out" },
      reach: { on: false },
      update: { state: "current" },
      log: { path: "C:\\Users\\Pat\\AppData\\Local\\raea\\Logs\\app.log", exists: true },
    }
    const r = report(d, undefined, { explain: false, showIds: false })
    expect(r).toContain("computer: Tradejini · Windows 10.0.26300")
    expect(r).not.toMatch(/\bmac:|darwin/)
    expect(r).toContain("(raea.app)")
  })
})

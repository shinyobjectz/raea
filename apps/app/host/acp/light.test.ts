import { describe, expect, it } from "vitest"
import { cleanName, lightest } from "./light.ts"

describe("an ask of a provider's lightest model", () => {
  it("picks the lightest model a provider lists, by name", () => {
    const m = (values: string[]) => ({ option: "model", current: values[0], options: values.map((v) => ({ value: v, name: v })) })
    expect(lightest(m(["default", "opus", "fable", "sonnet", "haiku"]))).toBe("haiku")
    expect(lightest(m(["gpt-5", "gpt-5-mini", "gpt-5-nano"]))).toBe("gpt-5-nano")
    expect(lightest(m(["gemini-3-pro", "gemini-3-flash", "gemini-3-flash-lite"]))).toBe("gemini-3-flash-lite")
    expect(lightest(m(["kimi-k3.1-pro"]))).toBeUndefined()
    expect(lightest(undefined)).toBeUndefined()
  })
  it("makes what the model said fit a chat's name, or takes nothing", () => {
    expect(cleanName('"Source Page Thumbnails."\n')).toBe("Source Page Thumbnails")
    expect(cleanName("Title: Launch film beat cut")).toBe("Launch film beat cut")
    expect(cleanName("**Proxy store limits**")).toBe("Proxy store limits")
    expect(cleanName("Sure! Here is a title for your conversation about the launch film and its edit")).toBe("")
    expect(cleanName("I'm not able to help with that")).toBe("")
    expect(cleanName("")).toBe("")
  })
})

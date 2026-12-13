import { describe, expect, it } from "vitest"
import { agentEditSchema, launchOf } from "./AgentEditor"
import { argsOf, argsText, envOf, envText } from "./AgentOptions"
import { ALL_TOOLS } from "./tools"

const draft = (o: Partial<Parameters<typeof launchOf>[0]> = {}) => ({ name: "Lighting", role: "", hue: 2, harness: "kimi", command: "", model: "", instructions: "", env: "", args: "", options: {}, tools: new Set<string>(ALL_TOOLS), approval: "ask" as const, servers: [], skills: [], ...o })

describe("launchOf: what the editor saves", () => {
  it("a registry agent asking each time, with every tool, keeps only what runs it", () => {
    expect(launchOf(draft(), undefined)).toEqual({ registry: "kimi", command: "", args: [] })
  })
  it("Always approve, approve in its folder", () => {
    expect(launchOf(draft({ approval: "always" }), undefined)).toMatchObject({ approve: true })
    expect(launchOf(draft({ approval: "always" }), undefined)?.allowFolder).toBeUndefined()
    expect(launchOf(draft({ approval: "folder" }), undefined)).toMatchObject({ allowFolder: true })
    expect(launchOf(draft({ approval: "folder" }), undefined)?.approve).toBeUndefined()
  })
  it("fewer tools are kept as a list; a custom command is split; its MCP servers and skills are the editor's", () => {
    const was = { registry: "kimi", command: "", args: [], mcp: [{ name: "figma", source: "x" }], approve: true, cwd: "/w" }
    const l = launchOf(draft({ harness: "custom", command: "my-agent --acp", tools: new Set(["feed_post"]), servers: ["npx -y @figma/mcp"], skills: ["https://github.com/acme/skills/tree/main/brand"] }), was)
    expect(l).toEqual({ command: "my-agent", args: ["--acp"], cwd: "/w", tools: ["feed_post"], mcp: [{ name: "figma", source: "npx -y @figma/mcp" }], skills: [{ name: "brand", source: "https://github.com/acme/skills/tree/main/brand" }] })
    // a server taken off in the editor is gone from the launch
    expect(launchOf(draft(), was).mcp).toBeUndefined()
  })
  it("an agent is its provider on a model: the model is kept with a provider, never with a command of your own (A6b)", () => {
    expect(launchOf(draft({ model: "kimi-code/k3" }), undefined)).toEqual({ registry: "kimi", command: "", args: [], model: "kimi-code/k3" })
    expect(launchOf(draft({ model: "" }), { registry: "kimi", command: "", args: [], model: "kimi-code/k3" })).toEqual({ registry: "kimi", command: "", args: [] })
    expect(launchOf(draft({ harness: "custom", command: "mine --acp", model: "kimi-code/k3" }), undefined).model).toBeUndefined()
  })
  it("its AI's options, environment and arguments are kept; Default leaves them out; a command of your own keeps only its environment (A7)", () => {
    const l = launchOf(draft({ harness: "claude", options: { effort: "max", fast: true }, env: "MAX_THINKING_TOKENS=64000\n\n", args: '--verbose "a b"' }), undefined)
    expect(l).toEqual({ registry: "claude", command: "", args: [], options: { effort: "max", fast: true }, env: { MAX_THINKING_TOKENS: "64000" }, extraArgs: ["--verbose", "a b"] })
    expect(launchOf(draft({ options: {} }), { registry: "kimi", command: "", args: [], options: { thinking: "max" }, env: { A: "1" } })).toEqual({ registry: "kimi", command: "", args: [] })
    const mine = launchOf(draft({ harness: "custom", command: "mine --acp", options: { mode: "plan" }, env: "A=1", args: "--x" }), undefined)
    expect(mine).toEqual({ command: "mine", args: ["--acp"], env: { A: "1" } })
  })
})

describe("the editor's environment and arguments", () => {
  it("reads NAME=value lines, names the ones that aren't, and keeps quoted arguments whole", () => {
    expect(envOf("A=1\n B=two=2 \nnot this")).toEqual({ env: { A: "1", B: "two=2" }, bad: ["not this"] })
    expect(envText({ A: "1", B: "2" })).toBe("A=1\nB=2")
    expect(argsOf('--a "b c" d')).toEqual(["--a", "b c", "d"])
    expect(argsText(["--a", "b c"])).toBe('--a "b c"')
    expect(agentEditSchema.safeParse({ ...draft(), env: "oops" }).success).toBe(false)
  })
})

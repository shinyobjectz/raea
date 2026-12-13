import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { syntaxErrors, topLevelHooks, withImports, written } from "./write"

describe("a composition the model writes", () => {
  it("is sent back until it renders: no registerRoot, a syntax error, raea's refusal; its imports filled in", async () => {
    const tsx = path.join(mkdtempSync(path.join(tmpdir(), "raea-write-")), "piece-v2.tsx")
    const render = vi.fn(async () => {})
    expect(await written({ source: "const a = 1;" }, tsx, render)).toEqual(["source: the file has no composition with a registerRoot"])
    const [syntax] = await written({ source: "const s = { width: 100% };\nregisterRoot(A);\n" }, tsx, render)
    expect(syntax).toMatch(/^source doesn't parse:\nline 1, column \d+: Expression expected/)
    expect(render).not.toHaveBeenCalled()
    const refused = await written({ source: "registerRoot(A);\n" }, tsx, async () => Promise.reject(new Error("Invalid hook call")))
    expect(refused[0]).toMatch(/^raea refused it: Invalid hook call\nWhat it means: a hook/)
    const out = { source: `import { registerRoot } from "raea";\nregisterRoot(() => <AbsoluteFill />);\n` }
    expect(await written(out, tsx, render)).toEqual([])
    expect(render).toHaveBeenCalledOnce()
    expect(readFileSync(tsx, "utf8")).toBe(out.source)
    expect(out.source.split("\n")[0]).toBe(`import { registerRoot, AbsoluteFill } from "raea";`)
  })

  it("names a syntax error's line before raea bundles it", () => {
    const errors = syntaxErrors(`const s = { top: 50, width: 100%, height: 50 };\nexport default s;\n`)
    expect(errors[0]).toMatch(/^line 1, column \d+: Expression expected/)
    expect(errors[0]).toContain("width: 100%")
    expect(syntaxErrors(`const a = <div style={{ width: "100%" }} />;\n`)).toEqual([])
  })

  it("names a hook called outside a component", () => {
    const src = `import { useVideoConfig, useCurrentFrame } from "raea";\nconst { fps } = useVideoConfig();\nfunction A() { const f = useCurrentFrame(); return null; }\nconst B = () => { useCurrentFrame(); return null; };\n`
    const found = topLevelHooks(src)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatch(/^line 2: useVideoConfig\(\) is called outside a component/)
  })

  it("adds the SDK names a file uses but forgot to import", () => {
    const src = `import { AbsoluteFill, registerRoot } from "raea";\nconst A = () => <AbsoluteFill><Audio src={sao("hi")} /></AbsoluteFill>;\nconst o = { sao: 1 };\nregisterRoot(() => null);\n`
    expect(withImports(src).split("\n")[0]).toBe(`import { AbsoluteFill, registerRoot, Audio, sao } from "raea";`)
    expect(withImports(`import { sao } from "raea";\nsao("a");\n`)).toBe(`import { sao } from "raea";\nsao("a");\n`)
    const local = `const interpolate = (x: number) => x;\ninterpolate(1);\n`
    expect(withImports(local)).toBe(local)
  })

  it("adds the parts it places to their own import", () => {
    const src = `import { registerRoot } from "raea";\nimport { Ad } from "./components/reel";\nconst P = () => <Ad><Hook say="a" text="b" /><Captions /><Mix lufs={-14} /></Ad>;\nregisterRoot(P);\n`
    const out = withImports(src).split("\n")
    expect(out[0]).toBe(`import { registerRoot, Mix } from "raea";`)
    expect(out[1]).toBe(`import { Ad, Hook, Captions } from "./components/reel";`)
  })
})

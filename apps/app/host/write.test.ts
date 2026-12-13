import { describe, expect, it } from "vitest"
import { parseWritten, syntaxErrors, topLevelHooks, withImports } from "./write"

describe("a composition the model writes", () => {
  it("reads the header lines and the fenced file", () => {
    const out = parseWritten("THOUGHT: six scenes.\nREPLY: Here's the first cut.\nENCODE: x264\n```tsx\nregisterRoot(() => null);\n```\n")
    expect(out).toEqual({ head: { thought: "six scenes.", reply: "Here's the first cut.", encode: "x264" }, source: "registerRoot(() => null);" })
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

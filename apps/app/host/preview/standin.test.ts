import { describe, expect, it } from "vitest"
import type { PropDef } from "../props"
import { firstMoment, standIn, standIns, timeProp } from "./standin"

const prop = (p: Partial<PropDef> & { name: string }): PropDef => ({ kind: "other", optional: false, type: "", ...p })

describe("a required prop with no value gets a stand-in in the preview", () => {
  it("a list of points is a short path, so a cable through them is drawn (the actor's Cable threw on pts.slice)", () => {
    expect(standIn(prop({ name: "pts", type: "V3[]" }))).toBe("[[-1, 0, 0], [0, 0.5, 0], [1, 0, 0]]")
    expect(standIn(prop({ name: "pts", type: "Array<[number, number, number]>" }))).toBe("[[-1, 0, 0], [0, 0.5, 0], [1, 0, 0]]")
    expect(standIn(prop({ name: "pts", type: "readonly V2[]" }))).toBe("[[0, 0], [100, 100]]")
  })
  it("an object's required fields each get theirs, a number sized by its name (the cat's view drew nothing as {})", () => {
    expect(standIn(prop({ name: "view", type: "{ d: number; lens: number }" }))).toBe('{ "d": 4, "lens": 35 }')
    expect(standIn(prop({ name: "rig", type: "{ at: V3; aim?: V3, label: string; inner: { r: number } }" }))).toBe('{ "at": [0, 0, 0], "label": "", "inner": { "r": 0.05 } }')
    // a type it can't read stays an empty object
    expect(standIn(prop({ name: "o", type: "{ [k: string]: number }" }))).toBe("{}")
    // a camera rig: its eye back and up, looking in front of it (both at the origin, it faced nowhere: the sprite's
    // card turned by NaN); a lone point stays at the origin
    expect(standIn(prop({ name: "camera", type: "Rig", shape: "{ eye: V3; at: V3; lens?: number }" }))).toBe('{ "eye": [0, 1.6, 4], "at": [0, 1, 0] }')
    expect(standIn(prop({ name: "at", type: "V3" }))).toBe("[0, 0, 0]")
    // read as fields (host/props.ts): the required ones as the page seeds them
    const fields = [prop({ name: "d", kind: "number", default: 4 }), prop({ name: "lens", kind: "number", default: 35 }), prop({ name: "note", kind: "string", optional: true, default: "" })]
    expect(standIn(prop({ name: "view", kind: "fields", type: "View", fields }))).toBe('{"d":4,"lens":35}')
  })
  it("plain kinds get a plain value, a string its own name", () => {
    expect(standIn(prop({ name: "id", kind: "string", type: "string" }))).toBe('"id"')
    expect(standIn(prop({ name: "count", kind: "number", type: "number" }))).toBe("1")
    expect(standIn(prop({ name: "r", kind: "number", type: "number" }))).toBe("0.05")
    expect(standIn(prop({ name: "color", kind: "color", type: "string" }))).toBe('"#c8c8c8"')
    expect(standIn(prop({ name: "align", kind: "choice", type: "", options: ["left", "right"] }))).toBe('"left"')
    expect(standIn(prop({ name: "onHit", type: "(n: number) => void" }))).toBe("() => null")
    expect(standIn(prop({ name: "at", type: "V3" }))).toBe("[0, 0, 0]")
  })
  it("an optional prop, one with a default, and a type with no obvious value get none", () => {
    expect(standIn(prop({ name: "size", kind: "number", type: "number", optional: true }))).toBeUndefined()
    expect(standIn(prop({ name: "size", kind: "number", type: "number", default: 4 }))).toBeUndefined()
    expect(standIn(prop({ name: "mesh", type: "Mesh" }))).toBeUndefined()
  })
  it("a prop given a value keeps it: only the missing ones are stood in for", () => {
    const defs = [prop({ name: "pts", type: "V3[]" }), prop({ name: "id", kind: "string", type: "string" }), prop({ name: "pass", type: "Pass", optional: true })]
    expect(standIns(defs, { id: "cable-1" })).toBe('{ "pts": [[-1, 0, 0], [0, 0.5, 0], [1, 0, 0]] }')
    expect(standIns(undefined, {})).toBe("{  }")
  })
})

describe("a part drawn only in its moment opens on the first moment it draws (the launch film's nacho level)", () => {
  const from = (Part: unknown, prop = "t", I?: { H: unknown }) => new Function("Part", "standIn", "I", `${firstMoment(prop)}\nreturn firstFrom(I)`)(Part, { id: "x" }, I) as number
  it("the moment is a required number named t, time or seconds that nothing gives", () => {
    expect(timeProp([prop({ name: "t", kind: "number", type: "number" })], {})).toBe("t")
    expect(timeProp([prop({ name: "seconds", kind: "number", type: "number" })], {})).toBe("seconds")
    expect(timeProp([prop({ name: "t", kind: "number", type: "number" })], { t: 3 })).toBeUndefined()
    expect(timeProp([prop({ name: "t", kind: "number", type: "number", optional: true })], {})).toBeUndefined()
    expect(timeProp([prop({ name: "t", kind: "number", type: "number", default: 0 })], {})).toBeUndefined()
    expect(timeProp([prop({ name: "count", kind: "number", type: "number" })], {})).toBeUndefined()
  })
  it("finds where it starts drawing, a quarter second apart, with the stand-ins under it", () => {
    expect(from(({ t, id }: { t: number; id: string }) => (t < 86.5 || t > 90.3 || id !== "x" ? null : {}))).toBe(86.5)
    expect(from(() => ({}))).toBe(0)
  })
  it("0 when it never draws, isn't a plain function, or throws outside a render (it uses hooks)", () => {
    expect(from(() => null)).toBe(0)
    expect(from({ $$typeof: Symbol.for("react.memo") })).toBe(0)
    expect(
      from(() => {
        throw new TypeError("Cannot read properties of null (reading 'useContext')")
      }),
    ).toBe(0)
  })
  it("an empty fragment or list is nothing drawn: a part that always answers <>…</> opens where its children start", () => {
    const FRAGMENT = Symbol.for("react.fragment")
    const frag = (children: unknown) => ({ $$typeof: Symbol.for("react.transitional.element"), type: FRAGMENT, props: { children } })
    const mesh = { $$typeof: Symbol.for("react.transitional.element"), type: () => null, props: {} }
    // the disk: a lamp and itself, each null until 66.5 s
    expect(from(({ t }: { t: number }) => frag([t >= 66.5 ? mesh : null, frag(t >= 70 ? [mesh] : [null, false])]))).toBe(66.5)
    // lyrics: a list of lines, each null outside its time
    expect(from(({ t }: { t: number }) => frag([1, 2].map((i) => (t >= 10 * i ? mesh : null))))).toBe(10)
    // words are something drawn
    expect(from(() => frag("Made in raea"))).toBe(0)
  })
  it("inside a render, a part's hooks are stubbed while it's asked and its context read, then put back", () => {
    const real = { useContext: () => ({ height: 1080 }), useRef: () => { throw new Error("a stateful hook reached React") } }
    const I = { H: real as Record<string, (...a: unknown[]) => unknown> }
    // the cat: reads its clock, keeps a ref, draws from 12.25 s
    const cat = ({ t }: { t: number }) => {
      const cfg = I.H.useContext() as { height: number }
      const r = I.H.useRef(0) as { current: number }
      const m = I.H.useMemo(() => t * 2) as number
      return cfg.height && r.current === 0 && m >= 24.5 ? {} : null
    }
    expect(from(cat, "t", I)).toBe(12.25)
    expect(I.H).toBe(real)
    // put back when the part throws too
    expect(from(() => { throw new Error("x") }, "t", I)).toBe(0)
    expect(I.H).toBe(real)
  })
})

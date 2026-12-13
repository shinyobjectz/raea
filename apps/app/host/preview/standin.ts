// What a component's required prop is given in its preview when nothing gives it a value (no default, no composition
// passing it, nothing set on the page): a value of its written type, as code, so the component draws something
// instead of throwing on `undefined` (a Cable whose `pts: V3[]` was missing threw "evaluating 'pts.slice'"). Only the
// preview's own wrapper carries it (views.ts componentView): the component's file is never changed.
import type { PropDef } from "../props.ts"

const V3 = /^(V3|Vec3|Vector3|Point3|\[number,number,number\])$/
const V2 = /^(V2|Vec2|Vector2|Point2|\[number,number\])$/

/** A number for a value named `name`, as code: what that name usually measures, so the part is seen at a size a
 *  person would set (a camera `d` metres off through a `lens` of so many mm; a radius a few centimetres). */
export function numberFor(name: string): string {
  if (/^(r|radius|thick(ness)?|width|line)$/i.test(name)) return "0.05"
  if (/^(lens|focal(Length)?|mm)$/i.test(name)) return "35"
  if (/^fov$/i.test(name)) return "50"
  if (/^(d|dist(ance)?|far|range)$/i.test(name)) return "4"
  return "1"
}

/** An object type's fields as written (`{d:number;lens:number}`, spaces taken out): name, optional, type. */
function fieldsOf(t: string): { name: string; optional: boolean; type: string }[] | undefined {
  const body = /^\{(.*)\}$/.exec(t)?.[1]
  if (body === undefined) return undefined
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if ("{[(<".includes(c)) depth++
    else if ("}])>".includes(c)) depth--
    else if ((c === ";" || c === ",") && depth === 0) (parts.push(body.slice(from, i)), (from = i + 1))
  }
  parts.push(body.slice(from))
  const out = []
  for (const part of parts.filter(Boolean)) {
    const m = /^(?:readonly)?([A-Za-z_$][\w$]*)(\??):(.+)$/.exec(part)
    if (!m) return undefined
    out.push({ name: m[1], optional: m[2] === "?", type: m[3] })
  }
  return out
}

const EYE = /^(eye|from|cam(era)?|origin|pos(ition)?)$/i
/** A point in a camera's rig (an object with an eye), as code: the eye a person's height up and 4 m back, what it
 *  looks at in front of it (an eye and an aim both at the origin face nowhere); anything else the origin. */
export function pointFor(name: string): string {
  if (EYE.test(name)) return "[0, 1.6, 4]"
  if (/^(at|target|aim|look(At)?|focus)$/i.test(name)) return "[0, 1, 0]"
  return "[0, 0, 0]"
}

/** One value of a written type (spaces taken out), as code; undefined when none fits. `name`: what it's called, for a
 *  number's size or a point's place. An object type's required fields each get theirs. */
function one(t: string, name = "", rig = false): string | undefined {
  if (V3.test(t)) return rig ? pointFor(name) : "[0, 0, 0]"
  if (V2.test(t)) return "[0, 0]"
  if (t === "number") return numberFor(name)
  if (t === "string") return '""'
  if (t === "boolean") return "false"
  if (t.includes("=>")) return "() => null"
  if (/^(React\.)?(ReactNode|ReactElement|JSX\.Element)$/.test(t)) return "null"
  const fields = fieldsOf(t)
  if (fields) {
    const eye = fields.some((f) => EYE.test(f.name))
    const got = fields.filter((f) => !f.optional).map((f) => [f.name, one(f.type, f.name, eye)] as const)
    return `{ ${got.filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${v}`).join(", ")} }`
  }
  if (t.startsWith("{") || t.startsWith("Record<")) return "{}"
  return undefined
}

/** A stand-in for a required prop with no value, as code; undefined for one that is optional or has a default, or
 *  whose type has no obvious value. A list of points is a short path, so a line or cable through them is seen. */
export function standIn(p: PropDef): string | undefined {
  if (p.optional || p.default !== undefined) return undefined
  switch (p.kind) {
    case "number":
      // a radius or a thickness of 1 is a metre-thick cable over the whole frame
      return numberFor(p.name)
    case "boolean":
      return "false"
    case "choice":
      return p.options?.length ? JSON.stringify(p.options[0]) : undefined
    case "color":
      return JSON.stringify("#c8c8c8")
    case "string":
      return JSON.stringify(p.name)
    case "fields":
      // its required fields, each as the page seeds it (host/props.ts)
      return JSON.stringify(Object.fromEntries((p.fields ?? []).filter((f) => !f.optional).map((f) => [f.name, f.default])))
  }
  const t = (p.shape ?? p.type).replace(/\s+/g, "").replace(/^readonly/, "")
  const list = /^(.+)\[\]$/.exec(t) ?? /^(?:Readonly)?Array<(.+)>$/.exec(t)
  if (!list) return one(t, p.name)
  const e = list[1].replace(/^\((.*)\)$/, "$1")
  if (V3.test(e)) return "[[-1, 0, 0], [0, 0.5, 0], [1, 0, 0]]"
  if (V2.test(e)) return "[[0, 0], [100, 100]]"
  if (e === "number") return "[0, 1]"
  return "[]"
}

const TIME = /^(t|time|seconds|secs?)$/

/** The prop that says which moment the part is at (`t`, its seconds into the film), when it is required and nothing
 *  gives it: a piece of a film draws only in its own moment (the launch film's nacho level is null outside 86.5 s to
 *  90 s), so a stand-in moment showed an empty stage. The preview finds the first moment it draws instead
 *  (`firstMoment`). */
export function timeProp(defs: PropDef[] | undefined, given: Record<string, unknown>): string | undefined {
  return defs?.find((d) => TIME.test(d.name) && d.kind === "number" && !d.optional && d.default === undefined && !(d.name in given))?.name
}

/** Code for `firstFrom(I)`: the first moment, a quarter second apart up to ten minutes, that the part (`Part`, called
 *  as the plain function it is) gives something to draw for, with the stand-ins (`standIn`) under it; 0 when it never
 *  does, isn't a plain function, or throws. `I`, React's internals, when it is called inside a render (the view's
 *  first): while it asks, the part's own hooks are answered by stubs that keep nothing (the view's hooks stay as they
 *  were) and its context reads by React, so a part that reads its clock (the cat's useVideoConfig) can be asked too.
 *  Without `I` a part with hooks throws, and opens at 0. */
export const firstMoment = (prop: string) => `const firstFrom = (I) => {
  if (typeof Part !== "function") return 0
  // something drawn: not nothing, nor a fragment or a list of nothing (a part that always answers <>…</> and fills it
  // only in its moment)
  const FRAGMENT = Symbol.for("react.fragment")
  const draws = (x) => (x == null || typeof x === "boolean" ? false : Array.isArray(x) ? x.some(draws) : typeof x === "object" && x.type === FRAGMENT ? draws(x.props && x.props.children) : true)
  const real = I && I.H
  if (real) {
    const none = () => {}
    I.H = {
      ...real,
      useRef: (v) => ({ current: v }),
      useMemo: (f) => f(),
      useCallback: (f) => f,
      useState: (v) => [typeof v === "function" ? v() : v, none],
      useReducer: (_r, a, init) => [init ? init(a) : a, none],
      useEffect: none,
      useLayoutEffect: none,
      useInsertionEffect: none,
      useImperativeHandle: none,
      useDebugValue: none,
      useId: () => ":probe:",
      useSyncExternalStore: (_s, get) => get(),
      useTransition: () => [false, (f) => f()],
      useDeferredValue: (v) => v,
      useOptimistic: (v) => [v, none],
      useActionState: (_a, st) => [st, none, false],
      useEffectEvent: (f) => f,
    }
  }
  try {
    for (let s = 0; s <= 600; s += 0.25) {
      try {
        if (draws(Reflect.apply(Part, undefined, [{ ...standIn, ${JSON.stringify(prop)}: s }]))) return s
      } catch {
        return 0
      }
    }
    return 0
  } finally {
    if (real) I.H = real
  }
}`

/** The stand-ins a preview's wrapper spreads under the props it is given, as an object literal's code ("{}" when
 *  every required prop has a value). */
export function standIns(defs: PropDef[] | undefined, given: Record<string, unknown>): string {
  const out: string[] = []
  for (const d of defs ?? []) {
    if (d.name in given) continue
    const v = standIn(d)
    if (v !== undefined) out.push(`${JSON.stringify(d.name)}: ${v}`)
  }
  return `{ ${out.join(", ")} }`
}

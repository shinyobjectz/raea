import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { compare, signatures } from "../semver.ts"

const now = readFileSync(new URL("../src/api.ts", import.meta.url), "utf8")
const at = (text: string, version: string) => ({ text, version })

test("every route of api.ts has a signature: its group, its spec and what that names", () => {
  const s = signatures(now)
  const keys = (require("../src/api.ts") as typeof import("../src/api.ts")).ROWS.map(([m, p]) => `${m} ${p.replace(/:\w+/g, ":")}`)
  expect([...s.keys()].sort()).toEqual([...keys].sort())
  expect(s.get("GET /v1/library/:/play")).toContain("library\nget<{ url: string }>()")
  expect(s.get("GET /v1/library/:/play")).toContain("const get = ")
})

test("removing or changing a route needs a major version; adding one doesn't", () => {
  const gone = now.replace(/^    "POST \/v1\/inbox\/hide": json\(\),\n/m, "")
  const typed = now.replace(`"GET /v1/library/:item/play": get<{ url: string }>()`, `"GET /v1/library/:item/play": get<{ url: string; at: number }>()`)
  const added = now.replace(/^    "POST \/v1\/inbox\/hide": json\(\),$/m, `$&\n    "POST /v1/inbox/pin": json(),`)
  const builder = now.replace("const list = <T = Json>(...errors: string[]) => spec<Query, List<T>>(\"list\", errors)", "const list = <T = Json>(...errors: string[]) => spec<Query, T[]>(\"list\", errors)")
  expect(compare(at(now, "1.2.0"), at(gone, "1.2.0")).problems).toHaveLength(1)
  expect(compare(at(now, "1.2.0"), at(gone, "1.3.0")).problems).toHaveLength(1)
  expect(compare(at(now, "1.2.0"), at(gone, "2.0.0"))).toEqual({ removed: ["POST /v1/inbox/hide"], changed: [], added: [], problems: [] })
  expect(compare(at(now, "1.2.0"), at(typed, "1.2.1")).changed).toEqual(["GET /v1/library/:/play"])
  expect(compare(at(now, "1.2.0"), at(typed, "1.2.1")).problems).toHaveLength(1)
  expect(compare(at(now, "1.2.0"), at(added, "1.2.0"))).toEqual({ removed: [], changed: [], added: ["POST /v1/inbox/pin"], problems: [] })
  expect(compare(at(now, "1.2.0"), at(builder, "1.2.0")).changed.length).toBeGreaterThan(10) // every list route
  expect(compare(at(now, "1.2.0"), at(now, "1.1.0")).problems).toHaveLength(1) // a version only rises
  expect(compare(at(now, "1.2.0"), at(now.replace('"GET /v1/library/:item/play"', '"GET /v1/library/:id/play"'), "1.2.0"))).toEqual({ removed: [], changed: [], added: [], problems: [] })
})

// The contract is the only thing the dashboard knows of the API (sdk/contract/src/api.ts): every path a module names is
// one of its routes, with the method the call says, and the page's copy of it (contract.js) is what sdk/contract makes.
// A path built some other way is held at the door: transport.js refuses one the contract doesn't list.
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { listed, ROWS } from "../../../sdk/contract/src/index.ts"
import { listedPath, scan } from "../../../sdk/contract/scan.ts"
import { listed as pageListed, ROUTES } from "../contract.js"

const root = new URL("../../../", import.meta.url).pathname
const files = Bun.spawnSync(["git", "-C", root, "ls-files", "apps/dashboard"]).stdout.toString().split("\n")
  // the page's modules and the React bundles' sources; not the dev server, its mock API, the builds, the tests or vendor
  .filter((f) => /\.(js|ts|tsx)$/.test(f) && !/\/(test|vendor)\/|\/(server|mock|contract)\.[jt]s$|build[\w-]*\.ts$|\.test\./.test(f))

test("every API path a dashboard module names is a route of the contract, with its method", () => {
  expect(files.length).toBeGreaterThan(100)
  const missing: string[] = []
  let named = 0
  for (const f of files) {
    for (const n of scan(readFileSync(root + f, "utf8"))) {
      named++
      if (!listedPath(ROWS, n)) missing.push(`${f}:${n.line}: ${n.methods?.join("|") ?? "any"} ${n.path.replace(/\u0000/g, "${…}")}`)
    }
  }
  expect(named).toBeGreaterThan(200)
  expect(missing).toEqual([])
})

test("the page's contract.js is the contract's routes, and finds a route as the contract does", () => {
  expect(ROUTES).toEqual(ROWS.map(([m, p, g, s]) => [m, p, g, s]))
  for (const [m, u] of [["GET", "/v1/libraries/footage"], ["GET", "/v1/libraries/lb-1?x=1"], ["POST", "https://api.raea.cloud/v1/projects/p1/stop"], ["GET", "/v1/projects/p1/stop"], ["GET", "/v1/nothing"]])
    expect(pageListed(m, u)?.slice(0, 3) ?? null).toEqual(listed(m, u)?.slice(0, 3) ?? null)
  expect(pageListed("GET", "/v1/libraries/footage")?.[1]).toBe("/v1/libraries/footage")
  expect(pageListed("GET", "/v1/nothing")).toBeNull()
})

// The route a request is, by the contract's routes (api.ts). Plain JavaScript, so the dashboard's page runs this same
// text: gen.ts copies it into apps/dashboard/contract.js beside the routes (match.d.ts gives its types).

/** the route a request is: one with its method whose path is the request's (its origin and query aside), each :name
 *  one segment that isn't empty; the one with the most literal segments wins (/v1/libraries/footage over :library).
 *  null when the contract has none. A route is [method, path, …]. */
export function routeOf(routes, method, url) {
  const parts = String(url).replace(/^[a-z]+:\/\/[^/]+/i, "").replace(/[?#][\s\S]*$/, "").split("/")
  const m = String(method || "GET").toUpperCase()
  let best = null, score = -1
  for (const r of routes) {
    if (r[0] !== m) continue
    const want = r[1].split("/")
    if (want.length !== parts.length) continue
    let s = 0, ok = true
    for (let i = 0; ok && i < want.length; i++) {
      if (want[i][0] === ":") ok = parts[i] !== ""
      else if (want[i] === parts[i]) s++
      else ok = false
    }
    if (ok && s > score) { best = r; score = s }
  }
  return best
}

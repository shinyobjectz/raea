// What the pages read, read once. Before this each page asked for itself, every time it was shown: the Inbox, the
// board's feed and the rail's number each fetched /v1/inbox (three times on one return to the Inbox), Projects and
// Settings each fetched /v1/clients, and going back to a page fetched everything again and drew it from nothing
// (11-30, Shane: "it keeps loading unloading"). Here a read is kept per workspace:
//   load(key, { maxAge, force })   the value; a fresh one (younger than maxAge ms) is returned as it is, one in flight
//                                  is shared by everyone who asks, and a failure keeps what was known
//   cached(key)                    what's known now for this workspace, or undefined (a page draws it at once, then
//                                  load()s: stale while it checks)
//   on(key, fn)                    told when a read brings something different (never when it's the same); -> off()
//   version(key)                   moves only when a read brought something different
//   forget(key?)                   read it again next time (after a change the page made)
// Keys are the paths below, or any GET path of the API ("/v1/library?project=<id>").
import { api, state, onWrite } from "/base.js"

const PATHS = { inbox: "/v1/inbox", home: "/v1/inbox?for=me", projects: "/v1/projects?limit=100", library: "/v1/library", clients: "/v1/clients", chats: "/v1/chats?limit=40" }
const kept = new Map() // "<workspace> <key>" -> { at, value, sig, loading }
const subs = new Map() // key -> Set<fn>
const slot = (key) => { const k = `${state.ws} ${key}`; if (!kept.has(k)) kept.set(k, { at: 0, value: undefined, sig: "", loading: null, v: 0, failedAt: 0, error: null }); return kept.get(k) }

export const cached = (key) => kept.get(`${state.ws} ${key}`)?.value
/** how long ago it was read, in ms (Infinity when it never was) */
export const age = (key) => { const s = kept.get(`${state.ws} ${key}`); return s?.at ? Date.now() - s.at : Infinity }
export function load(key, { maxAge = 0, force = false } = {}) {
  const s = slot(key), ws = state.ws
  if (!force && s.value !== undefined && Date.now() - s.at < maxAge) return Promise.resolve(s.value)
  if (s.loading) return s.loading
  // a read that just failed isn't asked again at once by every draw (11-30: the board's feed asked for the Inbox in a
  // loop while it failed): what's known is the answer for a few seconds
  if (!force && Date.now() - s.failedAt < 8000) return s.value !== undefined ? Promise.resolve(s.value) : Promise.reject(s.error)
  s.loading = api(PATHS[key] ?? key)
    .then((j) => {
      const sig = JSON.stringify(j)
      const changed = sig !== s.sig
      s.at = Date.now(); s.value = j; s.sig = sig; s.failedAt = 0
      if (changed) s.v++
      // only whoever is still on that workspace hears of it
      if (changed && ws === state.ws) for (const fn of subs.get(key) ?? []) { try { fn(j) } catch (e) { console.error(e) } }
      return j
    })
    .catch((e) => { s.failedAt = Date.now(); s.error = e; throw e })
    .finally(() => { s.loading = null })
  return s.loading
}
/** a number that moves only when a read brought something different */
export const version = (key) => kept.get(`${state.ws} ${key}`)?.v ?? 0
export function on(key, fn) {
  if (!subs.has(key)) subs.set(key, new Set())
  subs.get(key).add(fn)
  return () => subs.get(key)?.delete(fn)
}
export function forget(key) {
  for (const [k, s] of kept) if (!key || k.endsWith(` ${key}`)) s.at = 0
}
// a change made through the API: everything kept is read again when next asked for (what's known still draws at once)
onWrite(() => forget())

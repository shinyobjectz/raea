// The person's place in the app is its hash (App.tsx). App moves them with history.replaceState, which fires no
// hashchange, so it sends PLACE_EVENT too; onPlace hears both, for what follows where the person is.

/** Sent by App when it moves the person to another place. */
export const PLACE_EVENT = "raea:place"

/** Calls back whenever the place changes: App moved the person, or the hash was set (a link, back and forward). */
export function onPlace(fn: () => void): () => void {
  window.addEventListener("hashchange", fn)
  window.addEventListener(PLACE_EVENT, fn)
  return () => (window.removeEventListener("hashchange", fn), window.removeEventListener(PLACE_EVENT, fn))
}

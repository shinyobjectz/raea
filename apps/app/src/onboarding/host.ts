// The feed's host, as onboarding asks it (POST /host/*, host/server.ts): its answer, or an error in words the step can
// show as they are.
import { osWords } from "@/lib/machine"

export async function host<T = unknown>(route: string, body: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
  if (!r) throw new Error(osWords("raea's helper on this Mac isn't running. Quit raea and open it again."))
  if (!r.ok) throw new Error((await r.text()) || osWords(`raea's helper on this Mac refused this (${r.status}). Quit raea and open it again.`))
  return r.json() as Promise<T>
}

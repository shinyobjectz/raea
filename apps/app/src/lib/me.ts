// Who is signed in, for what the person signs with their name (a clip under an ask, docs/direction.feature DR6) and
// what they write (a note, a comment) and the sidebar's footer. Before 11-10 those said "Shane" for everyone.
import { useEffect, useState } from "react"
import { api } from "@/host"

let heard: string | undefined

/** The signed-in person's name (their email when the account has no name); undefined when nobody is signed in or the
 *  account service doesn't answer in a few seconds: a sign is then recorded without a name, never with a made-up one. */
export async function signedInName(): Promise<string | undefined> {
  try {
    const r = await api("/auth/me", { signal: AbortSignal.timeout(3000) })
    if (!r.ok) return undefined
    const u = ((await r.json()) as { user?: { name?: string; email?: string } }).user
    const name = u?.name?.trim() || u?.email?.trim() || undefined
    if (name) heard = name
    return name
  } catch {
    return undefined
  }
}

/** the name a note or comment is written under now: the signed-in person's as last heard, else "You" */
export const myName = () => heard ?? "You"

/** the signed-in person's name for a view, "You" until (or unless) the account answers */
export function useMyName(): string {
  const [name, setName] = useState(myName)
  useEffect(() => {
    let live = true
    void signedInName().then((n) => live && n && setName(n))
    return () => {
      live = false
    }
  }, [])
  return name
}

let login: string | undefined

/** The signed-in person's GitHub login, for their picture: this computer's host knows it once they've signed in with GitHub
 *  (host/auth.ts; on the web the host is the node the page reaches). undefined until then, or when nobody is signed in. */
export function useMyLogin(): string | undefined {
  const [now, setNow] = useState(login)
  useEffect(() => {
    let live = true
    fetch("/host/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "status" }), signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? (r.json() as Promise<{ state: string; account?: { user?: { login?: string } } }>) : null))
      .then((s) => {
        const l = s?.state === "signed-in" ? s.account?.user?.login : undefined
        if (l) login = l
        if (live && l) setNow(l)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return now
}

// Who is signed in, for what the person signs with their name (a clip under an ask, docs/direction.feature DR6) and
// what they write (a note, a comment) and the sidebar's footer. Before 11-10 those said "Shane" for everyone.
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

// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was v2's agent faces.
// Delete it together with its test, or mount it again and drop this note.
import { useState } from "react"

/** A GitHub login's shape: letters, digits and single hyphens, up to 39. An account made by raea.io's sign-in keeps the
 *  person's email where the login goes, and that must never reach github.com in a picture's address. */
export const isGitHubLogin = (login?: string | null): login is string => !!login && /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(login)

/** The person's GitHub picture over their initial, which shows when there's no GitHub login or the picture can't load. */
export function Face({ login, name, size = 32 }: { login?: string; name?: string; size?: number }) {
  const [failed, setFailed] = useState<string>()
  const initial = (login ?? name ?? "?")[0]?.toUpperCase()
  return (
    <span className="relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-selected font-medium text-ink-2" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {initial}
      {isGitHubLogin(login) && failed !== login && <img src={`https://github.com/${login}.png?size=${size * 2}`} alt="" className="absolute inset-0 size-full object-cover" onError={() => setFailed(login)} />}
    </span>
  )
}

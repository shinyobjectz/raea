// The Mac's proxy for the host's own requests (bug_17efedaf6cf94a75: "Continue on raea.io" got no answer while the
// browser reached raea.io). A browser goes through the proxy set in System Settings → Network → Proxies; Node's fetch
// never reads those settings, so on a Mac whose traffic must go through a proxy the host reached nothing. At start
// (host/node.ts) the host reads the settings with `scutil --proxy` and, when a web proxy is on and none was given in
// the environment, sends its requests through it (http.setGlobalProxyFromEnv) and passes it on to what it starts (an
// agent's npx, git). This computer's own addresses never go through it. A proxy set by an automatic configuration file
// (PAC) isn't read: it needs a script run per address, so the host goes direct there as before.
import { execFileSync } from "node:child_process"
import http from "node:http"

export interface SystemProxy {
  https?: string
  http?: string
  /** the hosts that skip it, as NO_PROXY lists them */
  noProxy: string
}

/** what never goes through a proxy: this computer, whose host and agents talk to each other */
const LOCAL = ["localhost", "127.0.0.1", "::1"]

/** `scutil --proxy`'s dictionary as key → value, and its exceptions list. */
function parse(out: string): { keys: Map<string, string>; exceptions: string[] } {
  const keys = new Map<string, string>()
  const exceptions: string[] = []
  let inList = false
  for (const raw of out.split("\n")) {
    const line = raw.trim()
    if (line.startsWith("ExceptionsList :")) inList = true
    else if (inList && line === "}") inList = false
    else if (inList) {
      const m = line.match(/^\d+ : (.+)$/)
      if (m) exceptions.push(m[1].trim())
    } else {
      const m = line.match(/^(\w+) : (.+)$/)
      if (m) keys.set(m[1], m[2].trim())
    }
  }
  return { keys, exceptions }
}

/** An exception as NO_PROXY reads it: `*.local` → `.local`; a subnet like `169.254/16` kept as written. */
const noProxyEntry = (e: string) => e.replace(/^\*\./, ".").replace(/^\*$/, "")

/** The web proxies `scutil --proxy` says are on, or none. */
export function systemProxy(out: string): SystemProxy | undefined {
  const { keys, exceptions } = parse(out)
  const on = (kind: "HTTP" | "HTTPS") => {
    const host = keys.get(`${kind}Proxy`)
    if (keys.get(`${kind}Enable`) !== "1" || !host) return undefined
    const port = keys.get(`${kind}Port`)
    return `http://${host.includes(":") ? `[${host}]` : host}${port ? `:${port}` : ""}`
  }
  const https = on("HTTPS")
  const http = on("HTTP")
  if (!https && !http) return undefined
  const skip = [...LOCAL, ...exceptions.map(noProxyEntry).filter(Boolean)]
  return { https, http, noProxy: [...new Set(skip)].join(",") }
}

/** Sends the host's requests through the Mac's web proxy when one is on and the environment names none (macOS only:
 *  host/node.ts). Returns the proxy it took, for the log. */
export function takeSystemProxy(env: NodeJS.ProcessEnv = process.env, read = () => execFileSync("/usr/sbin/scutil", ["--proxy"], { encoding: "utf8", timeout: 2000 })): SystemProxy | undefined {
  if (env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || env.RAEA_NO_SYSTEM_PROXY) return undefined
  let out: string
  try {
    out = read()
  } catch {
    return undefined
  }
  const p = systemProxy(out)
  if (!p) return undefined
  const vars = { ...(p.https ? { HTTPS_PROXY: p.https } : {}), ...(p.http ? { HTTP_PROXY: p.http } : {}), NO_PROXY: [env.NO_PROXY ?? env.no_proxy, p.noProxy].filter(Boolean).join(",") }
  Object.assign(env, vars)
  http.setGlobalProxyFromEnv(vars)
  return p
}

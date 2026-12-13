import http from "node:http"
import { afterEach, describe, expect, it } from "vitest"
import { systemProxy, takeSystemProxy } from "./net-proxy.ts"

// `scutil --proxy` on a Mac with no proxy (this computer's own), and on one set to a web proxy for HTTP and HTTPS
const NONE = `<dictionary> {
  ExceptionsList : <array> {
    0 : *.local
    1 : 169.254/16
  }
  FTPPassive : 1
}`
const SET = `<dictionary> {
  ExceptionsList : <array> {
    0 : *.local
    1 : 169.254/16
    2 : corp.example
  }
  ExcludeSimpleHostnames : 1
  FTPPassive : 1
  HTTPEnable : 1
  HTTPPort : 3128
  HTTPProxy : proxy.corp.example
  HTTPSEnable : 1
  HTTPSPort : 3129
  HTTPSProxy : proxy.corp.example
}`

describe("the Mac's proxy for the host (bug_17efedaf6cf94a75)", () => {
  const before = http.setGlobalProxyFromEnv
  afterEach(() => void (http.setGlobalProxyFromEnv = before))

  it("reads none when no web proxy is on, and both when one is", () => {
    expect(systemProxy(NONE)).toBeUndefined()
    expect(systemProxy(SET)).toEqual({ https: "http://proxy.corp.example:3129", http: "http://proxy.corp.example:3128", noProxy: "localhost,127.0.0.1,::1,.local,169.254/16,corp.example" })
    // an automatic configuration (PAC) alone isn't a proxy the host can take
    expect(systemProxy(`<dictionary> {\n  ProxyAutoConfigEnable : 1\n  ProxyAutoConfigURLString : http://wpad/wpad.dat\n}`)).toBeUndefined()
    // a proxy turned off keeps its host in the settings
    expect(systemProxy(SET.replace("HTTPSEnable : 1", "HTTPSEnable : 0").replace("HTTPEnable : 1", "HTTPEnable : 0"))).toBeUndefined()
  })

  it("takes it into the environment unless one is already given", () => {
    const taken: unknown[] = []
    http.setGlobalProxyFromEnv = (v) => (taken.push(v), () => {})
    const env: NodeJS.ProcessEnv = {}
    expect(takeSystemProxy(env, () => SET)?.https).toBe("http://proxy.corp.example:3129")
    expect(env.HTTPS_PROXY).toBe("http://proxy.corp.example:3129")
    expect(env.NO_PROXY).toContain("127.0.0.1")
    expect(taken).toHaveLength(1)
    // given in the environment (or turned off for raea), the Mac's isn't read
    expect(takeSystemProxy({ HTTPS_PROXY: "http://mine:1" }, () => SET)).toBeUndefined()
    expect(takeSystemProxy({ RAEA_NO_SYSTEM_PROXY: "1" }, () => SET)).toBeUndefined()
    // none set, or scutil failing, leaves the host as it was
    expect(takeSystemProxy({}, () => NONE)).toBeUndefined()
    expect(takeSystemProxy({}, () => { throw new Error("no scutil") })).toBeUndefined()
    expect(taken).toHaveLength(1)
  })

  it("sends fetch through it, and this Mac's own addresses past it", async () => {
    const seen: string[] = []
    const proxy = http.createServer((_q, r) => void (r.writeHead(502), r.end()))
    proxy.on("connect", (q, sock) => void (seen.push(`CONNECT ${q.url}`), sock.end("HTTP/1.1 502 Bad Gateway\r\n\r\n")))
    const local = http.createServer((_q, r) => r.end("ok"))
    await Promise.all([proxy, local].map((s) => new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok))))
    const port = (s: http.Server) => (s.address() as { port: number }).port
    const out = `<dictionary> {\n  HTTPSEnable : 1\n  HTTPSPort : ${port(proxy)}\n  HTTPSProxy : 127.0.0.1\n}`
    const env: NodeJS.ProcessEnv = {}
    // the real one, keeping what puts the global agent back as it was
    let restore = () => {}
    http.setGlobalProxyFromEnv = (v) => (restore = before(v))
    try {
      takeSystemProxy(env, () => out)
      await fetch("https://api.raea.io/v1/health").catch(() => undefined)
      expect(seen).toEqual(["CONNECT api.raea.io:443"])
      expect(await (await fetch(`http://127.0.0.1:${port(local)}/`)).text()).toBe("ok")
    } finally {
      restore()
      proxy.close()
      local.close()
    }
  })
})

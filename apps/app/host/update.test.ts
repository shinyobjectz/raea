import { describe, expect, it } from "vitest"
import { newer } from "./update.ts"

describe("newer", () => {
  it("orders versions as semver does", () => {
    expect(newer("0.1.0-dev.4", "0.1.0-dev.3")).toBe(true)
    expect(newer("0.1.0-dev.10", "0.1.0-dev.9")).toBe(true)
    expect(newer("0.1.0-dev.3", "0.1.0-dev.3")).toBe(false)
    expect(newer("0.1.0", "0.1.0-dev.9")).toBe(true)
    expect(newer("0.1.0-dev.9", "0.1.0")).toBe(false)
    expect(newer("0.2.0-dev.1", "0.1.9")).toBe(true)
    expect(newer("0.1.0-dev.1", "0.1.0-canary.2")).toBe(true)
    expect(newer("0.1.0-dev.1.1", "0.1.0-dev.1")).toBe(true)
    expect(newer("v1.0.0", "0.9.9")).toBe(true)
  })
})

describe("the update channel", () => {
  // a channel that redirects (raea.io/download/app -> github.com -> GitHub's asset host) to a manifest naming the zip
  // by its full address, and one with no release yet (404)
  async function serve(handler: (url: string, res: import("node:http").ServerResponse) => void) {
    const { createServer } = await import("node:http")
    const srv = createServer((req, res) => handler(req.url ?? "/", res))
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r))
    return { srv, base: `http://127.0.0.1:${(srv.address() as import("node:net").AddressInfo).port}` }
  }
  async function run(channel: string) {
    const { mkdtemp } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    Object.assign(process.env, { RAEA_APP_BUNDLE: "/nonexistent/raea.app", RAEA_APP_VERSION: "0.1.0-canary.3", RAEA_UPDATE_URL: channel, RAEA_UPDATE_DIR: await mkdtemp(`${tmpdir()}/raea-update-`) })
    const { updater } = await import("./update.ts")
    return updater().check()
  }

  it("follows redirects and downloads the zip from its full address", async () => {
    let zipAsked = false
    const assets = await serve((url, res) => {
      if (url === "/raea-app.json")
        return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ version: "0.1.0-canary.4", url: `${assets.base}/v/raea-0.1.0-canary.4-macos-arm64.app.zip`, sha256: "0".repeat(64), size: 3 }))
      if (url === "/v/raea-0.1.0-canary.4-macos-arm64.app.zip") return (zipAsked = true), res.writeHead(200).end("zip")
      res.writeHead(404).end()
    })
    const site = await serve((_url, res) => res.writeHead(302, { location: `${assets.base}/raea-app.json` }).end())
    const s = await run(`${site.base}/download/app`)
    site.srv.close(), assets.srv.close()
    expect(zipAsked).toBe(true)
    expect(s.state).toBe("failed")
    expect(s.error).toMatch(/doesn't match its sha256/)
  })

  // raea.app opened from Downloads runs from a read-only copy, and raea-after.sh couldn't swap 0.1.2 in (11-13): its
  // note makes the version a failure with raea.io's download, not Restart to update again; a check the person asks
  // for clears the note and tries again
  it("says a swap that failed, offers the download, and tries again on a manual check", async () => {
    let zips = 0
    const assets = await serve((url, res) => {
      if (url === "/raea-app.json") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ version: "0.1.0-canary.4", url: `${assets.base}/z.zip`, sha256: "0".repeat(64) }))
      if (url === "/z.zip") return zips++, res.writeHead(200).end("zip")
      res.writeHead(404).end()
    })
    const { mkdtemp, writeFile, access } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    const dir = await mkdtemp(`${tmpdir()}/raea-update-`)
    await writeFile(`${dir}/failed`, JSON.stringify({ version: "0.1.0-canary.4", why: "macOS runs raea from a read-only copy" }))
    Object.assign(process.env, { RAEA_APP_BUNDLE: "/nonexistent/raea.app", RAEA_APP_VERSION: "0.1.0-canary.3", RAEA_UPDATE_URL: `${assets.base}/raea-app.json`, RAEA_UPDATE_DIR: dir })
    const { updater, MAC_DOWNLOAD } = await import("./update.ts")
    const u = updater()
    expect(await u.check()).toMatchObject({ state: "failed", next: "0.1.0-canary.4", error: "macOS runs raea from a read-only copy", download: MAC_DOWNLOAD })
    expect(zips).toBe(0)
    await u.ask({ op: "check" })
    await expect(access(`${dir}/failed`)).rejects.toThrow()
    const again = await u.check()
    assets.srv.close()
    expect(zips).toBe(1)
    expect(again.error).toMatch(/doesn't match its sha256/)
  })

  it("reads a channel with no release yet (404) as up to date", async () => {
    const site = await serve((_url, res) => res.writeHead(404).end("no raea.app release yet"))
    const s = await run(`${site.base}/download/app`)
    site.srv.close()
    expect(s.state).toBe("current")
  })
})

describe("the release's feature loop", () => {
  // the update card's silent video (docs/release.feature RL7): fetched once into the feed's media, an MP4 only
  it("keeps the manifest's video in the feed's media as whats-new/<version>.mp4, once, and nothing that isn't an MP4", async () => {
    const { createServer } = await import("node:http")
    const { mkdtemp, readFile } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    let asked = 0
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(16)])
    const srv = createServer((req, res) => (asked++, req.url === "/loop.mp4" ? res.writeHead(200).end(mp4) : res.writeHead(200).end("<html>not a video</html>")))
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r))
    const base = `http://127.0.0.1:${(srv.address() as import("node:net").AddressInfo).port}/`
    process.env.RAEA_FEED_MEDIA = await mkdtemp(`${tmpdir()}/raea-media-`)
    const { featureLoop } = await import("./update.ts")
    expect(await featureLoop({ version: "0.1.3", video: "loop.mp4" }, base)).toBe("whats-new/0.1.3.mp4")
    expect(await readFile(`${process.env.RAEA_FEED_MEDIA}/whats-new/0.1.3.mp4`)).toEqual(mp4)
    expect(await featureLoop({ version: "0.1.3", video: "loop.mp4" }, base)).toBe("whats-new/0.1.3.mp4")
    expect(asked).toBe(1)
    expect(await featureLoop({ version: "0.1.4", video: "page.html" }, base)).toBeUndefined()
    expect(await featureLoop({ version: "0.1.5" }, base)).toBeUndefined()
    expect(await featureLoop({ version: "../x", video: "loop.mp4" }, base)).toBeUndefined()
    srv.close()
    delete process.env.RAEA_FEED_MEDIA
  })
})

describe("the Windows and Linux apps' channel", () => {
  it("reads the version from an app build's file name, and nothing else", async () => {
    const { buildVersion } = await import("./update.ts")
    expect(buildVersion("https://github.com/o/r/releases/download/v0.1.2/raea-0.1.2-windows-x86_64.app.exe")).toBe("0.1.2")
    expect(buildVersion("https://github.com/o/r/releases/download/v0.1.2-rc1/raea-0.1.2-rc1-linux-x86_64.app.tar.gz")).toBe("0.1.2-rc1")
    // the engine alone, the releases page, the Mac's app
    expect(buildVersion("https://github.com/o/r/releases/download/v0.1.2/raea-0.1.2-windows-x86_64.zip")).toBeUndefined()
    expect(buildVersion("https://github.com/o/r/releases")).toBeUndefined()
    expect(buildVersion("https://github.com/o/r/releases/download/v0.1.2/raea-0.1.2-macos-arm64.app.zip")).toBeUndefined()
  })

  // raea.io/download/windows answers with a redirect to the newest build: the host reads its name, fetches nothing
  async function look(platform: NodeJS.Platform, to: string | null, version = "0.1.1") {
    const { createServer } = await import("node:http")
    let fetched = 0
    const srv = createServer((req, res) => {
      if (req.url === "/download") return to ? res.writeHead(302, { location: to }).end() : res.writeHead(404).end()
      // the Mac's manifest, read only for a feature loop: none here
      if (req.url === "/download/app") return res.writeHead(404).end()
      fetched++
      res.writeHead(200).end("build")
    })
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r))
    const base = `http://127.0.0.1:${(srv.address() as import("node:net").AddressInfo).port}`
    delete process.env.RAEA_APP_BUNDLE
    Object.assign(process.env, { RAEA_APP_VERSION: version, RAEA_UPDATE_URL: `${base}/download` })
    const { updater } = await import("./update.ts")
    const s = await updater(platform).check()
    srv.close()
    return { s, fetched, base }
  }

  it("offers a newer Windows build to download, without downloading it", async () => {
    const { s, fetched, base } = await look("win32", "/v/raea-0.1.2-windows-x86_64.app.exe")
    expect(s).toMatchObject({ app: true, version: "0.1.1", state: "available", next: "0.1.2", download: `${base}/v/raea-0.1.2-windows-x86_64.app.exe` })
    expect(fetched).toBe(0)
  })

  it("is up to date on the same version, on the engine alone, and with no release (404)", async () => {
    expect((await look("linux", "/v/raea-0.1.1-linux-x86_64.app.tar.gz")).s.state).toBe("current")
    expect((await look("linux", "/v/raea-0.1.2-linux-x86_64.tar.gz")).s.state).toBe("current")
    expect((await look("win32", null)).s.state).toBe("current")
  })

  it("is off outside the app, and on the Mac without a bundle (the dev server)", async () => {
    delete process.env.RAEA_APP_BUNDLE
    delete process.env.RAEA_APP_VERSION
    const { updater } = await import("./update.ts")
    expect(updater("win32").status()).toMatchObject({ app: false, state: "off" })
    process.env.RAEA_APP_VERSION = "0.1.1"
    delete process.env.RAEA_UPDATE_URL
    expect(updater("darwin").status()).toMatchObject({ app: false, state: "off" })
    expect(updater("linux").status()).toMatchObject({ app: true, state: "idle" })
  })
})

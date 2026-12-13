import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { copyFileCmd, fileName, fileOfAsk, managerName, mediaAct, mediaFile, rangeOf, saveDialogCmd, spanName } from "./media-file.ts"

describe("a feed item's media file", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "media-file-"))
  const other = mkdtempSync(path.join(os.tmpdir(), "media-file-public-"))
  mkdirSync(path.join(root, "renders"), { recursive: true })
  writeFileSync(path.join(root, "renders", "a.mp4"), "mp4")
  writeFileSync(path.join(other, "b.mp4"), "public")

  it("is found under the media folder, then public/media, from the path the item gives", () => {
    expect(mediaFile("renders/a.mp4", [root, other])).toBe(path.join(root, "renders", "a.mp4"))
    expect(mediaFile("/media/renders/a.mp4", [root, other])).toBe(path.join(root, "renders", "a.mp4"))
    expect(readFileSync(mediaFile("b.mp4", [root, other]), "utf8")).toBe("public")
  })

  it("never leaves those folders", () => {
    expect(() => mediaFile("../../etc/passwd", [root])).toThrow(/isn't on this machine/)
    expect(() => mediaFile("renders", [root])).toThrow(/isn't on this machine/)
  })
})

describe("exporting", () => {
  it("names the copy after the item, safely on every system", () => {
    expect(fileName("Sunmelt: beach v3 / 9:16", ".mp4")).toBe("Sunmelt beach v3 9 16.mp4")
    expect(fileName("  ", ".mp4")).toBe("raea export.mp4")
    expect(fileName("..hidden", ".mov")).toBe("hidden.mov")
  })

  it("opens each system's own save dialog in Downloads", () => {
    const mac = saveDialogCmd("card.mp4", "/Users/a/Downloads", "darwin")!
    expect(mac.bin).toBe("/usr/bin/osascript")
    expect(mac.args[1]).toContain('choose file name with prompt "Export" default name "card.mp4" default location (POSIX file "/Users/a/Downloads")')
    const win = saveDialogCmd("it's.mp4", "C:\\Users\\a\\Downloads", "win32")!
    expect(win.bin).toBe("powershell.exe")
    expect(win.args.join(" ")).toContain("$d.FileName = 'it''s.mp4'")
    expect(win.args.join(" ")).toContain("MP4 (*.mp4)|*.mp4")
    const linux = saveDialogCmd("card.mp4", "/home/user/Downloads", "linux", (b) => b === "/usr/bin/zenity")!
    expect(linux.args).toContain("--filename=/home/user/Downloads/card.mp4")
    expect(saveDialogCmd("card.mp4", "/home/user/Downloads", "linux", () => false)).toBeNull()
  })

  it("calls the file manager by its name", () => {
    expect([managerName("darwin"), managerName("win32"), managerName("linux")]).toEqual(["Finder", "File Explorer", "Files"])
  })
})

describe("exporting a range (docs/timeline.feature TL2f)", () => {
  it("takes two times in order, or none for the whole file", () => {
    expect(rangeOf(undefined)).toBeUndefined()
    expect(rangeOf([3, 6.5])).toEqual([3, 6.5])
    expect(() => rangeOf([6, 3])).toThrow("the first before the second")
    expect(() => rangeOf([-1, 3])).toThrow("two times in seconds")
    expect(() => rangeOf([null, 3])).not.toThrow()
    expect(() => rangeOf(["a", 3])).toThrow("two times in seconds")
  })
  it("names the copy for its span", () => {
    expect(spanName([3, 6])).toBe("3s-6s")
    expect(spanName([3.5, 6.04])).toBe("3.5s-6s")
    expect(spanName([62, 70.5])).toBe("1m02s-1m10.5s")
    expect(fileName(`Launch film ${spanName([3, 6])}`, ".mp4")).toBe("Launch film 3s-6s.mp4")
  })
})

// Shane 11-14: "context menus on any video or image to copy, open in finder or share" (src/menus/media.tsx)
describe("any picture or video, by the URL it plays from", () => {
  const media = mkdtempSync(path.join(os.tmpdir(), "media-url-"))
  mkdirSync(path.join(media, "renders"), { recursive: true })
  mkdirSync(path.join(media, "proxies", "light"), { recursive: true })
  writeFileSync(path.join(media, "renders", "film 1.mp4"), "mp4")
  writeFileSync(path.join(media, "proxies", "light", "abc.mp4"), "light")
  const o = { media, roots: [media], sourceOf: (f: string) => (f.endsWith("abc.mp4") ? path.join(media, "renders", "film 1.mp4") : null) }

  it("finds the feed's file from /media, here or through the relay, and a project's through the host's own lookup", async () => {
    const film = path.join(media, "renders", "film 1.mp4")
    expect(await fileOfAsk({ url: "/media/renders/film%201.mp4" }, o)).toBe(film)
    expect(await fileOfAsk({ url: "http://localhost:5179/media/renders/film%201.mp4" }, o)).toBe(film)
    expect(await fileOfAsk({ url: "https://api.raea.io/v1/nodes/n1/media/renders/film%201.mp4" }, o)).toBe(film)
    expect(await fileOfAsk({ url: "/host/asset?workspace=W&project=p&path=a.png" }, { ...o, fileOf: async () => "/p/a.png" })).toBe("/p/a.png")
    await expect(fileOfAsk({ url: "/host/asset?workspace=W&project=p&path=../x" }, { ...o, fileOf: async () => null })).rejects.toThrow(/isn't on this machine/)
    await expect(fileOfAsk({ url: "/media/../../etc/passwd" }, o)).rejects.toThrow(/isn't on this machine/)
  })

  it("takes a light copy the player shows for the render it was made from", async () => {
    expect(await fileOfAsk({ url: "/media/proxies/light/abc.mp4" }, o)).toBe(path.join(media, "renders", "film 1.mp4"))
  })

  it("copies a file as each system's file manager does, a picture's pixels with it", () => {
    const mac = copyFileCmd("/a/b c.png", "darwin")!
    expect(mac.bin).toBe("/usr/bin/osascript")
    expect(mac.args.slice(-2)).toEqual(["/a/b c.png", "picture"])
    expect(copyFileCmd("/a/film.mp4", "darwin")!.args.slice(-1)).toEqual(["file"])
    const win = copyFileCmd("C:\\it's\\a.jpg", "win32")!.args.join(" ")
    expect(win).toContain("[void]$c.Add('C:\\it''s\\a.jpg')")
    expect(win).toContain("SetImage")
    expect(copyFileCmd("C:\\a.mp4", "win32")!.args.join(" ")).not.toContain("SetImage")
    const x11 = copyFileCmd("/home/user/my film.mp4", "linux", {})!
    expect(x11.args).toEqual(["-c", "printf '%s\\n' \"$1\" | xclip -selection clipboard -t text/uri-list", "sh", "file:///home/user/my%20film.mp4"])
    expect(copyFileCmd("/a.mp4", "linux", { WAYLAND_DISPLAY: "w" })!.args[1]).toContain("wl-copy --type text/uri-list")
  })

  it("answers copy, file and reveal for the file it found", async () => {
    const ran: string[][] = []
    const at = { platform: "darwin" as const, run: async (c: { bin: string; args: string[] }) => (ran.push([c.bin, ...c.args]), ""), fileOf: async () => "/m/a.png" }
    const quiet = process.env.RAEA_NO_OPEN
    process.env.RAEA_NO_OPEN = "0"
    try {
      expect(await mediaAct({ url: "/media/a.png", how: "file" }, at)).toEqual({ file: "/m/a.png" })
      expect(await mediaAct({ url: "/media/a.png", how: "copy" }, at)).toEqual({ copied: true, file: "/m/a.png" })
      expect(ran.at(-1)!.slice(-2)).toEqual(["/m/a.png", "picture"])
      expect(await mediaAct({ url: "/media/a.png", how: "reveal" }, at)).toMatchObject({ opened: true, file: "/m/a.png" })
      expect(ran.at(-1)).toEqual(["/usr/bin/open", "-R", "/m/a.png"])
      await expect(mediaAct({ url: "/media/a.png", how: "paste" }, at)).rejects.toThrow(/copy, file or where/)
    } finally {
      process.env.RAEA_NO_OPEN = quiet
    }
  })

  it("download puts the file in Downloads under its name with no dialog, and doesn't open the folder", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "dl-home-"))
    const src = path.join(home, "reel.mp4")
    writeFileSync(src, "film")
    const ran: string[][] = []
    const at = { platform: "darwin" as const, home, run: async (c: { bin: string; args: string[] }) => (ran.push([c.bin, ...c.args]), ""), fileOf: async () => src }
    const quiet = process.env.RAEA_NO_OPEN
    process.env.RAEA_NO_OPEN = "0"
    try {
      const a = await mediaAct({ path: "reel.mp4", how: "download", name: "Reel cut" }, at)
      const b = await mediaAct({ path: "reel.mp4", how: "download", name: "Reel cut" }, at)
      expect(path.basename(a.file!)).toBe("Reel cut.mp4")
      expect(path.basename(b.file!)).not.toBe("Reel cut.mp4")
      expect(readFileSync(a.file!, "utf8")).toBe("film")
      expect(ran).toEqual([])
    } finally {
      process.env.RAEA_NO_OPEN = quiet
    }
  })

  // the real pasteboard round trip, on a named board of its own so the person's clipboard is left alone
  it.runIf(process.platform === "darwin")("puts a picture's file and its pixels on a Mac pasteboard", () => {
    const png = path.join(media, "dot.png")
    // a 1x1 PNG
    writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"))
    const board = `raea-test-${process.pid}`
    const c = copyFileCmd(png, "darwin", {}, board)!
    expect(execFileSync(c.bin, c.args).toString().trim()).toBe("copied")
    const read = `function run(){ObjC.import('AppKit'); var pb=$.NSPasteboard.pasteboardWithName('${board}'); var u=pb.stringForType('public.file-url').js; var d=pb.dataForType('public.tiff'); pb.releaseGlobally; return u + ' ' + (d.isNil() ? 0 : d.length)}`
    const [url, tiff] = execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", read]).toString().trim().split(" ")
    expect(realpathSync(decodeURIComponent(new URL(url).pathname))).toBe(realpathSync(png))
    expect(Number(tiff)).toBeGreaterThan(0)
  })
})

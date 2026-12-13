import { describe, expect, it } from "vitest"
import { copyCmd, openCmd, revealCmd } from "./os-open.ts"

describe("os-open: a page, a file and the clipboard on each system", () => {
  it("is open and pbcopy on the Mac, as raea.app always ran them", () => {
    expect(openCmd("https://raea.io/link", "darwin")).toEqual({ bin: "/usr/bin/open", args: ["https://raea.io/link"] })
    expect(revealCmd("/a/app.log", "darwin")).toEqual({ bin: "/usr/bin/open", args: ["-R", "/a/app.log"] })
    expect(copyCmd("darwin")).toEqual({ bin: "/usr/bin/pbcopy", args: [] })
  })

  it("is explorer on Windows, whose exit code is ignored, and PowerShell reading UTF-8 for the clipboard", () => {
    expect(openCmd("https://raea.io/link", "win32")).toEqual({ bin: "explorer.exe", args: ["https://raea.io/link"], anyExit: true })
    expect(revealCmd("C:\\a\\app.log", "win32")).toEqual({ bin: "explorer.exe", args: ["/select,C:\\a\\app.log"], anyExit: true })
    const c = copyCmd("win32")
    expect(c.bin).toBe("powershell.exe")
    expect(c.args.join(" ")).toContain("UTF8")
  })

  it("is xdg-open on Linux (a file's folder for reveal), and wl-copy under Wayland, else xclip", () => {
    expect(openCmd("/p/a.mp4", "linux")).toEqual({ bin: "xdg-open", args: ["/p/a.mp4"] })
    expect(revealCmd("/p/logs/app.log", "linux")).toEqual({ bin: "xdg-open", args: ["/p/logs"] })
    expect(copyCmd("linux", { WAYLAND_DISPLAY: "wayland-0" }).bin).toBe("wl-copy")
    expect(copyCmd("linux", {})).toEqual({ bin: "xclip", args: ["-selection", "clipboard"] })
  })
})

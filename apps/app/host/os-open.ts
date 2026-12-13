// Opening a page or a file, showing a file in the system's file manager, and putting text on the clipboard, on the
// system the host runs on: macOS's open and pbcopy (raea.app), Windows' explorer and PowerShell (the Windows app,
// docs/app.feature AP6w), Linux's xdg-open and wl-copy or xclip (the Linux app, AP6l). Before this the host ran
// /usr/bin/open everywhere, so off the Mac "Continue on raea.io", Show in Finder and Copy failed (11-10).
import path from "node:path"

export type Cmd = { bin: string; args: string[]; /** its exit code says nothing (explorer.exe exits 1 when it worked) */ anyExit?: boolean }

export function openCmd(target: string, platform: NodeJS.Platform = process.platform): Cmd {
  if (platform === "darwin") return { bin: "/usr/bin/open", args: [target] }
  if (platform === "win32") return { bin: "explorer.exe", args: [target], anyExit: true }
  return { bin: "xdg-open", args: [target] }
}

export function revealCmd(file: string, platform: NodeJS.Platform = process.platform): Cmd {
  if (platform === "darwin") return { bin: "/usr/bin/open", args: ["-R", file] }
  if (platform === "win32") return { bin: "explorer.exe", args: [`/select,${file}`], anyExit: true }
  // freedesktop has no one way to select a file in its folder: the folder opens
  return { bin: "xdg-open", args: [path.dirname(file)] }
}

/** the text arrives on stdin */
export function copyCmd(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): Cmd {
  if (platform === "darwin") return { bin: "/usr/bin/pbcopy", args: [] }
  // clip.exe reads the console's code page and garbles anything past ASCII: PowerShell reads stdin as UTF-8
  if (platform === "win32")
    return { bin: "powershell.exe", args: ["-NoProfile", "-Command", "[Console]::InputEncoding = [Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())"] }
  return env.WAYLAND_DISPLAY ? { bin: "wl-copy", args: [] } : { bin: "xclip", args: ["-selection", "clipboard"] }
}

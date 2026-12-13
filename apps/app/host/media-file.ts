// A feed item's media file on this machine: shown in the system's file manager, or exported, copied to where the
// person picks in the system's own save dialog (Shane 11-10: "videos in the feed dont have an export button or open
// file location in finder or explorer"). The dialog is macOS's choose file name, Windows' SaveFileDialog, or zenity
// on Linux, opened in Downloads; a Linux without zenity exports into Downloads. The exported copy is then shown in
// the file manager, so the person sees where it went.
//
// Any picture or video in the app has the same doors on a right-click (Shane 11-14: "context menus on any video or
// image to copy, open in finder or share", src/ui/MediaMenu.tsx): it names its file by the URL it plays from (`url`,
// the element's src) instead of a feed item's path. A light copy the player shows in its place (a proxy, a thumbnail
// of a picture) stands for the file it was made from.
//
// POST /host/media-file {path | url, how: "reveal" | "export" | "copy" | "file" | "where", name?, range?}
//   where   {manager}: what this system calls its file manager, for the button's label
//   reveal  {opened, file, manager}
//   export  {file, manager} where it was copied, or {cancelled: true}. With range [from, to] in seconds (the timeline's
//           In and Out, docs/timeline.feature TL2f), only that span, cut by `raea media trim` (raea's encoder, which
//           signs what it writes, as every export is) and named for it
//   download {file, manager}: as export, straight into Downloads under its own name (one taken gets a number), with
//           no dialog: the Export window's Download (Shane 11-16)
//   copy    {copied, file}: the file on the system's clipboard as the file manager's Copy puts it, so it pastes into
//           Messages, Slack, Mail or a folder; a picture's pixels with it, for an app that pastes only those
//   file    {file}: its absolute path (the share sheet takes files by path: app.share in raea's window)
//
// RAEA_NO_OPEN=1 (tests, headless runs) opens no window and no dialog, and leaves the clipboard alone: export writes
// into RAEA_EXPORT_DIR (else Downloads) under the given name.

import { execFile } from "node:child_process"
import { existsSync, mkdirSync, statSync } from "node:fs"
import { cloneFile } from "./clonefile.ts"
import os from "node:os"
import path from "node:path"
import { fileOfUrl } from "./colour.ts"
import { revealCmd, type Cmd } from "./os-open.ts"
import { APP, MEDIA } from "./paths.ts"
import { sourceOfCopy } from "./preview/proxies.ts"

export const managerName = (platform: NodeJS.Platform = process.platform) => (platform === "darwin" ? "Finder" : platform === "win32" ? "File Explorer" : "Files")

/** The file a /media path names: under the media folder, else the app's public/media (renders written in dev). */
export function mediaFile(p: string, roots = [MEDIA, path.join(APP, "public", "media")]): string {
  const rel = path.normalize(p.replace(/^\/?media\//, "")).replace(/^([/\\]|\.\.[/\\])+/, "")
  for (const root of roots) {
    const file = path.join(root, rel)
    if (file.startsWith(root + path.sep) && existsSync(file) && statSync(file).isFile()) return file
  }
  throw new Error("this item's file isn't on this machine")
}

/** A name a file can have on every system: no separators or reserved characters, not empty, not too long. */
export function fileName(name: string, ext: string): string {
  // control characters can't be in a Windows file name: they go with the separators
  // oxlint-disable-next-line no-control-regex
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 120) || "raea export"
  return base + ext
}

/** The save dialog's command for this system: it prints the chosen path, and exits non-zero (or prints nothing) when
 *  the person cancels. null: this system has no dialog raea can open. */
export function saveDialogCmd(name: string, dir: string, platform: NodeJS.Platform = process.platform, has = (bin: string) => existsSync(bin)): Cmd | null {
  if (platform === "darwin")
    return { bin: "/usr/bin/osascript", args: ["-e", `POSIX path of (choose file name with prompt "Export" default name ${JSON.stringify(name)} default location (POSIX file ${JSON.stringify(dir)}))`] }
  if (platform === "win32") {
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`
    const ext = path.extname(name)
    const ps = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "$d = New-Object System.Windows.Forms.SaveFileDialog",
      `$d.InitialDirectory = ${q(dir)}`,
      `$d.FileName = ${q(name)}`,
      ext ? `$d.Filter = ${q(`${ext.slice(1).toUpperCase()} (*${ext})|*${ext}|All files (*.*)|*.*`)}` : "",
      "$d.OverwritePrompt = $true",
      "if ($d.ShowDialog() -eq 'OK') { [Console]::Out.Write($d.FileName) }",
    ].filter(Boolean)
    return { bin: "powershell.exe", args: ["-NoProfile", "-STA", "-Command", ps.join("; ")] }
  }
  const zenity = ["/usr/bin/zenity", "/usr/local/bin/zenity"].find(has)
  return zenity ? { bin: zenity, args: ["--file-selection", "--save", "--confirm-overwrite", "--title=Export", `--filename=${path.join(dir, name)}`] } : null
}

const run = (c: Cmd) =>
  new Promise<string>((ok, fail) => execFile(c.bin, c.args, { windowsHide: false }, (err, out) => (err && !(c.anyExit && typeof err.code === "number") ? fail(err) : ok(String(out)))))

/** `name`, or `name (2)`, ... : the first that isn't taken in `dir`. */
function free(dir: string, file: string): string {
  const ext = path.extname(file)
  const base = file.slice(0, file.length - ext.length)
  let n = 1
  let to = path.join(dir, file)
  while (existsSync(to)) to = path.join(dir, `${base} (${++n})${ext}`)
  return to
}

/** A span of seconds as a file's name has it: 3.5s-6s, 1m02s-1m10.5s */
export const spanName = ([a, b]: [number, number]) => {
  const t = (s: number) => {
    const tenths = Math.round(s * 10), m = Math.floor(tenths / 600), r = (tenths - m * 600) / 10
    return m ? `${m}m${r < 10 ? "0" : ""}${r}s` : `${r}s`
  }
  return `${t(a)}-${t(b)}`
}

/** The range asked for, as two seconds in order, or undefined for the whole file. */
export function rangeOf(v: unknown): [number, number] | undefined {
  if (!Array.isArray(v) || v.length !== 2) return undefined
  const [a, b] = v.map(Number)
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b <= a) throw new Error("the range is two times in seconds, the first before the second")
  return [a, b]
}

const raeaTrim = (file: string, to: string, [from, until]: [number, number]) =>
  new Promise<void>((ok, fail) => execFile(process.env.RAEA_BIN ?? "raea", ["media", "trim", file, "--from", String(from), "--to", String(until), "-o", to], { maxBuffer: 8 << 20 }, (err, _o, e) => (err ? fail(new Error(`raea media trim: ${String(e).trim() || err.message}`)) : ok())))

const PICTURE = /\.(png|jpe?g|gif|webp|heic|tiff?|bmp|avif)$/i

/** The command that puts a file on the clipboard as the file manager's Copy does; a picture's pixels with it (macOS
 *  and Windows), so it pastes into an app that takes only those. `board`: a named pasteboard instead of the general
 *  one (macOS, tests: the person's clipboard is left alone). null: this system has nothing raea can copy a file with. */
export function copyFileCmd(file: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, board?: string): Cmd | null {
  const picture = PICTURE.test(file)
  if (platform === "darwin") {
    // one pasteboard item holding the file's URL and, for a picture, its TIFF: Finder pastes the file, Preview the image
    const js = [
      "function run(argv) {",
      "ObjC.import('AppKit');",
      "var pb = argv[2] ? $.NSPasteboard.pasteboardWithName(argv[2]) : $.NSPasteboard.generalPasteboard;",
      "pb.clearContents;",
      "var item = $.NSPasteboardItem.alloc.init;",
      "item.setStringForType($.NSURL.fileURLWithPath(argv[0]).absoluteString, 'public.file-url');",
      "if (argv[1] === 'picture') { var img = $.NSImage.alloc.initWithContentsOfFile(argv[0]); if (!img.isNil()) item.setDataForType(img.TIFFRepresentation, 'public.tiff'); }",
      "return pb.writeObjects($.NSArray.arrayWithObject(item)) ? 'copied' : 'refused';",
      "}",
    ].join(" ")
    return { bin: "/usr/bin/osascript", args: ["-l", "JavaScript", "-e", js, file, picture ? "picture" : "file", ...(board ? [board] : [])] }
  }
  if (platform === "win32") {
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`
    const ps = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "Add-Type -AssemblyName System.Drawing",
      "$d = New-Object System.Windows.Forms.DataObject",
      "$c = New-Object System.Collections.Specialized.StringCollection",
      `[void]$c.Add(${q(file)})`,
      "$d.SetFileDropList($c)",
      picture ? `$d.SetImage([System.Drawing.Image]::FromFile(${q(file)}))` : "",
      "[System.Windows.Forms.Clipboard]::SetDataObject($d, $true)",
    ].filter(Boolean)
    return { bin: "powershell.exe", args: ["-NoProfile", "-STA", "-Command", ps.join("; ")] }
  }
  // freedesktop: the file as a URI list, which file managers and chat apps paste as the file
  const uri = "file://" + file.split("/").map(encodeURIComponent).join("/")
  const tool = env.WAYLAND_DISPLAY ? 'wl-copy --type text/uri-list' : "xclip -selection clipboard -t text/uri-list"
  return { bin: "/bin/sh", args: ["-c", `printf '%s\\n' "$1" | ${tool}`, "sh", uri] }
}

/** The file a request names: a feed item's `path` under /media, or the `url` a picture or video plays from; a light
 *  copy (a proxy, a picture's thumbnail) gives way to the file it was made from. */
export async function fileOfAsk(b: { path?: string; url?: string }, o: { media?: string; roots?: string[]; fileOf?: typeof fileOfUrl; sourceOf?: (file: string) => string | null } = {}): Promise<string> {
  const media = o.media ?? MEDIA
  const roots = o.roots ?? [media, path.join(APP, "public", "media")]
  let file: string | null
  if (b.url) {
    const at = new URL(b.url, "http://host").pathname.replace(/^\/v1\/nodes\/[^/]+(?=\/media\/)/, "")
    file = at.startsWith("/media/") ? mediaFile(decodeURIComponent(at), roots) : await (o.fileOf ?? fileOfUrl)(b.url, media)
  } else file = mediaFile(String(b.path ?? ""), roots)
  if (!file) throw new Error("this picture's file isn't on this machine")
  return (o.sourceOf ?? sourceOfCopy)(file) ?? file
}

export async function mediaAct(b: { path?: string; url?: string; how?: string; name?: string; range?: unknown }, o: { platform?: NodeJS.Platform; home?: string; run?: (c: Cmd) => Promise<string>; trim?: (file: string, to: string, range: [number, number]) => Promise<void>; fileOf?: (b: { path?: string; url?: string }) => Promise<string> } = {}) {
  const platform = o.platform ?? process.platform
  const manager = managerName(platform)
  if (b.how === "where") return { manager }
  const file = await (o.fileOf ?? fileOfAsk)(b)
  const exec = o.run ?? run
  const quiet = process.env.RAEA_NO_OPEN === "1"
  if (b.how === "file") return { file }
  if (b.how === "reveal") {
    if (!quiet) await exec(revealCmd(file, platform))
    return { opened: !quiet, file, manager }
  }
  if (b.how === "copy") {
    const cmd = copyFileCmd(file, platform)
    if (!cmd) throw new Error("this system has no way for raea to copy a file")
    if (!quiet) await exec(cmd)
    return { copied: !quiet, file }
  }
  if (b.how !== "export" && b.how !== "download") throw new Error(`how is reveal, export, download, copy, file or where, not ${b.how}`)
  const downloads = path.join(o.home ?? os.homedir(), "Downloads")
  const range = rangeOf(b.range)
  const base = b.name || path.basename(file, path.extname(file))
  const name = range ? fileName(`${base} ${spanName(range)}`, ".mp4") : fileName(base, path.extname(file))
  let to: string
  if (quiet || b.how === "download") {
    const dir = (quiet ? process.env.RAEA_EXPORT_DIR : undefined) ?? downloads
    mkdirSync(dir, { recursive: true })
    to = free(dir, name)
  } else {
    const dialog = saveDialogCmd(name, existsSync(downloads) ? downloads : (o.home ?? os.homedir()), platform)
    if (dialog) {
      // a cancelled dialog: osascript exits 1, the others print nothing
      const picked = (await exec(dialog).catch(() => "")).trim()
      if (!picked) return { cancelled: true, manager }
      to = picked
    } else {
      mkdirSync(downloads, { recursive: true })
      to = free(downloads, name)
    }
  }
  if (range) {
    if (path.resolve(to) === path.resolve(file)) throw new Error("a span can't be written over the film it is cut from")
    await (o.trim ?? raeaTrim)(file, to, range)
  } else if (path.resolve(to) !== path.resolve(file)) cloneFile(file, to)
  // an export is shown where it went; a download stays put, the window saying where it is
  if (!quiet && b.how === "export") await exec(revealCmd(to, platform)).catch(() => {})
  return { file: to, manager }
}

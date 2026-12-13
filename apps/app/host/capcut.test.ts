import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { readDraft, toCapcut, whyNot } from "./capcut"

// what `raea export capcut` printed for capcut.feature's fixture (11-11), trimmed
const SAID = `APPLIED  CapCut draft "edit 2" at /Users/you/Movies/CapCut/User Data/Projects/com.lveditor.draft/edit 2: 5 tracks, 3 footage clips, 2 overlay clips (ProRes 4444, 7.4 MB), 1 sound; 6.00 s at 30 fps, 1920x1080; entered in CapCut's project list (its list before: /Users/you/.raea/capcut/backups/root_meta_info.1.json); markers from CapCut 8.5.0 (no draft CapCut made is in the store)
         the reference render and the movies raea drew: out/capcut/edit 2
  note  clip.mp4 (frames 0-59): moves or scales in its box; placed as its first frame shows it (CapCut keyframes don't carry yet)`

describe("CapCut from the app", () => {
  it("reads the draft raea made: its name, folder, whether CapCut lists it, and what shows differently", () => {
    const d = readDraft(SAID)!
    expect(d.name).toBe("edit 2")
    expect(d.dir).toBe("/Users/you/Movies/CapCut/User Data/Projects/com.lveditor.draft/edit 2")
    expect(d.listed).toBe(true)
    expect(d.notes).toEqual(["clip.mp4 (frames 0-59): moves or scales in its box; placed as its first frame shows it (CapCut keyframes don't carry yet)"])
    expect(readDraft(SAID.replace("entered in CapCut's project list (", "not entered in CapCut's project list: x ("))!.listed).toBe(false)
    expect(readDraft("APPLIED  12 frames")).toBeNull()
  })

  it("says why not as what to do, not as the CLI's flags", () => {
    expect(whyNot("REFUSED  CapCut is open: it rewrites its project list when it quits, which would drop the new draft from it. Quit CapCut and export again, or pass --no-register (the draft lands in its folder, unlisted) or -o DIR")).toMatch(/^CapCut is open\. Quit it and export again/)
    expect(whyNot("REFUSED  CapCut hasn't kept a project on this machine (/x isn't there): open CapCut once, or write the draft folder with -o DIR")).toMatch(/^Open CapCut once first/)
    expect(whyNot("REFUSED  the render failed:\nsomething")).toBe("the render failed:")
  })

  it("exports the item's own composition, from its folder, and refuses anything else", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capcut-"))
    const tsx = path.join(dir, "edit.tsx")
    writeFileSync(tsx, "export default null\n")
    const asked: { args: string[]; cwd: string }[] = []
    const d = await toCapcut(tsx, async (args, cwd) => (asked.push({ args, cwd }), SAID))
    expect(asked).toEqual([{ args: ["export", "capcut", tsx], cwd: dir }])
    expect(d.name).toBe("edit 2")
    await expect(toCapcut("/x/clip.mp4", async () => SAID)).rejects.toThrow(/composition/)
    await expect(toCapcut(path.join(dir, "gone.tsx"), async () => SAID)).rejects.toThrow(/isn't on this computer/)
    await expect(toCapcut(tsx, async () => "REFUSED  CapCut is open: x")).rejects.toThrow(/Quit it/)
  })
})

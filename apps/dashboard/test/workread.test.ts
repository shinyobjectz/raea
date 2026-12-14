// What the working view's desktop reads from an agent's steps (board-simple/workread.js), on the shapes a studio's
// streams carried on 11-30: Gemini's command_line and rawOutput (Mewlington, Brackenvole, The Sudsmarrow), and Claude Code's
// command and edit strings. Nothing it hands the page is a command, a path or a file name.
import { expect, test } from "bun:test"
import { askedLinks, askedOf, changeLine, cleanVerdict, cutNumbers, cutOf, learnWords, linesOf, partOf, readCall, readOutput } from "../workread.js"

const W = "/home/sprite/work/threads/resp_dbf07716b43be867c553fb248ead3b7d"
const exec = (command_line: string) => ({ sessionUpdate: "tool_call", kind: "execute", title: command_line, rawInput: { command_line, working_dir: W } })

test("a cut is named by the convention, its versions one cut", () => {
  expect(cutOf("out/cuts/mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16.mp4")).toEqual({ key: "mewlington_angle1_vetbill_pickle_hooka_hostlines", name: "Angle 1 · Vet bill · Pickle · Hook A · Host lines", v: 2, size: "9:16" })
  expect(cutOf("mewlington-angle1-vetbill-pickle-hooka-hostlines-v2")?.key).toBe("mewlington_angle1_vetbill_pickle_hooka_hostlines")
  expect(cutOf("brackenvole_a1_fakeface_v1_9x16.sheet.jpg")?.name).toBe("Angle 1 · Fake face")
  expect(cutOf("brackenvole_a1_fakeface_v1_9x16.perception.json")?.name).toBe("Angle 1 · Fake face")
  expect(cutOf("components/MewlingtonAd.tsx")).toBeNull()
})

test("the project's parts in words; the agent's scratch and raea's own files are none of them", () => {
  expect(partOf(`${W}/components/BrackenvoleUI.tsx`)).toMatchObject({ label: "Brackenvole UI", group: "edit" })
  expect(partOf(`${W}/scripts/build_cuts_data.py`)).toMatchObject({ label: "Cut list", group: "edit" })
  expect(partOf(`${W}/brief.ts`)).toMatchObject({ label: "The brief", group: "brief" })
  expect(partOf(`${W}/media/refs/Brackenvole_Angle1_Video2.mp4`)).toMatchObject({ label: "Angle 1 · Video 2", group: "footage" })
  expect(partOf("/home/sprite/.agent-homes/driftquarrel/gemini/.gemini/antigravity-acp/brain/x/scratch/build_cuts.py")).toBeNull()
  expect(partOf("/opt/raea/share/raea/sdk/check/src/packs/place.ts")).toBeNull()
  expect(partOf(`${W}/previews/fb_test/c5/f158.jpg`)).toBeNull()
})

test("a render, a still, a contact sheet and a verdict, from their commands", () => {
  const render = readCall(exec("python3 scripts/build_cuts_data.py && raea render cuts_v2.tsx --composition mewlington-angle2-dogroast-gigi-hookc-productdemo-v2 --quality master -o out/cuts/mewlington_angle2_dogroast_gigi_hookc_productdemo_v2_9x16.mp4"))
  expect(render).toMatchObject({ act: "render", cut: { name: "Angle 2 · Dog roast · Gigi · Hook C · Product demo", v: 2 } })
  const frames = readCall(exec("raea render cuts_v2.tsx --composition mewlington-angle2-dogroast-gigi-hooka-hostquestion-v2 --at 110,165 -o previews/fb_test/cut4_stills/"))
  expect(frames.act).toBe("frames")
  expect(frames.frames?.at).toEqual([110, 165])
  // another tool's render is read as one when `render` is the command's own verb, not a word inside it
  expect(readCall(exec("npx othertool render Comp -o out/cuts/mewlington_angle2_dogroast_gigi_hookc_productdemo_v2_9x16.mp4"))).toMatchObject({ act: "render", cut: { v: 2 } })
  expect(readCall(exec('echo "about to render the cut"')).act).not.toBe("render")
  const still = readCall(exec("ls -la media/refs/ && raea media still out/cuts/sudsmarrow_scentbattle_ediblehook_v1_9x16.mp4 --at 3.5 --width 420 -o previews/c3_35.jpg"))
  expect(still).toMatchObject({ act: "still", t: 3.5, src: { kind: "cut", name: "Scent battle · Edible hook" } })
  expect(still.stills).toEqual([{ out: "c3_35.jpg", src: still.src, at: 3.5 }])
  const sheet = readCall({ sessionUpdate: "tool_call", kind: "read", title: "Running view_file", rawInput: { file_path: `${W}/out/cuts/mewlington_angle1_vetbill_pickle_hookb_textresponse_v2_9x16.sheet.jpg` }, locations: [{ path: `${W}/out/cuts/mewlington_angle1_vetbill_pickle_hookb_textresponse_v2_9x16.sheet.jpg` }] })
  expect(sheet).toMatchObject({ act: "sheet", cut: { name: "Angle 1 · Vet bill · Pickle · Hook B · Text response" } })
  const seen = readCall(exec('raea goal seen out/cuts/mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16.mp4 "Full-bleed 1080x1920 Angle 1 Hook A verified: every face whole with eyes in upper third; pills clear"'))
  expect(seen.act).toBe("seen")
  expect(seen.verdict).toBe("Every face whole with eyes in upper third")
})

test("an edit: its part, and the words on screen it changed when the edit says them (Claude Code)", () => {
  const gemini = readCall({ sessionUpdate: "tool_call", kind: "edit", title: "Running edit_file", rawInput: { file_path: `${W}/components/captions.ts` }, locations: [{ path: `${W}/components/captions.ts` }] })
  expect(gemini).toMatchObject({ act: "edit", parts: [{ label: "Captions", how: "edit" }], changes: [] })
  const claude = readCall({ sessionUpdate: "tool_call", kind: "edit", title: "Edit", _meta: { claudeCode: { toolName: "Edit" } }, rawInput: { file_path: "/w/edit.tsx", old_string: '<Caption text="Make your wishlist" at={22.1} />', new_string: '<Caption text="Make your wishlist on Brackenvole" at={22.1} />' } })
  expect(claude.changes).toEqual([{ from: "Make your wishlist", to: "Make your wishlist on Brackenvole" }])
})

test("what a check printed: its findings in raea's sentences, without the fix's pixels, and its totals", () => {
  const out = readOutput(`raea cloud: done on the GPU worker in 31.8 s, exit 0
ERROR mewlington_9x16_masters/place out/cuts/mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16.mp4  32.5-33.5 s  “Book for your dog or cat.” covers a person in the shot from 32.5 s to 33.5 s: move it to left 43 px, top 134 px (7% down), which is clear there. raea make place shows the clear places in a shot
ERROR mewlington_9x16_masters/floor out/cuts/mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16.mp4  34.1 s  “Code PAWS60 · $60 off” sits in the app's UI zone at the top (keep 220 px clear): its letters 282,155 517x78 in 1080x1920
open goal mewlington_9x16_masters (cut): 2 errors, 0 warnings
FAILED  goal check --at done (mewlington_9x16_masters, finishes_it): 1 file, 5 checks, 2 errors, 0 warnings; review/goal.json`)
  expect(out.summary).toEqual({ ok: false, checks: 5, errors: 2, warnings: 0 })
  // as raea says it now
  expect(readOutput("PASSED  raea check --at render (cut): 1 file, 9 checks, 0 errors, 1 warnings, 0 waiting; review/goal.json").summary).toEqual({ ok: true, checks: 9, errors: 0, warnings: 1 })
  expect(out.seconds).toBe(31.8)
  expect(out.findings.map((f) => [f.level, f.pack, f.t0, f.t1, f.quote, f.says])).toEqual([
    ["error", "On-screen text", 32.5, 33.5, "Book for your dog or cat.", "“Book for your dog or cat.” covers a person"],
    ["error", "On-screen text", 34.1, 34.1, "Code PAWS60 · $60 off", "“Code PAWS60 · $60 off” sits under the app's buttons at the top"],
  ])
  for (const f of out.findings) expect(f.says).not.toMatch(/px|\.mp4|\//)
})

test("a cut's words as it printed them, kept by the cut its heading names, as the lines a person hears", () => {
  const out = readOutput(`==== brackenvole_a1_fakeface_v1_9x16 ====
  0    0.18-  0.44  Everyone
  1    0.44-  0.76  has
  2    0.76-  0.96  a
  3    0.96-  1.24  fake
 13    3.06-  3.76  gift.
 14    3.68-  3.84  How
  0.00-  0.00: skipped`, null)
  expect(out.words.map((w) => w.text)).toEqual(["Everyone", "has", "a", "fake", "gift.", "How"])
  expect(out.words[0].key).toBe("brackenvole_a1_fakeface")
  expect(linesOf(out.words).map((l) => l.text)).toEqual(["Everyone has a fake", "gift.", "How"])
  const stills = readOutput('{"wrote":"previews/r2_endcard/v2_55.jpg","at":55.0,"width":1080,"height":1920}')
  expect(stills.wrote).toEqual([{ out: "v2_55.jpg", at: 55 }])
})

test("the fixes asked for in a sent-back note, with a cut's file name said in words", () => {
  expect(askedOf("Changes at Client sign-off: Approve before it delivers: From Claude (on Shane's instruction), not Shane: very close. Two fixes before this goes to sign-off: (1) Cut 3 brackenvole_a2_voted_v1, about 0.0-2.0 s: her face is cut by the right frame edge. (2) Captions in Cuts 1 and 3 sit inside the top band. Keep everything else as it is.")).toEqual([
    "Cut 3 (Angle 2 · Voted), about 0.0-2.0 s: her face is cut by the right frame edge.",
    "Captions in Cuts 1 and 3 sit inside the top band. Keep everything else as it is.",
  ])
})

test("a name written run together is read as the project's words; a word it doesn't know is never cut up", () => {
  learnWords("Angle 1: Butter vs Yogurt. Cross-Angle Mashup: NYC Pet Parents Reaction Stack", "The Sudsmarrow")
  expect(cutOf("sudsmarrow_buttervsyogurt_hosthook_v1_9x16.mp4")?.name).toBe("Butter vs yogurt · Host hook")
  learnWords("Cross-Angle Mashup: NYC Pet Parents Reaction Stack", "Mewlington (Pet)")
  expect(cutOf("mewlington_mashup_nycpetparents_hooka_reactionstack_v2_9x16.mp4")?.name).toBe("Mashup · NYC pet parents · Hook A · Reaction stack")
  expect(partOf(`${W}/media/refs/MewlingtonPet_Video1.mp4`)?.label).toBe("Video 1")
  expect(partOf(`${W}/media/broll/2024_Exchange_created_confirmation.mov`)).toMatchObject({ label: "Exchange created confirmation", group: "footage" })
  expect(partOf(`${W}/media/broll/2024_Search_and_add_item.mp4`)?.label).toBe("Search and add item")
  learnWords("", "")
})

test("a transcript or a sheet of footage is that footage; raea's own working and the agent's tooling are no part", () => {
  expect(partOf(`${W}/media/transcripts/Brackenvole_Angle2_Interview4.mov.words.json`)).toMatchObject({ label: "Angle 2 · Interview 4", group: "footage" })
  expect(partOf(`${W}/media/clips/a2_i4_payoff.mp4`)?.label).toBe("Angle 2 · Interview 4 · Payoff")
  expect(partOf(`${W}/media/captions/cut1.words.json`)).toBeNull()
  expect(partOf(`${W}/scripts/coalesce_farm_manifest.py`)).toBeNull()
  expect(partOf(`${W}/review/seen.json`)).toBeNull()
  expect(partOf(`${W}/scripts/brackenvole_a1_2am.script.ts`)).toMatchObject({ label: "Angle 1 · 2am script", group: "edit" })
})

test("what an edit changed, from the line Gemini's edit printed, without files, constants or code", () => {
  expect(changeLine("Update CaptionBar in BrackenvoleUI.tsx")).toBe("Update caption bar")
  expect(changeLine("Fine-tune Cut 1 Beat 5 scale to 1.60->1.42")).toBe("Fine-tune Cut 1 Beat 5 scale to 1.60 → 1.42")
  expect(changeLine("Widen a1_int1a capMaxWidth to 620")).toBe("Widen Angle 1 · Interview 1A caption max width")
  expect(changeLine("Update brief.ts")).toBe("Update the brief")
  for (const scratch of ["Bust stale farm bundle cache", "Create orientation test composition", "Add zoom type to build_cuts_data.py", "Set SAFE_LEFT=64, SAFE_WIDTH=860 in edit.tsx", "Update TOP_BAND_Y"]) expect(changeLine(scratch)).toBe("")
})

test("findings read as sentences: a machine's error goes, words not heard are one line, CTA is said in words", () => {
  const out = readOutput(`WARN finishes_it/sound out/cuts/brackenvole_a2_wrong_v1_9x16.mp4  4.2 s  /__modal/volumes/vo-x/blobs/abc isn't on this machine: its clip at 4.2 s isn't checked
ERROR finishes_it/words out/cuts/mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16.mp4  29.36 s  "but" isn't heard (expected near 29.36 s)
ERROR finishes_it/words out/cuts/mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16.mp4  29.36 s  "this" isn't heard (expected near 29.36 s)
ERROR finishes_it/cta out/cuts/brackenvole_a2_wrong_v1_9x16.mp4  52.0-60.0 s  no CTA in its last 8 s (83% of the nearest one's words heard there): "Make your Wishlist."
WARN finishes_it/frames out/cuts/brackenvole_a2_wrong_v1_9x16.mp4  12.0 s  "Make your Wishlist" is 38 px: small for anything but a badge or small print (captions 48 px, hooks 64 px)
WARN finishes_it/montage out/cuts/brackenvole_a2_wrong_v1_9x16.mp4  4.0 s  the cut at 4.0 s jumps cooler by -0.12 inside a beat: match the two shots' light`)
  expect(out.findings.map((f) => [f.kind, f.says])).toEqual([
    ["words", "“but this” isn't heard"],
    ["cta", "The call to action isn't heard in the last 8 seconds"],
    ["text", "“Make your Wishlist” is small for a caption"],
    ["tone", "The colour jumps cooler between two shots"],
  ])
  expect(out.findings.find((f) => f.kind === "cta")?.quote).toBe("")
})

test("a verdict that doesn't read as a sentence is left out", () => {
  expect(cleanVerdict("R2 master: 1-line verbatim safe-band captions (y=304) from clear of")).toBe("")
  expect(cleanVerdict("16-tile sheet confirms every face whole with eyes in upper third")).toBe("Every face whole with eyes in upper third")
})

test("a fix asked for, without its pixels, its cut named once, and what it's about for the checklist", () => {
  const [one] = askedOf("(1) Captions in Cuts 1 and 3 sit at about y 225-294 px of 1920, inside Meta Reels' top 14% (269 px) and TikTok's top 240 px. (2) Cut 3 (brackenvole_a2_voted_v1): her face is cut by the right edge.")
  expect(one).toBe("Captions in Cuts 1 and 3 sit, inside Meta Reels' top 14% and TikTok's top band.")
  expect(askedOf("(1) a fix that's long enough. (2) Cut 3 (brackenvole_a2_voted_v1): her face is cut by the right edge.")[1]).toBe("Cut 3 (Angle 2 · Voted): her face is cut by the right edge.")
  const nums = cutNumbers(["Two fixes: (1) Cut 3 brackenvole_a2_voted_v1, about 0.0-2.0 s", "- **Angle 1 — Cut 1 (`brackenvole_a1_fakeface_v1_9x16.mp4`, 40.9 s)**"])
  expect([...nums]).toEqual([[3, "brackenvole_a2_voted"], [1, "brackenvole_a1_fakeface"]])
  expect(askedLinks("Captions in Cuts 1 and 3 sit inside the top band", nums)).toEqual({ kinds: ["text"], keys: ["brackenvole_a1_fakeface", "brackenvole_a2_voted"] })
})

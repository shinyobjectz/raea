// The floor pack: raea's own measure of a made video against the floor, from its Rust (apps/check, `raea floor VIDEO`,
// with its render manifest): clipped text, contrast, safe areas, freezes, flashing, cues, loudness, blotching, a
// placeholder brand kit
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { check, type Finding, finding, found, readFinding } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { decode, freshBeside, RAEA, SCENE_EXT, stem } from "../media.ts"
import { bookkeeping } from "./naming.ts"

/** a floor report's findings, read: raea's, or a farm's on an older raea that writes the flat shape (readFinding reads
 *  both until the farm's raea writes this one) */
const readAll = (xs: unknown): Finding[] => (Array.isArray(xs) ? xs : []).map((x) => readFinding(x)).filter((x): x is Finding => !!x)
/** what raea floor said when it refused to measure, as a note */
const refused = (file: string, said: string) => [finding("floor", "note", `raea floor couldn't measure ${path.basename(file)}: ${said.replace(/^REFUSED\s+/, "").slice(0, 300)}`, "raea floor")]

/** set in the raea a measure runs: a measure inside it never falls back to `raea check`, which would measure again */
const MEASURING = "RAEA_FLOOR_MEASURING"

/** raea's measure of a file, its findings as it wrote them (-o) */
export function measure(args: string[], cwd: string, spawn: typeof spawnSync = spawnSync): Finding[] {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-floor-"))
  try {
    const out = path.join(dir, "check.json")
    const run = (verb: string) => spawn(RAEA, [verb, ...args, "-o", out], { cwd, encoding: "utf8", env: { ...process.env, RAEA_RECORD: "off", [MEASURING]: "1" }, maxBuffer: 1 << 24 })
    // `raea floor` since 12-04; a raea from before it measures as `raea check VIDEO`. Only then: a floor that ran and
    // refused (12-07: "flashing can't be screened" on a farm run's 24 frames) answered, and `raea check` is the goal
    // check, whose floor pack measured again, and again: on raea 0.1.17 each farm run's check nested `raea check` in
    // `raea check` until its container's time ran out (28-80 s of a 40-88 s run; on a box, until it was killed)
    let r = run("floor")
    const said = String(r.stderr || r.stdout || "").trim()
    if (!existsSync(out) && /\bREFUSED\b/.test(said)) return refused(args[0], said)
    if (!existsSync(out) && !process.env[MEASURING]) r = run("check")
    if (!existsSync(out)) throw new Error(`raea floor ${args[0]} wrote no report: ${String(r.stderr || r.stdout).trim().slice(-200)}`)
    return readAll(JSON.parse(readFileSync(out, "utf8")).findings)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** a video's floor report, kept beside it */
export const FLOOR_EXT = "floor.json"
let version: string | undefined
const raeaVersion = () => (version ??= String(spawnSync(RAEA, ["--version"], { encoding: "utf8" }).stdout ?? "").trim())
const when = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0)

/** A made video's floor findings: kept beside it (FILE.floor.json) and measured again only when the video or its
 *  manifest is newer, raea is another version, or the kept report holds a brand kit error. The measure took 26 s a cut
 *  and ran again on the same file at publish and at done (12-01). A brand kit error is always measured again, since a
 *  placeholder kit can be put right without the video changing, and a kept error would hold a finished run; every other
 *  error is the video's own (blotching, clipped text), and stands until the video or its manifest changes. 12-08: the
 *  farm measures each cut's floor as its render ends, and 3 of round 77's 10 cuts held a blotching error, so measuring
 *  every error again had their box measure all over (44 s a cut). */
export function floorOf(abs: string, manifest: string | undefined, cwd: string, by: (args: string[], cwd: string) => Finding[] = measure): Finding[] {
  const k = keptFloor(abs, manifest)
  if (k) return k
  const findings = by([abs, ...(manifest ? ["--manifest", manifest] : [])], cwd)
  try {
    writeFileSync(`${stem(abs)}.${FLOOR_EXT}`, `${JSON.stringify({ raea: raeaVersion(), findings })}\n`)
  } catch {}
  return findings
}

/** a kept error that may have been put right without the video changing: the brand kit's, or one that doesn't say */
const remeasured = (x: Finding) => x.severity === "error" && (x.source || "brand") === "brand"

/** a floor measure started in the background (floorAhead): its folder holds check.json, its log, and `done` when over */
const ahead = new Map<string, string>()
const aheadKey = (abs: string, manifest: string | undefined) => `${abs}|${manifest ?? ""}`

/** A made video's floor measure, started in the background before the check's words and scene are waited on (run.ts);
 *  its findings are read when the floor check's turn comes (floorAheadOr). 12-07: an agency cut's check took 78 s on
 *  a box, 44 s of it the floor, measured only when its turn came. raea's runtime has no async spawn, so the measure runs
 *  through sh, detached from the check. */
export function floorAhead(f: FileFacts): void {
  if (!f.made || f.kind !== "video" || bookkeeping(f.path)) return
  const m = [`${stem(f.abs)}.render.json`, `${stem(f.abs)}.manifest.json`].find(existsSync)
  const key = aheadKey(f.abs, m)
  if (ahead.has(key) || keptFloor(f.abs, m)) return
  sweepAhead()
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-floor-ahead-"))
  const args = [f.abs, ...(m ? ["--manifest", m] : [])]
  // the farm's measure of this cut, made beside its render's end (sdk/cloud farm.py floor_here), fetched rather than
  // measured here: its call is named beside the cut, newer than it
  const call = `${stem(f.abs)}.floor-call`
  const url = process.env.RAEA_CLOUD_GPU_URL?.replace(/\/$/, "")
  const id = url && existsSync(call) && when(call) >= when(f.abs) ? readFileSync(call, "utf8").trim() : ""
  if (url && /^[A-Za-z0-9_-]+$/.test(id)) {
    writeFileSync(path.join(dir, "fetch.sh"), FETCH_SH)
    // the token in a header file, never on a command line
    writeFileSync(path.join(dir, "head"), `authorization: Bearer ${process.env.RAEA_CLOUD_GPU_TOKEN ?? ""}\n`, { mode: 0o600 })
  }
  // bounded as floorAheadOr's wait is (10 minutes), where the machine has timeout: a check that ends before the floor's
  // turn (an early stop, a throw) leaves no measure running on
  const bg = id && url
    ? '(sh "$2/fetch.sh" "$@") > /dev/null 2>&1 < /dev/null &'
    : 'B="$1"; D="$2"; shift 4; T=; command -v timeout > /dev/null && T="timeout 600"; ($T "$B" floor "$@" -o "$D/check.json" > "$D/log" 2>&1; echo $? > "$D/done") > /dev/null 2>&1 < /dev/null &'
  const r = spawnSync("sh", ["-c", bg, "sh", RAEA, dir, url ?? "", id, ...args], { cwd: f.root, env: { ...process.env, RAEA_RECORD: "off", [MEASURING]: "1" } })
  if (r.status === 0) ahead.set(key, dir)
}

/** sh fetch.sh RAEA DIR URL CALL VIDEO [--manifest M]: the farm's floor for CALL into DIR/check.json (or a refusal into
 *  DIR/log), as raea floor would write them, then DIR/done. The farm holds each ask up to a minute and answers 202 while
 *  it measures; any other answer, or 9 asks, and the cut is measured here as before */
export const FETCH_SH = `B="$1"; D="$2"; U="$3"; C="$4"; shift 4
n=0; s=202
while [ "$s" = 202 ] && [ $n -lt 9 ]; do
  s=$(curl -s -m 75 -o "$D/r.json" -w '%{http_code}' -H @"$D/head" "$U/v1/floor/$C" 2>/dev/null || echo 0)
  n=$((n + 1))
done
if [ "$s" = 200 ] && python3 - "$D" <<'RAEA_PY'
import json, os, sys
d = sys.argv[1]
j = json.load(open(os.path.join(d, "r.json")))
if isinstance(j.get("refused"), str):
    open(os.path.join(d, "log"), "w").write("REFUSED " + j["refused"])
elif isinstance(j.get("findings"), list):
    json.dump({"findings": j["findings"]}, open(os.path.join(d, "check.json"), "w"))
else:
    sys.exit(1)
RAEA_PY
then echo 0 > "$D/done"; exit 0; fi
T=; command -v timeout > /dev/null && T="timeout 600"
$T "$B" floor "$@" -o "$D/check.json" > "$D/log" 2>&1; echo $? > "$D/done"
`

/** floorAhead's folders an earlier check left behind (it ended before the floor's turn): gone after 15 minutes */
function sweepAhead(): void {
  const tmp = os.tmpdir()
  try {
    for (const n of readdirSync(tmp)) {
      if (!n.startsWith("raea-floor-ahead-")) continue
      const d = path.join(tmp, n)
      try {
        if (Date.now() - statSync(d).mtimeMs > 15 * 60_000) rmSync(d, { recursive: true, force: true })
      } catch {}
    }
  } catch {}
}

/** floorOf, reading a measure floorAhead started when there is one: waited for (up to 10 minutes), then its report, or
 *  a refusal as a note; anything else is measured here, as floorOf would */
export function floorAheadOr(abs: string, manifest: string | undefined, cwd: string): Finding[] {
  const key = aheadKey(abs, manifest)
  const dir = ahead.get(key)
  if (!dir) return floorOf(abs, manifest, cwd)
  ahead.delete(key)
  try {
    for (let i = 0; i < 2400 && !existsSync(path.join(dir, "done")); i++) spawnSync("sleep", ["0.25"])
    const out = path.join(dir, "check.json")
    let findings: Finding[] | null = null
    if (existsSync(out)) findings = readAll(JSON.parse(readFileSync(out, "utf8")).findings)
    else {
      const said = existsSync(path.join(dir, "log")) ? readFileSync(path.join(dir, "log"), "utf8").trim() : ""
      if (/\bREFUSED\b/.test(said)) findings = refused(abs, said)
    }
    if (!findings) return floorOf(abs, manifest, cwd)
    try {
      writeFileSync(`${stem(abs)}.${FLOOR_EXT}`, `${JSON.stringify({ raea: raeaVersion(), findings })}\n`)
    } catch {}
    return findings
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** the kept report's findings for this video, when floorOf would use them as it stands */
function keptFloor(abs: string, manifest: string | undefined): Finding[] | null {
  try {
    const kept = `${stem(abs)}.${FLOOR_EXT}`
    const k = JSON.parse(readFileSync(kept, "utf8")) as { raea: string; findings: unknown }
    const fresh = when(kept) >= when(abs) && (!manifest || when(kept) >= when(manifest))
    const findings = readAll(k.findings)
    return fresh && k.raea === raeaVersion() && !findings.some(remeasured) ? findings : null
  } catch {
    return null
  }
}

const say = (x: Finding) => found({ level: x.severity, says: x.what, fix: x.fix ?? undefined, frames: x.where.frames ?? undefined })

/** what the floor reports that isn't a fault in the delivery (12-04, round 26: 48 of client E's 85 floor lines were
 *  "3 words need 1.0 s to read" on captions, which follow speech at its own pace, and 4 a brand kit's provenance): a
 *  text's reading time is a brief's to ask for (the reading pack), where its kit came from is the brand step's */
export const NOT_A_FAULT = [/ words? need [0-9.]+ s to read/, /wasn't read from the brand/, /blocky patches in dark areas.*: the picture's own/]
/** blocky darks the floor couldn't trace to the encode (12-04, client B: an ERROR on a 17 Mbps cut whose frame shows no
 *  blocks at full size; the footage's own compression, a phone's): an error only when it measured that the encode added
 *  them, a warning otherwise */
const UNTOLD = /blocky patches in dark areas.*(or the footage holds them|couldn't be told)/
/** the app's right-hand buttons start this far down (sdk/video/src/zones.ts RAIL, apps/check/src/text.rs RAIL) */
const RAIL = 0.45
const RIGHT = /in the app's UI zone at the right \(keep [0-9]+ px clear\): its (?:box|letters) -?[0-9]+,(-?[0-9]+) [0-9]+x([0-9]+) in [0-9]+x([0-9]+)/
/** a raea from before the rail (12-05) held the right zone the whole height: text in it above the buttons isn't a fault
 *  (client B's centred end card at 35% down was an error). Where more texts like it were found it's a warning, since
 *  one of those may reach the buttons */
function aboveRail(x: Finding): Finding | null {
  const m = RIGHT.exec(x.what)
  if (!m || +m[1] + +m[2] > RAIL * +m[3]) return x
  return / more like it/.test(x.what) ? { ...x, severity: x.severity === "error" ? "warn" : x.severity } : null
}
/** where a cut's brand kit came from is a note for the person, never an error in the cut (12-05, run 39: all four of Body
 *  Shop's cuts held one for a thin fetch of its site; raea from before then calls it P1) */
const PROVENANCE = /styled from a placeholder kit/
/** a steady sound under this (dBFS) is heard by no one, so its stop isn't a fault (12-07, round 54: client E's highs at -73
 *  dBFS stopping "dead" sent a finished cut back for 9 minutes; the engine's own floor for the whole mix is -50) */
export const HEARD_DB = -60
const DEAD = /a steady sound at (-?[0-9.]+) dBFS stops dead/
/** a dead stop of a sound too quiet to hear */
export const unheardStop = (says: string) => {
  const m = DEAD.exec(says)
  return !!m && Number(m[1]) < HEARD_DB
}

/** a text in the UI zone measured by a box the size of the whole frame: its element fills the frame (a centred
 *  AbsoluteFill), the render read no box of its letters, so where they sit wasn't measured; a warning for the person, not
 *  an ERROR that sends a run back (12-07, round 55: a motion job's "Acme Lemonade acmelemonade.com ... its box 0,0
 *  1080x1920 in 1080x1920" cost it a run) */
const WHOLE = /in the app's UI zone .*: its box 0,0 ([0-9]+)x([0-9]+) in ([0-9]+)x([0-9]+)/
export const wholeFrame = (says: string) => {
  const m = WHOLE.exec(says)
  return !!m && m[1] === m[3] && m[2] === m[4]
}

/** an error the floor measured that is no fault in the delivery, as a warning */
const warned = (x: Finding, lesser: boolean): Finding => (x.severity === "error" && lesser ? { ...x, severity: "warn" } : x)
export const faultsOf = (xs: Finding[]) =>
  xs
    .filter((x) => !NOT_A_FAULT.some((r) => r.test(x.what)))
    .filter((x) => !unheardStop(x.what))
    .map((x) => warned(x, wholeFrame(x.what) || PROVENANCE.test(x.what) || UNTOLD.test(x.what)))
    .map(aboveRail)
    .filter((x): x is Finding => !!x)

/** the stretches (s) a video's picture is black (media.ts decode): with the scene reader's stills from the same decode
 *  when the scene will be read (a farm to read it, and no reading beside the video newer than it), else alone */
export function blacks(abs: string): [number, number][] {
  try {
    return decode(abs, !!process.env.RAEA_CLOUD_GPU_URL && !freshBeside(abs, SCENE_EXT)).blacks
  } catch {
    return []
  }
}
type Shown = { videos?: { opacity?: number }[]; text?: { opacity?: number }[] }
/** a frame the render's manifest says shows a clip or a text (at half opacity or more) */
const shows = (f: Shown | undefined) => !!f && [...(f.videos ?? []), ...(f.text ?? [])].some((x) => (x.opacity ?? 1) >= 0.5)
/** black stretches where the manifest says most frames show something: drawing the renderer dropped, not a cut to black
 *  (12-07, raea-farm-m: lavapipe without 16-bit floats compiled no page shader, and a client D cut was black from 22 s to
 *  30.5 s, read only as "nothing changes for 10.5 s") */
export function dropped(stretches: [number, number][], manifest: { fps?: number; frames?: ({ frame: number } & Shown)[] } | undefined): Finding[] {
  const fps = manifest?.fps || 30
  const at = new Map((manifest?.frames ?? []).map((f) => [f.frame, f]))
  const out: Finding[] = []
  for (const [a, b] of stretches) {
    const frames = Array.from({ length: Math.max(1, Math.round((b - a) * fps)) }, (_, i) => Math.round(a * fps) + i)
    if (frames.filter((n) => shows(at.get(n))).length * 2 < frames.length) continue
    const what = `the picture is black from ${a.toFixed(2)} s to ${b.toFixed(2)} s, where the edit shows its clips and text: the renderer dropped their drawing`
    out.push(finding("floor", "error", what, "", { frames: [frames[0], frames[frames.length - 1]] }, "render it again; if it comes back black, say so (it's raea's fault, not the edit's)"))
  }
  return out
}

export const floorPack = check<FileFacts>({ id: "floor", text: "no clipped text, low contrast, freeze, flash or loudness out of range", over: "file", at: ["render", "publish", "done"] }, async (f) => {
  if (!f.made || f.kind !== "video" || bookkeeping(f.path)) return
  const m = [`${stem(f.abs)}.render.json`, `${stem(f.abs)}.manifest.json`].find(existsSync)
  for (const x of faultsOf(floorAheadOr(f.abs, m, f.root))) say(x)
  if (m) {
    let manifest
    try {
      manifest = JSON.parse(readFileSync(m, "utf8"))
    } catch {}
    for (const x of dropped(blacks(f.abs), manifest)) say(x)
  }
})

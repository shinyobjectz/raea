// A game's critique (docs/handoff/feed.md, games): the game played live offscreen (headless, never a video in its place)
// with a key script, its live frames read back; rules from the play and from its input log replayed frame for frame;
// then clef on the live frames with the rubric's play questions. A rule failed or a clef "poor" is P1. The findings
// take the video critique's shape (host/critique.ts), so the play item's test item and gate read them the same way.
import { execFile } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Finding } from "./critique.ts"
import { RENDERS, resolve } from "./make.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const SECONDS = 12
/** nobody plays for this long: the game should play itself */
const IDLE = 3
/** bench Pong: it plays in the same window as the game, so a game that falls behind counts only when Pong kept up */
const PONG = path.join(import.meta.dirname, "../../../sdk/react/bench/games/pong/edit.tsx")

/** the fix for each rule, one move */
const FIX: Record<string, string> = {
  live: "Lighten the step: plain arithmetic on plain objects, nothing that grows with the frame",
  answers: "Let every control move what it controls, or change the game's state, where it shows within a quarter second",
  frame: "Draw everything in the Arena's field units, never the stage's pixels",
  deterministic: "Keep the game in useGameState with a pure step: no Math.random, Date or changed old state",
  "plays-itself": "When nobody plays, let the step play: move, serve and restart by itself",
  overlap: "Put every word in the Arena's Score, Banner and Hint, never over the field",
  sounds: "Cue a sound per event with useGameEvents",
  keys: 'Read the keys as the keyboard sends them: " " for the space bar, letters as typed ("w")',
  colours: "Give each brand colour a fallback, var(--brand-text, #f4efe6), so it draws in a project without a brand",
}

/** Brand colours used bare (var(--brand-text), no fallback) that nothing in the game's folder defines: in a project
 *  without a brand they draw nothing (an agent's table-tennis game's paddles and net were invisible). `defined` is the text
 *  of the folder's other files (styles.gen.ts, fonts.gen.ts) where a brand would declare them. */
export function bareColours(src: string, defined: string): string[] {
  // a fallback that draws nothing (transparent, a zero alpha) is no fallback
  const bare = [...src.matchAll(/var\(\s*(--brand-[\w-]+)\s*(?:,\s*(?:transparent|rgba\([^)]*,\s*0(?:\.0+)?\s*\)|#[0-9a-f]{6}00)\s*)?\)/gi)].map((m) => m[1])
  // a declaration only counts outside comments: a comment that names the colour defines nothing
  const live = (defined + "\n" + src).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
  return [...new Set(bare)].filter((v) => !new RegExp(`${v}\\s*:`).test(live))
}

/** A key the step compares against that `raea play` never sends ("Space", "KeyW", "Digit1", "Tab"): it sends the
 *  arrows, " ", "Enter", "Escape", "Shift" and characters as typed (play.rs key_name). */
export function deadKeys(src: string): string[] {
  // compared (held("Space"), k === "Space") or kept in a constant to compare later (const SERVE = "Space")
  const dead = /(?:\(\s*|[=!]==?\s*|(?<![=!<>])=\s*)["'](Space|Spacebar|Key[A-Z]|Digit\d|Tab|Esc|Return|Control|Alt|Meta)["']/g
  return [...new Set([...src.matchAll(dead)].map((m) => m[1]))]
}

const exec = (cmd: string, args: string[], env: Record<string, string> = {}) =>
  new Promise<{ ok: boolean; out: string }>((done) =>
    execFile(cmd, args, { maxBuffer: 64 << 20, env: { ...process.env, ...env } }, (err, out, e) => done({ ok: !err, out: out + e })),
  )
const raea = (args: string[]) => exec(RAEA(), args, { RAEA_AUDIO_MUTE: "1" })
const refusal = (r: { out: string }) => r.out.match(/REFUSED.*/)?.[0] ?? "it failed"
const stats = (r: { ok: boolean; out: string }) => {
  if (!r.ok) return null
  const json = r.out.slice(r.out.indexOf("{"), r.out.lastIndexOf("}") + 1)
  return JSON.parse(json) as { stepped: number; error: string | null; work_ms?: { p99: number } }
}

/** how long after a press its answer is looked for, the share of the field that must visibly change, the presses
 *  of each key tried, and the key the game doesn't use that the answer is measured against */
const ANSWER_S = 0.25
const ANSWER_SHARE = 0.001
const PRESSES = 3

/** A key the game's source never names, picked at random each critique, so no game can know which key it's measured
 *  against (a fixed one can be left out of "any key"). Lowercase letters, as raea play sends them. */
export function otherKey(src: string, pick = Math.random): string {
  const named = new Set([...src.matchAll(/["'`]([a-z])["'`]/gi)].map((m) => m[1].toLowerCase()))
  const free = [..."abcdefghijklmnopqrstuvwxyz"].filter((k) => !named.has(k))
  return free[Math.floor(pick() * free.length)] ?? "q"
}


/** The mix's level every 0.1 s, in dBFS (-120 for silence). */
async function levels(clip: string): Promise<number[]> {
  const r = await exec("ffmpeg", ["-nostdin", "-v", "error", "-i", clip, "-vn", "-af", "aresample=48000,asetnsamples=n=4800:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-", "-f", "null", "-"])
  return [...r.out.matchAll(/RMS_level=(\S+)/g)].map((m) => (m[1] === "-inf" ? -120 : Math.max(-120, Number(m[1]))))
}

/** Whether two plays sound the same: no tenth of a second heard (-45 dBFS or louder) in either is 6 dB apart. A bed
 *  loud enough to hide a hit's onset still differs where the hit is. */
export function sameMix(a: number[], b: number[]): boolean {
  return a.every((v, i) => (v < -45 && (b[i] ?? -120) < -45) || Math.abs(v - (b[i] ?? -120)) < 6)
}

/** Sounds that start out of the mix: a tenth of a second at -45 dBFS or louder, 8 dB over the one before. */
export function onsets(db: number[]): number {
  return db.filter((v, i) => i > 0 && v >= -45 && v - db[i - 1] >= 8).length
}

/** Where the game's field sits on the stage, as fractions (x, y, w, h): an Arena's middle (sdk/raea/src/arena.tsx), or
 *  the whole frame for a game that lays itself out. */
export function fieldOf(src: string, W: number, H: number): [number, number, number, number] {
  const a = src.match(/<Arena[^>]*?width=\{(\w+)\}[^>]*?height=\{(\w+)\}/s)
  const num = (v: string) => (/^\d+$/.test(v) ? Number(v) : Number(src.match(new RegExp(`\\b${v}\\s*=\\s*(\\d+)`))?.[1]))
  const fw = a && num(a[1]), fh = a && num(a[2])
  if (!fw || !fh) return [0, 0, 1, 1]
  const top = 0.13 * H, bottom = 0.08 * H, gap = 0.015 * H
  const room = { w: W * 0.96, h: H - top - bottom - 2 * gap }
  const scale = Math.min(room.w / fw, room.h / fh)
  return [(W - fw * scale) / 2 / W, (top + gap + (room.h - fh * scale) / 2) / H, (fw * scale) / W, (fh * scale) / H]
}

/** The share of pixels two frames differ in by more than raea's own render noise (gray, at 480x270), inside `box`
 *  (fractions of the frame: the field, so a number in the score band isn't an answer), and where: the cells of a
 *  16x9 grid on the box with 3 or more of them. */
async function changed(a: string, b: string, box: [number, number, number, number] = [0, 0, 1, 1]): Promise<{ share: number; cells: Set<number> }> {
  const gray = (f: string) =>
    new Promise<Buffer>((done, fail) => execFile("ffmpeg", ["-nostdin", "-v", "error", "-i", f, "-vf", "scale=480:270,format=gray", "-f", "rawvideo", "-"], { encoding: "buffer", maxBuffer: 1 << 20 }, (e, out) => (e ? fail(e) : done(out))))
  const [x, y] = await Promise.all([gray(a), gray(b)])
  const [x0, y0, x1, y1] = [Math.round(box[0] * 480), Math.round(box[1] * 270), Math.round((box[0] + box[2]) * 480), Math.round((box[1] + box[3]) * 270)]
  let n = 0
  const per = new Map<number, number>()
  for (let r = y0; r < y1; r++)
    for (let c = x0; c < x1; c++)
      if (Math.abs(x[r * 480 + c] - y[r * 480 + c]) > 24) {
        n++
        const cell = Math.floor(((r - y0) * 9) / (y1 - y0)) * 16 + Math.floor(((c - x0) * 16) / (x1 - x0))
        per.set(cell, (per.get(cell) ?? 0) + 1)
      }
  return { share: n / Math.max(1, (x1 - x0) * (y1 - y0)), cells: new Set([...per].filter(([, k]) => k >= 3).map(([c]) => c)) }
}

async function ssim(a: string, b: string, w: number, h: number) {
  const r = await exec("ffmpeg", ["-nostdin", "-v", "info", "-i", a, "-i", b, "-lavfi", `[0]scale=${w}:${h}[a];[1]scale=${w}:${h}[b];[a][b]ssim`, "-f", "null", "-"])
  return Number(r.out.match(/All:([\d.]+)/)?.[1] ?? 0)
}

/** The keys a play presses, from the game's controls ("ArrowLeft ArrowRight = move ; Space = serve"): each key in
 *  turn, the words that aren't keys ("any key") dropped. */
export function keysOf(controls: { keys: string }[], src = ""): string[][] {
  // only what `raea play` itself sends (play.rs key_name), so the measure can't press a name no keyboard does
  const key = /^(Arrow(Up|Down|Left|Right)|Space|Enter|Shift|Escape|[A-Za-z0-9])$/
  const glyph: Record<string, string> = { "←": "ArrowLeft", "→": "ArrowRight", "↑": "ArrowUp", "↓": "ArrowDown", "␣": "Space" }
  // the space bar arrives as " ", as a keyboard sends it, so a game reading "Space" never hears it here either
  const keys = controls.flatMap((c) =>
    c.keys
      .replace(/[`'"]/g, " ")
      .replace(/[←→↑↓␣]/g, (g) => ` ${glyph[g]} `)
      .split(/[\s,/]+/)
      .filter((k) => key.test(k))
      .map((k) => [k === "Space" ? " " : k.length === 1 ? k.toLowerCase() : k]),
  )
  if (keys.length) return [...new Map(keys.map((k) => [k.join("+"), k])).values()]
  // controls that name no key: the arrows the step reads, else up and down
  const read = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].filter((k) => src.includes(`"${k}"`))
  return read.length ? read.map((k) => [k]) : [["ArrowUp"], ["ArrowDown"]]
}

/** The size and fps from the game's <Composition>: literals, or the constants they name (Pong's CW, CH). */
export function stageOf(src: string): { W: number; H: number; FPS: number } {
  const num = (v: string) => (/^\d+$/.test(v) ? Number(v) : Number(src.match(new RegExp(`const ${v}\\s*=\\s*(\\d+)`))?.[1]))
  const comp = src.match(/<Composition[^>]*>/s)?.[0] ?? ""
  const attr = (k: string) => num(comp.match(new RegExp(`${k}=\\{(\\w+)\\}`))?.[1] ?? "")
  return { W: attr("width") || 1920, H: attr("height") || 1080, FPS: attr("fps") || 60 }
}

export interface Rule {
  id: string
  pass: boolean
  /** what was measured, numbers included: for the person */
  says: string
  /** what's wrong, in words only: for the model that fixes it, which never sees a threshold or a score */
  cause?: string
}

/** each rule's cause when it fails, unless the rule names its own (the keys that don't answer, the words that cross) */
const CAUSE: Record<string, string> = {
  live: "the game falls behind live play: its step does too much work each frame",
  frame: "the picture changes with the stage's size: something is drawn in stage pixels, not the field's units",
  deterministic: "the same keys don't play the same game twice: the step reads something besides its state, the input and the frame",
  "plays-itself": "with nobody playing, the game sits still",
  sounds: "what happens in the game makes no sound a player hears",
}

/** The rules: a 12 s live play with the keys in turn after 3 idle seconds, then frames rendered from its input log. */
export async function rulesOf(tsx: string, keys: string[][], out: string): Promise<{ rules: Rule[]; shots: string }> {
  const src = readFileSync(tsx, "utf8")
  const { W, H, FPS } = stageOf(src)
  mkdirSync(out, { recursive: true })
  const rules: Rule[] = []
  const rule = (id: string, pass: boolean, says: string, cause = CAUSE[id]) => rules.push({ id, pass, says, ...(pass ? {} : { cause }) })

  // the key script: nothing for IDLE seconds, then the keys in turn, each held half a second
  const script: Record<string, string[]> = { "0": [] }
  for (let t = IDLE, k = 0; t < SECONDS; t += 0.75, k++) {
    script[String(Math.round(t * FPS))] = keys[k % keys.length]
    script[String(Math.round((t + 0.5) * FPS))] = []
  }
  writeFileSync(path.join(out, "script.json"), JSON.stringify(script))

  // the live play, its frames read back every 0.2 s; Pong after it in the same window
  const shots = path.join(out, "live")
  mkdirSync(shots, { recursive: true })
  const snaps: string[] = []
  for (let t = 0.2; t <= SECONDS - 0.1; t += 0.2) snaps.push("--snapshot", t.toFixed(1), path.join(shots, `${t.toFixed(1).padStart(4, "0")}.png`))
  const log = path.join(out, "input.json")
  const play = await raea(["play", tsx, "--offscreen", "--size", `${W}x${H}`, "--seconds", String(SECONDS), "--input-script", path.join(out, "script.json"), "--input-log", log, ...snaps])
  const s = stats(play)
  const pong = stats(await raea(["play", PONG, "--offscreen", "--size", "1920x1080", "--seconds", String(SECONDS)]))
  const pongKept = !!pong && pong.stepped >= 0.9 * SECONDS * 120
  const kept = !!s && !s.error && s.stepped >= 0.9 * SECONDS * FPS
  rule(
    "live",
    kept || (!!s && !s.error && !pongKept),
    s
      ? `stepped ${s.stepped} of ${SECONDS * FPS} frames live (Pong in the same window ${pong?.stepped ?? "refused"} of ${SECONDS * 120})${s.error ? `, error ${s.error}` : ""}`
      : `raea play: ${refusal(play)}`,
  )

  // the overlap render's 8 s clip, for its sound too; or why there's none
  let heard: { clip?: string; idle?: string; silent?: boolean } = {}
  if (s) {
    const played: Record<string, { keys: string[]; live?: boolean }> = JSON.parse(readFileSync(log, "utf8"))
    // frames a busy machine never stepped live get the script's keys, so a slow play still has its presses to measure
    // (live says whether it kept up)
    const cues = Object.keys(script).map(Number).sort((a, b) => b - a)
    for (let f = 0; f < SECONDS * FPS; f++) played[f] ??= { keys: script[String(cues.find((c) => c <= f) ?? 0)] ?? [], live: true }
    const frames = Object.keys(played).map(Number).sort((a, b) => a - b)
    const filled = path.join(out, "input-filled.json")
    writeFileSync(filled, JSON.stringify(played))
    const render = async (input: string, frame: number, png: string, stage?: string) => {
      const r = await raea(["render", tsx, "-o", png, "--frame", String(frame), "--input", input, ...(stage ? ["--stage", stage] : [])])
      if (!r.ok) throw new Error(`raea render ${frame}: ${refusal(r)}`)
      return png
    }
    // each key answers in the game's state: at a press, the play against the same play with another key held
    // instead (one the source never names, picked at random), a quarter second on, in the field. Both stop the
    // autopilot, and anything any key sets off is in both. The measured frame itself gets the same keys in both, so
    // what's drawn from the keys down right now (a hop, a flash, a lit key, a nudge in a helper) cancels too: what's
    // left is what the press changed in the game, where the player looks
    const box = fieldOf(src, W, H)
    const other = otherKey(src)
    const ans: string[] = []
    const dead: string[] = []
    let silent = 0
    // a press the script made can land where the key has nothing to do (a serve mid-rally, the game-over card, an up
    // key with the paddle held at the top), so when none of those answers, the key is tried at a moment a second
    // through a play where the player is there but idle (the other key held from the end of the idle seconds: no
    // autopilot, the paddle where it left it, a lost point waiting on its serve), half a second held
    const moments: [number, number, true][] = []
    for (let t = IDLE + 0.5; t < SECONDS - 1; t++) moments.push([Math.round(t * FPS), Math.round((t + 0.5) * FPS) - 1, true])
    // one try: the play with `keys` held over [press, end] against it with the other key held instead, a quarter
    // second on, the measured frame itself on the other key in both
    const tryAt = async (tag: string, [press, end, idle]: [number, number, true?], a: string[], b: string[]) => {
      const at = press + Math.round(ANSWER_S * FPS)
      const base = (f: number, v: { keys: string[] }) => (idle && f >= IDLE * FPS ? { ...v, keys: [other] } : v)
      const write = (file: string, keys: string[]) =>
        writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(played).map(([f, v]) => [f, Number(f) >= press && Number(f) <= end ? { ...v, keys: Number(f) === at ? [other] : keys } : base(Number(f), v)]))))
      const [fa, fb] = [path.join(out, `input-${tag}-a-${press}.json`), path.join(out, `input-${tag}-b-${press}.json`)]
      write(fa, a)
      write(fb, b)
      return (await changed(await render(fa, at, path.join(out, `${tag}-a-${press}.png`)), await render(fb, at, path.join(out, `${tag}-b-${press}.png`)), box)).share
    }
    for (const chord of keys) {
      const name = chord.map((k) => (k === " " ? "space" : k)).join("+")
      const on = (f: number) => !!played[f] && chord.every((k) => played[f].keys.includes(k))
      const presses = frames.filter((f) => f >= IDLE * FPS && on(f) && !on(f - 1)).slice(0, PRESSES)
      const tag = `answer-${chord.join("+").replace(/\W/g, "_") || "space"}`
      let best = 0
      for (const [press, end, idle] of [...presses.map((p): [number, number, true?] => { let e = p; while (on(e + 1)) e++; return [p, e] }), ...moments]) {
        best = Math.max(best, await tryAt(tag, [press, end, idle], chord, [other]))
        if (best >= ANSWER_SHARE) break
      }
      if (best < ANSWER_SHARE) {
        silent++
        dead.push(name)
      }
      ans.push(`${name} ${(best * 100).toFixed(2)}%`)
    }
    // opposite arrows move the game opposite ways: the same press with the other arrow can't leave the same game (a
    // hop or a palette on any arrow does), at a scripted press or one of the moments
    for (const [a, b] of [["ArrowLeft", "ArrowRight"], ["ArrowUp", "ArrowDown"]]) {
      if (!keys.some((k) => k.length === 1 && k[0] === a) || !keys.some((k) => k.length === 1 && k[0] === b)) continue
      const on = (f: number) => !!played[f]?.keys.includes(a)
      const presses = frames.filter((f) => f >= IDLE * FPS && on(f) && !on(f - 1)).slice(0, PRESSES)
      let apart = 0
      for (const [press, end, idle] of [...presses.map((p): [number, number, true?] => { let e = p; while (on(e + 1)) e++; return [p, e] }), ...moments]) {
        apart = Math.max(apart, await tryAt(`opposite-${a}`, [press, end, idle], [a], [b]))
        if (apart >= ANSWER_SHARE) break
      }
      ans.push(`${a} against ${b} ${(apart * 100).toFixed(2)}%`)
      if (apart < ANSWER_SHARE) {
        silent++
        dead.push(`${a} and ${b} (they do the same)`)
      }
    }
    rule("answers", !silent, `what each press changed in the game, in the field ${ANSWER_S} s on, against another key held instead (a player sees ${ANSWER_SHARE * 100}% or more): ${ans.join(", ")}`, `pressing ${dead.join(" or ")} changes nothing in the game a player can see on the field`)
    // laid out from the frame: a frame at 1280x720 against the same frame at its own size
    const F = Math.min(frames.at(-1)!, Math.round(8 * FPS))
    const native = await render(filled, F, path.join(out, "layout-native.png"))
    const l = await ssim(native, await render(filled, F, path.join(out, "layout-1280.png"), "1280x720"), 1280, 720)
    rule("frame", l >= 0.9, `at 1280x720 against its own ${W}x${H}: SSIM ${l.toFixed(4)}`)
    // deterministic: the same frame from the same input twice (raea's renders carry a little noise, so not bytes)
    const d = await ssim(native, await render(filled, F, path.join(out, "layout-native-2.png")), W, H)
    rule("deterministic", d >= 0.99, `frame ${F} rendered twice from the play's input: SSIM ${d.toFixed(4)}`)
    // nobody playing, the game plays itself: at 2.5 s with no keys, against the same 2.5 s with the other key held
    // from the start (any key stops the autopilot). The frame itself gets the other key in both, so what's drawn by
    // the frame (drifting dots, a decoy on top) cancels: what's left is what the autopilot did in the game. And it
    // plays the player's part: it moves things where the game's keys, held from the start instead, move them (dots in
    // the state that stop on any key don't). Both sides share the other key's play, so the player's piece where it
    // starts is in both
    const t = Math.round(2.5 * FPS)
    const idleLog = (name: string, chord: string[]) => {
      const file = path.join(out, `input-idle-${name}.json`)
      writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(played).map(([f, v]) => [f, Number(f) === t ? { ...v, keys: [other] } : Number(f) < t ? { ...v, keys: chord } : v]))))
      return file
    }
    const held = await render(idleLog("held", [other]), t, path.join(out, "idle-held.png"))
    const auto = await changed(await render(idleLog("free", []), t, path.join(out, "idle-free.png")), held, box)
    const moved = new Set<number>()
    for (const chord of keys) {
      const tag = chord.join("+").replace(/\W/g, "_") || "space"
      const d = await changed(await render(idleLog(tag, chord), t, path.join(out, `idle-${tag}.png`)), held, box)
      if (d.share >= ANSWER_SHARE) for (const c of d.cells) moved.add(c)
    }
    const where = !moved.size || [...auto.cells].some((c) => moved.has(c))
    rule(
      "plays-itself",
      auto.share >= ANSWER_SHARE && where,
      `with no keys, 2.5 s against the same 2.5 s with a key held from the start: ${(auto.share * 100).toFixed(2)}% of the field${auto.share >= ANSWER_SHARE ? (where ? ", where the keys move things" : ", none of it where the keys move things") : ""}`,
      auto.share >= ANSWER_SHARE ? "with nobody playing, what moves isn't what the player moves: the step's no-keys branch plays something else" : CAUSE["plays-itself"],
    )
    // no words on words: the play's first 8 s rendered for the manifest's text boxes (a copy of the game's folder cut
    // to 8 s, since render takes the composition's own durationInFrames); two lines crossing by a fifth collide
    const man = path.join(out, "text.render.json")
    const copy = path.join(out, "short")
    cpSync(path.dirname(tsx), copy, { recursive: true, filter: (f) => !/\.(mp4|mov|png)$/.test(f) && !f.startsWith(out) })
    const short = path.join(copy, path.basename(tsx))
    writeFileSync(short, src.replace(/durationInFrames=\{[^}]+\}/, `durationInFrames={${Math.round(8 * FPS)}}`))
    const r = await raea(["render", short, "-o", path.join(out, "text.mp4"), "--input", filled, "--manifest", man])
    // raea refuses an MP4 whose <Audio> never sounded: a game no one scored in its first 8 s. That's the play's
    // fault, for answers, plays-itself and keys to name; the words weren't measured
    if (!r.ok && /no sound reached/.test(r.out)) {
      heard = { silent: true }
      rule("overlap", true, "not measured: no sound played in the first 8 s, so raea made no clip to read the words from")
    }
    else if (!r.ok || !existsSync(man)) rule("overlap", false, `raea render for the manifest: ${refusal(r)}`)
    else {
      heard = { clip: path.join(out, "text.mp4") }
      // the same 8 s with nobody playing: sounds that follow the game start at other moments when it plays otherwise
      const idle = path.join(out, "input-idle.json")
      writeFileSync(idle, JSON.stringify(Object.fromEntries(Object.entries(played).map(([f, v]) => [f, { ...v, keys: [] }]))))
      const r2 = await raea(["render", short, "-o", path.join(out, "text-idle.mp4"), "--input", idle])
      if (r2.ok) heard.idle = path.join(out, "text-idle.mp4")
      const hits = overlaps(JSON.parse(readFileSync(man, "utf8")).frames)
      const says = [...hits].map(([k, fs]) => `${k} from ${(fs[0] / FPS).toFixed(1)} s`)
      rule("overlap", !hits.size, hits.size ? says.slice(0, 3).join("; ") : "no two lines of text cross", `${[...hits.keys()].slice(0, 3).join("; ")} are drawn on each other`)
    }
  }
  const folds = (src.match(/useGameEvents\(/g) ?? []).length
  const audio = (src.match(/<Audio\b|seedling/g) ?? []).length
  // and heard: sounds that start out of the mix (a hit, a chime) at least twice in the play's first 8 s. A bed's one
  // fade-in, a click at -70 dB or one chime at the start isn't a sound per event
  const played8 = heard.clip ? await levels(heard.clip) : []
  const n = onsets(played8)
  // and the sounds follow the game: played and idle, the mixes differ somewhere (a metronome's don't)
  const idle8 = heard.idle ? await levels(heard.idle) : undefined
  const follows = !idle8 || !sameMix(played8, idle8)
  const said = `${folds} useGameEvents folds, ${audio} sound elements; ${heard.clip ? `${n} sounds heard starting in the first 8 s` : heard.silent ? "nothing heard in the first 8 s" : "not heard (no clip)"}`
  rule("sounds", folds > 0 && audio > 0 && (heard.clip ? n >= 2 && follows : !heard.silent), `${said}${follows ? "" : "; the same sound with nobody playing, so nothing the player did was heard"}`, follows ? CAUSE.sounds : "nothing a player does makes a sound: what's heard plays on the clock, the same with nobody playing")
  const defined = readdirSync(path.dirname(tsx)).filter((f) => /\.(ts|css)$/.test(f)).map((f) => readFileSync(path.join(path.dirname(tsx), f), "utf8")).join("\n")
  const bare = bareColours(src, defined)
  rule("colours", !bare.length, bare.length ? `${bare.join(", ")} used with no fallback and defined nowhere, so it draws nothing` : "every colour it uses is defined", `${bare.join(", ")} has no colour behind it in this project, so what uses it isn't drawn`)
  const dead = deadKeys(src)
  rule("keys", !dead.length, dead.length ? `reads ${dead.map((k) => `"${k}"`).join(", ")}, which no key sends` : "reads only keys a keyboard sends", `the step reads ${dead.map((k) => `"${k}"`).join(", ")}, which no key sends`)
  return { rules, shots }
}

type Line = { text: string; box: [number, number, number, number]; opacity: number }
/** Pairs of visible lines whose boxes cross by more than a fifth of the smaller one, and the frames they do. */
export function overlaps(frames: { frame: number; text?: Line[] }[]): Map<string, number[]> {
  const hits = new Map<string, number[]>()
  for (const fr of frames) {
    const ls = (fr.text ?? []).filter((t) => t.opacity > 0.15 && t.text.trim() && t.box[2] > 0 && t.box[3] > 0)
    for (let i = 0; i < ls.length; i++)
      for (let j = i + 1; j < ls.length; j++) {
        const [a, b] = [ls[i].box, ls[j].box]
        const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])
        const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])
        if (w > 0 && h > 0 && w * h > 0.2 * Math.min(a[2] * a[3], b[2] * b[3])) {
          const k = `"${ls[i].text}" and "${ls[j].text}"`
          hits.set(k, [...(hits.get(k) ?? []), fr.frame])
        }
      }
  }
  return hits
}

export interface PlayCritiqueIn {
  project: string
  brief: string
  title: string
  tsx: string
  controls: { keys: string; does: string }[]
  /** after a polish: the version it revised and the causes it was given, for a look at what changed for the player */
  previous?: { tsx: string; causes: string[] }
  /** play rules the polish claimed while how the game plays didn't change (host/revise-play.ts gamedBy) */
  gamed?: string[]
}

/** Play and measure: the game's findings (failures first) and a note, in the video critique's shape. Measured only:
 *  no model judges the play (raea docs/check.feature, 12-04). */
export async function critiquePlay(c: PlayCritiqueIn) {
  const tsx = resolve(c.tsx)
  const keys = keysOf(c.controls, readFileSync(tsx, "utf8"))
  const out = path.join(RENDERS, `${path.basename(tsx, ".tsx")}.check-${Date.now().toString(36)}`)
  console.log(`[critique] ${c.title}: playing ${path.basename(tsx)} with ${keys.map((k) => k.join("+")).join(", ")}`)
  const { rules } = await rulesOf(tsx, keys, out)
  // after a polish: the play rules it claimed by redrawing
  const gamed = (c.gamed ?? []).map((g) => ({ id: `m-gamed-${g}`, name: `gamed: the revision says it fixed ${g}, but how the game plays didn't change, only how it's drawn`, cause: `the last revision changed how the game is drawn for ${g}, not how it plays`, pass: false, rank: "P1" as const, fix: "Fix the cause in the step: what the game does when a player plays it", source: "measured" as const }))
  const findings: Finding[] = [
    ...gamed,
    ...rules.filter((r) => !r.pass).map((r) => ({ id: `m-${r.id}`, name: `${r.id}: ${r.says}`, cause: r.cause, pass: false, rank: "P1" as const, fix: FIX[r.id], source: "measured" as const })),
    ...rules.filter((r) => r.pass).map((r) => ({ id: `m-${r.id}`, name: `${r.id}: ${r.says}`, pass: true, source: "measured" as const })),
  ]
  const p1 = findings.filter((f) => !f.pass).length
  const note = p1 ? `${c.title} has ${p1} thing${p1 > 1 ? "s" : ""} to fix before it's played.` : `${c.title} plays: every rule passes.`
  const levels: Record<string, string> = {}
  writeFileSync(path.join(out, "critique.json"), JSON.stringify({ rules, findings }, null, 1))
  return { findings, levels, note }
}

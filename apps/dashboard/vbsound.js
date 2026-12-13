// Ideate's sound while the agent works (Shane 11-24: "quiet but procedurally done elevator music ... high polish, not
// obnoxious, just background nice while it's working, then a soft ding like it reached the floor when it's about to
// respond"). Tone.js (/vendor/tone.js), loaded the first time it's needed.
//
// The music is written as it plays: a bossa comp on a soft FM electric piano with a slow tremolo, a round bass on the
// root and fifth, brushes, and now and then a short vibraphone phrase on the chord's own tones. Each bar picks its
// chord from a walk around F major (I, vi, ii, V, iii, IV, with a tritone sub now and then), so no two waits sound the
// same. No pads, no drones (raea's sound policy). It fades in only once a turn has run a moment, so a quick answer
// never hears it, and it fades out under the ding.
//   const s = sound({ music, chime })
//   s.prime()          on a gesture: lets the browser play sound
//   s.working()        the agent started on a turn
//   s.answering()      its first words are coming: the ding (when the wait was long enough to notice), music out
//   s.set({ music, chime }), s.close()

let T = null
const tone = async () => (T ??= await import("/vendor/tone.js"))

/** the chords: a rootless voicing (MIDI), the bass root, and where it may go next */
const CHORDS = {
  I: { v: [57, 60, 64, 67], root: 41, next: [["vi", 0.4], ["IV", 0.3], ["iii", 0.3]] },
  vi: { v: [60, 64, 65, 69], root: 38, next: [["ii", 0.8], ["IV", 0.2]] },
  iii: { v: [60, 64, 67, 69], root: 45, next: [["vi", 0.6], ["ii", 0.4]] },
  IV: { v: [57, 60, 62, 65], root: 46, next: [["ii", 0.4], ["V", 0.4], ["iii", 0.2]] },
  ii: { v: [58, 62, 65, 69], root: 43, next: [["V", 0.75], ["subV", 0.25]] },
  V: { v: [58, 62, 64, 69], root: 36, next: [["I", 1]] },
  subV: { v: [58, 60, 64, 68], root: 42, next: [["I", 1]] },
}
/** comp hits on the bar's eighths, one picked a bar */
const COMPS = [[0, 3, 6], [0, 3, 5], [1, 4, 6], [0, 2, 5], [0, 3, 6, 7]]
const F_SCALE = new Set([5, 7, 9, 10, 0, 2, 4])
const pick = (xs) => {
  let r = Math.random()
  for (const [x, w] of xs) if ((r -= w) <= 0) return x
  return xs[0][0]
}
const hz = (m) => 440 * 2 ** ((m - 69) / 12)

export function sound(o = {}) {
  let music = o.music !== false, chime = o.chime !== false
  let rig = null, building = null, started = 0, fadeIn = 0, audible = false, closed = false

  async function build() {
    const t = await tone()
    const out = new t.Volume(-60).toDestination()
    const verb = new t.Reverb({ decay: 2.6, wet: 0.26 }).connect(out)
    const air = new t.Filter(4200, "lowpass").connect(verb)
    const trem = new t.Tremolo({ frequency: 3.6, depth: 0.22, spread: 140 }).connect(air).start()
    const keys = new t.PolySynth(t.FMSynth, {
      harmonicity: 1, modulationIndex: 2.4, oscillator: { type: "sine" }, modulation: { type: "sine" },
      envelope: { attack: 0.004, decay: 1.4, sustain: 0.12, release: 1.6 },
      modulationEnvelope: { attack: 0.002, decay: 0.35, sustain: 0.05, release: 0.6 },
    }).connect(trem)
    keys.volume.value = -15
    const bass = new t.MonoSynth({
      oscillator: { type: "triangle" }, filter: { type: "lowpass", Q: 0.8, rolloff: -24 },
      envelope: { attack: 0.012, decay: 0.4, sustain: 0.35, release: 0.5 },
      filterEnvelope: { attack: 0.01, decay: 0.25, sustain: 0.3, baseFrequency: 160, octaves: 1.4 },
    }).connect(air)
    bass.volume.value = -11
    const hiss = new t.Filter(7000, "highpass").connect(verb)
    const brush = new t.NoiseSynth({ noise: { type: "pink" }, envelope: { attack: 0.004, decay: 0.08, sustain: 0 } }).connect(hiss)
    brush.volume.value = -36
    const vibes = new t.FMSynth({
      harmonicity: 4, modulationIndex: 0.7, oscillator: { type: "sine" },
      envelope: { attack: 0.006, decay: 1.6, sustain: 0.1, release: 1.8 },
      modulationEnvelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.4 },
    }).connect(trem)
    vibes.volume.value = -21
    // the ding: its own path, past the music's fade
    const bell = new t.FMSynth({
      harmonicity: 3.01, modulationIndex: 3.2, oscillator: { type: "sine" },
      envelope: { attack: 0.002, decay: 2.4, sustain: 0, release: 2.4 },
      modulationEnvelope: { attack: 0.002, decay: 0.5, sustain: 0, release: 0.5 },
    }).connect(new t.Reverb({ decay: 3.2, wet: 0.32 }).toDestination())
    bell.volume.value = -9

    let chord = "I", step = 0, bar = 0, comp = COMPS[0], last = 72, phrase = []
    const loop = new t.Loop((time) => {
      const s = step % 8
      if (s === 0) {
        if (step) chord = pick(CHORDS[chord].next)
        comp = COMPS[(Math.random() * COMPS.length) | 0]
        bar += 1
        // a phrase on some bars, never two long ones running, and a breath every fourth bar
        phrase = bar % 4 !== 0 && Math.random() < 0.5 ? [0, 2, 3, 5, 6].filter(() => Math.random() < 0.45).slice(0, 3) : []
      }
      const c = CHORDS[chord]
      const vel = (v) => v * (0.82 + Math.random() * 0.18)
      if (comp.includes(s)) keys.triggerAttackRelease(c.v.map(hz), s === 0 ? "4n" : "8n", time, vel(s === 0 ? 0.5 : 0.36))
      if (s === 0 || s === 4) bass.triggerAttackRelease(hz(c.root), "4n.", time, vel(0.7))
      if (s === 3) bass.triggerAttackRelease(hz(c.root + 7), "8n", time, vel(0.5))
      if (s === 7) {
        const to = CHORDS[pick(c.next)].root
        bass.triggerAttackRelease(hz(Math.random() < 0.5 ? c.root + 7 : to + (to > c.root ? -1 : 1)), "8n", time, vel(0.42))
      }
      brush.triggerAttackRelease("32n", time, vel(s % 2 ? 0.5 : 0.28))
      if (phrase.includes(s)) {
        // the nearest of the chord's tones or the scale's to where the line was, a step or two away
        const pool = []
        for (let m = 67; m <= 86; m++) if (F_SCALE.has(m % 12) && Math.abs(m - last) <= 4 && m !== last) pool.push(m)
        const tones = pool.filter((m) => c.v.some((v) => v % 12 === m % 12))
        const from = tones.length && Math.random() < 0.7 ? tones : pool
        last = from[(Math.random() * from.length) | 0] ?? last
        vibes.triggerAttackRelease(hz(last), s === phrase[phrase.length - 1] ? "2n" : "8n", time, vel(0.5))
      }
      step += 1
    }, "8n")
    t.getTransport().bpm.value = 88
    t.getTransport().swing = 0.14
    t.getTransport().swingSubdivision = "8n"
    return { t, out, loop, bell }
  }
  const ready = () => (building ??= build().then((r) => (rig = r)))

  async function play() {
    if (closed || !music) return
    const r = await ready()
    if (closed || !started) return
    const tr = r.t.getTransport()
    if (tr.state !== "started") {
      r.loop.start(0)
      tr.start("+0.05")
    }
    r.out.volume.cancelScheduledValues(r.t.now())
    r.out.volume.rampTo(-12, 2.2)
    audible = true
  }
  function hush(after = 0.9) {
    clearTimeout(fadeIn)
    if (!rig || !audible) return
    audible = false
    const r = rig
    r.out.volume.rampTo(-60, after)
    setTimeout(() => { if (!audible) { r.t.getTransport().stop(); r.loop.stop() } }, after * 1000 + 300)
  }

  return {
    async prime() {
      if (closed) return
      try {
        const t = await tone()
        await t.start()
        if (music || chime) ready()
      } catch {}
    },
    working() {
      started = Date.now()
      clearTimeout(fadeIn)
      // a quick answer never hears it
      if (music) fadeIn = setTimeout(play, 1100)
    },
    answering() {
      const waited = started ? Date.now() - started : 0
      started = 0
      const heard = audible
      hush(0.8)
      if (chime && (heard || waited > 1600) && rig) {
        const r = rig
        r.bell.triggerAttackRelease(hz(84), "8n", r.t.now() + 0.02, 0.55)
      }
    },
    /** the turn ended with nothing said (stopped, failed) */
    idle() {
      started = 0
      hush(0.6)
    },
    set(k) {
      if (k.music !== undefined) music = !!k.music
      if (k.chime !== undefined) chime = !!k.chime
      if (!music) hush(0.4)
      else if (started && !audible) play()
    },
    close() {
      closed = true
      hush(0.3)
      setTimeout(() => {
        try { rig?.loop.dispose(); rig?.out.dispose() } catch {}
      }, 800)
    },
  }
}

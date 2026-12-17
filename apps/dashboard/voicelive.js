// Voice Boxing's voice (the API's voicebox.ts has the why): the microphone streamed to Cartesia's Ink 2, which says
// when a turn starts and ends, and the agent's words streamed to Cartesia's Sonic and played as they arrive. Both
// sockets open from here with the short-lived token the API minted (POST /v1/voicebox/sessions), so no key is here.
//   voice({ config, onTurn, onHearing, onState, onLevel, refresh })
//     config      the session's `voice` (stt and tts sockets' addresses and settings)
//     onTurn(t)   a turn the person finished saying (Ink's turn.end)
//     onHearing(t) what they're saying, as it comes (cumulative within the turn)
//     onBargeIn() they started talking over the agent: it stops speaking (the caller stops its turn)
//     onState(s)  "connecting" | "listening" | "speaking" | "muted" | "off" | "error"
//     onLevel(mic, out)  0..1 each, a few times a second, for the orb
//     refresh()   a fresh config, when a socket has to reopen (POST …/token)
//     onSpoken(w) each word as it's heard (Sonic's word timestamps against the playback clock), for a caption that
//                 keeps pace with the voice rather than running ahead of it
//   -> { start(), say(delta), end(), stop(), mute(on), heard(), close() }
//     say(delta)  words to speak: sent to Sonic a sentence at a time, so it starts before the agent has finished
//     end()       the agent's turn is over: whatever is left is spoken
//     stop()      stop speaking now (a barge-in)
// Playback is scheduled back to back on one AudioContext, so sentences join without gaps; stop() cuts it and cancels
// the context on Cartesia's side. A muted mic closes the hearing socket (Cartesia charges for every second sent).

const WORKLET = `
class Down extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / 16000; this.acc = 0; this.out = new Int16Array(1600); this.n = 0; this.peak = 0 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]); if (a > this.peak) this.peak = a
      this.acc += 1
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio
        const s = Math.max(-1, Math.min(1, ch[i]))
        this.out[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff
        if (this.n === this.out.length) { this.port.postMessage({ pcm: this.out.buffer, peak: this.peak }, [this.out.buffer]); this.out = new Int16Array(1600); this.n = 0; this.peak = 0 }
      }
    }
    return true
  }
}
registerProcessor("vb-down", Down)`

/** what's sent to be spoken, made sayable (Shane 11-24: it said "dot" for periods, and read codes out): no markdown,
 *  no internal ids, a slash between choices said as "or", a full stop never sent on its own (Sonic reads a lone "." as
 *  "dot"), and a few written-only shorthands said in full */
const IDS = /\b(?:pr|cl|in|it|rf|fp|fo|vb|ag|ag_|bd|lb|sk|src|ca|ws)[-_][0-9a-z]{4,}\b/gi
export function speakable(t) {
  return String(t ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*?|__|^#+\s*|^\s*[-*•]\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(IDS, "")
    // a site or a file said by its name: "cogwhimsy.io" was read "cogwhimsy dot io" (11-24, measured: twice as long)
    .replace(/\b(?:www\.)?([\p{L}\p{N}_-]+)(?:\.[\p{L}\p{N}_-]+)*\.(?:com|io|ai|app|co|net|org|cloud|dev|gg|tv|me|so|xyz|uk|de|fr|ts|tsx|js|json|md|txt|csv|mp4|mov|png|jpe?g|gif|webp|pdf|zip|apk|glb|wav|mp3)\b/giu, "$1")
    .replace(/\be\.g\.,?/gi, "for example")
    .replace(/\bi\.e\.,?/gi, "that is")
    .replace(/\betc\./gi, "and so on")
    .replace(/\bvs\.?(?=\s)/gi, "versus")
    .replace(/\b[x×](\d+)\b/gi, "times $1")
    .replace(/(\w)\s*\/\s*(?=\w)/g, "$1 or ")
    .replace(/\s+&\s+/g, " and ")
    .replace(/[ \t]{2,}/g, " ")
}
const sayable = (t) => /[\p{L}\p{N}]/u.test(t)

/* ---------- its own voice, heard back ----------
 * Shane 11-28: "the ideation voice chat keeps interrupting itself". The microphone hears the speakers: the browser's
 * echo cancelling leaves some of the agent's voice in (most in raea.app's WebKit view and on a laptop's own speakers),
 * Ink hears it as words, two words were a barge-in, and the turn it ended on was the agent's own sentence sent back to
 * it as the person's. Words it sent to Sonic lately are its own: while it speaks, and for a moment after, a barge-in
 * needs words of the person's own, and a turn made of its own words is dropped. */
const norm = (w) => w.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "")
export const wordsOf = (t) => String(t ?? "").split(/\s+/).map(norm).filter(Boolean)
/** how much of what was heard is the agent's own voice: `spoken` is the words it said lately, in order. `theirs`
 *  counts words it never said; `pairs` is the share of the heard words' neighbouring pairs it said in that order (its
 *  sentence coming back keeps its pairs, misheard here and there; an answer made of its words puts them in a new order) */
export function echoOf(heard, spoken) {
  const own = new Set(spoken)
  const ownPairs = new Set(spoken.slice(1).map((w, i) => `${spoken[i]} ${w}`))
  const ws = wordsOf(heard)
  const theirs = ws.filter((w) => !own.has(w)).length
  const pairs = ws.slice(1).map((w, i) => `${ws[i]} ${w}`)
  return { words: ws.length, theirs, pairs: pairs.length ? pairs.filter((p) => ownPairs.has(p)).length / pairs.length : 0 }
}
/** talking over the agent: two words it never said (its own voice in the microphone has none, or a misheard one) */
export const isBargeIn = (heard, spoken) => echoOf(heard, spoken).theirs >= 2
/** a finished turn that's the agent's own voice heard back: three words or more, nearly all its own and in its order */
export const isEcho = (heard, spoken) => { const e = echoOf(heard, spoken); return e.words >= 3 && e.pairs >= 0.7 && e.theirs <= Math.max(1, Math.floor(e.words * 0.2)) }
/** what they said with its own voice taken off the front: Ink's turn runs on from the echo it heard before they spoke,
 *  so a run of three or more of its words, in its order, at the start is its, not theirs */
export function theirsOf(heard, spoken) {
  const ownPairs = new Set(spoken.slice(1).map((w, i) => `${spoken[i]} ${w}`))
  const toks = String(heard ?? "").trim().split(/\s+/).filter((t) => norm(t))
  let n = 0
  while (n + 1 < toks.length && ownPairs.has(`${norm(toks[n])} ${norm(toks[n + 1])}`)) n++
  return n >= 2 ? toks.slice(n + 1).join(" ") : String(heard ?? "").trim()
}
/** how long after its last sound its voice can still come back through the room (and Ink still finish hearing it) */
const ECHO_TAIL = 2.5
/** how long a word it said counts as its own */
const OWN_FOR = 45e3

/** where a sentence ends well enough to start speaking it */
function cut(buf, final) {
  if (final) return [buf, ""]
  const m = /^[\s\S]*?[.!?…](?:["')\]]*)(?=\s)|^[\s\S]{60,}?[,;:—–](?=\s)/.exec(buf)
  return m ? [m[0], buf.slice(m[0].length)] : ["", buf]
}

export function voice({ config, onTurn, onHearing, onBargeIn, onState, onLevel, refresh, onSpoken }) {
  let cfg = config
  let ac = null, mic = null, node = null, src = null, stt = null, tts = null
  let muted = false, closed = false, state = "off"
  let heardSamples = 0
  let ctxId = null, lastCtx = null, pending = "", nextAt = 0
  const playing = new Set()
  /** contexts stopped by a barge-in: what Cartesia still sends for them is dropped */
  const dead = new Set()
  /** each context's start on the playback clock (its first chunk's), and its words waiting for it; the timers set */
  const ctxAt = new Map(), early = new Map(), timers = new Set()
  /** words waiting to be shown, in the order they'll be heard */
  const queue = []
  let wordSeq = 0
  let micLevel = 0, outLevel = 0, analyser = null, levelTimer = 0
  /** the words sent to Sonic lately, each with when, and when its voice last sounded (the playback clock) */
  let saidLately = [], lastSound = 0
  const ownWords = () => {
    const since = Date.now() - OWN_FOR
    saidLately = saidLately.filter((s) => s.at >= since)
    return saidLately.flatMap((s) => s.words)
  }
  /** its voice may be in the microphone now: speaking, or just finished */
  const echoing = () => speaking() || (ac != null && ac.currentTime < lastSound + ECHO_TAIL)
  const set = (s) => { if (s !== state) { state = s; onState?.(s) } }
  const speaking = () => playing.size > 0 || !!pending.trim()

  async function start() {
    set("connecting")
    ac = new (window.AudioContext || window.webkitAudioContext)()
    if (ac.state === "suspended") await ac.resume().catch(() => {})
    if (closed) return
    analyser = ac.createAnalyser()
    analyser.fftSize = 512
    analyser.connect(ac.destination)
    openTts()
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch (e) {
      if (closed) return
      set("error")
      throw Object.assign(new Error("The microphone isn't allowed here: allow it in the browser, or type instead"), { code: "mic" })
    }
    if (closed) return releaseMic()
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }))
    try { await ac.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
    if (closed) return
    src = ac.createMediaStreamSource(mic)
    node = new AudioWorkletNode(ac, "vb-down")
    node.port.onmessage = (e) => {
      micLevel = Math.min(1, e.data.peak * 1.6)
      if (!muted && stt?.readyState === 1) { stt.send(e.data.pcm); heardSamples += 1600 }
    }
    src.connect(node)
    // the worklet has to be pulled to run; a muted gain keeps it out of the speakers
    const sink = ac.createGain()
    sink.gain.value = 0
    node.connect(sink).connect(ac.destination)
    openStt()
    levelTimer = setInterval(() => {
      const b = new Uint8Array(analyser.fftSize)
      analyser.getByteTimeDomainData(b)
      let p = 0
      for (const v of b) p = Math.max(p, Math.abs(v - 128) / 128)
      outLevel = Math.min(1, p * 1.4)
      onLevel?.(muted ? 0 : micLevel, outLevel)
      micLevel *= 0.6
      if (state === "speaking" && !speaking()) set(muted ? "muted" : "listening")
    }, 80)
  }

  /* ---------- hearing ---------- */
  let sttTries = 0
  function openStt() {
    if (closed || muted) return
    const ws = new WebSocket(cfg.stt.url)
    stt = ws
    ws.binaryType = "arraybuffer"
    ws.onopen = () => { sttTries = 0; if (state === "connecting") set("listening") }
    ws.onmessage = (e) => {
      let m
      try { m = JSON.parse(e.data) } catch { return }
      if (m.type === "turn.update" || m.type === "turn.eager_end") {
        // the caption shows what they're saying, never its own voice coming back
        const own = echoing() ? ownWords() : null
        onHearing?.(own ? (isBargeIn(m.transcript, own) ? theirsOf(m.transcript, own) : "") : m.transcript ?? "")
        // they talk over the agent: two words of their own, not its voice coming back through the speakers
        if (speaking() && isBargeIn(m.transcript, own)) { stop(); onBargeIn?.() }
      } else if (m.type === "turn.end") {
        const t = (m.transcript ?? "").trim()
        onHearing?.("")
        // its own sentence heard back is no turn of theirs
        if (t && echoing() && isEcho(t, ownWords())) return
        const theirs = t && echoing() ? theirsOf(t, ownWords()) : t
        if (theirs) onTurn?.(theirs)
      } else if (m.type === "error") console.warn("hearing:", m.error ?? m.message)
    }
    ws.onclose = () => {
      if (stt !== ws || closed || muted) return
      stt = null
      // dropped (a network change, an expired token): reopen, with a fresh token after the first try
      if (sttTries++ > 4) return set("error")
      setTimeout(async () => { if (sttTries > 1 && refresh) cfg = await refresh().catch(() => cfg); openStt() }, 400 * sttTries)
    }
  }

  /* ---------- speaking ---------- */
  function openTts() {
    if (closed) return
    const ws = new WebSocket(cfg.tts.url)
    tts = ws
    ws.onmessage = (e) => {
      let m
      try { m = JSON.parse(e.data) } catch { return }
      if (m.type === "chunk" && m.data && !dead.has(m.context_id)) play(m.data, m.context_id)
      else if (m.type === "timestamps" && m.word_timestamps && !dead.has(m.context_id)) words(m.context_id, m.word_timestamps)
      else if (m.type === "error") console.warn("speaking:", m.error ?? m.message)
    }
    ws.onclose = () => {
      if (tts !== ws || closed) return
      tts = null
      setTimeout(async () => { if (refresh) cfg = await refresh().catch(() => cfg); openTts() }, 500)
    }
  }
  /** words at the times they're heard: a context's timestamps count from its own first sound, across its continuations */
  function words(ctx, w) {
    if (!onSpoken) return
    const at = ctxAt.get(ctx)
    if (at == null) { early.set(ctx, [...(early.get(ctx) ?? []), w]); return }
    // each word keeps its place in the line: a timer releases its word and every earlier one still waiting, so two
    // words timed a hair apart never swap ("let see me", 11-24)
    ;(w.words ?? []).forEach((word, i) => {
      const n = ++wordSeq
      queue.push({ n, ctx, word })
      const ms = Math.max(0, (at + (w.start?.[i] ?? 0) - ac.currentTime) * 1000)
      const t = setTimeout(() => {
        timers.delete(t)
        while (queue.length && queue[0].n <= n) {
          const q = queue.shift()
          if (!dead.has(q.ctx)) onSpoken(q.word)
        }
      }, ms)
      timers.add(t)
    })
  }
  function send(text, more) {
    text = speakable(text)
    // a stretch with nothing to say (a lone full stop, a stripped code) isn't sent: Sonic would read the punctuation
    if (!sayable(text)) {
      if (more || !ctxId) return
      text = ""
    }
    if (text) saidLately.push({ at: Date.now(), words: wordsOf(text) })
    if (!ctxId) ctxId = `vb${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    lastCtx = ctxId
    const msg = { model_id: cfg.tts.model, transcript: text, add_timestamps: !!onSpoken, voice: { mode: "id", id: cfg.tts.voice }, language: "en", context_id: ctxId, output_format: { container: "raw", encoding: cfg.tts.encoding, sample_rate: cfg.tts.sample_rate }, continue: more, max_buffer_delay_ms: 250 }
    const go = () => tts.send(JSON.stringify(msg))
    if (tts?.readyState === 1) go()
    else tts?.addEventListener("open", go, { once: true })
  }
  function play(b64, ctx) {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const f = new Float32Array(bytes.buffer, 0, bytes.length >> 2)
    if (!f.length) return
    const buf = ac.createBuffer(1, f.length, cfg.tts.sample_rate)
    buf.copyToChannel(f, 0)
    const s = ac.createBufferSource()
    s.buffer = buf
    s.connect(analyser)
    const at = Math.max(ac.currentTime + 0.04, nextAt)
    s.start(at)
    if (ctx && !ctxAt.has(ctx)) {
      ctxAt.set(ctx, at)
      for (const w of early.get(ctx) ?? []) words(ctx, w)
      early.delete(ctx)
    }
    nextAt = at + buf.duration
    lastSound = Math.max(lastSound, nextAt)
    playing.add(s)
    s.onended = () => playing.delete(s)
    set("speaking")
  }
  function say(delta) {
    pending += delta
    const [now, rest] = cut(pending, false)
    if (now) { pending = rest; send(now, true) }
  }
  function end() {
    const left = pending
    pending = ""
    if (ctxId || left.trim()) send(left, false)
    // the next turn speaks on a context of its own; this one's audio still plays as it comes
    ctxId = null
  }
  function stop() {
    pending = ""
    const c = ctxId ?? lastCtx
    if (c) {
      dead.add(c)
      if (tts?.readyState === 1) tts.send(JSON.stringify({ context_id: c, cancel: true }))
    }
    ctxId = null
    for (const s of playing) { try { s.stop() } catch {} }
    playing.clear()
    for (const t of timers) clearTimeout(t)
    timers.clear()
    queue.length = 0
    nextAt = 0
    // cut off: nothing more of it comes out after now (what's already in the room still might, for the tail)
    if (ac) lastSound = Math.min(lastSound, ac.currentTime)
    set(muted ? "muted" : "listening")
  }

  function mute(on) {
    muted = on
    if (on) {
      const ws = stt
      stt = null
      if (ws?.readyState === 1) { try { ws.send(JSON.stringify({ type: "close" })) } catch {} }
      ws?.close()
      set("muted")
    } else {
      set("listening")
      openStt()
    }
  }

  function releaseMic() {
    mic?.getTracks().forEach((t) => t.stop())
    mic = null
  }

  function close() {
    closed = true
    clearInterval(levelTimer)
    stop()
    try { stt?.close() } catch {}
    try { tts?.close() } catch {}
    releaseMic()
    try { node?.disconnect(); src?.disconnect() } catch {}
    ac?.close().catch(() => {})
    set("off")
  }

  return { start, say, end, stop, mute, close, heard: () => heardSamples / 16000, speaking, get muted() { return muted } }
}

/** one turn of the agent from the API, as its events (POST …/turn answers server-sent events) */
export async function* turnEvents(res) {
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const line = chunk.split("\n").find((l) => l.startsWith("data: "))
      if (!line) continue
      try { yield JSON.parse(line.slice(6)) } catch {}
    }
  }
}

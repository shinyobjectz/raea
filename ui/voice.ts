// Ideate's voice: the microphone goes to Ink, which says when they've finished, and the answer to Sonic as it's written.
import type { Ears } from "../sdk/ideate.ts";

const AT = "wss://api.cartesia.ai",
  RATE = 24000,
  /** it stops listening once nobody has said anything for so long, since listening is paid for */
  IDLE = 90e3,
  /** how long its last words may still come back through the room */
  ECHO = 2.5;
/** What the microphone hears, at 16 or so thousand a second, a twentieth of a second at a time. */
const WORKLET = `registerProcessor("ears", class extends AudioWorkletProcessor {
  per = Math.max(1, Math.floor(sampleRate / 16000)); out = new Int16Array(800); at = 0; sum = 0; n = 0;
  process([[heard = []]]) {
    for (const x of heard) {
      this.sum += x;
      if (++this.n < this.per) continue;
      this.out[this.at++] = Math.max(-1, Math.min(1, this.sum / this.n)) * 32767;
      this.sum = this.n = 0;
      if (this.at === 800) { this.port.postMessage(this.out); this.at = 0; }
    }
    return true;
  }
});`;
const plain = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""),
  wordsIn = (t: string) => t.split(/\s+/).filter(plain);
/** What was heard, less its own voice come back: what they said, and how many of the words it never said itself. */
export function theirs(heard: string, own: string) {
  const l = wordsIn(heard),
    mine = wordsIn(own).map(plain),
    pairs = new Set(mine.slice(1).map((w, i) => `${mine[i]} ${w}`)),
    its = (i: number) => pairs.has(`${plain(l[i])} ${plain(l[i + 1])}`),
    fresh = l.filter((w) => !mine.includes(plain(w))).length;
  let n = 0;
  while (n + 1 < l.length && its(n)) n++;
  const same = l.slice(1).filter((_, i) => its(i)).length / (l.length - 1);
  return {
    text: l.length > 2 && same >= 0.7 && fresh < 2 ? "" : l.slice(n > 1 ? n + 1 : 0).join(" "),
    fresh,
  };
}
export type Voice = Awaited<ReturnType<typeof voice>>;
export async function voice(
  /** gives a pass, or counts what was heard */
  ears: (is?: { heard: number }) => Promise<Ears>,
  on: {
    level: (n: number) => void;
    speaks: (is: boolean) => void;
    /** what they're saying, as they say it, and all of it once they've finished */
    hears: (text: string) => void;
    said: (text: string) => void;
    /** they've started to talk over it */
    over: () => void;
    off: (why: string) => void;
  },
) {
  if (!navigator.mediaDevices) throw new Error("This browser has no microphone to give, so type.");
  const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    }),
    sound = new AudioContext(),
    closed = new AbortController(),
    playing = new Set<AudioBufferSourceNode>(),
    meter = () => new AnalyserNode(sound, { fftSize: 512 }),
    [into, out] = [meter(), meter()],
    loud = new GainNode(sound);
  let heard = 0,
    last = Date.now(),
    turn = crypto.randomUUID(),
    open = false,
    own = "",
    until = 0,
    mouth: Promise<[WebSocket, Ears]> | undefined;
  const count = () => {
      const n = heard;
      heard = 0;
      return n;
    },
    hush = () => {
      turn = crypto.randomUUID();
      open = false;
      for (const s of playing) s.stop();
      playing.clear();
      loud.gain.value = 1;
      until = Math.min(until, sound.currentTime);
      on.speaks(false);
    },
    close = () => {
      if (closed.signal.aborted) return;
      closed.abort();
      for (const t of mic.getTracks()) t.stop();
      void sound.close();
      on.level(0);
      const n = count();
      if (n) void ears({ heard: n });
    },
    socket = async (path: string, more: Record<string, string> = {}) => {
      const e = await ears(),
        q = new URLSearchParams({ cartesia_version: e.version, access_token: e.token, ...more });
      // it may have been closed while the pass was asked for
      closed.signal.throwIfAborted();
      const ws = new WebSocket(`${AT}/${path}?${q}`);
      closed.signal.addEventListener("abort", () => ws.close());
      await new Promise((yes, no) => {
        ws.onopen = yes;
        ws.onerror = () => no(new Error("The voice can’t be reached, so type."));
      });
      return [ws, e] as [WebSocket, Ears];
    };
  let hear!: WebSocket;
  const speaker = () =>
    (mouth ??= socket("tts/websocket").then((is) => {
      is[0].onmessage = (m) => play(JSON.parse(m.data));
      // it hangs up when it hasn't been asked for anything in a while
      is[0].onclose = () => (mouth = undefined);
      return is;
    }));
  /** It speaks from the words as they're written. One answer is one breath, so it's said as a whole. */
  const speak = async (text: string, more: boolean) => {
    const id = turn,
      [ws, e] = await speaker();
    if (id !== turn) return;
    ws.send(
      JSON.stringify({
        model_id: e.speaks,
        voice: { mode: "id", id: e.voice },
        language: "en",
        output_format: { container: "raw", encoding: "pcm_f32le", sample_rate: RATE },
        max_buffer_delay_ms: 300,
        context_id: id,
        transcript: text,
        continue: more,
      }),
    );
  };
  const failed = () => {
    mouth = undefined;
    if (!closed.signal.aborted) on.off("The voice can’t be reached, so type.");
  };
  function play(m: { type: string; data?: string; context_id?: string }) {
    if (m.type !== "chunk" || !m.data || m.context_id !== turn) return;
    const x = new Float32Array(Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0)).buffer),
      b = sound.createBuffer(1, x.length, RATE),
      s = new AudioBufferSourceNode(sound, { buffer: b }),
      at = Math.max(sound.currentTime + 0.04, until);
    b.copyToChannel(x, 0);
    s.connect(out);
    s.start(at);
    until = at + b.duration;
    playing.add(s);
    on.speaks(true);
    s.onended = () => {
      playing.delete(s);
      last = Date.now();
      if (!playing.size && !closed.signal.aborted) on.speaks(false);
    };
  }
  try {
    await sound.resume();
    const code = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    await sound.audioWorklet.addModule(code);
    URL.revokeObjectURL(code);
    const per = Math.max(1, Math.floor(sound.sampleRate / 16000)),
      rate = sound.sampleRate / per,
      node = new AudioWorkletNode(sound, "ears"),
      from = sound.createMediaStreamSource(mic);
    [[hear]] = await Promise.all([
      socket("stt/turns/websocket", {
        model: "ink-2",
        encoding: "pcm_s16le",
        sample_rate: `${rate}`,
      }),
      speaker(),
    ]);
    node.port.onmessage = ({ data }) => {
      if (hear.readyState !== WebSocket.OPEN) return;
      hear.send(data);
      heard += data.length / rate;
    };
    // it only runs while something listens to it
    from.connect(into);
    from
      .connect(node)
      .connect(new GainNode(sound, { gain: 0 }))
      .connect(sound.destination);
    out.connect(loud).connect(sound.destination);
  } catch (e) {
    close();
    throw e;
  }
  hear.onmessage = (e) => {
    const { type, transcript = "" } = JSON.parse(e.data) as { type: string; transcript?: string },
      near = playing.size > 0 || sound.currentTime < until + ECHO,
      is = near ? theirs(transcript, own) : { text: transcript.trim(), fresh: 9 };
    if (is.text) last = Date.now();
    // it lowers its voice when it hears somebody, and stops once it knows it isn't hearing itself
    if (type === "turn.start") loud.gain.value = 0.25;
    if (type === "turn.end") {
      loud.gain.value = 1;
      on.hears("");
      if (is.text) on.said(is.text);
    } else if (type === "turn.update") {
      // two words that aren't its own are somebody talking over it
      if (playing.size && is.fresh > 1) {
        on.over();
        hush();
      }
      if (!playing.size) on.hears(is.text);
    }
  };
  hear.onclose = () => !closed.signal.aborted && on.off("The voice was cut off. Tap to go on.");
  const wave = new Uint8Array(512);
  let level = 0;
  const draw = () => {
    if (closed.signal.aborted) return;
    (playing.size ? out : into).getByteTimeDomainData(wave);
    const peak = wave.reduce((a, x) => Math.max(a, Math.abs(x - 128)), 0) / 128;
    level += (Math.min(1, peak * 1.8) - level) * (peak > level ? 0.5 : 0.12);
    on.level(level);
    if (Date.now() - last > IDLE) return on.off("It stopped listening. Tap to go on.");
    requestAnimationFrame(draw);
  };
  draw();
  return {
    say(text: string) {
      // what's only written is never said
      const said = text.replace(/[*_#`]/g, "");
      if (!said) return;
      open = true;
      own = (own + said).slice(-1200);
      last = Date.now();
      speak(said, true).catch(failed);
    },
    end() {
      if (open) speak("", false).catch(failed);
      open = false;
    },
    hush,
    heard: count,
    close,
  };
}

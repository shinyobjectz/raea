// Groq for a Worker, as groq_words.py is for the farm: what's said in a piece of sound, by Whisper large-v3, the only
// transcriber in raea's cloud. The door to the workspaces' own servers calls it (sdk/cloud/deploy/host/door.ts).
import { env, raea } from "../../ids.ts"

const URL = "https://api.groq.com/openai/v1/audio/transcriptions"
export const MODEL = raea.whisper_hosted.groq
export const KEY = env.groq

/** a form as Groq takes it, sent on `key` */
export const send = (key: string, body: FormData): Promise<Response> => fetch(URL, { method: "POST", headers: { authorization: `Bearer ${key}` }, body })

/** a piece of MP3 heard with word and segment times, a rate limit or a 5xx asked again up to three times */
export async function hear(key: string, mp3: ArrayBuffer, prompt: string, language: string | null): Promise<Response> {
  const ask = () => {
    const f = new FormData()
    f.set("model", MODEL)
    f.set("response_format", "verbose_json")
    for (const g of ["word", "segment"]) f.append("timestamp_granularities[]", g)
    f.set("prompt", prompt)
    if (language) f.set("language", language)
    f.set("file", new Blob([mp3], { type: "audio/mpeg" }), "piece.mp3")
    return send(key, f)
  }
  let r = await ask()
  for (let n = 0; n < 3 && [429, 500, 502, 503].includes(r.status); n++) {
    const s = Math.min(20, Math.max(Number(r.headers.get("retry-after")) || 0, 2 ** n))
    await new Promise((done) => setTimeout(done, s * 1000))
    r = await ask()
  }
  return r
}

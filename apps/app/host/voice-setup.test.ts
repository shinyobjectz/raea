import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { pythonOf, setupVoice, VOICE_MODEL, voiceSetupState } from "./voice-setup.ts"

// Voice on a Mac that has never used it: parakeet-mlx installed, its model fetched, and how far each has got, read
// off the disk. The install and the download are stood in for (the real ones are ensure.sh's and Hugging Face's).
const was = { HF_HOME: process.env.HF_HOME, RAEA_TOOLS_CACHE: process.env.RAEA_TOOLS_CACHE, PATH: process.env.PATH }
let root = ""
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "voice-setup-"))
  process.env.HF_HOME = path.join(root, "hf")
  process.env.RAEA_TOOLS_CACHE = path.join(root, "tools")
  process.env.PATH = "/usr/bin:/bin"
})
afterEach(async () => {
  Object.assign(process.env, was)
  // what one test's setup left (ready, failed) isn't the next one's
  await setupVoice({ install: async () => Promise.reject(new Error("reset")) })
})

const snapshot = () => path.join(root, "hf/hub", `models--${VOICE_MODEL.replace("/", "--")}`, "snapshots/abc")
/** the model whole in the cache, as hf_hub_download leaves it: its files in a snapshot, and main naming it */
function modelArrives() {
  mkdirSync(snapshot(), { recursive: true })
  writeFileSync(path.join(snapshot(), "config.json"), "{}")
  writeFileSync(path.join(snapshot(), "model.safetensors"), "")
  mkdirSync(path.join(snapshot(), "../../refs"), { recursive: true })
  writeFileSync(path.join(snapshot(), "../../refs/main"), "abc")
}
const sizes = (n: number) => (async () => new Response(JSON.stringify({ siblings: [{ rfilename: "config.json", size: 1000 }, { rfilename: "model.safetensors", size: n - 1000 }, { rfilename: "README.md", size: 5 }] }))) as unknown as typeof fetch
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe("voice set up the first time it's used", () => {
  it("isn't ready on a clean Mac, and is once parakeet-mlx and its model are here", () => {
    expect(voiceSetupState().phase).toBe("idle")
    mkdirSync(path.join(root, "tools/parakeet-mlx"), { recursive: true })
    writeFileSync(path.join(root, "tools/parakeet-mlx/.ready"), "")
    expect(voiceSetupState().phase).toBe("idle")
    // the files with nothing naming them aren't what a hearing offline can read
    mkdirSync(snapshot(), { recursive: true })
    writeFileSync(path.join(snapshot(), "config.json"), "{}")
    writeFileSync(path.join(snapshot(), "model.safetensors"), "")
    expect(voiceSetupState().phase).toBe("idle")
    modelArrives()
    expect(voiceSetupState().phase).toBe("ready")
  })

  it("installs, then downloads the model with how far it has got of its size, then is ready", async () => {
    const seen: string[] = []
    const install = async () => {
      const dir = path.join(root, "tools/parakeet-mlx")
      mkdirSync(dir, { recursive: true })
      for (let i = 0; i < 3; i++) (appendFileSync(path.join(dir, "pkg"), Buffer.alloc(200_000)), await wait(300))
      writeFileSync(path.join(dir, ".ready"), "")
      return path.join(dir, "parakeet-mlx")
    }
    const download = async () => {
      const blobs = path.join(root, "hf/hub", `models--${VOICE_MODEL.replace("/", "--")}`, "blobs")
      mkdirSync(blobs, { recursive: true })
      for (let i = 0; i < 4; i++) (appendFileSync(path.join(blobs, "model.incomplete"), Buffer.alloc(250_000)), await wait(300))
      modelArrives()
    }
    const going = setupVoice({ install, download, fetch: sizes(1_000_000) })
    // a second ask while it runs is the same setup
    expect(setupVoice()).toBe(going)
    const watch = setInterval(() => {
      const s = voiceSetupState()
      seen.push(`${s.phase}:${s.got ?? ""}/${s.total ?? ""}`)
    }, 150)
    await going
    clearInterval(watch)
    expect(voiceSetupState()).toEqual({ phase: "ready" })
    const phases = [...new Set(seen.map((x) => x.split(":")[0]))]
    expect(phases).toEqual(["installing", "downloading"])
    // installing has no end on its bar but counts bytes; downloading counts toward the model's size
    expect(seen.some((x) => /^installing:[1-9]\d*\/$/.test(x))).toBe(true)
    expect(seen.some((x) => /^downloading:[1-9]\d*\/1000000$/.test(x))).toBe(true)
  })

  it("says why when it fails, and a press after that tries again", async () => {
    await setupVoice({ install: async () => Promise.reject(new Error("uv: no network")) })
    expect(voiceSetupState()).toEqual({ phase: "failed", error: "uv: no network" })
  })

  it("a parakeet-mlx of the person's own, with no Python raea can find: the model is fetched through it, and voice is ready only once it's here", async () => {
    // it used to end "ready" with no model, the disk said idle, and the composer waited on Setting up voice for good
    const bin = path.join(root, "bin/parakeet-mlx")
    mkdirSync(path.dirname(bin), { recursive: true })
    writeFileSync(bin, "#!/bin/sh\n")
    process.env.PATH = `${path.dirname(bin)}:/usr/bin:/bin`
    const asked: { python?: string; bin: string }[] = []
    await setupVoice({ install: async () => bin, fetch: sizes(1000), download: async (how) => void (asked.push(how), modelArrives()) })
    expect(asked).toEqual([{ python: undefined, bin }])
    expect(voiceSetupState().phase).toBe("ready")
  })

  it("a fetch that ends without the model is a failure that says so, never ready with nothing to hear with", async () => {
    const bin = path.join(root, "tools/parakeet-mlx/parakeet-mlx")
    await setupVoice({ install: async () => bin, fetch: sizes(1000), download: async () => {} })
    expect(voiceSetupState()).toEqual({ phase: "failed", error: `the speech model (${VOICE_MODEL}) didn't arrive` })
  })

  it("finds the Python a parakeet-mlx runs in: raea's venv beside its wrapper, or a pip script's first line", () => {
    const own = path.join(root, "tools/parakeet-mlx")
    mkdirSync(path.join(own, ".venv/bin"), { recursive: true })
    writeFileSync(path.join(own, ".venv/bin/python"), "")
    writeFileSync(path.join(own, "parakeet-mlx"), "#!/bin/sh\n")
    expect(pythonOf(path.join(own, "parakeet-mlx"))).toBe(path.join(own, ".venv/bin/python"))
    const py = path.join(root, "pip/bin/python3.12")
    mkdirSync(path.dirname(py), { recursive: true })
    writeFileSync(py, "")
    writeFileSync(path.join(root, "pip/bin/parakeet-mlx"), `#!${py}\nimport sys\n`)
    expect(pythonOf(path.join(root, "pip/bin/parakeet-mlx"))).toBe(py)
    writeFileSync(path.join(root, "pip/bin/wrapped"), "#!/bin/sh\nexec something\n")
    expect(pythonOf(path.join(root, "pip/bin/wrapped"))).toBeUndefined()
  })
})

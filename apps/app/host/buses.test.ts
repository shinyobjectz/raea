import { describe, expect, it } from "vitest"
import { busGains, withBusGains } from "./buses"

const tone = `import { Composition } from "raea";
import * as Tone from "raea/tone";

Tone.buses.music.volume.value = -3;
const kick = new Tone.MembraneSynth().connect(Tone.buses.music);
`
const none = `import { Audio, Composition } from "raea";
import { Music } from "raea/music";

const t = 1;
`

describe("bus levels on the faders", () => {
  it("reads the levels a file sets", () => {
    expect(busGains(tone)).toEqual({ music: -3 })
    expect(busGains(none)).toEqual({})
  })

  it("sets a bus's level where the file has it, and adds one after the imports where it hasn't", () => {
    const out = withBusGains(tone, { music: -6, sfx: 2 })
    expect(out).toContain(`Tone.buses.music.volume.value = -6;`)
    expect(out).toContain(`import * as Tone from "raea/tone";\nTone.buses.sfx.volume.value = 2;\n`)
  })

  it("imports the buses into a file that has no tone import", () => {
    const out = withBusGains(none, { voice: -1.5 })
    expect(out).toContain(`import { Music } from "raea/music";\nimport { buses } from "raea/tone";\nbuses.voice.volume.value = -1.5;\n`)
    expect(busGains(out)).toEqual({ voice: -1.5 })
  })
})

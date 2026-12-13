import { describe, expect, it } from "vitest"
import { withClips } from "./clips"

// a made-up piece at 30 fps: a knock sao() made, alone in its Sequence; a file played under the music with a volume;
// and a whoosh among other things in a Sequence
const src = `import { Audio, Composition, Sequence, sao } from "raea";
import { Sequence as Steps } from "raea/music";

function Piece() {
  return (
    <>
      <Sequence from={60} durationInFrames={45} layout="none">
        <Audio src={sao("a soft knock", { seconds: 1.5 })} bus="sfx" gainDb={-4} />
      </Sequence>
      <Audio src="assets/room-tone.wav" volume={0.5} />
      <Sequence from={90}>
        <p>hi</p>
        <Audio src="assets/whoosh.wav" />
      </Sequence>
    </>
  );
}
registerRoot(() => <Composition id="p" component={Piece} width={1280} height={720} fps={30} durationInFrames={240} />);
`
const s = (start: number, end: number, gainDb = 0, offset = 0) => ({ start, end, gainDb, offset })

describe("clips edited on the tracks", () => {
  it("moves a clip by its own Sequence's from, and re-gains it", () => {
    const out = withClips(src, [{ src: "/x/assets/97a.wav", prompt: "a soft knock", from: s(2, 3.5, -4), to: s(2.5, 4, -10) }])
    expect(out).toContain(`<Sequence from={75} durationInFrames={45} layout="none">`)
    expect(out).toContain(`bus="sfx" gainDb={-10} />`)
  })

  it("trims a clip's start into its source and shortens its Sequence", () => {
    const out = withClips(src, [{ src: "/x/97a.wav", prompt: "a soft knock", from: s(2, 3.5), to: s(2.5, 3.5, 0, 0.5) }])
    expect(out).toContain(`<Sequence from={75} durationInFrames={30} layout="none">`)
    expect(out).toContain(`startFrom={15}`)
  })

  it("puts a clip in a Sequence of its own to move it later, its volume carried into a gainDb", () => {
    const out = withClips(src, [{ src: "/abs/assets/room-tone.wav", from: s(0, 8, -6), to: s(1, 9, -3) }])
    expect(out).toContain(`<Sequence from={30} layout="none"><Audio src="assets/room-tone.wav" gainDb={-3} /></Sequence>`)
  })

  it("moves a clip among others in a Sequence relative to it, and refuses moving it before it", () => {
    expect(withClips(src, [{ src: "whoosh.wav", from: s(3, 4), to: s(3.5, 4.5) }])).toContain(`<Sequence from={15} layout="none"><Audio src="assets/whoosh.wav" /></Sequence>`)
    expect(() => withClips(src, [{ src: "whoosh.wav", from: s(3, 4), to: s(2.5, 3.5) }])).toThrow(/isn't in a Sequence of its own/)
  })

  it("re-prompts a sao() sound, and refuses a file a prompt", () => {
    const out = withClips(src, [{ src: "/x/97a.wav", prompt: "a soft knock", prompt2: "two hard knocks on a door", from: s(2, 3.5), to: s(2, 3.5) }])
    expect(out).toContain(`sao("two hard knocks on a door", { seconds: 1.5 })`)
    expect(() => withClips(src, [{ src: "whoosh.wav", prompt2: "a whoosh", from: s(3, 4), to: s(3, 4) }])).toThrow(/isn't a sao\(\) sound/)
  })

  it("refuses a clip it can't find", () => {
    expect(() => withClips(src, [{ src: "x.wav", prompt: "a bell", from: s(0, 1), to: s(0, 1, -3) }])).toThrow(/no <Audio> plays sao\("a bell"\)/)
  })
})

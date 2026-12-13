import { describe, expect, it } from "vitest"
import { withLines } from "./lines"

const src = `import { Speech } from "raea/speech";
const intro = { text: "Ah. You fell.", voice: "watts" };
const title = "raea makes the sound too.";
function Piece() {
  return (
    <>
      <Speech text="raea makes the sound too." voice="alba" />
      <Speech {...intro} />
      <h1>{title}</h1>
    </>
  );
}
`

describe("lines reworded on the tracks", () => {
  it("rewrites a <Speech>'s text and a line object's, not a string that only matches them", () => {
    const out = withLines(src, [
      { from: "raea makes the sound too.", to: "raea makes the music too." },
      { from: "Ah. You fell.", to: "Ah. You fell again." },
    ])
    expect(out).toContain(`<Speech text="raea makes the music too." voice="alba" />`)
    expect(out).toContain(`{ text: "Ah. You fell again.", voice: "watts" }`)
    expect(out).toContain(`const title = "raea makes the sound too.";`)
  })

  it("refuses a line it can't find, and an empty one", () => {
    expect(() => withLines(src, [{ from: "Hello.", to: "Hi." }])).toThrow(/isn't written out/)
    expect(() => withLines(src, [{ from: "Ah. You fell.", to: " " }])).toThrow(/to nothing/)
  })
})

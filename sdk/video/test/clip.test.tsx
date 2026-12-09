// <Clip>: a take() clip playing where its Sequence puts it, and its words given to the <Captions> inside it, so captions
// need nothing passed and follow the clip's edges. A <Captions> with no words anywhere is a mistake, said at once (12-09,
// round 112: a caption track with no words drew nothing, and four cuts shipped uncaptioned).
import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { Clock } from "@raea/app/clock"
import fx from "./fixtures/take-interview.json"
import { Captions } from "../src/captions"
import { Sequence } from "../src/timeline"
import { Clip, takes } from "../src/take"

const take = takes({ I: { src: "footage/I.mp4", words: fx.words } }, { I: fx.points })
const c = take("I", "we're asking", "each question")

const at = (frame: number, inside = true) =>
  renderToStaticMarkup(
    <Clock frame={frame} fps={30} width={1080} height={1920} durationInFrames={400}>
      <Sequence from={40} durationInFrames={c.frames}>
        {inside ? (
          <Clip of={c}>
            <Captions>{(ws, saying) => <b data-saying={saying}>{ws.map((w) => w.text).join(" ")}</b>}</Captions>
          </Clip>
        ) : (
          <Captions />
        )}
      </Sequence>
    </Clock>,
  )

test("a Clip plays its take from the edges take() set", () => {
  const html = at(40)
  expect(html).toContain(`data-start-from="${c.startFrom}"`)
  expect(html).toContain(`data-end-at="${c.endAt}"`)
})

test("Captions inside a Clip show the take's words as the clip plays them, with nothing passed", () => {
  // "asking" is said 6.00-6.22 s in the take: the clip starts at 5.8 s and plays from frame 40
  const f = 40 + Math.round((6.1 - c.startFrom / 30) * 30)
  const html = at(f)
  expect(html).toMatch(/<b data-saying="\d+">We&#x27;re asking how<\/b>|<b data-saying="\d+">[^<]*asking[^<]*<\/b>/)
})

test("Captions with no words anywhere are refused, saying where to put them", () => {
  expect(() => at(41, false)).toThrow(/Captions has no words: place it inside a <Clip>/)
})

// <Clip>: a take() clip playing where its Sequence puts it, and its words given to the <Captions> inside it, so captions
// need nothing passed and follow the clip's edges. A <Captions> with no words anywhere is a mistake, said at once (12-09,
// round 112: a caption track with no words drew nothing, and four cuts shipped uncaptioned).
import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { Clock } from "@raea/app/clock"
import fx from "./fixtures/take-interview.json"
import { Captions } from "../src/captions"
import { Sequence, Series } from "../src/timeline"
import { Clip, takes } from "../src/take"

const take = takes({ I: { src: "footage/I.mp4", words: fx.words } }, { I: fx.points })
const c = take("I", "we're asking", "each question", { lines: false })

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

test("a tight Clip plays each part in turn, joined with a short fade and the part after a jump punched in", () => {
  const t = take("I", 3.5, 8.0, { lines: false })
  expect(t.parts.length).toBe(2)
  const draw = (frame: number) =>
    renderToStaticMarkup(
      <Clock frame={frame} fps={30} width={1080} height={1920} durationInFrames={400}>
        <Sequence from={0} durationInFrames={t.frames}>
          <Clip of={t} />
        </Sequence>
      </Clock>,
    )
  const first = draw(2)
  expect(first).toContain(`data-start-from="${t.parts[0].startFrom}"`)
  expect(first).not.toContain("scale(")
  const second = draw(t.parts[1].at + 2)
  expect(second).toContain(`data-start-from="${t.parts[1].startFrom}"`)
  expect(second).toContain("scale(1.08)")
  expect(second).toMatch(/data-fade-in="0.012"/)
})

test("changing the opening moves the following clip, caption and local reaction cue together", () => {
  const draw = (first: number, frame: number) => renderToStaticMarkup(
    <Clock frame={frame} fps={30} width={1080} height={1920} durationInFrames={first+c.frames}>
      <Series>
        <Series.Sequence durationInFrames={first}><b>Opening</b></Series.Sequence>
        <Series.Sequence durationInFrames={c.frames}>
          <Clip of={c}>
            <Captions>{(ws, saying) => <b data-caption={saying}>{ws.map(w=>w.text).join(" ")}</b>}</Captions>
            <Sequence from={c.words[0].from} durationInFrames={3}><b>Reaction cue</b></Sequence>
          </Clip>
        </Series.Sequence>
      </Series>
    </Clock>
  )
  for (const first of [12,43,127]) {
    expect(draw(first, first-1)).not.toContain("Reaction cue")
    const html = draw(first, first+c.words[0].from+1)
    expect(html).toContain("Reaction cue")
    expect(html).toContain('data-caption="0"')
    expect(html).toContain('data-start-from="'+c.parts[0].startFrom+'"')
    expect(draw(first, first+c.words[0].from+4)).not.toContain("Reaction cue")
  }
})

test("a caption settles from its phrase onset and follows a moved clip",()=>{
  const show=(start:number,frame:number,motion?:boolean,height=1920)=>renderToStaticMarkup(
    <Clock frame={frame} fps={30} width={1080} height={height} durationInFrames={400}>
      <Sequence from={start} durationInFrames={c.frames}>
        <Clip of={c}><Captions motion={motion}>{ws=><b>{ws[0].text}</b>}</Captions></Clip>
      </Sequence>
    </Clock>
  )
  const scale=(html:string)=>html.match(/data-raea-role="caption"[^>]*?scale\(([\d.]+)\)/)?.[1]
  const first=c.words[0].from
  const a=scale(show(40,40+first))
  expect(Number(a)).toBeGreaterThan(.9)
  expect(Number(a)).toBeLessThan(1)
  expect(scale(show(80,80+first))).toBe(a)
  expect(Number(scale(show(80,81+first)))).toBeGreaterThan(Number(a))
  expect(scale(show(80,85+first))).toBeUndefined()
  expect(scale(show(40,40+first,false))).toBeUndefined()
  expect(scale(show(40,40+first,undefined,720))).toBeUndefined()
})

test("portrait captions keep contrast at the letters and allow a deliberate backing",()=>{
  const draw=(style?:React.CSSProperties)=>renderToStaticMarkup(
    <Clock frame={10} fps={30} width={1080} height={1920} durationInFrames={400}>
      <Clip of={c}><Captions style={style}/></Clip>
    </Clock>)
  const html=draw()
  expect(html).toContain('data-raea-role="caption"')
  expect(html).toContain('text-shadow:')
  expect(html).not.toContain('border-radius:')
  expect(html).not.toContain('rgba(0,0,0,0.6)')
  expect(html).not.toContain('#ffd400')
  expect(draw({background:"#123456"})).toContain('background:#123456')
})

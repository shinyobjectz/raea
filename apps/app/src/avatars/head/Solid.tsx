// A "head" avatar, solid and flat in its tone, its eyes the face (Shane 11-14: "how do we get our avatars looking a
// little more like grokbot's, with eyes"). One shape, ears, head and a dog's flaps in one fill, so it reads as one
// animal; on it, two big eyes that read at a glance at 16 px and carry what it's doing: they look toward the pointer,
// blink, look up to think, narrow to work, droop a little while it waits, go wide when it needs you and close into
// arcs when it's done. Little else competes with them: what's drawn besides grows with the size (detailOf).
import { useId, useMemo } from "react"
import { Beside, FaceSvg, Shadow, useRig, type Rig } from "../rig"
import type { FaceProps } from "../sdk"
import { paints, TONES, type Tone } from "../tones"
import type { Shape } from "./shape"

/** How much a solid face draws besides its eyes: 0, an icon (24 px and under: the silhouette and its eyes, nothing a
 *  pixel can't hold); 1, a badge (to 47 px: the insides of its ears, its muzzle and nose, a pupil and a glint); 2, a
 *  portrait (48 px and up: a soft top light and a shade under the chin, its mouth, whiskers and blush). */
export const detailOf = (size: number) => (size <= 24 ? 0 : size < 48 ? 1 : 2)

/** The eyes as the face wears them: the drawing's, about half as big again, a little closer and higher. Each is an
 *  oval W x H about its centre; a frog's sit in their bulbs (sclera, the white), which grow with them. */
export function heroEyes(shape: Shape) {
  const { at, w, h, sclera } = shape.eyes
  const k = sclera ? 1.3 : 1.5
  return {
    at: at.map(([x, y]) => [50 + (x - 50) * 0.92, y - 1.5] as [number, number]),
    W: w * k,
    H: h * k,
    sclera: sclera ? sclera * 1.2 : undefined,
  }
}

/** Which eyes a face wears, for contrast with its tone: from 25 px, white ovals with a dark pupil on a tone darker
 *  than Butter, and dark ovals with a glint on Snow and Butter, where white would vanish; at 24 px and under, dark ovals
 *  (the most contrast two pixels have) unless the tone is dark itself. A frog's are always whites: its bulbs. */
export function eyeStyle(tone: Tone, shape: Shape, size: number): "whites" | "dark" {
  if (shape.eyes.sclera) return size > 24 ? "whites" : "dark"
  if (size <= 24) return tone.l < 0.5 ? "whites" : "dark"
  return tone.l < 0.85 ? "whites" : "dark"
}

/** An eye's oval at an icon's size, on the screen's half-pixel grid (a 2x display's own pixels), so it's sharp, not a
 *  smudge across two: at least 2 x 2.5 px. Larger faces keep the drawing's. */
export function eyeBox(x: number, y: number, w: number, h: number, size: number) {
  if (detailOf(size) > 0) return { x: x - w / 2, y: y - h / 2, w, h }
  const px = size / 100
  const q = (v: number) => Math.round(v * 2) / 2
  const W = Math.max(2, q(w * px))
  const H = Math.max(2.5, q(h * px))
  return { x: q(x * px - W / 2) / px, y: q(y * px - H / 2) / px, w: W / px, h: H / px }
}

/** How far each eye leans, outer top out, in degrees: a touch of attitude, none at an icon's size (a leaning oval of
 *  two pixels is a smudge). */
const TILT = 5

export function HeadSolid(p: FaceProps<Shape>) {
  const shape = p.def
  const tone = p.tone ?? TONES[0]
  const c = paints(tone)
  const id = `s${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const detail = detailOf(p.size)
  const eyes = useMemo(() => heroEyes(shape), [shape])
  const style = eyeStyle(tone, shape, p.size)
  const whites = style === "whites"
  // lids narrow the eyes for the states from 25 px; smaller, the rig squashes them instead
  const lids = detail > 0
  const rig = useMemo<Rig>(
    () => ({
      ears: shape.ears,
      flaps: shape.flaps,
      eyes: { at: eyes.at, ...(whites && detail > 0 ? { look: [eyes.W * 0.17, eyes.H * 0.15] as [number, number] } : {}) },
      lids: lids ? (whites && eyes.sclera ? eyes.sclera * 2 : eyes.H) : undefined,
      gaze: whites && detail > 0 ? 0.45 : 0.75,
    }),
    [shape, eyes, whites, detail, lids],
  )
  const at = useRig(rig, p)
  const { W, H } = eyes
  // a happy eye's arc: a stroke a pixel and a quarter at least, so it reads at 16 px
  const arc = Math.max((1.25 * 100) / p.size, W * 0.26)
  const [sx, sy] = shape.spec
  return (
    <FaceSvg size={p.size} state={p.state}>
      <defs>
        <clipPath id={`${id}c`}>
          <path d={shape.head} />
        </clipPath>
        {lids &&
          eyes.at.map(([x, y], i) =>
            whites && eyes.sclera ? (
              <clipPath key={i} id={`${id}e${i}`}>
                <circle cx={x} cy={y} r={eyes.sclera} />
              </clipPath>
            ) : (
              <clipPath key={i} id={`${id}e${i}`}>
                <ellipse cx={x} cy={y} rx={W / 2} ry={H / 2} />
              </clipPath>
            ),
          )}
        {detail === 2 && (
          <>
            <radialGradient id={`${id}l`} gradientUnits="userSpaceOnUse" cx={sx + 2} cy={sy - 2} r={38}>
              <stop offset="0" stopColor={c.light} stopOpacity="0.85" />
              <stop offset="1" stopColor={c.light} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${id}d`} gradientUnits="userSpaceOnUse" x1="0" y1="62" x2="0" y2="92">
              <stop offset="0" stopColor={c.shade} stopOpacity="0" />
              <stop offset="1" stopColor={c.shade} stopOpacity="0.4" />
            </linearGradient>
          </>
        )}
      </defs>
      {detail > 0 && <Shadow part={at} id={id} size={p.size} />}
      <g ref={at("body")}>
        <g ref={at("back")}>
          {shape.ears?.map((ear, i) => (
            <g key={i} ref={at(`ear${i}`)}>
              <path d={ear.d} fill={c.base} />
              {detail > 0 && ear.inner && <path d={ear.inner} fill={shape.pinkEars ? c.pink : c.belly} opacity={0.85} />}
              {detail > 0 && ear.tip && <path d={ear.tip} fill={c.deep} />}
            </g>
          ))}
        </g>
        <g ref={at("head")}>
          <path d={shape.head} fill={c.base} />
          {detail > 0 && (
            <g clipPath={`url(#${id}c)`}>
              {detail === 2 && (
                <g ref={at("spec")}>
                  <rect x={0} y={0} width={100} height={100} fill={`url(#${id}l)`} />
                </g>
              )}
              <g ref={at("face")}>
                {shape.patch && <path d={shape.patch} fill={c.belly} />}
                {detail === 2 && (
                  <g ref={at("blush")} opacity={0}>
                    {shape.cheeks.map(([x, y], i) => (
                      <ellipse key={i} cx={x} cy={y} rx={6} ry={3.4} fill="oklch(0.72 0.15 15)" />
                    ))}
                  </g>
                )}
              </g>
              {detail === 2 && <rect x={0} y={56} width={100} height={44} fill={`url(#${id}d)`} />}
            </g>
          )}
          {shape.flaps?.map((f, i) => (
            <g key={i} ref={at(`flap${i}`)}>
              <path d={f.d} fill={c.flap} />
            </g>
          ))}
          {detail > 0 && (
            <g ref={at("nose")}>
              {detail === 2 && shape.whiskers && <path d={shape.whiskers} fill="none" stroke={c.shade} strokeWidth={1.1} strokeLinecap="round" opacity={0.6} />}
              {detail === 2 && shape.tongue && (
                <g ref={at("tongue")} display="none">
                  <path d={shape.tongue} fill="oklch(0.68 0.16 15)" />
                </g>
              )}
              {detail === 2 && shape.mouth && <path d={shape.mouth} fill="none" stroke={c.deep} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />}
              {shape.nose && <path d={shape.nose.d} fill={shape.nose.fill === "pink" ? c.pink : shape.nose.fill === "beak" ? "oklch(0.78 0.14 70)" : c.deep} />}
            </g>
          )}
          <g ref={at("eyes")}>
            <g ref={at("open")}>
              {eyes.at.map(([x, y], i) => (
                <g key={i} ref={at(`eye${i}`)}>
                  <g transform={detail > 0 && !eyes.sclera ? `rotate(${(x < 50 ? -1 : 1) * TILT} ${x} ${y})` : undefined}>
                    <Eye x={x} y={y} W={W} H={H} sclera={eyes.sclera} style={style} detail={detail} size={p.size} ink={c.eye} part={at(`pupil${i}`)} clip={`url(#${id}e${i})`} />
                    {lids && (
                      <g clipPath={`url(#${id}e${i})`}>
                        <rect ref={at(`lid${i}`)} x={x - 2 * W} y={y - (whites && eyes.sclera ? eyes.sclera : H / 2) - 2 * H} width={W * 4} height={H * 2} fill={c.base} />
                      </g>
                    )}
                  </g>
                </g>
              ))}
            </g>
            <g ref={at("happy")} display="none">
              {eyes.at.map(([x, y], i) => (
                <path key={i} d={`M${x - W / 2} ${y + H * 0.12} Q${x} ${y - H * 0.5} ${x + W / 2} ${y + H * 0.12}`} fill="none" stroke={c.eye} strokeWidth={arc} strokeLinecap="round" />
              ))}
            </g>
          </g>
        </g>
        <Beside part={at} size={p.size} dots={c.light} />
      </g>
    </FaceSvg>
  )
}

/** One eye. Whites: a white oval (a frog's bulb) with a dark pupil that looks about inside it and a glint on it.
 *  Dark: a dark oval with a glint, from 25 px; at an icon's size, a dark oval on the pixel grid and nothing more. */
function Eye({ x, y, W, H, sclera, style, detail, size, ink, part, clip }: { x: number; y: number; W: number; H: number; sclera?: number; style: "whites" | "dark"; detail: number; size: number; ink: string; part: (e: Element | null) => void; clip: string }) {
  if (detail === 0) {
    const e = eyeBox(x, y, W, H, size)
    return <rect x={e.x} y={e.y} width={e.w} height={e.h} rx={Math.min(e.w, e.h) / 2} fill={style === "whites" ? "#fff" : ink} />
  }
  if (style === "dark")
    return (
      <>
        <ellipse cx={x} cy={y} rx={W / 2} ry={H / 2} fill={ink} />
        <circle cx={x - W * 0.17} cy={y - H * 0.2} r={W * 0.17} fill="#fff" opacity={0.95} />
        {detail === 2 && <circle cx={x + W * 0.16} cy={y + H * 0.2} r={W * 0.07} fill="#fff" opacity={0.55} />}
      </>
    )
  // the pupil fills most of the white, as a cartoon's does: dark enough to read, white enough round it to look about
  const pw = sclera ? W * 0.95 : W * 0.6
  const ph = sclera ? H * 0.95 : H * 0.62
  return (
    <>
      {sclera ? <circle cx={x} cy={y} r={sclera} fill="#fff" /> : <ellipse cx={x} cy={y} rx={W / 2} ry={H / 2} fill="#fff" />}
      {/* the pupil stays inside the white however far it looks */}
      <g clipPath={clip}>
        <g ref={part}>
          <ellipse cx={x} cy={y + H * 0.04} rx={pw / 2} ry={ph / 2} fill={ink} />
          <circle cx={x - pw * 0.18} cy={y - ph * 0.18} r={pw * 0.2} fill="#fff" opacity={0.95} />
        </g>
      </g>
    </>
  )
}

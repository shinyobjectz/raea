// An "object" avatar drawn (docs/avatars.md): raea's rendered object in its material (render/objects.tsx, a strip of
// pictures of the studio's light going round it), with two eyes drawn over it, crisp, so they blink, look toward the
// pointer and say what its agent is doing: up while it thinks, half shut while it works, heavy while it waits, wide
// when it needs you, closed into arcs when it's done. The light says it too: its glint shifts while it thinks, it goes
// round while it works, the object dims while it waits, a rim light pulses when it needs you and a glint flashes when
// it's done. No mouth, no ears: the shape and its material are the character, the eyes its life. At 24 px and under
// it's the shape flat in its material's colour with its two eyes on the screen's half-pixel grid. Each eye is one solid
// pill (Shane 11-14: "can avatar eyes be solid pills, no whites of the eyes"), near-black on every material but obsidian's
// soft grey (table.ts eyes; "white eyes look weird"), and the whole pill looks toward the pointer.
import { useId, useMemo } from "react"
import { Beside, FaceSvg, useRig, type Rig } from "../rig"
import { eyeBox } from "../head/Solid"
import type { FaceProps } from "../sdk"
import type { Tone } from "../tones"
import { stripOf } from "./sprites"
import { flat, ICON_LIGHT, isMaterial, MATERIAL_INFO, SHAPE_INFO, TURN, type MaterialInfo, type ObjectShape } from "./table"

export interface ObjectDef {
  shape: ObjectShape
}

/** The material a tone names; a tone that isn't one (a collection of objects in colours of its own) is drawn as
 *  chrome's picture with its own flat colour, its eyes light on a dark colour and dark on a light one. */
export function materialOf(t: Tone | null): MaterialInfo {
  if (t && isMaterial(t.id)) return MATERIAL_INFO[t.id]
  return t ? { ...MATERIAL_INFO.chrome, ...t, id: "chrome", eyes: t.l < ICON_LIGHT ? "light" : "dark" } : MATERIAL_INFO.chrome
}

const INK = "oklch(0.2 0.02 260)"
/** obsidian's eyes: a soft grey, not white (Shane 11-14: "white eyes look weird") */
const LIGHT = "oklch(0.82 0.01 260)"
const RIM = "oklch(0.8 0.15 75)"
/** how far each eye leans, outer top out, in degrees (none at an icon's size) */
const TILT = 4

export function ObjectFace(p: FaceProps<ObjectDef>) {
  const info = SHAPE_INFO[p.def.shape] ?? SHAPE_INFO.orb
  const mat = materialOf(p.tone)
  const id = `o${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const icon = p.size <= 24
  const url = icon ? undefined : stripOf(info.id, mat.id, p.size)
  // the pills' colour: the material's from 25 px; on an icon's flat colour, whichever reads on it
  const eye = (icon ? mat.l < ICON_LIGHT : mat.eyes === "light") ? LIGHT : INK
  const { at: eyes, w: W, h: H } = info.eyes
  const rig = useMemo<Rig>(
    () => ({
      eyes: { at: eyes },
      lids: icon ? undefined : H,
      gaze: icon ? 0.6 : 0.55,
      sprite: url ? { frames: TURN } : undefined,
      glint: info.glint,
    }),
    [eyes, H, icon, url, info.glint],
  )
  const at = useRig(rig, p)
  // a happy eye's arc: a stroke a pixel and a quarter at least, so it reads at 16 px
  const arc = Math.max((1.25 * 100) / p.size, W * 0.26)
  const strip = url && { position: "absolute" as const, inset: 0, display: "block", backgroundImage: `url(${url})`, backgroundSize: `${TURN * p.size}px ${p.size}px`, backgroundRepeat: "no-repeat", backgroundPosition: "0px 0px" }
  const [gx, gy, grx] = info.ground
  return (
    <span style={{ position: "relative", display: "block", width: p.size, height: p.size }}>
      {!icon && (
        <svg viewBox="0 0 100 100" width={p.size} height={p.size} overflow="visible" style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-hidden>
          <defs>
            <radialGradient id={`${id}g`}>
              <stop offset="0" stopColor="#000" stopOpacity="0.5" />
              <stop offset="1" stopColor="#000" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g ref={at("shadow")}>
            <ellipse cx={gx} cy={gy} rx={grx} ry={3.6} fill={`url(#${id}g)`} />
          </g>
        </svg>
      )}
      {strip && (
        <span ref={at("sprite")} style={{ position: "absolute", inset: 0, display: "block", transformOrigin: "50% 88%" }} data-strip={url}>
          <span ref={at("frameA")} style={strip} />
          <span ref={at("frameB")} style={{ ...strip, opacity: 0 }} />
        </span>
      )}
      <span style={{ position: "absolute", left: 0, top: 0, display: "block" }}>
        <FaceSvg size={p.size} state={p.state}>
          <defs>
            {!icon &&
              eyes.map(([x, y], i) => (
                <clipPath key={i} id={`${id}l${i}`}>
                  {/* the eye's open part: comes down from its top as the lid does */}
                  <rect ref={at(`lid${i}`)} x={x - W} y={y - H / 2 - 0.6} width={W * 2} height={H * 2} />
                </clipPath>
              ))}
          </defs>
          <g ref={at("body")}>
            {icon && <path d={info.outline} fill={flat(mat)} fillRule="evenodd" stroke={flat(mat, -0.22)} strokeWidth={50 / p.size} strokeOpacity={0.7} />}
            {!icon && (
              <g ref={at("rim")} opacity={0}>
                <path d={info.outline} fill="none" fillRule="evenodd" stroke={RIM} strokeWidth={5} strokeOpacity={0.22} />
                <path d={info.outline} fill="none" fillRule="evenodd" stroke={RIM} strokeWidth={1.5} />
              </g>
            )}
            {!icon && (
              <g ref={at("glint")} opacity={0}>
                <path d={`M${info.glint[0]} ${info.glint[1] - 9} Q${info.glint[0] + 1.2} ${info.glint[1] - 1.2} ${info.glint[0] + 9} ${info.glint[1]} Q${info.glint[0] + 1.2} ${info.glint[1] + 1.2} ${info.glint[0]} ${info.glint[1] + 9} Q${info.glint[0] - 1.2} ${info.glint[1] + 1.2} ${info.glint[0] - 9} ${info.glint[1]} Q${info.glint[0] - 1.2} ${info.glint[1] - 1.2} ${info.glint[0]} ${info.glint[1] - 9} Z`} fill="#fff" />
              </g>
            )}
            <g ref={at("eyes")}>
              <g ref={at("open")}>
                {eyes.map(([x, y], i) => (
                  <g key={i} ref={at(`eye${i}`)}>
                    {icon ? (
                      <IconEye x={x} y={y} W={W} H={H} size={p.size} fill={eye} />
                    ) : (
                      <g transform={`rotate(${(x < 50 ? -1 : 1) * TILT} ${x} ${y})`}>
                        <g clipPath={`url(#${id}l${i})`}>
                          <rect x={x - W / 2} y={y - H / 2} width={W} height={H} rx={W / 2} fill={eye} />
                        </g>
                      </g>
                    )}
                  </g>
                ))}
              </g>
              <g ref={at("happy")} display="none">
                {eyes.map(([x, y], i) => (
                  <path key={i} d={`M${x - W / 2} ${y + H * 0.12} Q${x} ${y - H * 0.5} ${x + W / 2} ${y + H * 0.12}`} fill="none" stroke={eye} strokeWidth={arc} strokeLinecap="round" />
                ))}
              </g>
            </g>
            <Beside part={at} size={p.size} dots={flat(mat, 0.08)} />
          </g>
        </FaceSvg>
      </span>
    </span>
  )
}

/** An eye at an icon's size: its pill on the half-pixel grid, nothing more. */
function IconEye({ x, y, W, H, size, fill }: { x: number; y: number; W: number; H: number; size: number; fill: string }) {
  const e = eyeBox(x, y, W, H, size)
  return <rect x={e.x} y={e.y} width={e.w} height={e.h} rx={Math.min(e.w, e.h) / 2} fill={fill} />
}

/** A material as the picker shows it: the orb in it, as rendered. */
export function MaterialSwatch({ tone, size }: { tone: Tone; size: number }) {
  const mat = materialOf(tone)
  const url = stripOf("orb", mat.id, size)
  if (!url) return <span style={{ display: "block", width: size, height: size, borderRadius: size, background: flat(mat) }} />
  return <span style={{ display: "block", width: size, height: size, backgroundImage: `url(${url})`, backgroundSize: `${TURN * size}px ${size}px`, backgroundRepeat: "no-repeat", backgroundPosition: "0px 0px" }} />
}

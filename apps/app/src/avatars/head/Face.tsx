// A "head" avatar drawn (docs/avatars.md): its path data in layers, ears behind, the head with its fur, eyes and nose
// in front. Solid by default (Solid.tsx: one flat shape in its tone, its eyes the face). The lit head (HeadLit, shaded
// as if lit from the top left) is still drawn for a place that asks (icon={false}). The rig's turn moves the layers by
// depth either way.
import { useId } from "react"
import { Beside, FaceSvg, Shadow, useRig } from "../rig"
import type { FaceProps } from "../sdk"
import { paints, TONES } from "../tones"
import type { Shape } from "./shape"
import { HeadSolid } from "./Solid"

export { detailOf } from "./Solid"

export function HeadFace(p: FaceProps<Shape>) {
  return p.icon ? <HeadSolid {...p} /> : <HeadLit {...p} />
}

function HeadLit(p: FaceProps<Shape>) {
  const shape = p.def
  const c = paints(p.tone ?? TONES[0])
  const id = `h${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const at = useRig(shape, p)
  const { w, h } = shape.eyes
  const url = (k: string) => `url(#${id}${k})`
  return (
    <FaceSvg size={p.size} state={p.state}>
      <defs>
        <radialGradient id={`${id}h`} gradientUnits="userSpaceOnUse" cx="40" cy="40" r="58" fx="33" fy="32">
          <stop offset="0" stopColor={c.light} />
          <stop offset="0.5" stopColor={c.base} />
          <stop offset="1" stopColor={c.shade} />
        </radialGradient>
        <radialGradient id={`${id}b`} gradientUnits="userSpaceOnUse" cx="40" cy="45" r="60">
          <stop offset="0.3" stopColor={c.belly} />
          <stop offset="1" stopColor={c.bellyShade} />
        </radialGradient>
        <linearGradient id={`${id}e`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.ear} />
          <stop offset="1" stopColor={c.earDark} />
        </linearGradient>
        <radialGradient id={`${id}s`}>
          <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${id}c`}>
          <path d={shape.head} />
        </clipPath>
      </defs>
      <Shadow part={at} id={id} size={p.size} />
      <g ref={at("body")}>
        <g ref={at("back")}>
          {shape.ears?.map((ear, i) => (
            <g key={i} ref={at(`ear${i}`)}>
              <path d={ear.d} fill={url("e")} />
              {ear.inner && <path d={ear.inner} fill={shape.pinkEars ? c.pink : c.belly} opacity={0.85} />}
              {ear.tip && <path d={ear.tip} fill={c.deep} />}
            </g>
          ))}
        </g>
        <g ref={at("head")}>
          <path d={shape.head} fill={url("h")} />
          <g clipPath={url("c")}>
            <g ref={at("face")}>
              {shape.patch && <path d={shape.patch} fill={url("b")} />}
              <g ref={at("blush")} opacity={0}>
                {shape.cheeks.map(([x, y], i) => (
                  <ellipse key={i} cx={x} cy={y} rx={6.5} ry={3.6} fill="oklch(0.7 0.16 15)" />
                ))}
              </g>
            </g>
            <g ref={at("spec")}>
              <ellipse cx={shape.spec[0]} cy={shape.spec[1]} rx={shape.spec[2]} ry={shape.spec[3]} fill={url("s")} transform={`rotate(-28 ${shape.spec[0]} ${shape.spec[1]})`} />
            </g>
          </g>
          {shape.flaps?.map((f, i) => (
            <g key={i} ref={at(`flap${i}`)}>
              <path d={f.d} fill={url("e")} />
            </g>
          ))}
          <g ref={at("eyes")}>
            <g ref={at("open")}>
              {shape.eyes.at.map(([x, y], i) => (
                <g key={i} ref={at(`eye${i}`)}>
                  {shape.eyes.sclera && <circle cx={x} cy={y} r={shape.eyes.sclera} fill={url("b")} />}
                  <g ref={at(`pupil${i}`)}>
                    <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={Math.min(w, h) / 2} fill={c.eye} />
                    <circle cx={x - w * 0.17} cy={y - h * 0.2} r={Math.max(w, h) * 0.15} fill="#fff" opacity={0.95} />
                    <circle cx={x + w * 0.18} cy={y + h * 0.2} r={Math.max(w, h) * 0.07} fill="#fff" opacity={0.55} />
                  </g>
                </g>
              ))}
            </g>
            <g ref={at("happy")} display="none">
              {shape.eyes.at.map(([x, y], i) => (
                <path key={i} d={`M${x - w / 2 - 1.5} ${y + 2} Q${x} ${y - h * 0.6} ${x + w / 2 + 1.5} ${y + 2}`} fill="none" stroke={c.eye} strokeWidth={Math.max(2.8, w * 0.38)} strokeLinecap="round" />
              ))}
            </g>
          </g>
          <g ref={at("nose")}>
            {shape.whiskers && <path d={shape.whiskers} fill="none" stroke={c.shade} strokeWidth={1.1} strokeLinecap="round" opacity={0.8} />}
            {shape.tongue && (
              <g ref={at("tongue")} display="none">
                <path d={shape.tongue} fill="oklch(0.68 0.16 15)" />
              </g>
            )}
            {shape.mouth && <path d={shape.mouth} fill="none" stroke={c.deep} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />}
            {shape.nose && <path d={shape.nose.d} fill={shape.nose.fill === "pink" ? c.pink : shape.nose.fill === "beak" ? "oklch(0.78 0.14 70)" : c.deep} />}
          </g>
        </g>
        <Beside part={at} size={p.size} dots={c.light} />
      </g>
    </FaceSvg>
  )
}

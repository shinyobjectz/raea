// How much the picture moves through the piece, read from the filmstrip the host already made: each frame of the sheet
// against the one before it, the mean change per pixel, scaled so the busiest moment is 1. Nothing else is fetched
// and nothing is rendered twice; a sheet of sixty 128 px frames reads in a few milliseconds.
import { useEffect, useState } from "react"
import { hostSrc } from "@/host"
import type { Thumbs } from "../timeline/Strip"
import { tilesAcross } from "./geometry"

/** sample size per frame: enough to see a cut or a pan, small enough to read every frame at once */
const W = 32
const H = 18

/** Motion between each frame and the last, 0..1, one value per frame of the sheet (the first is 0). */
export function motionOf(frames: Uint8ClampedArray[]): number[] {
  const out = [0]
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]
    const b = frames[i]
    let sum = 0
    for (let p = 0; p < a.length; p += 4) sum += Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2])
    out.push(sum / (a.length / 4) / (3 * 255))
  }
  const top = Math.max(...out)
  return top > 0 ? out.map((v) => Math.round((v / top) * 100) / 100) : out
}

/** The sheet's frames read into small pixel buffers, in order. Undefined when the image can't be read here. */
async function readSheet(t: Thumbs): Promise<Uint8ClampedArray[] | undefined> {
  const img = new Image()
  img.decoding = "async"
  img.src = hostSrc(t.url)
  try {
    await img.decode()
  } catch {
    return undefined
  }
  const cols = Math.max(1, t.cols ?? t.count)
  const rows = Math.max(1, Math.ceil(t.count / cols))
  const tw = img.naturalWidth / cols
  const th = img.naturalHeight / rows
  if (!tw || !th) return undefined
  const c = document.createElement("canvas")
  c.width = W
  c.height = H
  const g = c.getContext("2d", { willReadFrequently: true })
  if (!g) return undefined
  const out: Uint8ClampedArray[] = []
  try {
    for (const n of tilesAcross(t.count, t.count)) {
      g.drawImage(img, (n % cols) * tw, Math.floor(n / cols) * th, tw, th, 0, 0, W, H)
      out.push(g.getImageData(0, 0, W, H).data)
    }
  } catch {
    return undefined
  }
  return out
}

/** The motion curve of a render, once its filmstrip is known; an empty list until it's read, undefined when it can't be. */
export function useMotion(t: Thumbs | undefined): number[] | undefined {
  const [motion, setMotion] = useState<number[]>()
  useEffect(() => {
    setMotion(undefined)
    if (!t || t.count < 3) return
    let live = true
    void readSheet(t).then((frames) => live && setMotion(frames ? motionOf(frames) : undefined))
    return () => {
      live = false
    }
  }, [t])
  return motion
}

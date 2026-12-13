// A picture's own shape, so nothing it shows is cut off (Shane 11-10: "across react flow components and feed components
// and things they are not maintaining the aspect ratio of the image or video or object its ends up being cropped
// out"). Media is framed at its own width over height: recorded on the item when the host knows it (Media.aspect),
// else read from the file once it loads, and drawn with object-contain until then, so a frame that hasn't learnt the
// shape yet shows the whole picture with bars rather than a crop.
import { useCallback, useState, type SyntheticEvent } from "react"

export const WIDE = 16 / 9

/** An <img>'s or a <video>'s own width over height, once it has loaded; undefined before (or in a window that doesn't
 *  say). */
export function aspectOf(el: HTMLImageElement | HTMLVideoElement): number | undefined {
  const [w, h] = el instanceof HTMLVideoElement ? [el.videoWidth, el.videoHeight] : [el.naturalWidth, el.naturalHeight]
  return w > 0 && h > 0 ? w / h : undefined
}

/** The shape to frame a picture at: the one recorded for it, else the one read from its file, else 16:9. `onLoad`
 *  goes on an <img> (onLoad) or a <video> (onLoadedMetadata). */
export function useAspect(recorded?: number): { aspect: number; known: boolean; onLoad: (e: SyntheticEvent<HTMLImageElement | HTMLVideoElement>) => void } {
  const [read, setRead] = useState<number>()
  const onLoad = useCallback((e: SyntheticEvent<HTMLImageElement | HTMLVideoElement>) => {
    const a = aspectOf(e.currentTarget)
    if (a && Math.abs(a - (read ?? 0)) > 0.001) setRead(a)
  }, [read])
  const aspect = recorded || read
  return { aspect: aspect ?? WIDE, known: !!aspect, onLoad }
}

/** The largest box of shape `aspect` inside `maxW` x `maxH`. */
export function fit(aspect: number, maxW: number, maxH: number): { w: number; h: number } {
  const a = aspect > 0 ? aspect : WIDE
  let w = maxW
  let h = w / a
  if (h > maxH) {
    h = maxH
    w = h * a
  }
  return { w, h }
}

/** Taller than wide (a 9:16 reel, a 4:5 post): framed by its height, not the column's width. */
export const isTall = (aspect: number) => aspect < 1

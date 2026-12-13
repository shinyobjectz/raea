import { useEffect, useState } from "react"

const cache = new Map<string, Promise<number[]>>()

/** Peak amplitude per library, decoded once per file with Web Audio and cached. */
function decode(url: string, libraries: number): Promise<number[]> {
  const key = `${url}#${libraries}`
  let p = cache.get(key)
  if (!p) {
    p = fetch(url)
      .then((r) => r.arrayBuffer())
      .then((buf) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(buf))
      .then((audio) => {
        const data = audio.getChannelData(0)
        const step = Math.floor(data.length / libraries)
        const peaks: number[] = []
        for (let b = 0; b < libraries; b++) {
          let max = 0
          for (let i = b * step; i < (b + 1) * step; i += 16) max = Math.max(max, Math.abs(data[i]))
          peaks.push(max)
        }
        const top = Math.max(...peaks, 0.001)
        return peaks.map((v) => v / top)
      })
    cache.set(key, p)
  }
  return p
}

export function usePeaks(url: string | undefined, libraries: number): number[] | null {
  const [peaks, setPeaks] = useState<number[] | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    decode(url, libraries).then((p) => live && setPeaks(p), () => live && setPeaks([]))
    return () => {
      live = false
    }
  }, [url, libraries])
  return peaks
}

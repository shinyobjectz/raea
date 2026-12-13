// A picture the host serves (a proxy's still), as an <img>. In the raea app the page is files, not a site: an <img>
// can't load a /host/ URL there (its src is read as a file), though fetch reaches the host, so the picture is fetched
// and given to the <img> as a data URL. In a browser the URL is the src as it is.
import { type ImgHTMLAttributes, useEffect, useState } from "react"
import { engine } from "@/compositions/live"

// old: the host had none of it as it is now, and sent a still of how it was (x-raea-stale)
const got = new Map<string, Promise<{ url: string; old: boolean }>>()

function dataUrl(url: string): Promise<{ url: string; old: boolean }> {
  let p = got.get(url)
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`${r.status}`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      let text = ""
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return { url: `data:${r.headers.get("content-type") ?? "image/jpeg"};base64,${btoa(text)}`, old: r.headers.get("x-raea-stale") === "1" }
    })
    got.set(url, p)
    // a failure isn't kept: the copy may be made by the next ask; nor is a picture kept for long (its source may
    // change), and a poster (stale=1) not at all once it has come: whether it is of the file as it is now is what it
    // tells, and an edit a moment ago changes that
    const keep = url.includes("stale=1") ? 0 : 30_000
    p.then(() => (keep ? setTimeout(() => got.delete(url), keep) : got.delete(url)), () => got.delete(url))
  }
  return p
}

/** Settles once `src` can be drawn at once: in the raea app its data URL is fetched (and kept, so the HostImg that
 *  shows it next uses it), in a browser the picture is decoded. Never fails. */
export function preload(src: string): Promise<unknown> {
  if (engine()) return dataUrl(src).catch(() => undefined)
  try {
    const img = new Image()
    img.src = src
    return typeof img.decode === "function" ? img.decode().catch(() => undefined) : Promise.resolve()
  } catch {
    return Promise.resolve()
  }
}

/** `src`: a path on the host from the root (/host/proxy/…). `onState` says when it has loaded or can't be had; `onOld`,
 *  that what loaded is a still of an earlier state of its file (in the raea app, where the page reads the answer). */
export function HostImg({ src, onState, onOld, onLoad, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError"> & { src: string; onState?: (s: "ok" | "none") => void; onOld?: () => void }) {
  const viaFetch = !!engine()
  const [data, setData] = useState<string | null>(null)
  useEffect(() => {
    if (!viaFetch) return
    let up = true
    setData(null)
    dataUrl(src).then(
      (d) => up && (setData(d.url), d.old && onOld?.(), onState?.("ok")),
      () => up && onState?.("none"),
    )
    return () => void (up = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, viaFetch])
  if (viaFetch) return data ? <img {...rest} src={data} onLoad={onLoad} /> : null
  return <img {...rest} src={src} onLoad={(e) => (onState?.("ok"), onLoad?.(e))} onError={() => onState?.("none")} />
}

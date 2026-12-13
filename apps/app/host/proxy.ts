// Level of detail for playback (docs/editing.feature, E4): a render's light copy, 540 lines tall, so the editor plays
// at once while the full render loads behind it. It lives in the one proxy store (host/preview/proxies.ts, raea
// docs/preview.feature PV3: media/proxies/light/, made once per render by `raea media proxy`, again when the render
// changes, listed and cleared in Settings with every other light copy). A render already small (540 lines or fewer,
// or under 4 MB) is its own proxy.
import { existsSync, statSync } from "node:fs"
import path from "node:path"
import { probe } from "./media.ts"
import { MEDIA } from "./paths.ts"
import { LIGHT_LINES, SMALL_VIDEO } from "./preview/describe.ts"
import { ensure, type Makers, STORE } from "./preview/proxies.ts"

/** The light copy of a render under /media, made if the store hasn't it: its path under /media. */
export async function proxy(media: string, makers?: Makers): Promise<{ media: string; proxy: boolean }> {
  const src = path.join(MEDIA, media)
  if (!media.startsWith("renders/") || media.includes("..") || !existsSync(src)) throw new Error(`no render at ${media}`)
  if (statSync(src).size < SMALL_VIDEO) return { media, proxy: false }
  const height = (await probe(src)).video?.height ?? 0
  if (!(height > LIGHT_LINES)) return { media, proxy: false }
  const e = await ensure(src, "light", { makers })
  // the store is under /media unless it was put elsewhere (RAEA_PROXY_STORE): then the render plays as it is
  const rel = path.relative(MEDIA, path.join(STORE(), e.file))
  return rel.startsWith("..") ? { media, proxy: false } : { media: rel.split(path.sep).join("/"), proxy: true }
}

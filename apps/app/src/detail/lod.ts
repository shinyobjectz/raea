// What a render plays from: always the full render (12-05, Shane: "restrict proxies from showing in anything"). It used to
// start on a 540-line light copy (host/proxy.ts) while the full render loaded over a link to a node (docs/editing.feature
// E4); a person now waits for the full render instead (the stage says "Buffering…"), and is never shown the light copy.
// The light copies themselves stay for what isn't shown: thumbnails and the Settings list of light copies.
import { mediaUrl } from "@/model/data"

export type Level = "full"

export function useLod(media: string | undefined): { src: string; level: Level } {
  return { src: media ? mediaUrl(media) : "", level: "full" }
}

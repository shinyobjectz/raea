// A draft handed to Publish from elsewhere (the Export window's Post to): taken once, by the next Publish that opens
// on an item. `networks`: whose accounts start picked; `file`: a copy of the film to post in its place (one exported
// again in the shape a network wants).
import type { Draft } from "./Compose"

let next: Draft | undefined
export const handDraft = (d: Draft) => void (next = d)
export function takeDraft(): Draft | undefined {
  const d = next
  next = undefined
  return d
}

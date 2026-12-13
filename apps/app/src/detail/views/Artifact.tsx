import Sent from "~icons/solar/plain-linear"
import { ArtifactFrame } from "@/artifacts/ArtifactFrame"
import type { ArtifactItem } from "@/model/types"
import { useStore } from "@/store"
import { PinLayer } from "../blocks/PinLayer"
import { Toolbar, useCommonTools } from "../blocks/Toolbar"

/** artifact: a React file the agent made, bundled by the host and run in a sandbox (scripts only, no same origin). It
 *  reaches the feed only through @raea/app (src/artifacts/bridge.ts): its item, its result for the agent, a comment.
 *  While it's open, an edit to its file shows here without reopening it. Full bleed (Shane 11-10: "all artifacts
 *  should just be full bleed"): the agent's page fills the item edge to edge, with no margin, frame or row under it;
 *  the toolbar floats over its bottom (its page leaves room to scroll clear of it: frame.ts), and once it has sent its
 *  result, the line over the bar says so. */
export function Artifact({ item }: { item: ArtifactItem }) {
  const { byId } = useStore()
  const common = useCommonTools({ pick: false })
  const live = byId.get(item.id) ?? item
  const answered = live.status === "done"

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 bg-ground">
        <PinLayer cover className="size-full">
          <ArtifactFrame item={item} className="block size-full border-0 bg-ground" />
        </PinLayer>
      </div>
      <Toolbar
        common={common}
        status={
          answered ? (
            <span className="flex items-center gap-1.5 text-ink-2" data-testid="result-sent">
              <Sent className="size-3.5 text-[var(--st-done)]" /> Result sent to the agent
            </span>
          ) : undefined
        }
      />
    </div>
  )
}

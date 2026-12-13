import { useEffect, useRef, useState } from "react"
import Restart from "~icons/solar/restart-linear"
import Turn from "~icons/solar/smartphone-rotate-orientation-linear"
import type { PlayItem } from "@/model/types"
import { IconButton } from "@/ui/primitives"
import { PinLayer } from "../blocks/PinLayer"
import { Toolbar, useCommonTools } from "../blocks/Toolbar"

/** What the page's preview build tells its parent (raea integrations/playable/sdk/src/host/main.tsx), in the words shown under it */
const SAID: Record<string, string> = { ready: "ready", viewable: "viewable", hidden: "hidden", touch: "first touch", end: "end card", install: "store opened" }

/** play, for a playable ad (`raea playable`'s page, raea integrations/playable/specs/playables.feature PA16): the exported page in a phone,
 *  either way up, run by the host under a policy of its own (host/playable.ts: scripts on, the network off, an opaque
 *  origin), restarted from here, and what it tells the feed (ready, first touch, end card, store opened) under it, so
 *  the person sees the store tap fire. Pins go on the phone as on a picture. */
export function Playable({ item, page }: { item: PlayItem; page: string }) {
  const common = useCommonTools({ pick: false })
  const frame = useRef<HTMLIFrameElement>(null)
  const [land, setLand] = useState(false)
  const [run, setRun] = useState(0)
  const [said, setSaid] = useState<string[]>([])
  useEffect(() => {
    const told = (e: MessageEvent<{ raeaPlayable?: unknown }>) => {
      if (!frame.current || e.source !== frame.current.contentWindow || typeof e.data?.raeaPlayable !== "string") return
      const k = e.data.raeaPlayable
      if (k in SAID) setSaid((s) => [...s, k].slice(-8))
    }
    window.addEventListener("message", told)
    return () => window.removeEventListener("message", told)
  }, [])
  const again = () => {
    setSaid([])
    setRun((n) => n + 1)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 place-items-center bg-stage p-6">
        <PinLayer cover className={land ? "aspect-[844/390] max-h-full w-full max-w-[900px]" : "aspect-[390/844] h-full max-w-full"}>
          <div className="size-full overflow-hidden rounded-[42px] border-[10px] border-black bg-black shadow-xl" data-testid="playable-phone" data-state={land ? "landscape" : "portrait"}>
            <iframe
              ref={frame}
              key={run}
              title={item.title}
              data-testid="playable"
              src={`/host/playable?media=${encodeURIComponent(page)}`}
              sandbox="allow-scripts"
              className="block size-full border-0 bg-black"
            />
          </div>
        </PinLayer>
      </div>
      <Toolbar
        keys={false}
        left={
          <>
            <IconButton label="Restart" kbd="R" data-testid="restart" onClick={again}>
              <Restart />
            </IconButton>
            <IconButton label={land ? "Portrait" : "Landscape"} data-testid="playable-turn" onClick={() => (setLand((l) => !l), again())}>
              <Turn />
            </IconButton>
            <span className="mx-2 h-4 w-px bg-line" />
            <span className="flex items-center gap-1.5 text-2xs" data-testid="playable-events" aria-live="polite">
              {said.length ? (
                said.map((k, i) => (
                  <span key={i} className={k === "install" ? "rounded-full bg-[var(--st-done)]/15 px-2 py-0.5 text-[var(--st-done)]" : "rounded-full bg-ink-4/15 px-2 py-0.5 text-ink-2"}>
                    {SAID[k]}
                  </span>
                ))
              ) : (
                <span className="text-ink-3">Nothing from the ad yet</span>
              )}
            </span>
          </>
        }
        common={common}
      />
    </div>
  )
}

import { useState } from "react"
import { parseBoard } from "@/brief/board"
import { useDirector } from "@/director/director"
import type { BoardItem } from "@/model/types"
import { useStore } from "@/store"
import { Button } from "@/ui/primitives"
import { PinLayer } from "../blocks/PinLayer"
import { Toolbar, useCommonTools } from "../blocks/Toolbar"

/** board: a deliverable's storyboard, read as the table it is. Approving it opens the stage's gate; a note asks the
 *  Director for the next version. */
export function Board({ item }: { item: BoardItem }) {
  const { byId } = useStore()
  const live = (byId.get(item.id) ?? item) as BoardItem
  const b = parseBoard(live.text)
  const { approve, revise } = useDirector(item.project)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const common = useCommonTools({ pick: false })
  const approved = live.status === "done"
  const replaced = [...byId.values()].some((i) => i.replaces === item.id)
  // a piece with no voice has no narration column
  const voiced = b.scenes.some((s) => s.narration && s.narration !== "—" && s.narration !== "-")

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-auto">
        <PinLayer className="mx-auto max-w-[1040px] px-6 pt-8 pb-20" testid="board">
          {/* its file in the title's tooltip, not a line of its own over it */}
          <h2 className="text-lg font-semibold tracking-tight" title={live.file}>{b.title}</h2>
          {b.logline && <p className="mt-1 max-w-[72ch] text-sm text-ink-3">{b.logline}</p>}
          <table className="mt-6 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-2xs font-normal text-ink-4">
                <th className="w-8 py-2 pr-3 font-normal">#</th>
                <th className="w-[16%] py-2 pr-4 font-normal">Scene</th>
                <th className={voiced ? "w-[30%] py-2 pr-4 font-normal" : "py-2 pr-4 font-normal"}>On screen</th>
                {voiced && <th className="py-2 pr-4 font-normal">Narration</th>}
                <th className="w-[20%] py-2 font-normal">Payoff</th>
              </tr>
            </thead>
            <tbody>
              {b.scenes.map((s, i) => (
                <tr key={i} className="border-b border-line align-top" data-testid={`scene-${i}`}>
                  <td className="tabular py-3 pr-3 font-mono text-xs text-ink-4">{i + 1}</td>
                  <td className="py-3 pr-4 font-medium text-ink">{s.scene}</td>
                  <td className="py-3 pr-4 text-ink-2">{s.screen}</td>
                  {voiced && <td className="py-3 pr-4 text-ink-2 italic">{s.narration}</td>}
                  <td className="py-3 text-ink-3">{s.payoff}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {error && <p className="mt-6 text-xs text-fail">raea couldn't answer: {error}</p>}
        </PinLayer>
      </div>
      <Toolbar
        common={common}
        right={
          // approved: nothing here, the header's green check says it (11-16: a bar held only the word)
          approved ? null : replaced ? (
            <span className="text-xs text-ink-3">A newer version replaces this one</span>
          ) : (
            <span className="flex items-center gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What should change?"
                data-testid="board-note"
                className="h-8 w-72 rounded-md border border-line bg-transparent px-3 text-sm text-ink placeholder:text-ink-4 focus:border-line-strong focus:outline-none"
              />
              <Button
                disabled={!note.trim() || busy}
                data-testid="revise-board"
                onClick={() => {
                  setBusy(true)
                  setError(undefined)
                  revise(live, note.trim()).then(
                    () => (setNote(""), setBusy(false)),
                    (e: Error) => (setError(e.message), setBusy(false)),
                  )
                }}
              >
                {busy ? "Revising…" : "Ask for changes"}
              </Button>
              <Button variant="primary" disabled={busy} data-testid="approve-board" onClick={() => approve(live).catch((e: Error) => setError(e.message || "the first version didn't render"))}>
                Approve
              </Button>
            </span>
          )
        }
      />
    </div>
  )
}

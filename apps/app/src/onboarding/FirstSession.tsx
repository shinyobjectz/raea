import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useSidebarSlot } from "@/shell/slot"
import { notify } from "@/lib/native"
import { onPlace } from "@/lib/place"
import { world } from "@/model/data"
import { useStore } from "@/store"
import { Button } from "@/ui/primitives"
import { COPY } from "./copy"
import { hint, loop, tasks, type Hint, type Seen } from "./first-session"
import { aiName } from "./generate"
import { event, type Answers } from "./state"

// The first session, over the app (raea docs/onboarding.feature OB7): the hint the loop has reached, one at a time,
// at the foot of the window, and Getting started at the sidebar's foot, ticking itself. What's been dismissed or
// opened is this viewer's own (browser storage); what's done is read from the world. Each loop step is one funnel
// event (OB-M): item_posted, item_opened, note_sent, version_2.

const c = COPY.first
const KEY = "raea-first-session"

function read(): Seen & { sent: string[]; closed: boolean } {
  try {
    return { dismissed: [], opened: false, sent: [], closed: false, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }
  } catch {
    return { dismissed: [], opened: false, sent: [], closed: false }
  }
}
function write(v: ReturnType<typeof read>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    // private window or blocked storage: the hints still work for this run
  }
}

/** the item open in the detail view: #/feed/<feed>/<item> */
const openItem = () => {
  const [, kind, , item] = location.hash.split("/")
  return kind === "feed" && item ? item : null
}

export function FirstSession({ answers, footage, posted }: { answers: Answers; footage: boolean; posted: boolean }) {
  const { items } = useStore()
  const open = useSyncExternalStore(onPlace, openItem)
  const [seen, setSeen] = useState(read)
  const slot = useSidebarSlot()
  const project = answers.channel
  const ai = aiName(answers.agent)
  const { first, noted, v2 } = loop(items, project)
  const save = (v: ReturnType<typeof read>) => (write(v), setSeen(v))

  // opened once is opened; and each loop step counted once
  useEffect(() => {
    const opened = seen.opened || (!!first && open === first.id)
    const steps: [string, boolean][] = [["item_posted", !!first], ["item_opened", opened], ["note_sent", noted], ["version_2", !!v2]]
    const fresh = steps.filter(([n, done]) => done && !seen.sent.includes(n)).map(([n]) => n)
    const ms = answers.made_at ? Date.now() - answers.made_at : undefined
    for (const n of fresh) event(n, "landed", { agent: answers.agent, starter: answers.starter, ms })
    // the item posted: a system notification, if the person allowed them (asked on Your project); macOS decides
    if (fresh.includes("item_posted") && first) void notify(c.posted(ai), first.title)
    if (fresh.length || opened !== seen.opened) save({ ...seen, opened, sent: [...seen.sent, ...fresh] })
  }, [first?.id, open, noted, v2?.id])

  const now = hint(items, project, open, seen)
  // a place to post ticks when Connect saw one connected (Onboarding passes it); unknown after a relaunch, so unticked
  const list = tasks(items, project, { agent: answers.agent, opened: seen.opened, posted, footage })
  const feed = world.feeds.find((f) => f.project === project)
  const dismiss = (h: Hint) => save({ ...seen, dismissed: [...seen.dismissed, h] })
  const text = now === "open" ? c.open(first?.title ?? "") : now === "note" ? c.note(ai) : now === "versions" ? c.versions(ai) : now === "find" ? c.find : ""

  return (
    <>
      {now && (
        <div role="status" data-testid={`onb-hint-${now}`} data-text={text} className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-md border border-line-strong bg-raised px-3.5 py-2.5 text-sm text-ink shadow-[var(--shadow-pop,0_10px_15px_-3px_rgb(0_0_0/0.1),0_4px_6px_-4px_rgb(0_0_0/0.1))]">
          <span>{text}</span>
          {now === "open" && first && feed && (
            <Button variant="primary" data-testid="onb-hint-open-it" onClick={() => (location.hash = `#/feed/${feed.id}/${first.id}`)}>{c.openIt}</Button>
          )}
          <Button data-testid="onb-hint-hide" onClick={() => dismiss(now)}>{c.hide}</Button>
        </div>
      )}
      {!list.finished && !seen.closed && (
        <Started slot={slot}>
          <header className="flex items-center justify-between">
            <span className="font-medium text-ink">{c.title}</span>
            <button type="button" className="text-ink-4 hover:text-ink" data-testid="onb-started-hide" onClick={() => save({ ...seen, closed: true })}>{c.hide}</button>
          </header>
          <ul className="flex flex-col gap-1">
            {list.list.map((t) => (
              <li key={t.task} data-testid={`onb-task-${t.task}`} data-text={`${c.tasks[t.task]}${t.done ? " done" : ""}`} className={t.done ? "text-ink-4 line-through" : "text-ink-2"}>
                {c.tasks[t.task]}
                {t.optional && !t.done && <span className="ml-1 text-ink-4">· {c.optional}</span>}
              </li>
            ))}
          </ul>
        </Started>
      )}
    </>
  )
}

// In the sidebar's own flow, above its foot (shell/slot.ts): laid over the sidebar it hid the projects in a short
// window. With no sidebar on screen it floats in the same corner instead.
function Started({ slot, children }: { slot: HTMLElement | null; children: ReactNode }) {
  if (slot) {
    return createPortal(
      <section data-testid="onb-started" className="mx-2 mb-2 flex flex-col gap-1.5 rounded-md border border-line bg-raised p-3 text-xs">{children}</section>,
      slot,
    )
  }
  return <section data-testid="onb-started" className="fixed bottom-14 left-3 z-30 flex w-56 flex-col gap-1.5 rounded-md border border-line bg-raised p-3 text-xs shadow-[var(--shadow-pop,0_4px_6px_-1px_rgb(0_0_0/0.1),0_2px_4px_-2px_rgb(0_0_0/0.1))]">{children}</section>
}

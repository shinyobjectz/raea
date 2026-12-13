import { useEffect, useRef, useState } from "react"
import { openLink } from "@/lib/native"
import { ask as library, type HostLibrary } from "@/library/client"
import { ask as publish, type Connection } from "@/publish/client"
import { useSettings } from "@/settings/store"
import { Button } from "@/ui/primitives"
import { COPY } from "../copy"
import { BIG, Frame } from "../Frame"
import { suggest, type LiveProvider } from "../offer"
import type { Answers } from "../state"

// Connect, while the first project renders (raea docs/onboarding.feature OB4): up to three places from the answers,
// each one click (the network's own sign-in in the browser, as Settings -> Connections does, and this page sees the
// account arrive), and a footage folder for everyone (a library on this computer, docs/libraries.feature). Only providers
// that work for anyone are suggested; with none, the footage folder is the whole step. Skipping is "Not now".
// A footage folder that reads in moments is read now; a bigger one is added and read once onboarding is done (the
// host's quick add, host/library/service.ts), so it never holds up the first project.

const c = COPY.connect
const WAIT_MS = 2000

export function Connect(props: { answers: Answers; next: (footage: boolean, later?: string) => void; back?: () => void; skip: () => void }) {
  const [offered, setOffered] = useState<LiveProvider[]>([])
  const [have, setHave] = useState<string[]>([])
  const [waiting, setWaiting] = useState<string>()
  const [folder, setFolder] = useState<{ name: string; files: number; more: boolean; later?: string }>()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string>()
  const live = useRef(true)
  const workspace = useSettings().settings.workspace

  const look = () =>
    publish<{ connections: Connection[]; providers: LiveProvider[] }>("connections").then(
      (r) => {
        if (!live.current) return
        setOffered(suggest(props.answers, r.providers))
        setHave(r.connections.filter((x) => !x.broken).map((x) => x.provider))
      },
      // signed out, or raea can't be reached: the footage folder still works
      () => undefined,
    )
  useEffect(() => {
    live.current = true
    void look()
    return () => void (live.current = false)
  }, [])
  // after Connect: look again until the account is here
  useEffect(() => {
    if (!waiting) return
    if (have.includes(waiting)) return setWaiting(undefined)
    const t = setTimeout(() => void look(), WAIT_MS)
    return () => clearTimeout(t)
  }, [waiting, have])

  const connect = async (p: LiveProvider) => {
    setError(undefined)
    try {
      const { url } = await publish<{ url: string }>("connect", { provider: p.id })
      setWaiting(p.id)
      await openLink(url)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const addFolder = async () => {
    setError(undefined)
    try {
      const { path } = await library<{ path: string | null }>("pick")
      if (!path) return
      setAdding(true)
      const { libraries } = await library<{ libraries: HostLibrary[] }>("list", { workspace: workspace })
      const lib = libraries.find((l) => l.where !== "cloud") ?? (await library<HostLibrary>("create", { workspace: workspace, name: "Footage", where: "local" }))
      const r = await library<{ id: string; files?: number; more?: boolean; later?: boolean }>("add", { library: lib.id, path, quick: true })
      setFolder({ name: path.split("/").filter(Boolean).pop() ?? path, files: r.files ?? 0, more: !!r.more, later: r.later ? r.id : undefined })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAdding(false)
    }
  }
  const said = folder ? (folder.later ? c.footageLater(folder.name, folder.files, folder.more) : c.footageAdded(folder.name)) : c.footageHint

  return (
    <Frame step="connect" title={c.title} body={c.body} back={props.back} skip={props.skip} action={{ label: c.toPlan, run: () => props.next(!!folder, folder?.later), testid: "onb-connect-next" }}>
      <div className="flex flex-col gap-2">
        {offered.map((p) => {
          const done = have.includes(p.id)
          return (
            <div key={p.id} className="flex items-center gap-4 rounded-xl border border-line bg-raised px-4 py-3.5" data-testid={`onb-connect-${p.id}`} data-text={done ? c.connected(p.title) : p.title}>
              <span className="flex-1 text-sm text-ink">{done ? c.connected(p.title) : p.title}</span>
              {!done && (
                <Button className={BIG} data-testid={`onb-connect-start-${p.id}`} disabled={waiting === p.id} onClick={() => void connect(p)}>
                  {c.connectTo(p.title)}
                </Button>
              )}
            </div>
          )
        })}
        {waiting && <p className="text-xs text-ink-3" data-testid="onb-connect-waiting">{c.waiting}</p>}
        <div className="flex items-center gap-4 rounded-xl border border-line bg-raised px-4 py-3.5" data-testid="onb-connect-footage" data-later={!!folder?.later} data-text={said}>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm text-ink">{c.footage}</span>
            <span className="text-xs text-ink-3">{said}</span>
          </div>
          {!folder && (
            <Button className={BIG} data-testid="onb-connect-folder" disabled={adding} onClick={() => void addFolder()}>
              {adding ? c.footageAdding : c.footage}
            </Button>
          )}
        </div>
        {error && <p className="text-sm text-fail" data-testid="onb-error" data-text={error}>{error}</p>}
      </div>
    </Frame>
  )
}

import { useEffect, useState } from "react"
import RefreshIcon from "~icons/solar/refresh-linear"
import { Button } from "@/ui/primitives"
import { host, Row, Status as Said } from "./ui"
import type { UpdateStatus } from "../../host/wire.ts"

// raea's version and its updates (docs/app.feature AP6; the host's host/update.ts): raea.app checks its release
// channel on its own, downloads a newer version and checks its signature; Restart to update swaps it in. The Windows
// and Linux apps find a newer build and offer it to download (it installs over this one). The same state shows as a
// prompt over the window (shell/UpdatePrompt.tsx). Outside the app (the dev server, the web app) the row says it's a
// development build, which updates with the repo.

type Status = UpdateStatus

const line = (s: Status) =>
  ({
    off: "Updates are off in this build",
    idle: "Not checked yet",
    checking: "Checking for an update…",
    current: "Up to date",
    downloading: `Downloading ${s.next}…`,
    ready: `Update ready: ${s.next}`,
    available: `${s.next} is out`,
    failed: "Couldn't update. Try again.",
  })[s.state]

/** Help's version row: which raea this is, and its updates, in a word with its dot. */
export function Update() {
  const [s, setS] = useState<Status | null>(null)
  const [error, setError] = useState<string>()
  const ask = (op: string) => host<Status>("/host/update", { op }).then((v) => (setS(v), setError(undefined)), (e: Error) => setError(e.message))
  useEffect(() => void ask("status"), [])
  // while a check or download runs, follow it
  useEffect(() => {
    if (s?.state !== "checking" && s?.state !== "downloading") return
    const t = setTimeout(() => void ask("status"), 1000)
    return () => clearTimeout(t)
  }, [s])
  if (s?.state === "failed" && s.error) console.error("raea: update:", s.error)
  if (!s) return <Row icon={<RefreshIcon />} label="raea" hint={error ? "Couldn't ask for updates" : "Reading…"} tone={error ? "fail" : undefined} testid="update-loading" />
  if (!s.app) return <Row icon={<RefreshIcon />} label="raea" hint="Development build" testid="update" text={`dev ${s.state} -`} q="version update" />
  const busy = s.state === "checking" || s.state === "downloading"
  const dot = s.state === "current" ? "on" : s.state === "ready" || s.state === "available" ? "new" : "off"
  return (
    <Row
      icon={<RefreshIcon />}
      label={
        <span data-testid="update-version" data-text={s.version}>
          raea {s.version}
        </span>
      }
      hint={
        <span data-testid="update-state" data-text={line(s)} className={s.state === "failed" || error ? "tone-fail" : undefined}>
          <Said dot={dot}>{error ? "Couldn't ask for updates" : line(s)}</Said>
        </span>
      }
      testid="update"
      text={`${s.version} ${s.state} ${s.checked ?? "-"}`}
      q="version update"
    >
      {s.state === "ready" || s.state === "available" || (s.state === "failed" && s.download) ? (
        <Button variant="primary" onClick={() => void host<Status>("/host/update", { op: s.state === "ready" ? "restart" : "download" }).then(setS, (e: Error) => setError(e.message))} data-testid="update-restart">
          {s.state === "ready" ? "Restart to update" : `Download ${s.next}`}
        </Button>
      ) : (
        s.state !== "off" && (
          <Button disabled={busy} onClick={() => void ask("check")} data-testid="update-check">
            {busy ? "Checking…" : "Check for updates"}
          </Button>
        )
      )}
    </Row>
  )
}

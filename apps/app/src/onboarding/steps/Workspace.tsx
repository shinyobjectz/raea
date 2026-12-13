// Name your studio, before Your project: the project needs a workspace to be in, and a shipped app has none until the
// person names one (Shane 11-14: "no default anything"; shell/SetUp.tsx). To the person it's their studio, a folder on
// this computer (Shane 11-14, on its first cut: "this also needs to be way friendlier"): the name typed on the folder it
// makes, started as theirs ("<login>'s studio") with ideas beside it, and where it goes said as Documents › raea, not a
// path. A Mac that has one already, made here or by an agent (`raea workspace init NAME`), goes straight on.
import { useEffect, useRef, useState } from "react"
import { slug } from "@/model/disk"
import { workspacesOf } from "@/model/workspace"
import { useSettings } from "@/settings/store"
import { useWorkspaceSetUp, WorkspaceName } from "@/shell/SetUp"
import { COPY } from "../copy"
import { Frame } from "../Frame"

const c = COPY.studio

export function Workspace(props: { next: () => void; back: () => void; skip: () => void; person?: string }) {
  const { settings } = useSettings()
  const has = workspacesOf(settings.workspaces).length > 0
  const { root, make } = useWorkspaceSetUp()
  const ideas = c.ideas(props.person)
  const [name, setName] = useState(ideas[0])
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const went = useRef(false)
  useEffect(() => {
    if (!has || went.current) return
    went.current = true
    props.next()
  }, [has])
  if (has) return null
  const go = () => {
    if (!slug(name) || busy) return
    setBusy(true)
    setError(undefined)
    make(name.trim()).catch((e: Error) => (setError(e.message), setBusy(false)))
  }
  return (
    <Frame
      step="workspace"
      title={c.title}
      body={c.body}
      back={props.back}
      skip={props.skip}
      action={{ label: busy ? c.making : c.make, run: go, disabled: !slug(name) || busy, testid: "onb-workspace-make" }}
    >
      <WorkspaceName name={name} onName={setName} root={root} error={error} label={c.label} placeholder={c.placeholder} where={c.where} ideas={ideas} agentHint={false} />
    </Frame>
  )
}

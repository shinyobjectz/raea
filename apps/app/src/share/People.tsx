import { useCallback, useEffect, useState } from "react"
import { cn } from "@/lib/cn"
import { workspaceNameOf } from "@/model/workspace"
import { Button } from "@/ui/primitives"
import { planRequired, share, whoIs, type Collaborator } from "./api"
import { Failed, field } from "./LinkPanel"
import { Upgrade } from "./Upgrade"

// A project's collaborators (docs/review.feature R5): on Team, the owner invites people by GitHub username or email;
// once they accept in their own raea they get the project's repo (its history, through GitHub) and its media (from
// the owner's raea storage), and they can lock files as the owner does. Removing someone takes their raea access away;
// GitHub access stays the owner's to take back on github.com, and the panel says so. The repo is the workspace's for a
// project stored in it, so an invite gives every project there: the panel lists them before anyone is invited (0.1.4
// review B8).

type Repo = { github: string; owner: string; name: string }
type Data = { collaborators: Collaborator[]; max: number; team: boolean; repo: Repo | null; projects?: { id: string; title: string }[] }
type View = { at: "loading" } | { at: "error"; message: string } | ({ at: "ready" } & Data)

const GITHUB_SAID: Record<string, (repo: string) => string> = {
  invited: (repo) => `GitHub sent them an invite to ${repo} too.`,
  already: (repo) => `They already have ${repo} on GitHub.`,
  skipped: (repo) => `Add them to ${repo} on GitHub as well, so they get its history: sign in with GitHub in Settings → Account, or invite them on github.com.`,
}

export function People({ project, testid = "people" }: { project: string; testid?: string }) {
  const [view, setView] = useState<View>({ at: "loading" })
  const [who, setWho] = useState("")
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ tone: "ok" | "fail"; text: string }>()
  const where = { project, workspace: workspaceNameOf(project) }
  const load = useCallback(() => {
    share<Data>("collaborators", { project, workspace: workspaceNameOf(project) }).then(
      (r) => setView(planRequired(r) ? { at: "ready", collaborators: [], max: 0, team: false, repo: null, projects: [] } : { at: "ready", ...r }),
      (e: Error) => setView({ at: "error", message: e.message }),
    )
  }, [project])
  useEffect(load, [load])

  if (view.at === "loading")
    return (
      <div className="space-y-2.5 py-1" aria-busy="true" aria-label="Loading" data-testid={`${testid}-loading`}>
        <div className="h-7 rounded-md bg-hover/60" />
        <div className="h-2 w-48 rounded-full bg-hover/60" />
      </div>
    )
  if (view.at === "error") return <Failed message={view.message} retry={load} />
  const repo = view.repo?.github || view.repo?.name || ""
  // what an invite gives: every project the repo holds (this one, at least)
  const carried = view.projects ?? []
  const many = carried.length > 1

  const invite = () => {
    const login = who.trim().replace(/^@/, "")
    if (!login) return
    setBusy(true)
    setSaid(undefined)
    share<{ invited: { login: string }; collaborators: Collaborator[]; github: string }>("invite", { ...where, login })
      .then((r) => {
        if (planRequired(r)) return setView({ ...view, team: false })
        setView({ ...view, collaborators: r.collaborators })
        setWho("")
        const gh = GITHUB_SAID[r.github]?.(repo) ?? `GitHub didn't add them (${r.github.replace(/^failed /, "")}): invite them to ${repo} on github.com.`
        setSaid({ tone: r.github.startsWith("failed") ? "fail" : "ok", text: `${login} is invited. They accept in their raea, under Library → Shared with you. ${gh}` })
      }, (e: Error) => setSaid({ tone: "fail", text: e.message }))
      .finally(() => setBusy(false))
  }
  const remove = (c: Collaborator) => {
    setBusy(true)
    setSaid(undefined)
    share<{ collaborators: Collaborator[] }>("uninvite", { ...where, user: c.user_id })
      .then((r) => {
        if (planRequired(r)) return
        setView({ ...view, collaborators: r.collaborators })
        setSaid({ tone: "ok", text: `${whoIs(c)} is off this project in raea.${view.repo?.github ? ` Take them off ${view.repo.github} on github.com too.` : ""}` })
      }, (e: Error) => setSaid({ tone: "fail", text: e.message }))
      .finally(() => setBusy(false))
  }

  if (!view.repo)
    return (
      <p className="text-2xs leading-4 text-ink-3" data-testid={`${testid}-no-repo`}>
        This project isn't on GitHub with raea's storage yet. It gets both when it's made while you're signed in to raea with GitHub; until then there's nothing to invite people into.
      </p>
    )

  return (
    <div className="flex flex-col gap-3" data-testid={testid}>
      {view.team ? (
        <>
          <div>
            <h3 className="text-xs font-medium text-ink" data-testid={`${testid}-heading`}>
              {many ? `Invite people to all ${carried.length} projects in ${where.workspace}` : "Invite people to this project"}
            </h3>
            <p className="mt-1 text-2xs leading-4 text-ink-3">
              {many ? (
                <>
                  This project is kept in <span className="font-mono text-ink-2">{repo}</span> with the rest of its workspace, so an invite gives them every project in it, and any added there later: their history through GitHub and their media from your raea storage. They need a raea account; Free is fine.
                </>
              ) : (
                <>
                  They get <span className="font-mono text-ink-2">{repo}</span>: its history through GitHub and its media from your raea storage. They need a raea account; Free is fine.
                </>
              )}
            </p>
            {many && (
              <ul className="mt-2 flex flex-wrap gap-1" aria-label="What an invite gives" data-testid={`${testid}-carries`}>
                {carried.map((p) => (
                  <li key={p.id} className="rounded-md border border-line bg-raised px-1.5 py-0.5 text-2xs text-ink-2" data-testid={`${testid}-carries-${p.id}`}>
                    {p.title}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              invite()
            }}
          >
            <input
              value={who}
              onChange={(e) => setWho(e.target.value)}
              placeholder="GitHub username or email"
              aria-label="GitHub username or email"
              autoComplete="off"
              spellCheck={false}
              className={cn(field, "flex-1")}
              data-testid={`${testid}-who`}
            />
            <Button type="submit" variant="primary" disabled={busy || !who.trim() || view.collaborators.length >= view.max} data-testid={`${testid}-invite`}>
              Invite
            </Button>
          </form>
        </>
      ) : (
        <Upgrade plan="team" feature="collaborators" title="Inviting people is part of Team" onUpgraded={load} testid={`${testid}-team`}>
          Team lets you invite people into this project. They work from their own raea: its history through GitHub, its media from your raea storage, the same feed, and file locks so two people never overwrite each other.
        </Upgrade>
      )}
      {said && (
        <p className={cn("text-2xs leading-4", said.tone === "fail" ? "text-fail" : "text-ink-3")} role={said.tone === "fail" ? "alert" : "status"} data-testid={`${testid}-said`}>
          {said.text}
        </p>
      )}
      {view.collaborators.length > 0 && (
        <ul className="flex flex-col" data-testid={`${testid}-list`}>
          {view.collaborators.map((c) => (
            <li key={c.user_id} className="flex items-center gap-2 border-t border-line py-2 first:border-t-0" data-testid={`${testid}-${c.user_id}`}>
              <span className="min-w-0 flex-1 truncate text-xs text-ink-2">{whoIs(c)}</span>
              <span className={cn("text-2xs", c.state === "joined" ? "text-ink-3" : "text-ink-4")}>{c.state === "joined" ? "Joined" : "Invited"}</span>
              <Button onClick={() => remove(c)} disabled={busy} className="h-6 px-2 text-2xs" data-testid={`${testid}-remove-${c.user_id}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {view.team && (
        <p className="text-2xs text-ink-4">
          {view.collaborators.length} of {view.max} people
        </p>
      )}
    </div>
  )
}

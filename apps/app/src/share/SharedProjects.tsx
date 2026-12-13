import { useCallback, useEffect, useState, type ReactNode } from "react"
import PeopleIcon from "~icons/solar/users-group-rounded-linear"
import { cn } from "@/lib/cn"
import { Empty, Group, Notice, NotOpened, Row, Skeleton, useOpenPage } from "@/settings/ui"
import { Button } from "@/ui/primitives"
import { planRequired, share, type Invite, type SharedProject } from "./api"

// The Library's Shared with you (docs/review.feature R5, R6): invites waiting on the person's answer, then the projects
// others brought them into, each opened in raea with one press (host/clone.ts) or left. Moved out of Settings with the
// review links: it's work, not a setting.

type Load<T> = { at: "loading" } | { at: "error"; message: string } | { at: "ready"; value: T }

/** `empty`: each list the answer should have, used where it hasn't one (an answer without `invites` took the Libraries'
 *  home and Storage down with it, 11-15) */
function useOp<T extends object>(op: string, empty: T): [Load<T>, () => void, (v: T) => void] {
  const [state, setState] = useState<Load<T>>({ at: "loading" })
  const load = useCallback(() => {
    share<T>(op).then(
      (r) => setState(planRequired(r) ? { at: "error", message: r.message } : { at: "ready", value: filled(r, empty) }),
      (e: Error) => setState({ at: "error", message: e.message }),
    )
    // (empty is a fresh literal each render: the op alone says when to ask again)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [op])
  useEffect(load, [load])
  return [state, load, (value: T) => setState({ at: "ready", value })]
}

/** the answer with each of `empty`'s keys it lacks (or has as null) taken from `empty` */
export function filled<T extends object>(answer: T | null | undefined, empty: T): T {
  const out = { ...empty, ...(answer ?? {}) } as Record<string, unknown>
  for (const [k, v] of Object.entries(empty)) out[k] ??= v
  return out as T
}

function Invites({ onJoined }: { onJoined: () => void }) {
  const [state, load, set] = useOp<{ invites: Invite[] }>("invites", { invites: [] })
  const [said, setSaid] = useState<{ tone: "ok" | "fail"; text: string }>()
  // signed out, there's nothing to show; Shared with you below says how to sign in
  if (state.at === "error")
    return /sign in/i.test(state.message) ? null : (
      <section className="mb-8">
        <Notice tone="fail" title="Couldn't check for invites" action={<Button onClick={load}>Try again</Button>}>
          {state.message}
        </Notice>
      </section>
    )
  if (state.at !== "ready" || state.value.invites.length === 0) return said ? <p className={cn("mb-6 px-1 text-2xs", said.tone === "fail" ? "text-fail" : "text-ink-3")}>{said.text}</p> : null
  const answer = (i: Invite, accept: boolean) =>
    void share<{ joined?: { github: string | null }; github?: string }>("answer", { owner: i.owner_id, repo: i.repo, accept }).then(
      (r) => {
        set({ invites: state.value.invites.filter((x) => !(x.owner_id === i.owner_id && x.repo === i.repo)) })
        if (planRequired(r)) return
        setSaid({ tone: "ok", text: accept ? `You're on ${i.owner}'s ${i.repo}.${r.github ? ` GitHub: ${r.github}.` : ""} Open it below.` : `Declined ${i.owner}'s ${i.repo}.` })
        if (accept) onJoined()
      },
      (e: Error) => setSaid({ tone: "fail", text: e.message }),
    )
  return (
    <Group label="Invites to you" testid="sharing-invites">
      {state.value.invites.map((i) => (
        <Row key={`${i.owner_id}/${i.repo}`} icon={<PeopleIcon />} label={`${i.owner} invited you to ${i.repo}`} hint={i.github ? `github.com/${i.github}` : undefined} testid={`sharing-invite-${i.repo}`}>
          <Button onClick={() => answer(i, false)}>Decline</Button>
          <Button variant="primary" onClick={() => answer(i, true)} data-testid={`sharing-accept-${i.repo}`}>
            Accept
          </Button>
        </Row>
      ))}
      {said && <div className={cn("px-4 py-2 text-2xs", said.tone === "fail" ? "text-fail" : "text-ink-3")}>{said.text}</div>}
    </Group>
  )
}

function Projects({ state, set, retry }: { state: Load<{ projects: SharedProject[] }>; set: (v: { projects: SharedProject[] }) => void; retry: () => void }) {
  const [error, setError] = useState<string>()
  // the one being cloned (owner/repo), so its button says so and the others wait
  const [opening, setOpening] = useState<string>()
  const github = useOpenPage()
  if (state.at === "loading") return <Skeleton rows={2} testid="sharing-shared-loading" />
  if (state.at === "error")
    return (
      <Notice tone="fail" title="Couldn't load the projects shared with you" action={<Button onClick={retry}>Try again</Button>} testid="sharing-shared-error">
        {state.message}
      </Notice>
    )
  if (state.value.projects.length === 0)
    return (
      <Empty icon={PeopleIcon} testid="sharing-shared-empty">
        Nothing shared with you yet. When someone on Team invites you into a project, accept it here and open it in raea: it comes into your sidebar and you work on it from your own raea.
      </Empty>
    )
  const key = (p: SharedProject) => `${p.owner_id}/${p.repo}`
  const patch = (p: SharedProject, v: Partial<SharedProject>) => set({ projects: state.value.projects.map((x) => (key(x) === key(p) ? { ...x, ...v } : x)) })
  const leave = (p: SharedProject) =>
    void share("leave", { owner: p.owner_id, repo: p.repo }).then(
      () => set({ projects: state.value.projects.filter((x) => key(x) !== key(p)) }),
      (e: Error) => setError(e.message),
    )
  // into the sidebar: a workspace of its own, or a project in Shared with you (host/clone.ts)
  const open = (p: SharedProject) => {
    setError(undefined)
    setOpening(key(p))
    void share<{ workspace: string }>("clone", { owner: p.owner, repo: p.repo, github: p.github })
      .then(
        (r) => (planRequired(r) ? setError(r.message) : patch(p, { here: r.workspace })),
        (e: Error) => setError(e.message),
      )
      .finally(() => setOpening(undefined))
  }
  return (
    <Group label="Projects" testid="sharing-shared">
      {state.value.projects.map((p) => (
        <Row
          key={key(p)}
          icon={<PeopleIcon />}
          label={`${p.owner}'s ${p.repo}`}
          hint={
            !p.live
              ? `${p.owner} isn't on Team any more, so its media is paused until they are.`
              : p.here
                ? `In your sidebar, under ${p.here}.`
                : opening === key(p)
                  ? "Cloning its history. Its media downloads after, from their raea storage."
                  : p.github
                    ? `github.com/${p.github}`
                    : `${p.owner} hasn't saved it to GitHub yet, so there's nothing to open.`
          }
          testid={`sharing-shared-${p.repo}`}
        >
          {!p.here && p.github && (
            <Button variant="primary" disabled={!!opening} onClick={() => open(p)} data-testid={`sharing-open-${p.repo}`}>
              {opening === key(p) ? "Opening…" : "Open in raea"}
            </Button>
          )}
          {p.github && <Button onClick={() => void github.open(`https://github.com/${p.github}`)}>GitHub</Button>}
          <Button onClick={() => leave(p)}>Leave</Button>
        </Row>
      ))}
      <NotOpened unopened={github.unopened} testid="sharing-unopened" className="px-4 py-2" />
      {error && (
        <div className="px-4 py-2 text-2xs text-fail" role="alert">
          {error}
        </div>
      )}
    </Group>
  )
}

/** `bare`: its invites and projects alone, as a part of a page (the Libraries' home, library/Home.tsx), under
 *  `title`; with nothing shared (or signed out, which Settings → Account answers) only the invites, if any */
export function SharedProjects({ bare, title }: { bare?: boolean; title?: ReactNode } = {}) {
  const [state, load, set] = useOp<{ projects: SharedProject[] }>("shared", { projects: [] })
  if (bare)
    return (
      <div data-testid="shared-projects">
        <Invites onJoined={load} />
        {state.at === "ready" && state.value.projects.length > 0 && (
          <>
            {title}
            <Projects state={state} set={set} retry={load} />
          </>
        )}
      </div>
    )
  return (
    <div className="flex h-full min-w-0 flex-col" data-testid="shared-projects">
      <header className="flex h-11 shrink-0 items-center border-b border-line px-4">
        <h1 className="text-sm font-medium text-ink">Shared with you</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[640px] px-5 py-8">
          <Invites onJoined={load} />
          <Projects state={state} set={set} retry={load} />
        </div>
      </div>
    </div>
  )
}

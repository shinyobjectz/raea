import { useState } from "react"
import { channelsIn } from "@/model/workspace"
import { People } from "@/share/People"
import { SharedProjects } from "@/share/SharedProjects"
import { useSettings } from "./store"

// Who's on each project (docs/review.feature R5, R6). Whether agents may share is Your AI's (YourAI.tsx); review links
// are work, not settings: they're with each project's deliveries and in Libraries.

/** Settings › People on projects (Enterprise's: collaborators are, plans.ts 11-20): projects others brought you into,
 *  and who is on each of yours. */
export function PeopleOnProjects() {
  return (
    <>
      {/* invites to projects, and the projects others brought you into (the Libraries' Shared with you until 11-15) */}
      <section className="set-group" data-testid="sharing-shared">
        <SharedProjects bare title={<div className="set-head">Shared with you</div>} />
      </section>
      <Collaborators />
    </>
  )
}
/** the v2 page's Sharing section */
export const Sharing = PeopleOnProjects

/** Who is on each of the workspace's projects, a project at a time (also the Library's People on projects). */
export function Collaborators() {
  const { settings } = useSettings()
  const projects = channelsIn(settings.workspace, settings.archived)
  const [project, setProject] = useState(projects[0]?.id ?? "")
  if (!projects.length) return null
  return (
    <section className="set-group" data-testid="sharing-collaborators">
      <div className="set-head flex items-center gap-2">
        <span>People on</span>
        <select
          value={project}
          onChange={(e) => setProject(e.target.value)}
          aria-label="Project"
          className="h-6 rounded-md border border-line-strong bg-raised px-1.5 text-2xs text-ink-2 outline-none focus:border-accent"
          data-testid="sharing-project"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="set p-4">
        <People key={project} project={project} testid="sharing-people" />
      </div>
    </section>
  )
}

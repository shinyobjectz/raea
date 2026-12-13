// A project's workspace is remembered after the page lets the project go (another workspace opened): an agent at
// work in it saves and plans there (11-16, Swamp Goose: its card was saved to the open workspace by mistake, and lost).
import { describe, expect, it } from "vitest"
import { world } from "./data"
import { knownProject, rememberProjects, rememberWorkspaces, workspaceNameOf } from "./workspace"

describe("a project the page has let go", () => {
  it("keeps its workspace: saves and plans go to its own folder, not the open workspace's", () => {
    rememberWorkspaces([{ id: "ws_goose", name: "Raea" }, { id: "ws_free", name: "Freelance" }] as never)
    const p = { id: "swamp-goose-test", name: "Swamp Goose", workspace: "ws_goose" }
    world.projects.push(p as never)
    try {
      rememberProjects(world.projects)
      expect(workspaceNameOf(p.id)).toBe("Raea")
      // the person opens Freelance: the page holds its projects only
      world.projects.splice(world.projects.indexOf(p as never), 1)
      expect(workspaceNameOf(p.id)).toBe("Raea")
      expect(knownProject(p.id)).toMatchObject({ id: p.id, workspace: "ws_goose" })
      // one never seen is still unknown
      expect(knownProject("never-seen")).toBeUndefined()
    } finally {
      const i = world.projects.indexOf(p as never)
      if (i >= 0) world.projects.splice(i, 1)
      rememberWorkspaces([])
    }
  })
})

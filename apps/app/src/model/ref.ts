// What a Copy reference names (host/ref.ts writes the line, menus/ObjectMenu.tsx copyRef asks for it): a thing in raea
// by kind, name and id, with the project and workspace it's in and where it lives on disk.
export interface RefAsk {
  /** what it is, in words: "workspace", "project", "feed item", "composition", "chat", "agent", "comment" */
  kind: string
  name?: string
  id?: string
  /** the workspace's name (its folder under raea.root is its slug) */
  workspace?: string
  /** the project's id, and its name as the sidebar shows it */
  project?: string
  projectName?: string
  /** the feed item whose file is where it lives (a feed item, a version, a comment on one) */
  item?: string
  /** a path in the project where it lives (a composition, a component, an asset) */
  file?: string
}

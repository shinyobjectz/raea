// What a pasted MCP server or skill source is called (an agent's launch.mcp and launch.skills): a GitHub path's last folder,
// a URL's host, a command's package. host/acp/members.ts makes them real for a session.

const isUrl = (s: string) => /^https?:\/\//i.test(s)
const isGitHub = (s: string) => /^https?:\/\/(?:www\.)?github\.com\//i.test(s)

/** A name for a link or command: a GitHub path's last folder, a URL's host, a command's package. */
export function nameOf(source: string): string {
  // a skill on this computer, by its folder (or its SKILL.md): the folder's name
  if (/^(?:\/|~\/)/.test(source)) {
    const parts = source.split("/").filter(Boolean).filter((p) => !/^SKILL\.md$/i.test(p))
    return (parts[parts.length - 1] ?? source).replace(/\.md$/i, "")
  }
  if (isUrl(source)) {
    const u = new URL(source)
    if (isGitHub(source)) {
      const parts = u.pathname.split("/").filter(Boolean).filter((p) => !/^SKILL\.md$/i.test(p))
      return (parts.length > 4 ? parts[parts.length - 1] : parts[1] ?? u.hostname).replace(/\.md$/i, "")
    }
    return u.hostname.replace(/^(?:www|mcp|api)\./, "").split(".")[0]
  }
  const words = source.split(/\s+/).filter((w) => !w.startsWith("-") && !/^(?:npx|uvx|bunx|pnpm|dlx|node|python3?|docker|run)$/.test(w))
  const pkg = (words[0] ?? "server").replace(/(.)@.*$/, "$1")
  const scoped = /^@([^/]+)\/(.+)$/.exec(pkg)
  // @playwright/mcp is "playwright": a scoped package's own name says less than its scope when it's only "mcp"
  return scoped ? (/^(?:mcp|server|mcp-server)$/.test(scoped[2]) ? scoped[1] : scoped[2]) : pkg.replace(/:.*$/, "")
}

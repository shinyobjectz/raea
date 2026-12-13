// The configuration's skills and MCP servers (src/config/types.ts servers and skills fields), made real for an agent's session:
// - an MCP server becomes an entry in session/new's mcpServers: a URL over HTTP when the agent speaks it (else through
//   `npx -y mcp-remote URL` over stdio), a command as written over stdio, a GitHub repo as its npm package (its
//   package.json's name) or, for a Python repo, `uvx --from git+URL NAME`;
// - a skill's SKILL.md is fetched from GitHub (a folder, a file or a repo's root) or any link to a .md, and read into
//   the agent's context by the page; raea's own skill (raea, or a link to it in one of raea's repositories) comes from
//   the raea on this machine, `raea skill NAME`, for its version, never a GitHub HEAD (raea docs/skills.feature SK6).
// What can't be made real fails with a sentence saying why, which the page shows.
import { execFile } from "node:child_process"
import type * as acp from "@agentclientprotocol/sdk"
import { launchFor } from "./command.ts"
import { localSkill } from "./localSkills.ts"

export interface McpMember {
  name: string
  source: string
}

const GH = /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/#?]+)(?:\/(tree|blob)\/([^/]+)(\/[^#?]*)?)?/i
const LIMIT = 96 * 1024

async function text(url: string): Promise<string | undefined> {
  const r = await fetch(url, { headers: { "user-agent": "raea-feed" }, signal: AbortSignal.timeout(10_000) }).catch(() => undefined)
  if (!r?.ok) return undefined
  const t = await r.text()
  return t.length > LIMIT ? `${t.slice(0, LIMIT)}\n\n[cut at ${LIMIT / 1024} KB]` : t
}

const raw = (owner: string, repo: string, ref: string, file: string) => `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${file.replace(/^\/+/, "")}`

/** raea's own skill a source names: `raea`, `raea:NAME`, or a link to skills/NAME in raea's repository (or in any
 *  repository of raea's that held the skills before: a link someone saved then still means this machine's skill).
 *  raea-bevy is the raea skill's 3D guide now (its 3d.md), so it names raea. */
export function raeaSkill(source: string): string | undefined {
  const s = source.trim()
  const named = /^raea(-bevy)?$/.test(s)
    ? s
    : (/^raea:([a-z0-9-]+)$/.exec(s)?.[1] ??
      /github\.com\/[^/]+\/raea(?:-[a-z]+)?\/(?:tree|blob)\/[^/]+\/(?:sdk\/)?skills\/([a-z0-9-]+)/i.exec(s)?.[1])
  const n = named?.toLowerCase()
  return n === "raea-bevy" ? "raea" : n
}

/** `raea skill NAME` from the raea on this machine: the skill as this version ships it. */
const installedSkill = (name: string): Promise<string> =>
  new Promise((ok, fail) =>
    execFile(process.env.RAEA_BIN ?? "raea", ["skill", name], { maxBuffer: 8 << 20 }, (e, out, err) => (e ? fail(new Error(`raea skill ${name}: ${(err || out || e.message).trim()}`)) : ok(out))),
  )

/** A skill's SKILL.md, from wherever its link points. */
export async function skillText(source: string): Promise<string> {
  const own = raeaSkill(source)
  if (own) return installedSkill(own)
  // a skill on this computer, by its folder (localSkills.ts)
  const here = localSkill(source)
  if (here !== undefined) return here
  const gh = GH.exec(source)
  const tries: string[] = []
  if (gh) {
    const [, owner, r, kind, ref = "HEAD", sub = ""] = gh
    const repo = r.replace(/\.git$/, "")
    if (kind === "blob") tries.push(raw(owner, repo, ref, sub))
    else tries.push(raw(owner, repo, ref, `${sub}/SKILL.md`), raw(owner, repo, ref, `${sub}/skill.md`))
  } else if (/^https?:\/\//i.test(source)) tries.push(source)
  for (const u of tries) {
    const t = await text(u)
    if (t !== undefined) return t
  }
  throw new Error(`no SKILL.md at ${source}`)
}

/** Splits a command as a shell would for plain words and quotes (no variables or pipes: those aren't run). */
export function words(cmd: string): string[] {
  return [...cmd.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3])
}

/** An MCP server the agent starts, found as Windows finds it (command.ts launchFor): a bare `npx` or `uvx` from the
 *  agent's own spawn was ENOENT on Windows, so a member that worked on a Mac never started on a PC. */
export const mcpCommand = (name: string, command: string, args: string[], o: Parameters<typeof launchFor>[2] = {}): acp.McpServer => ({ name, ...launchFor(command, args, o), env: [] })

/** The session/new entry for a configured MCP server. */
export async function mcpServer(m: McpMember, caps: acp.AgentCapabilities): Promise<acp.McpServer> {
  const gh = GH.exec(m.source)
  if (gh) {
    const [, owner, r, , ref = "HEAD"] = gh
    const repo = r.replace(/\.git$/, "")
    const pkg = await text(raw(owner, repo, ref, "package.json"))
    if (pkg) {
      const name = (JSON.parse(pkg) as { name?: string; private?: boolean }).name
      if (name) return mcpCommand(m.name, "npx", ["-y", name])
    }
    const py = await text(raw(owner, repo, ref, "pyproject.toml"))
    const script = py && /\[project\.scripts\]\s*\n\s*"?([\w.-]+)"?\s*=/.exec(py)?.[1]
    if (script) return mcpCommand(m.name, "uvx", ["--from", `git+https://github.com/${owner}/${repo}`, script])
    throw new Error(`${m.name}: can't tell how to run ${owner}/${repo} (no npm package or Python script in it); write its command instead`)
  }
  if (/^https?:\/\//i.test(m.source)) {
    if (caps.mcpCapabilities?.http) return { type: "http", name: m.name, url: m.source, headers: [] }
    return mcpCommand(m.name, "npx", ["-y", "mcp-remote", m.source])
  }
  const [command, ...args] = words(m.source)
  if (!command) throw new Error(`${m.name}: no command`)
  return mcpCommand(m.name, command, args)
}

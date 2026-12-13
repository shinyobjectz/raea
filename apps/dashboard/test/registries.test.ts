// The dashboard's AI kit can be published: nothing in the repository comes from a paid component registry, and none is
// set up to be installed from. A paid registry's terms forbid its code in a public repository; only what its vendor
// gives away (MIT) may stay, and that is listed by name here.
import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"

const root = new URL("../../../", import.meta.url).pathname
const git = (...args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", root, ...args])
  if (r.exitCode > 1) throw new Error(`git ${args[0]}: ${r.stderr.toString().slice(0, 200)}`)
  return r.stdout.toString().split("\n").filter(Boolean)
}
// what a paid registry leaves in a file that installs from it or was installed from it: its alias and its gated path
const MARKERS = ["@aisdkagents", "pro-registry"]
// this file names the markers, and nothing else may
const SELF = "apps/dashboard/test/registries.test.ts"

test("no tracked file carries a paid registry's marker", () => {
  const hits = git("grep", "-l", "-I", "-F", ...MARKERS.flatMap((m) => ["-e", m]), "--", ".").filter((f) => f !== SELF)
  expect(hits).toEqual([])
})

test("no components.json installs from a registry that takes a key", () => {
  const files = git("ls-files", "--", "components.json", "**/components.json")
  expect(files).toContain("apps/dashboard/ai/components.json")
  const gated: string[] = []
  for (const f of files) {
    const registries = (JSON.parse(readFileSync(root + f, "utf8")).registries ?? {}) as Record<string, unknown>
    for (const [name, entry] of Object.entries(registries)) {
      // a free registry is its address alone; one with headers or a key in its address is someone's paid account
      const text = JSON.stringify(entry)
      if (typeof entry !== "string" || /authorization|bearer|token|api[-_]?key|\$\{/i.test(text)) gated.push(`${f}: ${name}`)
    }
  }
  expect(gated).toEqual([])
})

test("what came from a vendor is only what the vendor gives away", () => {
  const dir = (d: string) => readdirSync(new URL(`../ai/src/components/${d}/`, import.meta.url)).filter((f) => /\.tsx?$/.test(f)).sort()
  // aisdkagents.com's Free components (MIT), as its free registry serves them without a key
  const free = ["chat-thread.tsx", "markdown.tsx", "starter-prompts-horizontal.tsx", "starter-prompts-vertical.tsx", "tool-call-card.tsx"]
  expect(dir("ai").filter((f) => !free.includes(f))).toEqual([])
  // ReUI's free components (MIT); its blocks and templates are paid and never come here
  const reui = ["badge.tsx", "frame.tsx", "kanban.tsx", "timeline.tsx"]
  expect(dir("reui").filter((f) => !reui.includes(f))).toEqual([])
  // and each folder says whose it is
  const notice = readFileSync(new URL("../ai/src/components/NOTICE.md", import.meta.url), "utf8")
  for (const owner of ["aisdkagents.com", "Keenthemes", "shadcn"]) expect(notice).toContain(owner)
})

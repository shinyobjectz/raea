// A storyboard is its own file, `name.board`, beside the brief: a title, a line on what it's for, and one table row a
// scene (docs/craft-system.md, E). It reads as Markdown anywhere, like the brief.
//
//   # Walkthrough storyboard
//   > One project through one loop, for filmmakers new to raea.
//
//   | Scene | On screen | Narration | Payoff |
//   |---|---|---|---|
//   | The brief | the brief page, a cursor typing one line | "It starts with one line." | a brief exists |

export interface Scene {
  scene: string
  screen: string
  narration: string
  payoff: string
}
export interface Board {
  title: string
  logline: string
  scenes: Scene[]
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim())

export function parseBoard(text: string): Board {
  const lines = text.split("\n")
  const title = lines.find((l) => l.startsWith("# "))?.slice(2).trim() ?? "Storyboard"
  const logline = lines.find((l) => l.startsWith("> "))?.slice(2).trim() ?? ""
  // the table's rows: every |-line but the header and its rule
  const rows = lines.filter((l) => l.trim().startsWith("|")).map(cells)
  const body = rows.filter((r, i) => i > 0 && !r.every((c) => /^:?-+:?$/.test(c)))
  const scenes = body.map(([scene = "", screen = "", narration = "", payoff = ""]) => ({ scene, screen, narration, payoff }))
  return { title, logline, scenes }
}

const esc = (s: string) => s.replace(/\|/g, "/").replace(/\n/g, " ").trim()

export function boardText(b: Board): string {
  return [
    `# ${b.title}`,
    ...(b.logline ? [`> ${b.logline}`] : []),
    "",
    "| Scene | On screen | Narration | Payoff |",
    "|---|---|---|---|",
    ...b.scenes.map((s) => `| ${esc(s.scene)} | ${esc(s.screen)} | ${esc(s.narration)} | ${esc(s.payoff)} |`),
    "",
  ].join("\n")
}

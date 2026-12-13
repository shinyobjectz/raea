// An agent's MCP servers or skills (the agent editor, AgentEditor.tsx): each source a row (its name, where it's from), a skill readable in place (its SKILL.md
// as the agents get it), and new ones picked or pasted. Skills are picked from those on this computer (raea's own and
// ~/.claude/skills, host acp/localSkills.ts), several at once, or pasted as a GitHub link; servers are pasted as a URL,
// a command or a repo, or picked from those the workspace's other agents already have.
import { useEffect, useState } from "react"
import Book from "~icons/solar/book-bookmark-linear"
import Eye from "~icons/solar/eye-linear"
import Plug from "~icons/solar/plug-circle-linear"
import Plus from "~icons/solar/add-circle-linear"
import { IconButton } from "@/ui/primitives"
import { nameOf } from "./names"
import { DocumentDialog } from "./Document"
import { Pop, quiet, Remove, SearchList } from "./parts"
import { osWords } from "@/lib/machine"

interface Here {
  source: string
  name: string
  description?: string
  from: string
}

let here: Promise<Here[]> | null = null
/** The skills on this computer, asked once a page load. */
const skillsHere = () =>
  (here ??= fetch("/host/skills", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
    .then((r) => (r.ok ? (r.json() as Promise<Here[]>) : []))
    .catch(() => []))

function useHere(on: boolean): Here[] {
  const [list, setList] = useState<Here[]>([])
  useEffect(() => {
    if (on) void skillsHere().then(setList)
  }, [on])
  return list
}

/** A skill's SKILL.md, read as the agent reads it. */
function Reader({ source, open, onOpenChange, testId }: { source: string; open: boolean; onOpenChange: (o: boolean) => void; testId: string }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setText(null)
    fetch("/host/skill", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source }) })
      .then(async (r) => setText(r.ok ? await r.text() : `This skill can't be read: ${await r.text()}`))
      .catch((e: Error) => setText(`This skill can't be read: ${e.message}`))
  }, [open, source])
  // its frontmatter (name, description) is the row's already; as Markdown it would read as a heading
  const body = (text ?? "").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
  return <DocumentDialog open={open} onOpenChange={onOpenChange} title={`${nameOf(source)}: SKILL.md`} text={body} loading={text === null} testId={testId} />
}

export function SourcesControl({ value, kind, others, onChange, testId }: { value: string[]; kind: "servers" | "skills"; others: string[]; onChange: (v: string[]) => void; testId: string }) {
  const Icon = kind === "servers" ? Plug : Book
  const [adding, setAdding] = useState("")
  const [open, setOpen] = useState(false)
  const [reading, setReading] = useState<string | null>(null)
  const local = useHere(kind === "skills")
  // what can be picked: this computer's skills, and what the workspace's other agents already have
  const known = [...(kind === "skills" ? local.map((s) => ({ id: s.source, label: s.name, hint: s.description ?? s.from })) : []), ...others.filter((o) => !local.some((s) => s.source === o)).map((o) => ({ id: o, label: nameOf(o), hint: o }))]
  const add = (v: string) => {
    const t = v.trim()
    if (t && !value.includes(t)) onChange([...value, t])
  }
  return (
    <div className="w-full space-y-1" data-testid={testId}>
      {value.map((src) => {
        const desc = local.find((s) => s.source === src)?.description
        return (
          <div key={src} className="group flex items-center gap-2 rounded-md border border-line bg-raised px-2 py-1.5" data-testid={`${testId}-row-${nameOf(src)}`}>
            <Icon className="size-3.5 shrink-0 text-ink-3" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-ink">{nameOf(src)}</span>
              <span className="block truncate text-2xs text-ink-4" title={src}>
                {desc ?? <span className="font-mono">{src}</span>}
              </span>
            </span>
            {kind === "skills" && (
              <IconButton label={`Read ${nameOf(src)}`} onClick={() => setReading(src)} data-testid={`${testId}-read-${nameOf(src)}`}>
                <Eye />
              </IconButton>
            )}
            <Remove label={nameOf(src)} onClick={() => onChange(value.filter((x) => x !== src))} />
          </div>
        )
      })}
      <div className="flex items-center gap-1.5">
        <input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            // Enter adds what's pasted; it never submits the form around it (the agent editor's, which saves and closes)
            e.preventDefault()
            if (!adding.trim()) return
            add(adding)
            setAdding("")
          }}
          placeholder={kind === "servers" ? "Paste a server URL, a command, or a GitHub repo" : osWords("Paste a GitHub link to a skill, or a folder on this Mac")}
          aria-label={kind === "servers" ? "Add a server" : "Add a skill"}
          className="h-7 min-w-0 flex-1 rounded-md border border-dashed border-line bg-transparent px-2 text-xs text-ink-2 outline-none placeholder:text-ink-4 focus:border-line-strong focus:border-solid"
          data-testid={`${testId}-add`}
        />
        {known.length > 0 && (
          <Pop
            open={open}
            onOpenChange={setOpen}
            align="end"
            width={320}
            trigger={
              <button type="button" className={quiet} data-testid={`${testId}-pick`}>
                <Plus className="size-3.5" /> {kind === "skills" ? osWords("Skills on this Mac") : "Used elsewhere"}
              </button>
            }
          >
            <SearchList
              options={known}
              picked={value}
              onPick={(id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])}
              placeholder={kind === "skills" ? "Find a skill" : "Find a server"}
              testId={`${testId}-list`}
            />
          </Pop>
        )}
      </div>
      {reading && <Reader source={reading} open onOpenChange={(o) => !o && setReading(null)} testId={`${testId}-reader`} />}
    </div>
  )
}

import type { MDXComponents } from "mdx/types"
import { useEffect, useState } from "react"
import Pen from "~icons/solar/pen-linear"
import CopyIcon from "~icons/solar/copy-linear"
import { copyText } from "@/lib/native"
import type { Script } from "@/script/script"
import { useStore } from "@/store"
import { useNav } from "@/nav"
import ActOne from "@/content/act-one.mdx"
import { mediaUrl, world } from "@/model/data"
import { authorOf } from "@/model/rules"
import type { ReadItem } from "@/model/types"
import { TYPE_ICON } from "@/ui/icons"
import { AgentMark, StatusGlyph } from "@/ui/primitives"
import { PinLayer } from "../blocks/PinLayer"
import { Toolbar, type Tool, useCommonTools } from "../blocks/Toolbar"
import { typingIn } from "@/tools/Dock"
import { useDetail } from "../context"
import { ProsePage, ScriptPage } from "./Script"
import { osWords } from "@/lib/machine"

const DOCS: Record<string, typeof ActOne> = { "act-one": ActOne }

/** An item embedded in a document: a compact card that opens the item. */
function ItemEmbed({ id }: { id: string }) {
  const { byId } = useStore()
  const { open } = useNav()
  const item = byId.get(id)
  if (!item) return null
  const Icon = TYPE_ICON[item.type]
  const agent = authorOf(item, world)
  const still = item.media[0] && (item.media[0].poster ?? item.media[0].path)
  return (
    <button
      type="button"
      data-testid={`embed-${id}`}
      onClick={() => open(id)}
      className="not-prose my-6 flex w-full items-center gap-4 rounded-xl border border-line bg-ground p-2 pr-4 text-left transition-colors duration-150 hover:border-line-strong"
    >
      {still && <img src={mediaUrl(still)} alt="" className="aspect-video w-36 shrink-0 rounded-lg bg-stage object-contain" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-medium text-ink">
          <Icon className="size-4 text-ink-3" />
          <span className="truncate">{item.title}</span>
        </span>
        {agent && (
          <span className="mt-1 flex items-center gap-2 text-xs text-ink-3">
            <AgentMark agent={agent} /> {agent.name}
          </span>
        )}
      </span>
      <StatusGlyph status={item.status} />
    </button>
  )
}

const components: MDXComponents = {
  h1: (p) => <h1 className="mb-6 text-xl font-semibold tracking-tight text-ink" {...p} />,
  h2: (p) => <h2 className="mt-10 mb-3 text-lg font-semibold tracking-tight text-ink" {...p} />,
  p: (p) => <p className="my-4 text-base text-ink-2" {...p} />,
  ul: (p) => <ul className="my-4 list-disc space-y-1.5 pl-5 text-base text-ink-2 marker:text-ink-4" {...p} />,
  table: (p) => <table className="my-6 w-full text-sm" {...p} />,
  th: (p) => <th className="border-b border-line-strong pb-2 text-left text-2xs font-medium text-ink-4" {...p} />,
  td: (p) => <td className="border-b border-line py-2 pr-4 text-ink-2" {...p} />,
  ItemEmbed,
}

/** read: an MDX document written for a person; other items can be embedded in it. */
export function Read({ item }: { item: ReadItem }) {
  const Doc = DOCS[item.doc]
  const common = useCommonTools({ pick: false })
  const { tool, setTool } = useDetail()
  const { updateItem } = useStore()
  // a script or a document posted from a file is changed in that file (host/script-edit.ts): Edit (E), then a line
  const canEdit = !!item.file && !!(item.script || item.text)
  const editing = canEdit && tool === "edit"
  const [said, setSaid] = useState<{ error?: string; undoable?: boolean; changed?: number; copied?: boolean }>({})
  useEffect(() => setSaid({}), [item.id])
  // opened, the file as it is now: the item holds the script as it was posted, and its file may have changed since
  // (an agent's next pass, an edit in an editor). Unreadable, the posted one stays.
  useEffect(() => {
    if (!item.file || !(item.script || item.text)) return
    let up = true
    fetch("/host/script", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "read", file: item.file }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ script?: Script; text?: string; undoable: boolean }>) : null))
      .then((got) => {
        if (!up || !got) return
        setSaid((x) => ({ ...x, undoable: got.undoable }))
        const same = got.script ? JSON.stringify(got.script) === JSON.stringify(item.script) : got.text === item.text
        if (!same) updateItem(item.id, (i) => ({ ...i, ...(got.script ? { script: got.script } : {}), ...(got.text !== undefined ? { text: got.text } : {}) }))
      })
      .catch(() => {})
    return () => void (up = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.file])
  const send = async (b: Record<string, unknown>) => {
    try {
      const r = await fetch("/host/script", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, file: item.file }) })
      if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
      const got = (await r.json()) as { script?: Script; text?: string; undoable: boolean }
      updateItem(item.id, (i) => ({ ...i, ...(got.script ? { script: got.script } : {}), ...(got.text !== undefined ? { text: got.text } : {}) }))
      setSaid((x) => ({ undoable: got.undoable, changed: (x.changed ?? 0) + 1 }))
    } catch (e) {
      setSaid((x) => ({ ...x, error: (e as Error).message }))
    }
  }
  // Cmd/Ctrl+Z steps the file back while editing, outside a box being typed in (its own undo is the words')
  useEffect(() => {
    if (!editing || !said.undoable) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== "z" || typingIn(e.target)) return
      e.preventDefault()
      void send({ op: "undo" })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, said.undoable, item.file])
  const tools: Tool[] = canEdit ? [{ id: "edit", label: `Edit: click a line to change its words in ${item.file!.split("/").pop()}`, icon: <Pen />, kbd: "E", active: editing, onClick: () => setTool(editing ? null : "edit") }] : []
  // a caption, a command, a post's words: Copy takes them whole (a tester, 11-16: "copyable command doesn't work": a
  // command written as plain words had no Copy of its own, and selecting it on the page lost to the comment pins)
  const words = item.text
  if (words) tools.push({ id: "copy", label: "Copy the text", icon: <CopyIcon />, onClick: () => void copyText(words).then((ok) => setSaid((x) => ({ ...x, copied: ok, error: ok ? undefined : "Couldn't copy" }))) })
  const file = item.file?.split("/").pop()
  // what the tool that's on is doing, over the toolbar: an edit's state, or where a comment goes
  const status = said.error ? (
    <span className="truncate text-fail" title={said.error} data-testid="edit-error">
      {said.error}
    </span>
  ) : editing ? (
    <span className="flex items-center gap-2" data-testid="edit-state">
      {said.changed ? `Saved in ${file}` : item.script ? "Click a line to change it · Enter keeps it, Esc doesn't" : `Changes are saved in ${file} when you click away`}
      {said.undoable && (
        <button type="button" title={osWords("Undo (⌘Z)")} className="text-ink-2 hover:text-ink" onClick={() => void send({ op: "undo" })} data-testid="edit-undo">
          Undo
        </button>
      )}
    </span>
  ) : said.copied ? (
    <span data-testid="copy-said">Copied</span>
  ) : tool === "comment" ? (
    "Click a line to pin a note to it"
  ) : undefined
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto bg-ground" data-testid="document">
        <PinLayer>
        <article className={item.script || item.text ? "px-8 pt-10 pb-24" : "mx-auto max-w-[68ch] px-8 pt-12 pb-24"}>{item.script ? (
            <ScriptPage script={item.script} edit={editing ? (at, value) => send({ op: "set", at, value }) : undefined} />
          ) : item.text ? (
            <ProsePage key={editing ? "edit" : "read"} text={item.text} edit={editing ? (value) => send({ op: "text", value }) : undefined} />
          ) : Doc ? (
            <Doc components={components} />
          ) : (
            // a document the app doesn't carry (a demo folder's, an agent's) reads as its summary
            <>
              <h1 className="mb-4 text-xl font-medium">{item.title}</h1>
              <p className="leading-relaxed text-ink-2">{item.summary || "Document not found."}</p>
            </>
          )}</article>
        </PinLayer>
      </div>
      <Toolbar common={common} tools={tools} status={status} />
    </div>
  )
}

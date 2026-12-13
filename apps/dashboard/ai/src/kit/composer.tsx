// The box a message is written in (chat.tsx): a field that grows with what's typed, a "/" menu of commands at the
// start of a message and an "@" menu of the workspace's things anywhere in it, files by the +, a drop or a paste, and
// Send. What was picked stays in the text as it reads ("/goal …", "@Cutter"); Send says which of them are still there.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { ArrowUp, Paperclip, Plus, X } from "lucide-react"
import { cn } from "@/lib/utils"

export interface Pick { id: string; name: string; desc?: string }
export interface Sent { text: string; commands: string[]; things: string[]; files: File[] }
export interface ComposerBoxProps {
  placeholder: string
  commands?: Pick[]
  things?: Pick[]
  /** text put in the box from outside (a starter, a message taken back): applied when it changes */
  value?: string
  onText?: (text: string) => void
  files?: boolean
  /** drawn in the box's frame, above the field */
  header?: ReactNode
  /** at the foot: beside the +, and beside Send */
  left?: ReactNode
  right?: ReactNode
  onSend: (m: Sent) => void
}

/** the "/" or "@" being typed at the caret: which menu, what's typed after it, and where it starts */
function tokenAt(text: string, caret: number): { mark: "/" | "@"; query: string; from: number } | null {
  const m = /(^|\s)([/@])([^\s/@]{0,40})$/.exec(text.slice(0, caret))
  if (!m) return null
  const from = m.index + m[1].length
  // a command only opens a message
  if (m[2] === "/" && text.slice(0, from).trim()) return null
  return { mark: m[2] as "/" | "@", query: m[3].toLowerCase(), from }
}

export function ComposerBox({ placeholder, commands = [], things = [], value, onText, files = false, header, left, right, onSend }: ComposerBoxProps) {
  const [text, setText] = useState(value ?? "")
  const [caret, setCaret] = useState(0)
  const [held, setHeld] = useState<File[]>([])
  const [at, setAt] = useState(0)
  const [shut, setShut] = useState(false)
  const [over, setOver] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const put = (t: string) => { setText(t); onText?.(t) }
  useEffect(() => { if (value !== undefined) setText(value) }, [value])
  // as tall as what's written, up to a part of the window
  useLayoutEffect(() => { const el = field.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, Math.max(120, window.innerHeight * 0.4))}px` }, [text])

  const token = shut ? null : tokenAt(text, caret)
  const listed = token ? (token.mark === "/" ? commands : things).filter((x) => `${x.name} ${x.desc ?? ""}`.toLowerCase().includes(token.query)).slice(0, 8) : []
  const on = Math.min(at, Math.max(0, listed.length - 1))
  const pick = (x: Pick) => {
    if (!token) return
    const word = `${token.mark}${x.name} `, next = text.slice(0, token.from) + word + text.slice(caret)
    put(next)
    const to = token.from + word.length
    after.current = to
    setCaret(to)
  }
  // the caret goes after a picked name as the name is drawn, before the next key: a frame later, a fast typist's next
  // letter would land ahead of it
  const after = useRef<number | null>(null)
  useLayoutEffect(() => { const to = after.current; if (to === null) return; after.current = null; field.current?.focus(); field.current?.setSelectionRange(to, to) }, [text])
  const add = (list: Iterable<File>) => { const more = [...list]; if (files && more.length) setHeld((h) => [...h, ...more]) }
  const send = () => {
    const said = text.trim()
    if (!said && !held.length) return
    onSend({ text: said, commands: commands.filter((c) => new RegExp(`^\\s*/${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(said)).map((c) => c.id), things: things.filter((t) => said.includes(`@${t.name}`)).map((t) => t.id), files: held })
    setText(""); setHeld([]); setCaret(0)
  }
  const ready = !!text.trim() || held.length > 0
  return (
    <div data-over={over || undefined}
      onDragOver={files ? (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true) } } : undefined}
      onDragLeave={files ? () => setOver(false) : undefined}
      onDrop={files ? (e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) } : undefined}
      className={cn("relative flex w-full flex-col gap-2 rounded-3xl bg-card p-3 shadow-[0_0_0_1px_rgba(0,0,0,0.07),0_2px_6px_-2px_rgba(0,0,0,0.08)] transition-shadow focus-within:shadow-[0_0_0_1px_var(--ring),0_2px_6px_-2px_rgba(0,0,0,0.08)]", over && "shadow-[0_0_0_2px_var(--ring)]")}>
      {header}
      {listed.length ? (
        <ul role="listbox" aria-label={token!.mark === "/" ? "Commands" : "In the workspace"} data-testid="chat-menu" className="absolute bottom-full left-0 z-20 mb-2 flex max-h-72 w-[min(22rem,100%)] flex-col overflow-auto rounded-xl bg-popover p-1 text-[13.5px] shadow-[0_0_0_1px_rgba(0,0,0,0.08),0_8px_24px_-8px_rgba(0,0,0,0.2)]">
          {listed.map((x, i) => (
            <li key={x.id} role="option" aria-selected={i === on}>
              {/* mousedown, so the field keeps its caret */}
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(x) }} onMouseEnter={() => setAt(i)} className={cn("flex w-full cursor-pointer items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-left", i === on && "bg-accent")}>
                <span className="flex-none font-medium">{token!.mark === "/" ? `/${x.name}` : x.name}</span>
                {x.desc ? <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">{x.desc}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {held.length ? (
        <ul className="flex flex-wrap gap-1.5" data-testid="chat-held">
          {held.map((f, i) => (
            <li key={`${i}:${f.name}`} className="inline-flex h-7 max-w-[16rem] items-center gap-1.5 rounded-full bg-muted pr-1 pl-2.5 text-[12.5px]">
              <Paperclip aria-hidden="true" className="size-3 flex-none text-muted-foreground" /><span className="truncate">{f.name}</span>
              <button type="button" aria-label={`Take ${f.name} off`} onClick={() => setHeld(held.filter((_, n) => n !== i))} className="inline-flex size-5 flex-none cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"><X className="size-3" /></button>
            </li>
          ))}
        </ul>
      ) : null}
      <textarea ref={field} rows={1} value={text} placeholder={placeholder} aria-label={placeholder}
        className="max-h-[40vh] min-h-7 w-full resize-none bg-transparent px-1.5 pt-1 text-[14.5px] leading-relaxed outline-none"
        onChange={(e) => { put(e.target.value); setCaret(e.target.selectionStart); setShut(false); setAt(0) }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onPaste={files ? (e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files) } } : undefined}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (listed.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return setAt((on + (e.key === "ArrowDown" ? 1 : listed.length - 1)) % listed.length) }
            if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return pick(listed[on]) }
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return setShut(true) }
          }
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() }
        }} />
      <div className="flex min-w-0 items-center gap-1.5">
        {files ? (
          <>
            <button type="button" aria-label="Add files" title="Add files" onClick={() => input.current?.click()} className="inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"><Plus className="size-4" /></button>
            <input ref={input} type="file" multiple hidden onChange={(e) => { add(e.target.files ?? []); e.target.value = "" }} />
          </>
        ) : null}
        <div className="flex min-w-0 flex-1 items-center">{left}</div>
        {right}
        <button type="button" aria-label="Send" title="Send" disabled={!ready} onClick={send} className="inline-flex size-8 flex-none cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-default disabled:bg-muted disabled:text-muted-foreground"><ArrowUp className="size-4" /></button>
      </div>
    </div>
  )
}

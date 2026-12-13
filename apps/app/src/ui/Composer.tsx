// The one composer: the box a person types into, wherever they write to the workspace (New chat, a project's feed, a
// session, a review). Each place decides what a send does; the box looks and behaves the same.
// Three lines tall to start, growing with what's written; under the words, a row with the place's own tools (New chat's
// project picker, where the project isn't already known), attach, @ and /, and send. @ suggests the workspace's agents
// and / the agent's own slash commands (ACP available_commands_update, remembered in ui/commands.ts), as you type or
// from their buttons; ↑↓ pick, Enter or Tab takes, Esc closes. An attached file is written into the project's folder
// (host/attach.ts) and its path goes with the message, so the agent can read it; a review's comment keeps its files
// beside its words instead (filesInWords). In raea's window the paperclip opens the system's dialog through the host
// calls (lib/native.ts pickFiles), since its page's <input type="file"> opens nothing.
// ComposerDock floats it over the bottom of a scrolling page, with the page blurring out behind it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"
import Paperclip from "~icons/solar/paperclip-linear"
import Send from "~icons/solar/plain-2-linear"
import Stop from "~icons/solar/stop-linear"
import Mic from "~icons/solar/soundwave-linear"
import Close from "~icons/solar/close-circle-linear"
import CommandIcon from "~icons/solar/command-linear"
import { commandOf, type AgentCommand } from "@/acp/protocol"
import { cn } from "@/lib/cn"
import { primaryOf } from "@/chat/provider"
import { agentsIn, membersIn, RAEA } from "@/model/agents"
import type { Agent, Attachment } from "@/model/types"
import { useSettings } from "@/settings/store"
import { AgentMark, Tip } from "@/ui/primitives"
import { AttachedChips, useAttachments, useSendWhenAttached } from "./attachments"
import { useRememberedCommands } from "./commands"
import { useVoice, type VoiceNote } from "./voice"

/** What @ suggests: a name to write after the @, and a line on what it is. */
export interface Mention {
  name: string
  hint?: string
  mark?: ReactNode
}

/** Who @ can name (Shane 11-14: "taggable in feed/inbox so i can send something to one of my agents"): the primary
 *  first, then the person's agents, then any other AI the workspace's chats run on; never raea itself, whose @raea is
 *  the planner's. A send to one goes to it (feed/Composer.tsx, model/agents.ts agentNamed). */
function taggable(workspace: string, settings: Parameters<typeof primaryOf>[1]): Agent[] {
  const first = (primaryOf(workspace, settings) as { member?: Agent }).member
  const all = [...(first ? [first] : []), ...agentsIn(workspace), ...membersIn(workspace).filter((a) => a.provider && a.provider !== RAEA)]
  return all.filter((a, i) => all.findIndex((b) => b.id === a.id) === i)
}

type Open = { kind: "@" | "/"; start: number; query: string } | null

/** The token being typed at the caret: an @name or a /command, wherever a word starts with one. */
// @ and / open their search wherever a word starts with them, not only first in the box: mentioning a skill or an agent
// mid-sentence finds it too (Shane 11-16: "any time i use / or @ it shows the search ... even if its not first in the
// text or i am just mentioning them"). Inside a word ("and/or", "me@x.com") they're just characters.
export function tokenAt(text: string, caret: number): Open {
  const before = text.slice(0, caret)
  const m = before.match(/(^|[\s([{"'])([@/])([\w:.-]*)$/)
  if (!m) return null
  const kind = m[2] as "@" | "/"
  const query = m[3]
  // an @ name has no colon (that's a command's plugin:skill)
  if (kind === "@" && query.includes(":")) return null
  return { kind, start: caret - query.length - 1, query: query.toLowerCase() }
}

export function Composer({
  placeholder,
  onSend,
  busy,
  onStop,
  label,
  tools,
  note,
  testids = {},
  className,
  rows = 3,
  project,
  attach = true,
  filesInWords = true,
  mentions,
  commands,
  own,
  commandsKey,
  compact,
  inject,
  scope,
  onVoice,
}: {
  placeholder: string
  /** what a send does with the words (already trimmed; attached files' paths after them unless `filesInWords` is false)
   *  and the files attached */
  onSend: (text: string, files: Attachment[]) => void
  /** the agent is answering: the send button stops it instead */
  busy?: boolean
  onStop?: () => void
  label?: string
  /** the place's own controls, first in the row under the words (New chat's project picker) */
  tools?: ReactNode
  /** a line under the box (what the last send did) */
  note?: ReactNode
  testids?: { root?: string; input?: string; send?: string }
  className?: string
  /** how tall it starts, in lines */
  rows?: number
  /** where an attached file goes: a project's id, or the workspace's own (`ws-<workspace>`) when unset */
  project?: string
  /** false where a file means nothing */
  attach?: boolean
  /** false where the place keeps the files beside the words (a review's comment): the words go without their paths */
  filesInWords?: boolean
  /** what @ suggests: the workspace's agents unless given; false for none */
  mentions?: Mention[] | false
  /** what / suggests: the agent's commands; else those remembered for `commandsKey` */
  commands?: AgentCommand[]
  /** raea's own commands here (a chat's /goal: chat/goal.ts), first, over an agent's command of the same name */
  own?: AgentCommand[]
  /** the agent's launch (kimi, claude-acp…) whose remembered commands / suggests before it lists its own */
  commandsKey?: string
  /** starts as one line with no toolbar, and opens into the full box once there's something in it (the feed's) */
  compact?: boolean
  /** set to how others write into the box (a preview's tool: src/tools/PluginTool.tsx), while it is shown: the words
   *  go after what is there, on a line of their own, and the box takes the focus */
  inject?: { current: ((text: string) => void) | null }
  /** where what's sent goes, as a tag inside the box at its right edge (a project's name; `global` for the Inbox's
   *  asks): beside the paperclip while the box is one line, beside send once it opens */
  scope?: { label: string; title?: string; testid?: string }
  /** a voice note: the mic records one, it's heard on this computer, and it's sent with what it said (the feed's) */
  onVoice?: (note: VoiceNote) => void
}) {
  const { settings } = useSettings()
  const [text, setText] = useState("")
  const [open, setOpen] = useState<Open>(null)
  const [pick, setPick] = useState(0)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!inject) return
    const write = (t: string) => {
      setText((was) => (was.trim() ? `${was.trimEnd()}\n${t}` : t))
      box.current?.focus()
    }
    inject.current = write
    return () => {
      if (inject.current === write) inject.current = null
    }
  }, [inject])
  const remembered = useRememberedCommands(commandsKey)
  const cmds = useMemo(() => [...(own ?? []), ...(commands?.length ? commands : remembered).filter((c) => !own?.some((o) => o.name === c.name))], [own, commands, remembered])
  // the command the words start with, once it's written (Shane 11-16: commands didn't "visually show confirmed in the
  // composer"): one of raea's or the agent's, named with what it does; or none it lists, said so
  const written = commandOf(text)
  const listed = commands?.length ? commands : remembered
  const command = written && (cmds.find((c) => c.name.toLowerCase() === written.name.toLowerCase()) ?? (listed.length ? null : undefined))
  const people = useMemo<Mention[]>(
    () => (mentions === false ? [] : (mentions ?? taggable(settings.workspace, settings).map((a) => ({ name: a.name, hint: a.role || (a.provider ? "an AI your chats run on" : undefined), mark: <AgentMark agent={a} size={16} /> })))),
    [mentions, settings],
  )
  const where = project ?? `ws-${settings.workspace}`
  const voice = useVoice(where, (n) => onVoice?.(n))
  const recording = voice.state.kind === "recording" || voice.state.kind === "hearing" || voice.state.kind === "setup"

  const options = useMemo(() => {
    if (!open) return []
    if (open.kind === "@") return people.filter((m) => m.name.toLowerCase().includes(open.query)).slice(0, 8).map((m) => ({ key: m.name, insert: `@${m.name.toLowerCase().replace(/\s+/g, "-")} `, title: m.name, hint: m.hint, mark: m.mark }))
    return cmds.filter((c) => c.name.toLowerCase().includes(open.query)).slice(0, 10).map((c) => ({ key: c.name, insert: `/${c.name} `, title: `/${c.name}`, hint: c.description ?? c.input?.hint, mark: undefined as ReactNode }))
  }, [open, people, cmds])

  const look = (value: string, caret: number) => {
    const t = tokenAt(value, caret)
    setOpen(t)
    setPick(0)
  }
  const take = (i: number) => {
    const o = options[i]
    if (!o || !open) return
    const caret = box.current?.selectionStart ?? text.length
    const next = text.slice(0, open.start) + o.insert + text.slice(caret)
    setText(next)
    setOpen(null)
    const at = open.start + o.insert.length
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(at, at)
    })
  }
  /** Starts an @ or a / from its button: @ where the caret is, / at the start of an empty box. */
  const start = (kind: "@" | "/") => {
    const el = box.current
    const caret = el?.selectionStart ?? text.length
    let next = text
    let at = caret
    if (kind === "/") {
      if (text.trim()) return el?.focus()
      next = "/"
      at = 1
    } else {
      const pad = caret > 0 && !/\s/.test(text[caret - 1]) ? " " : ""
      next = text.slice(0, caret) + pad + "@" + text.slice(caret)
      at = caret + pad.length + 1
    }
    setText(next)
    look(next, at)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(at, at)
    })
  }

  const { files, ready, uploading, failed, choose, remove, clear, picker } = useAttachments(where)
  const send = () => {
    const words = text.trim()
    if (uploading) return void ((words || files.length) && hold())
    if (!words && !ready.length) return
    const paths = filesInWords ? ready.map((f) => `- ${f.path}`).join("\n") : ""
    onSend([words, paths && `Attached:\n${paths}`].filter(Boolean).join("\n\n"), ready)
    setText("")
    clear()
    setOpen(null)
  }
  const { held, hold } = useSendWhenAttached(uploading, failed, send)
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open && options.length) {
      if (e.key === "ArrowDown") return (e.preventDefault(), setPick((p) => (p + 1) % options.length))
      if (e.key === "ArrowUp") return (e.preventDefault(), setPick((p) => (p - 1 + options.length) % options.length))
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") return (e.preventDefault(), take(pick))
    }
    if (open && e.key === "Escape") return (e.preventDefault(), setOpen(null))
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  // Stop while the agent works and the box is empty; with words or files in it, the button sends them (into the turn, or
  // to wait for it), so a press meant to send never stops the agent and kills what it runs (Shane 11-16: "just dont
  // kill its temrinal")
  const stopping = busy && onStop && !text.trim() && !files.length
  const tool = (labelText: string, onClick: () => void, children: ReactNode, testId: string, on?: boolean) => (
    <Tip label={labelText}>
      <button
        type="button"
        aria-label={labelText}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={cn("grid size-7 place-items-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink", on && "bg-hover text-ink")}
        data-testid={testId}
      >
        {children}
      </button>
    </Tip>
  )
  // compact and empty: one line, the toolbar folded away; typing, a file or a suggestion opens it
  const small = !!compact && !text && !files.length && !open && !stopping
  const lines = small ? 1 : Math.max(1, rows)
  const tag = scope && (
    <span className="max-w-48 shrink-0 truncate rounded-sm border border-line px-1.5 font-mono text-2xs leading-5 text-ink-3" title={scope.title ?? scope.label} data-testid={scope.testid ?? "composer-scope"}>
      {scope.label}
    </span>
  )
  // one line: the tag and the paperclip sit over the line's right end, and the words stop short of them
  const end = useRef<HTMLDivElement>(null)
  const [endPad, setEndPad] = useState(48)
  useLayoutEffect(() => {
    if (small && end.current) setEndPad(end.current.offsetWidth + 16)
  }, [small, scope?.label, attach, onVoice])

  return (
    <div className={className} data-testid={testids.root} data-size={compact ? (small ? "compact" : "expanded") : undefined}>
      <div className="relative flex flex-col rounded-xl border border-line bg-raised shadow-[0_12px_32px_-20px_rgb(0_0_0/0.6)] focus-within:border-line-strong">
        {open?.kind === "/" && open.start === 0 && !options.length && (
          <div className="absolute right-2 bottom-full left-2 z-30 mb-1.5 group-data-[at=top]/dock:top-full group-data-[at=top]/dock:bottom-auto group-data-[at=top]/dock:mt-1.5 group-data-[at=top]/dock:mb-0 rounded-lg border border-line-strong bg-overlay px-3 py-2 text-xs text-ink-4 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.7)]" data-testid="composer-suggestions-empty">
            {cmds.length ? `No command matches /${open.query}` : "The agent lists its commands once it's connected; they show here from then on."}
          </div>
        )}
        {open && options.length > 0 && (
          <ul
            role="listbox"
            aria-label={open.kind === "@" ? "Mention" : "Commands"}
            className="absolute right-2 bottom-full left-2 z-30 mb-1.5 group-data-[at=top]/dock:top-full group-data-[at=top]/dock:bottom-auto group-data-[at=top]/dock:mt-1.5 group-data-[at=top]/dock:mb-0 max-h-64 overflow-y-auto rounded-lg border border-line-strong bg-overlay p-1 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.7)]"
            data-testid="composer-suggestions"
          >
            {options.map((o, i) => (
              <li key={o.key} role="option" aria-selected={i === pick}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setPick(i)}
                  onClick={() => take(i)}
                  className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs", i === pick ? "bg-hover text-ink" : "text-ink-2")}
                  data-testid={`composer-suggestion-${o.key}`}
                >
                  {o.mark && <span className="grid size-4 shrink-0 place-items-center">{o.mark}</span>}
                  <span className={cn("shrink-0", open.kind === "/" && "font-mono")}>{o.title}</span>
                  {o.hint && <span className="min-w-0 truncate text-ink-4">{o.hint}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <AttachedChips files={files} onRemove={remove} testid="composer-files" className="px-3 pt-2.5" />
        {written && command !== undefined && !open && (
          <div className="flex items-center gap-1.5 px-3.5 pt-2.5 text-2xs" data-testid="composer-command" data-command={written.name} data-known={command ? "" : undefined}>
            <CommandIcon className={cn("size-3.5 shrink-0", command ? "text-accent" : "text-ink-4")} aria-hidden />
            <span className={cn("shrink-0 font-mono", command ? "text-ink" : "text-ink-3")}>/{command?.name ?? written.name}</span>
            <span className="min-w-0 truncate text-ink-4">
              {command ? (own?.some((o) => o.name === command.name) ? `raea · ${command.description ?? ""}` : (command.description ?? "Its command")) : "Not one of its commands: it goes as typed"}
            </span>
          </div>
        )}
        <textarea
          ref={box}
          value={text}
          rows={lines}
          onChange={(e) => (setText(e.target.value), look(e.target.value, e.target.selectionStart))}
          onKeyDown={onKey}
          onClick={(e) => look(text, e.currentTarget.selectionStart)}
          onBlur={() => setOpen(null)}
          placeholder={placeholder}
          aria-label={label ?? placeholder}
          style={{ minHeight: small ? "2.75rem" : `${lines * 1.5 + 1}rem`, ...(small ? { paddingRight: endPad } : {}) }}
          className={cn(
            "field-sizing-content max-h-60 w-full resize-none bg-transparent px-3.5 text-sm leading-6 text-ink outline-none transition-[min-height,padding] duration-200 ease-out placeholder:text-ink-4 motion-reduce:transition-none",
            small ? "py-2.5 placeholder:truncate" : "pt-3 pb-1",
          )}
          data-testid={testids.input}
          // typing clicks here, quietly (src/hardware)
          data-kit-type
        />
        {attach && picker("composer-file")}
        {small && (attach || tag || onVoice) && (
          <div ref={end} className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1.5">
            {tag}
            {attach && tool("Attach a file", choose, <Paperclip className="size-4" />, "composer-attach")}
            {onVoice && tool("Send a voice note", () => void voice.start(), <Mic className="size-4" />, "composer-voice")}
          </div>
        )}
        {recording && (voice.state.kind === "setup" ? <VoiceSetupLine state={voice.state} onCancel={voice.cancel} /> : <Recording state={voice.state} onCancel={voice.cancel} onStop={() => void voice.stop()} />)}
        <div className={cn("grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none", small ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100")} inert={small || undefined}>
        <div className="min-h-0 overflow-hidden">
        <div className="flex items-center gap-0.5 px-2 pb-2">
          {tools && <div className="mr-1 flex items-center gap-1 text-2xs text-ink-4">{tools}</div>}
          {attach && (
            <>
              {!small && tool("Attach a file", choose, <Paperclip className="size-4" />, "composer-attach")}
            </>
          )}
          {onVoice && !small && tool("Send a voice note", () => void voice.start(), <Mic className="size-4" />, "composer-voice")}
          {people.length > 0 && tool("Mention an agent (@)", () => start("@"), <span className="text-sm leading-none">@</span>, "composer-mention", open?.kind === "@")}
          {/* (no "/" button: typing / opens the agent's commands, and the button only typed it, 11-16) */}
          <span className="flex-1" />
          {!small && tag && <span className="mr-1.5 flex min-w-0">{tag}</span>}
          <Tip label={stopping ? "Stop" : held ? "Sends once attached" : uploading ? "Send once attached (Enter)" : "Send (Enter)"}>
            <button
              type="button"
              aria-label={stopping ? "Stop" : "Send"}
              disabled={!stopping && (held || (!text.trim() && !ready.length && !uploading))}
              onClick={stopping ? onStop : send}
              // Send is the keycap (heard going down and coming up: src/hardware); Stop a dark key
              className={cn("grid size-8 shrink-0 place-items-center rounded-lg", stopping ? "kit-cap" : "keycap")}
              data-kit={stopping ? "key" : "primary"}
              data-testid={testids.send}
              data-state={stopping ? "streaming" : held ? "held" : "ready"}
            >
              {stopping ? <Stop className="size-4" /> : held ? <span aria-hidden className="size-3.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" /> : <Send className="size-4" />}
            </button>
          </Tip>
        </div>
        </div>
        </div>
      </div>
      {voice.state.kind === "error" && (
        <p className="mt-1.5 flex items-start gap-2 px-1 text-2xs text-fail" role="alert" data-testid="composer-voice-error">
          <span className="min-w-0 flex-1">{voice.state.error}</span>
          <button type="button" onClick={voice.dismiss} className="shrink-0 text-ink-3 hover:text-ink">
            Dismiss
          </button>
        </p>
      )}
      {note}
    </div>
  )
}

/** A voice note being recorded (Shane 11-12: "more satisfying when you speak to it, just enough to know it's
 *  listening"): a dot that swells with your voice, the sound as a mirrored waveform, and a quiet "Listening"; then a
 *  line while the whole note is heard. Enter sends, Esc throws it away. */
function Recording({ state, onCancel, onStop }: { state: ReturnType<typeof useVoice>["state"]; onCancel: () => void; onStop: () => void }) {
  const hearing = state.kind === "hearing"
  const levels = state.kind === "recording" ? state.levels : []
  const secs = state.kind === "recording" ? state.seconds : 0
  const now = levels.at(-1) ?? 0
  // Enter stops and sends, Escape throws it away
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (hearing) return
      if (e.key !== "Escape" && e.key !== "Enter") return
      e.preventDefault()
      if (e.key === "Escape") onCancel()
      else onStop()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [hearing, onCancel, onStop])
  return (
    <div className="absolute inset-0 z-20 flex items-center gap-3 rounded-xl bg-raised pr-2 pl-3.5" data-testid="composer-recording" data-state={state.kind}>
      {hearing ? (
        <span className="flex shrink-0 items-center gap-2 text-xs text-ink-3">
          <span aria-hidden className="size-3 animate-spin rounded-full border-[1.5px] border-ink-4 border-t-ink" />
          Hearing it
        </span>
      ) : (
        <>
          {/* the dot breathes with the voice: a halo grows with the level as it comes */}
          <span className="relative grid size-4 shrink-0 place-items-center" aria-label="recording">
            <span className="absolute inset-0 rounded-full bg-fail/30 transition-transform duration-100 ease-out" style={{ transform: `scale(${1 + now * 1.4})` }} />
            <span className="relative size-2 rounded-full bg-fail" />
          </span>
          <span className="tabular w-8 shrink-0 font-mono text-2xs text-ink-3">{clock(secs)}</span>
          <Wave levels={levels} />
        </>
      )}
      {/* space between the sound and the buttons: a quiet word that it's listening (Shane 11-12: live captions weren't
          accurate enough to show; the note is heard whole when it's sent) */}
      <span className="min-w-0 flex-1 truncate text-right text-xs text-ink-4" data-testid="composer-listening">
        {!hearing && "Listening"}
      </span>
      {!hearing && (
        <>
          <Tip label="Throw it away (Esc)">
            <button type="button" aria-label="Cancel the voice note" onClick={onCancel} className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink" data-testid="composer-voice-cancel">
              <Close className="size-4" />
            </button>
          </Tip>
          <Tip label="Send it (Enter)">
            <button type="button" aria-label="Send the voice note" onClick={onStop} className="keycap grid size-8 shrink-0 place-items-center rounded-lg" data-kit="primary" data-testid="composer-voice-send">
              <Send className="size-4" />
            </button>
          </Tip>
        </>
      )}
    </div>
  )
}

const mb = (n = 0) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`)

/** Voice set up the first time it's used on this computer (host/voice-setup.ts): what it's getting, how far, on a bar with
 *  an end when the size is known; Esc stops waiting (the download goes on, and the next press picks it up). Listening
 *  starts by itself once it's ready. */
function VoiceSetupLine({ state, onCancel }: { state: Extract<ReturnType<typeof useVoice>["state"], { kind: "setup" }>; onCancel: () => void }) {
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), onCancel())
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [onCancel])
  const what = state.phase === "downloading" ? "Downloading the speech model" : "Installing voice"
  const size = state.total ? `${mb(state.got)} of ${mb(state.total)}` : state.got ? mb(state.got) : ""
  const pct = state.total ? Math.min(100, Math.round(((state.got ?? 0) / state.total) * 100)) : undefined
  return (
    <div className="absolute inset-0 z-20 flex items-center gap-3 rounded-xl bg-raised pr-2 pl-3.5" data-testid="composer-recording" data-state="setup" data-phase={state.phase}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3 text-xs">
          <span className="truncate text-ink-2" data-testid="voice-setup-what">{what}</span>
          <span className="tabular shrink-0 font-mono text-2xs text-ink-4" data-testid="voice-setup-size">{size}</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={what} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} data-testid="voice-setup-bar">
          {pct === undefined ? <div className="onb-sweep h-full w-1/3 rounded-full bg-ink-2" /> : <div className="h-full rounded-full bg-ink transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />}
        </div>
      </div>
      <Tip label="Stop waiting (Esc): it keeps downloading">
        <button type="button" aria-label="Stop waiting for voice" onClick={onCancel} className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink" data-testid="composer-voice-cancel">
          <Close className="size-4" />
        </button>
      </Tip>
    </div>
  )
}

/** How many bars the recording's waveform has: the newest at the right. */
const WAVE = 24

/** The sound as it comes, mirrored about the middle: loud bars in ink, quiet ones faint. */
function Wave({ levels }: { levels: number[] }) {
  const shown = levels.slice(-WAVE)
  return (
    <span className="flex h-6 w-28 shrink-0 items-center gap-[2px] overflow-hidden" aria-hidden data-testid="composer-wave">
      {Array.from({ length: WAVE }, (_, i) => shown[i - (WAVE - shown.length)]).map((l, i) => (
        <span
          key={i}
          className={cn("w-[3px] shrink-0 rounded-full transition-[height,background-color] duration-100 ease-out", l !== undefined && l > 0.2 ? "bg-ink" : "bg-ink-4")}
          style={{ height: `${l === undefined ? 12 : Math.max(12, Math.min(100, l * 110))}%`, opacity: l === undefined ? 0.35 : 1 }}
        />
      ))}
    </span>
  )
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`

/** The composer's place over a scrolling page: at its bottom (a chat) or its top (a feed, newest first under it). It
 *  floats over the page, and what scrolls under it blurs and fades into the ground. The page under it needs `relative`
 *  and room at that end: `onHeight` says how tall the dock is as that changes (a login, an ask, a note or the box's
 *  own lines make it taller), for useDockRoom. At the top, the box's menus open under it (`group/dock`, data-at). */
export function ComposerDock({ children, above, onHeight, at = "bottom", frame }: { children: ReactNode; above?: ReactNode; onHeight?: (px: number) => void; at?: "bottom" | "top"; /** the column the box lines up with, measured on the page under it (its left edge and width, padding and all): a
   *  feed's cards, so the box is exactly as wide as they are wherever the page's scrollbar takes them (Shane 11-12) */ frame?: { left: number; width: number } }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !onHeight) return
    onHeight(el.offsetHeight)
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => onHeight(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [onHeight])
  const top = at === "top"
  return (
    <div ref={ref} className={cn("group/dock pointer-events-none absolute inset-x-0 z-10", top ? "top-0" : "bottom-0")} data-testid="composer-dock" data-at={at}>
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 from-ground via-ground/85 to-transparent backdrop-blur-md",
          top ? "bg-linear-to-b [mask-image:linear-gradient(to_bottom,black_55%,transparent)]" : "bg-linear-to-t [mask-image:linear-gradient(to_top,black_55%,transparent)]",
        )}
      />
      <div
        className={cn("relative w-full px-6 [&>*]:pointer-events-auto", !frame && "mx-auto max-w-[720px]", top ? "pt-5 pb-10" : "pt-5 pb-5")}
        style={frame ? { marginLeft: frame.left, width: frame.width, maxWidth: frame.width } : undefined}
        data-frame={frame ? `${frame.left},${frame.width}` : undefined}
      >
        {above}
        {children}
      </div>
    </div>
  )
}

/** Bottom padding for a page under a ComposerDock until the dock has said how tall it is (useDockRoom). */
export const COMPOSER_ROOM = "pb-56"

/** The gap between a page's last entry and the top of the dock, over the dock's own 20 px fade, so the last message
 *  never sits against the box (Shane 11-09: "the chat ui bottom margin hugs the bottom composer too closely") nor
 *  floats far over what runs above it (11-15: "fix this gap ... so its cleanly above the current shells/monitors"; the
 *  fade was 48 px and this 24 more, an empty band over the running strip). The dock is measured, so the room follows the
 *  strip, the asks and the box as they come and go. */
const DOCK_GAP = 4

/** Room at a page's end for the ComposerDock over it: the dock's height, measured, and a gap. `room` goes on the page's
 *  content (its padding), `above` on whatever floats just over the dock (the scroll-to-end button). */
export function useDockRoom() {
  const [h, setH] = useState(0)
  return {
    onHeight: setH,
    room: (h ? { paddingBottom: h + DOCK_GAP } : undefined) as CSSProperties | undefined,
    above: (h ? { bottom: h + 8 } : undefined) as CSSProperties | undefined,
    /** the same room at the page's start, under a dock at the top (its fade is 40 px of it) */
    roomTop: (h ? { paddingTop: h - 16 } : undefined) as CSSProperties | undefined,
    height: h,
  }
}

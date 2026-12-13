// The small pieces of a turn in a chat (thread.tsx): who asked, the files that came with it, the agent thinking, how a
// turn ended short, what can be asked next, a choice the agent needs, the messages waiting, and the notice a long turn
// can leave. Each is drawn from what the thread hands it and keeps only what the person did to it (opened, picked).
import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowUp, Bell, BellRing, ChevronRight, CircleAlert, CornerDownRight, File, FileText, Image as ImageIcon, ListEnd, MessageCircleQuestion, Music, Pause, RotateCw, Scissors, TriangleAlert, Video, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { CopyButton, Head, Inset, Pill, Spin, Surface, initials } from "./base"

/* ---------- who asked ---------- */

export interface Actor { id?: string; name: string; kind: "person" | "agent"; avatar?: string }
export function Face({ actor, size = 16, className }: { actor: Actor; size?: number; className?: string }) {
  const box = { width: size, height: size, fontSize: Math.max(7, Math.round(size * 0.42)) }
  return actor.avatar
    ? <img src={actor.avatar} alt="" style={box} className={cn("flex-none rounded-full object-cover", className)} />
    : <span aria-hidden="true" style={box} className={cn("inline-flex flex-none items-center justify-center font-medium text-muted-foreground", actor.kind === "agent" ? "rounded-[30%] bg-violet-500/12 text-violet-700" : "rounded-full bg-muted", className)}>{initials(actor.name)}</span>
}
export function Byline({ actor, meta, className }: { actor: Actor; meta?: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 pr-0.5 text-[11.5px] text-muted-foreground", className)}>
      <Face actor={actor} />
      <span className="font-medium text-foreground">{actor.name}</span>
      {meta ? <span>{meta}</span> : null}
    </span>
  )
}

/* ---------- the files that came with a message ---------- */

export interface FileChip { id: string; name: string; mediaType: string }
const fileIcon = (type: string) => (type.startsWith("image/") ? <ImageIcon /> : type.startsWith("video/") ? <Video /> : type.startsWith("audio/") ? <Music /> : /^text\/|json|pdf/.test(type) ? <FileText /> : <File />)
export function FileChips({ files }: { files: FileChip[] }) {
  return (
    <ul className="flex flex-wrap justify-end gap-1.5">
      {files.map((f) => (
        <li key={f.id} title={f.name} className="flex max-w-full min-w-0 items-center gap-2 rounded-xl bg-card py-1.5 pr-3 pl-1.5 shadow-[0_0_0_1px_var(--border)]">
          <span aria-hidden="true" className="inline-flex size-8 flex-none items-center justify-center rounded-lg bg-muted text-muted-foreground [&>svg]:size-4">{fileIcon(f.mediaType)}</span>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-[13px] font-medium">{f.name}</span>
            <span className="text-[11px] text-muted-foreground uppercase">{f.name.includes(".") ? f.name.split(".").pop() : "file"}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/* ---------- the agent thinking, or at work on something named ---------- */

export function Thinking({ label, working, text }: { label: string; working: boolean; text?: string }) {
  // open while it thinks, folded once it has, unless the person chose
  const [chosen, setChosen] = useState<boolean | undefined>()
  const open = text ? chosen ?? working : false
  const row = (
    <>
      {working ? <Spin className="text-muted-foreground" /> : <span aria-hidden="true" className="size-1.5 flex-none rounded-full bg-foreground/25" />}
      <span className={cn(working && "animate-pulse motion-reduce:animate-none")}>{label}</span>
    </>
  )
  return (
    <div data-testid="chat-thinking" className="text-[13px] text-muted-foreground">
      {text ? (
        <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md py-0.5 text-left hover:text-foreground">
          {row}
          <ChevronRight aria-hidden="true" className={cn("size-3 flex-none opacity-60 transition-transform", open && "rotate-90")} />
        </button>
      ) : <div className="inline-flex items-center gap-2 py-0.5" role="status">{row}</div>}
      {open ? <div className="mt-1.5 ml-[5px] border-l-2 border-border pl-3.5 text-[13px] leading-relaxed whitespace-pre-wrap">{text}</div> : null}
    </div>
  )
}

/* ---------- a turn that ended short of an answer ---------- */

const ENDED = { stopped: "You stopped this reply", length: "This reply was cut short", error: "This reply failed" } as const
export function StoppedLine({ reason, error, onContinue }: { reason: keyof typeof ENDED; error?: string; onContinue?: () => void | Promise<void> }) {
  const bad = reason === "error" || !!error
  return (
    <div className="flex flex-col gap-1.5 text-[13px]">
      <div className={cn("flex items-center gap-2", bad ? "text-destructive" : "text-muted-foreground")}>
        {bad ? <CircleAlert aria-hidden="true" className="size-3.5 flex-none" /> : reason === "length" ? <Scissors aria-hidden="true" className="size-3.5 flex-none" /> : <Pause aria-hidden="true" className="size-3.5 flex-none" />}
        <span>{ENDED[bad ? "error" : reason]}</span>
        {onContinue ? <Pill className="ml-1 h-6 px-2.5 text-[12px]" onClick={() => void onContinue()}>Continue</Pill> : null}
      </div>
      {error ? <p className="ml-[22px] max-w-[60ch] text-muted-foreground">{error}</p> : null}
    </div>
  )
}

/** the step a turn failed in, with what the agent's computer said under "Show response" */
export interface FailedStep { id: string; title: string; error: string; detail?: string }
export function Recovery({ title, steps, onRestart }: { title: string; steps: FailedStep[]; onRestart?: () => void }) {
  const [shown, setShown] = useState<string | null>(null)
  return (
    <Surface className="flex flex-col gap-3">
      <Head icon={<TriangleAlert />} tone="red" title={title} />
      {steps.map((s) => (
        <Inset key={s.id} className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <TriangleAlert aria-hidden="true" className="size-3.5 flex-none text-destructive" />
            <span className="min-w-0 flex-1 truncate font-medium">{s.title}</span>
            <span className="flex-none text-[12px] text-muted-foreground">Failed</span>
          </div>
          <p className="ml-[22px]">{s.error}</p>
          {s.detail ? (
            <>
              <button type="button" aria-expanded={shown === s.id} onClick={() => setShown(shown === s.id ? null : s.id)} className="ml-[22px] cursor-pointer self-start text-[12.5px] text-muted-foreground hover:text-foreground">{shown === s.id ? "Hide response" : "Show response"}</button>
              {shown === s.id ? <pre className="ml-[22px] max-h-60 overflow-auto rounded-lg bg-card p-2.5 font-mono text-[11.5px] whitespace-pre-wrap">{s.detail}</pre> : null}
            </>
          ) : null}
        </Inset>
      ))}
      {onRestart ? <div className="flex justify-end"><Pill kind="solid" onClick={onRestart}>Run again</Pill></div> : null}
    </Surface>
  )
}

/* ---------- under an answer: copy it, ask again ---------- */

export function ReplyActions({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="-ml-1.5 flex items-center gap-0.5 opacity-0 transition-opacity group-hover/turn:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
      <CopyButton icon text={text} label="Copy the answer" />
      {onRetry ? <Pill kind="ghost" aria-label="Ask again" title="Ask again" onClick={onRetry}><RotateCw /></Pill> : null}
    </div>
  )
}

/* ---------- what could be asked next ---------- */

export function FollowUps({ suggestions, onSelect }: { suggestions: string[]; onSelect: (text: string) => void }) {
  return (
    <ul className="flex flex-col items-start">
      {suggestions.map((s) => (
        <li key={s}>
          <button type="button" onClick={() => onSelect(s)} className="group inline-flex cursor-pointer items-center gap-2.5 rounded-lg py-1.5 pr-2.5 pl-1.5 text-left text-[13.5px] hover:bg-accent">
            <CornerDownRight aria-hidden="true" className="size-3.5 flex-none text-muted-foreground" />{s}
          </button>
        </li>
      ))}
    </ul>
  )
}

/* ---------- a choice the agent needs made ---------- */

export function Question({ title, question, options, other = "Something else", onSubmit }: { title: string; question: string; options: string[]; other?: string; onSubmit: (answer: string) => void }) {
  const [picked, setPicked] = useState<number | null>(null)
  const [own, setOwn] = useState("")
  const all = [...options, other], isOther = picked === options.length
  const answer = picked === null ? "" : isOther ? own.trim() : options[picked]
  const submit = () => { if (answer) onSubmit(answer) }
  return (
    <Surface className="flex flex-col gap-2.5"
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && answer) { e.preventDefault(); submit() }
        else if (!(e.target instanceof HTMLInputElement) && /^[1-9]$/.test(e.key) && +e.key <= all.length) setPicked(+e.key - 1)
      }}>
      <Head icon={<MessageCircleQuestion />} tone="violet" title={title} />
      <p className="px-0.5 text-[14.5px] font-medium">{question}</p>
      <div role="radiogroup" aria-label={question} className="flex flex-col gap-1.5">
        {all.map((o, i) => (
          <div key={i} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 shadow-[0_0_0_1px_var(--border)] transition-colors", picked === i ? "bg-accent shadow-[0_0_0_1px_var(--ring)]" : "hover:bg-accent")}>
            <button type="button" role="radio" aria-checked={picked === i} onClick={() => setPicked(i)} className={cn("flex flex-1 cursor-pointer items-center gap-2.5 text-left", i === options.length && picked !== i && "text-muted-foreground")}>
              <span aria-hidden="true" className="inline-flex size-[18px] flex-none items-center justify-center rounded bg-muted font-mono text-[10.5px] text-muted-foreground">{i + 1}</span>
              {i === options.length && isOther ? null : o}
            </button>
            {i === options.length && isOther ? <input autoFocus value={own} onChange={(e) => setOwn(e.target.value)} placeholder={other} aria-label={other} className="min-w-0 flex-[20] outline-none" /> : null}
          </div>
        ))}
      </div>
      <div className="flex justify-end"><Pill kind="solid" disabled={!answer} onClick={submit}>Submit</Pill></div>
    </Surface>
  )
}

/* ---------- the messages waiting for this turn to end ---------- */

export function Queue({ queue, onChange, onSendNow }: { queue: string[]; onChange: (next: string[]) => void; onSendNow?: (index: number) => void }) {
  const [open, setOpen] = useState(true)
  const act = "inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground [&>svg]:size-3.5"
  return (
    <Surface className="flex flex-col gap-1.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="cursor-pointer text-left">
        <Head icon={<ListEnd />} tone="blue" title={`${queue.length} queued`} aside={<>Sends when this reply ends<ChevronRight aria-hidden="true" className={cn("size-3.5 transition-transform", open && "rotate-90")} /></>} />
      </button>
      {open ? (
        <ol className="flex flex-col">
          {queue.map((text, i) => (
            <li key={`${i}:${text}`} className="group/q flex min-h-8 items-center gap-2 rounded-lg pr-1 pl-8 hover:bg-accent">
              <span className="min-w-0 flex-1 truncate" title={text}>{text}</span>
              <span className="flex flex-none items-center gap-0.5 opacity-0 group-hover/q:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                {onSendNow ? <button type="button" onClick={() => onSendNow(i)} className="h-6 cursor-pointer rounded-md px-2 text-[12px] font-medium text-muted-foreground hover:bg-card hover:text-foreground" title="Stop this reply and send this now">Send now</button> : null}
                {i > 0 ? <button type="button" className={act} aria-label="Move up" title="Move up" onClick={() => onChange(queue.map((x, n) => (n === i - 1 ? queue[i] : n === i ? queue[i - 1] : x)))}><ArrowUp /></button> : null}
                <button type="button" className={act} aria-label="Take out of the queue" title="Take out of the queue" onClick={() => onChange(queue.filter((_, n) => n !== i))}><X /></button>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </Surface>
  )
}

/* ---------- a long turn: tell me when it ends ---------- */

const canNotify = () => typeof Notification !== "undefined"
/** Offered while a turn works. Once asked for, the browser's notice speaks when the turn ends in a tab nobody is
 *  looking at; the choice is kept on this device under `storageKey`. */
export function NotifyWhenDone({ state, title, summary, storageKey }: { state: "running" | "done" | "failed"; title: string; summary?: string; storageKey: string }) {
  const kept = () => { try { return localStorage.getItem(storageKey) === "1" } catch { return false } }
  const [on, setOn] = useState(() => kept() && canNotify() && Notification.permission === "granted")
  const [refused, setRefused] = useState(false)
  const was = useRef(state)
  useEffect(() => {
    const before = was.current
    was.current = state
    if (before !== "running" || state === "running" || !on || !canNotify() || Notification.permission !== "granted" || !document.hidden) return
    try { const n = new Notification(state === "failed" ? `${title} failed` : `${title} is done`, { body: summary || undefined, tag: storageKey }); n.onclick = () => { window.focus(); n.close() } } catch {}
  }, [state, on, title, summary, storageKey])
  if (!canNotify()) return null
  const set = (v: boolean) => { setOn(v); try { v ? localStorage.setItem(storageKey, "1") : localStorage.removeItem(storageKey) } catch {} }
  const ask = async () => {
    if (on) return set(false)
    const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission
    if (p === "granted") set(true)
    else setRefused(true)
  }
  let line: ReactNode = "This can take a few minutes"
  if (on) line = "You'll be told when this ends"
  if (refused) line = "Notices are turned off for this site in the browser"
  return (
    <div data-testid="chat-notify" className="inline-flex h-8 items-center gap-2 rounded-full bg-card py-0.5 pr-0.5 pl-3 text-[12.5px] text-muted-foreground shadow-[0_0_0_1px_var(--border)]">
      <span>{line}</span>
      <Pill aria-pressed={on} onClick={() => void ask()}>{on ? <BellRing /> : <Bell />}{on ? "On" : "Notify me"}</Pill>
    </div>
  )
}

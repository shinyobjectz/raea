// Files attached where a person writes (Shane 11-09: "commensts allow me to add attatchements"): the composer's, and a
// comment's on the picture. Each file is written into the project's attachments/ folder as soon as it's picked
// (host/attach.ts); a send asked for before every one is there waits for them, then goes (useSendWhenAttached). In raea's window the paperclip opens the system's dialog
// through the host calls (lib/native.ts pickFiles), since its page's <input type="file"> opens nothing; in a browser
// the page's own file input picks. A comment shows its files under its words: an image as a picture, read back from
// the project (GET /host/attachment), anything else as its name.
import { useEffect, useRef, useState } from "react"
import Paperclip from "~icons/solar/paperclip-linear"
import Close from "~icons/solar/close-circle-linear"
import { hostUrl } from "@/host"
import { cn } from "@/lib/cn"
import { pickFiles } from "@/lib/native"
import { HostImg } from "@/preview/HostImg"
import type { Attachment } from "@/model/types"
import { workspaceNameOf } from "@/model/workspace"

/** A file being attached: its name, then where the host wrote it, or why it couldn't. */
export interface Attached {
  name: string
  path?: string
  error?: string
}

/** The files attached in one box, for `where` (a project's id, or `ws-<workspace>`). */
export function useAttachments(where: string) {
  const [files, setFiles] = useState<Attached[]>([])
  const input = useRef<HTMLInputElement>(null)
  /** Each file written into the project's folder: a browser's File as it is, a file picked in raea's window as base64. */
  const upload = (list: { name: string; body: BodyInit; base64?: boolean }[]) => {
    for (const f of list) {
      setFiles((fs) => [...fs, { name: f.name }])
      const q = new URLSearchParams({ workspace: workspaceNameOf(where), project: where, name: f.name, ...(f.base64 ? { encoding: "base64" } : {}) })
      fetch(`/host/attach?${q}`, { method: "POST", body: f.body })
        .then((r) => (r.ok ? (r.json() as Promise<{ path: string; name: string }>) : r.text().then((t) => Promise.reject(new Error(t || `the host answered ${r.status}`)))))
        .then(
          (r) => setFiles((fs) => fs.map((x) => (x.name === f.name && !x.path && !x.error ? { ...x, path: r.path } : x))),
          (e: Error) => setFiles((fs) => fs.map((x) => (x.name === f.name && !x.path && !x.error ? { ...x, error: e.message } : x))),
        )
    }
  }
  const ready: Attachment[] = files.filter((f) => f.path).map((f) => ({ name: f.name, path: f.path! }))
  return {
    files,
    ready,
    uploading: files.some((f) => !f.path && !f.error),
    /** one couldn't be written: what's sent then is the person's to decide */
    failed: files.some((f) => !!f.error),
    /** the paperclip: the system's dialog in raea's window, the page's own file input in a browser */
    choose: () => void pickFiles(true).then((picked) => (picked === null ? input.current?.click() : upload(picked.map((p) => ({ name: p.name, body: p.base64, base64: true }))))),
    remove: (i: number) => setFiles((fs) => fs.filter((_, j) => j !== i)),
    clear: () => setFiles([]),
    /** the hidden file input the paperclip clicks in a browser */
    picker: (testid: string) => <input ref={input} type="file" multiple className="hidden" onChange={(e) => (upload(Array.from(e.target.files ?? []).map((f) => ({ name: f.name, body: f }))), (e.target.value = ""))} data-testid={testid} />,
  }
}

/** Enter (or Send) while files are still being written: the send is held, and goes as soon as they're all there, with
 *  them; one that failed leaves it held no longer and unsent, for the person to see why. Enter used to do nothing
 *  until then, with no sign it had been pressed (and raea's window writes a file slower than a browser posts one). */
export function useSendWhenAttached(uploading: boolean, failed: boolean, send: () => void) {
  const [held, setHeld] = useState(false)
  const latest = useRef(send)
  latest.current = send
  useEffect(() => {
    if (!held || uploading) return
    setHeld(false)
    if (!failed) latest.current()
  }, [held, uploading, failed])
  return { held, hold: () => setHeld(true) }
}

/** The files attached so far, each with its remove button, a dot while it's being written. */
export function AttachedChips({ files, onRemove, testid, className }: { files: Attached[]; onRemove: (i: number) => void; testid: string; className?: string }) {
  if (!files.length) return null
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)} data-testid={testid}>
      {files.map((f, i) => (
        <span key={`${f.name}-${i}`} className={cn("flex max-w-56 items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs", f.error ? "border-fail/50 text-fail" : "border-line text-ink-2")} title={f.error ?? f.path ?? "Attaching…"}>
          <Paperclip className="size-3 shrink-0 text-ink-4" />
          <span className="truncate">{f.name}</span>
          {!f.path && !f.error && <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />}
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(i)} className="text-ink-4 hover:text-ink">
            <Close className="size-3" />
          </button>
        </span>
      ))}
    </div>
  )
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i

/** Where the page reads a project's attached file. */
export function attachmentUrl(project: string, file: Attachment): string {
  const name = file.path.split(/[\\/]/).pop() ?? file.name
  return hostUrl(`/host/attachment?${new URLSearchParams({ workspace: workspaceNameOf(project), project, name })}`)
}

/** A comment's files under its words: an image as a picture (bigger on a click), anything else as its name. */
export function CommentFiles({ files, project, small }: { files?: Attachment[]; project: string; small?: boolean }) {
  const [big, setBig] = useState<string>()
  if (!files?.length) return null
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="comment-files">
      {files.map((f) =>
        IMAGE.test(f.path) ? (
          <button
            key={f.path}
            type="button"
            onClick={(e) => (e.stopPropagation(), setBig(big === f.path ? undefined : f.path))}
            className={cn("overflow-hidden rounded-md border border-line bg-ground", big === f.path ? "w-full" : small ? "h-14" : "h-20")}
            title={f.name}
            data-testid="comment-file"
          >
            {/* (read through the page's fetch in raea's window, where an <img> of /host/* loaded nothing: HostImg) */}
            <HostImg src={attachmentUrl(project, f)} alt={f.name} className={cn("block", big === f.path ? "w-full" : "h-full w-auto object-cover")} />
          </button>
        ) : (
          <span key={f.path} className="flex max-w-56 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-2xs text-ink-2" title={f.path} data-testid="comment-file">
            <Paperclip className="size-3 shrink-0 text-ink-4" />
            <span className="truncate">{f.name}</span>
          </span>
        ),
      )}
    </div>
  )
}

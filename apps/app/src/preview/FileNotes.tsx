// The notes kept with a file (host/file-notes: the project's .raea notes folder), as the asset page and a
// composition's editor show them: the list, each one handed to an agent, marked done or removed, and the box a new
// one is written in, pinned to the part of the picture picked when there is one (the toolbar's Comment picks it).
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ago } from "@/lib/format";
import { world } from "@/model/data";
import { workspaceNameOf, workspaceOf } from "@/model/workspace";
import { primaryOf } from "@/chat/provider";
import { PickPrimary, useHeld } from "@/chat/PickPrimary";
import { startTask, taskPrompt } from "@/feed/tasks";
import { useSettings } from "@/settings/store";
import Send from "~icons/solar/plain-2-linear";
import type { Picked } from "./stage";

export interface FileNote {
  id: string;
  text: string;
  when: string;
  by: string;
  pin?: {
    part?: string;
    name?: string;
    point?: [number, number, number];
    at?: number;
  };
  done?: boolean;
}

export const post = <T,>(path: string, body: unknown) =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) =>
    r.ok
      ? (r.json() as Promise<T>)
      : r
          .text()
          .then((t) =>
            Promise.reject(new Error(t || `the host answered ${r.status}`)),
          ),
  );

/** A file's notes. `picked`: the part a new note is pinned to; `hint`: the box's placeholder, how a note is written
 *  here (with none yet the list says nothing more: a paragraph on what notes are was cut); `onError`: a note the host
 *  couldn't keep. `list` and `box` are placed by the page (the list scrolls, the box stays). */
export function useFileNotes({
  project,
  rel,
  picked,
  hint,
  onError,
}: {
  project: string;
  rel: string;
  picked: Picked | null;
  hint: string;
  onError?: (message: string) => void;
}) {
  const where = useMemo(
    () => ({ workspace: workspaceNameOf(project), project, path: rel }),
    [project, rel],
  );
  const p = world.projects.find((x) => x.id === project);
  const [notes, setNotes] = useState<FileNote[]>([]);
  const [draft, setDraft] = useState("");
  const [on, setOn] = useState<string | null>(null);
  const [sent, setSent] = useState<Record<string, string>>({});
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    let up = true;
    setNotes([]);
    post<{ notes: FileNote[] }>("/host/file-notes", {
      ...where,
      op: "list",
    }).then(
      (r) => up && setNotes(r.notes),
      () => {},
    );
    return () => void (up = false);
  }, [where]);

  const note = (op: "add" | "remove" | "done", more: Record<string, unknown>) =>
    post<{ notes: FileNote[] }>("/host/file-notes", {
      ...where,
      op,
      ...more,
    }).then(
      (r) => setNotes(r.notes),
      (e: Error) => onError?.(e.message),
    );
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    // with a part picked, the note is pinned to the point picked on it
    const pin = picked?.point
      ? {
          part: picked.key ?? undefined,
          name:
            picked.name ||
            (typeof picked.props?.name === "string"
              ? picked.props.name
              : undefined),
          point: picked.point,
        }
      : undefined;
    void note("add", { note: { text, pin } }).then(() => setDraft(""));
  };
  // a note handed to an agent (PV5): a task in the project's feed, taken at once by what New chat runs on, with where
  // the note is pinned and the file that keeps the notes
  const { settings, setThread } = useSettings();
  // with no AI picked yet (there is no default) the note waits for the pick shown under Notes
  const primary = p ? primaryOf(workspaceOf(p), settings) : undefined;
  const send = (n: FileNote) => {
    if (!p || !primary) return;
    if (!primary.member) return hold(n);
    const where3 = n.pin?.point
      ? ` It is pinned to ${n.pin.name ?? "a part"} at ${n.pin.point.map((x) => x.toFixed(2)).join(", ")} (metres, the model's own space).`
      : n.pin?.at !== undefined
        ? ` It is about the moment ${n.pin.at.toFixed(1)} s.`
        : "";
    const words = `A note on ${rel}: "${n.text}".${where3} The file's notes are kept in the project's .raea notes folder; mark this one done there when it is.`;
    const ws = workspaceOf(p);
    const conn = startTask(
      ws,
      primary.member,
      project,
      words.replace(/\s*\n+\s*/g, " "),
      setThread,
      taskPrompt(words, p.name),
      undefined,
      primary.model,
    );
    setSent((m) => ({ ...m, [n.id]: conn }));
  };
  const { hold, held } = useHeld(!!primary?.member, send);

  // the notes, with no heading: none written yet, nothing shows above the box
  const list = (
    <section
      className={cn("border-t border-line p-4", !notes.length && !held && "hidden")}
      data-testid="asset-notes"
      data-count={notes.length}
    >
      {held && <PickPrimary why="Pick the AI that takes it" className="mb-2 flex flex-wrap items-center gap-1.5 text-2xs text-ink-3" />}
      <ul className="space-y-2">
        {notes.map((n) => (
          <li
            key={n.id}
            onMouseEnter={() => setOn(n.id)}
            onMouseLeave={() => setOn(null)}
            className={cn(
              "rounded-md border px-2.5 py-2",
              on === n.id ? "border-accent/60" : "border-line",
              n.done && "opacity-50",
            )}
            data-testid={`note-${n.id}`}
          >
            <p
              className={cn(
                "text-xs leading-5 text-ink",
                n.done && "line-through",
              )}
            >
              {n.text}
            </p>
            <p className="mt-1 flex items-center gap-2 text-2xs text-ink-4">
              {n.pin?.name && (
                <span className="truncate rounded-sm border border-line px-1 font-mono">
                  {n.pin.name}
                </span>
              )}
              <span>{ago(n.when)}</span>
              {sent[n.id] ? (
                <a
                  href={`#/session/${sent[n.id]}`}
                  onClick={(e) => (
                    e.preventDefault(),
                    (location.hash = `#/session/${sent[n.id]}`)
                  )}
                  className="ml-auto text-accent"
                  data-testid={`note-sent-${n.id}`}
                >
                  With an agent
                </a>
              ) : (
                <button
                  type="button"
                  className="ml-auto hover:text-ink"
                  onClick={() => send(n)}
                  disabled={!p}
                  data-testid={`note-send-${n.id}`}
                >
                  Ask an agent
                </button>
              )}
              <button
                type="button"
                className="hover:text-ink"
                onClick={() => void note("done", { id: n.id })}
              >
                {n.done ? "Reopen" : "Done"}
              </button>
              <button
                type="button"
                className="hover:text-fail"
                onClick={() => void note("remove", { id: n.id })}
              >
                Remove
              </button>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
  // the box as the chat's: Enter adds the note (Shift-Enter a new line), the send key in its corner
  const composer = (
    <div className="space-y-2 border-t border-line p-3">
      {picked?.point && (
        <p className="truncate text-2xs text-ink-3" data-testid="note-pin-to">
          Pinned to {picked.name || "the part picked"}
        </p>
      )}
      <div className="flex items-end gap-2 rounded-md border border-line bg-raised py-1 pr-1 pl-2 focus-within:border-line-strong">
        <textarea
          ref={box}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            add();
          }}
          rows={2}
          placeholder={hint}
          className="min-w-0 flex-1 resize-none bg-transparent py-0.5 text-xs text-ink outline-none placeholder:text-ink-4"
          data-testid="note-input"
        />
        <button
          type="button"
          aria-label="Add note"
          title="Add note (Enter)"
          onClick={add}
          disabled={!draft.trim()}
          className="keycap grid size-7 shrink-0 place-items-center rounded-lg disabled:opacity-40"
          data-kit="primary"
          data-testid="note-add"
        >
          <Send className="size-3.5" />
        </button>
      </div>
    </div>
  );
  return {
    notes,
    /** the note hovered in the list (its pin is lit on the stage) */
    on,
    setOn,
    list,
    composer,
    /** the note box focused, once it is on the page (a panel may be switching to it) */
    focus: () => {
      let n = 0;
      const go = () =>
        box.current
          ? box.current.focus()
          : n++ < 20 && requestAnimationFrame(go);
      go();
    },
    /** words a tool sends into the note being written (a plugin's stage tool) */
    append: (t: string) => {
      setDraft((d) => (d.trim() ? `${d.trim()}\n${t}` : t));
      box.current?.focus();
    },
    /** the notes pinned to points, for the stage to draw */
    pins: notes
      .filter((n) => n.pin?.point && !n.done)
      .map((n) => ({
        id: n.id,
        point: n.pin!.point!,
        label: n.text,
        on: on === n.id,
      })),
  };
}

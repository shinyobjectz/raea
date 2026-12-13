// Your AIs' own settings (raea docs/agents.feature A7): one row per AI signed in on this computer, and a dialog with what
// that AI reports it can be set to (how hard it thinks, its mode, its own switches such as Claude's fast mode), plus
// the environment and extra arguments it starts with. Kept on this computer (host/app-prefs.ts providers), under every
// chat on that AI: the primary, a chat picked in New chat, and agents, which may set their own on top (the editor).
// Connecting an AI happens in Plugins; this only tunes the ones that are.
import { Dialog } from "radix-ui"
import { useState } from "react"
import Close from "~icons/solar/close-circle-linear"
import { argsOf, argsText, envOf, envText, LaunchFields, OptionFields, setLine, type Values } from "@/agent/AgentOptions"
import { savePrefs, useOptions, usePrefs } from "@/chat/models"
import { PROVIDERS } from "@/chat/provider"
import { ProviderMark, useConnected } from "@/chat/RunsOn"
import type { AgentOption, ProviderPrefs } from "@/model/types"
import { Button } from "@/ui/primitives"
import { Group, Row } from "./ui"

const nameOf = (id: string) => PROVIDERS.find((p) => p.id === id)?.name ?? id

export function AIOptions() {
  const connected = useConnected(true)
  const [editing, setEditing] = useState<string>()
  // read every row's defaults again after a save
  const [bump, setBump] = useState(0)
  if (!connected?.length) return null
  return (
    <Group label="Your AIs" testid="agents-ais">
      {connected.map((id) => (
        <AIRow key={id} id={id} bump={bump} onEdit={() => setEditing(id)} />
      ))}
      {editing && <AIDialog id={editing} close={() => setEditing(undefined)} onSaved={() => setBump((n) => n + 1)} />}
    </Group>
  )
}

/** What's set for an AI, in a line: its options, how many environment variables, its arguments. */
const prefsLine = (options: AgentOption[] | undefined, p: ProviderPrefs | undefined) => {
  const env = Object.keys(p?.env ?? {}).length
  return [setLine(options, p?.options), env ? `${env} environment ${env === 1 ? "variable" : "variables"}` : "", argsText(p?.extraArgs)].filter(Boolean).join(" · ")
}

function AIRow({ id, bump, onEdit }: { id: string; bump: number; onEdit: () => void }) {
  const set = prefsLine(useOptions(id), usePrefs(id, bump))
  return (
    <Row icon={<ProviderMark id={id} />} label={nameOf(id)} hint={set || "Its own defaults."} testid={`ai-row-${id}`} text={set}>
      <button type="button" onClick={onEdit} className="h-7 rounded-md px-2 text-xs text-ink-3 hover:bg-hover hover:text-ink" data-testid={`ai-options-${id}`}>
        Options
      </button>
    </Row>
  )
}

function AIDialog({ id, close, onSaved }: { id: string; close: () => void; onSaved: () => void }) {
  const prefs = usePrefs(id)
  const options = useOptions(id)
  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[min(640px,calc(100vh-32px))] w-[min(520px,calc(100vw-16px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-line-strong bg-overlay shadow-[var(--shadow-pop,0_24px_64px_-24px_rgb(0_0_0/0.8))]"
          data-testid="ai-options"
        >
          <header className="flex items-start gap-3 border-b border-line px-5 py-4">
            <span className="mt-0.5 text-ink-3">
              <ProviderMark id={id} />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-sm font-medium">{nameOf(id)}</Dialog.Title>
              <p className="mt-1 text-xs text-ink-3">How every chat on {nameOf(id)} starts, unless an agent sets its own. Chats already running keep theirs until they start again.</p>
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink">
                <Close className="size-4" />
              </button>
            </Dialog.Close>
          </header>
          {prefs && options ? (
            <Form id={id} prefs={prefs} options={options} close={close} onSaved={onSaved} />
          ) : (
            <p className="px-5 py-6 text-xs text-ink-4" data-testid="ai-options-asking">
              Asking {nameOf(id)} what it offers…
            </p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Form({ id, prefs, options, close, onSaved }: { id: string; prefs: ProviderPrefs; options: AgentOption[]; close: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Values>(() => ({ ...prefs.options }))
  const [env, setEnv] = useState(() => envText(prefs.env))
  const [args, setArgs] = useState(() => argsText(prefs.extraArgs))
  const [error, setError] = useState<string>()
  const bad = envOf(env).bad
  const save = async () => {
    if (bad.length) return
    try {
      await savePrefs(id, { options: values, env: envOf(env).env, extraArgs: argsOf(args) })
      onSaved()
      close()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
        <OptionFields options={options} values={values} onChange={setValues} testid="ai-option" />
        <details open={!!(prefs.env || prefs.extraArgs)}>
          <summary className="cursor-pointer text-2xs font-medium text-ink-4 select-none hover:text-ink-2">How it starts</summary>
          <div className="pt-3">
            <LaunchFields env={env} args={args} onEnv={setEnv} onArgs={setArgs} testid="ai-launch" envError={bad.length ? `Not NAME=value: ${bad[0]}` : undefined} />
          </div>
        </details>
      </div>
      {error && (
        <p role="alert" className="mx-5 mb-3 rounded-md border border-fail/40 bg-fail-soft px-3 py-2 text-xs text-fail" data-testid="form-error">
          {error}
        </p>
      )}
      <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={!!bad.length} data-testid="ai-options-save">
          Save
        </Button>
      </footer>
    </form>
  )
}

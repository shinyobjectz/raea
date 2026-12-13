// An AI's own settings, drawn from what it reports (raea docs/agents.feature A7, Shane 11-12: "acp allows us to adjust
// provider/harness specific options"). ACP session config options come with a category: how much it thinks
// (thought_level), its mode, and model settings of its own (Claude's fast, ultracode). Each is a row here with "Default"
// first, so nothing is changed until the person changes it, and no AI needs code of its own. Used by an AI's defaults
// (settings/AIOptions.tsx) and by the agent editor, where the default is the AI's.
// Never offered here: the model, which is picked where a chat or an agent is (chat/RunsOn.tsx, the editor's Model).
import type { ReactNode } from "react"
import { cn } from "@/lib/cn"
import type { AgentOption } from "@/model/types"
import { control } from "@/ui/form/Field"

export type Values = Record<string, string | boolean>

const SECTIONS: { title: string; has: (o: AgentOption) => boolean }[] = [
  { title: "Thinking", has: (o) => o.category === "thought_level" },
  { title: "Mode", has: (o) => o.category === "mode" },
  { title: "More", has: (o) => o.category !== "thought_level" && o.category !== "mode" && o.category !== "model" },
]

/** A value as the AI names it. */
export const valueName = (o: AgentOption, v: string | boolean | undefined) => (v === undefined ? "" : o.type === "boolean" ? (v ? "On" : "Off") : (o.choices?.find((c) => c.value === v)?.name ?? String(v)))

/** What's set, in a line ("Effort Max · Fast mode On"), or undefined when everything is the default. */
export function setLine(options: AgentOption[] | undefined, values: Values | undefined): string | undefined {
  const parts = Object.entries(values ?? {}).map(([id, v]) => {
    const o = options?.find((x) => x.id === id)
    return o ? `${o.name} ${valueName(o, v)}` : `${id} ${String(v)}`
  })
  return parts.length ? parts.join(" · ") : undefined
}

/**
 * Every option the AI has but its model. `under` is what a row falls back to when left on Default: the AI's own value
 * when unset, or the defaults the person gave the AI (named `underName`, "Claude") for an agent.
 */
export function OptionFields({ options, values, onChange, under, underName, testid }: { options: AgentOption[]; values: Values; onChange: (v: Values) => void; under?: Values; underName?: string; testid: string }) {
  const shown = options.filter((o) => o.category !== "model")
  if (!shown.length)
    return (
      <p className="text-2xs text-ink-4" data-testid={`${testid}-none`}>
        It reports no settings of its own beyond its model.
      </p>
    )
  const set = (id: string, v: string | boolean | undefined) => {
    const next = { ...values }
    if (v === undefined) delete next[id]
    else next[id] = v
    onChange(next)
  }
  return (
    <div className="space-y-4" data-testid={testid}>
      {SECTIONS.map((s) => {
        const these = shown.filter(s.has)
        if (!these.length) return null
        return (
          <div key={s.title} className="space-y-2">
            {/* no heading over a lone row that already says it ("Mode") */}
            {!(these.length === 1 && these[0].name === s.title) && <h4 className="text-2xs font-medium text-ink-4">{s.title}</h4>}
            {these.map((o) => {
              const fallback = under?.[o.id] ?? o.current
              const by = under?.[o.id] !== undefined && underName ? `${underName}'s: ` : "its own: "
              const v = values[o.id]
              const key = v === undefined ? "" : typeof v === "boolean" ? (v ? "true" : "false") : v
              return (
                <Row key={o.id} label={o.name} hint={o.description}>
                  <select
                    value={key}
                    onChange={(e) => set(o.id, e.target.value === "" ? undefined : o.type === "boolean" ? e.target.value === "true" : e.target.value)}
                    className={cn(control, "h-8 w-52")}
                    aria-label={o.name}
                    data-testid={`${testid}-${o.id}`}
                  >
                    <option value="">{`Default (${by}${valueName(o, fallback)})`}</option>
                    {o.type === "boolean" ? (
                      <>
                        <option value="true">On</option>
                        <option value="false">Off</option>
                      </>
                    ) : (
                      o.choices?.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.group ? `${c.group}: ${c.name}` : c.name}
                        </option>
                      ))
                    )}
                  </select>
                </Row>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <span className="block text-xs text-ink-2">{label}</span>
        {hint && (
          <span className="block truncate text-2xs text-ink-4" title={hint}>
            {hint}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

/** Environment as the person writes it: one NAME=value a line. */
export const envText = (env: Record<string, string> | undefined) => Object.entries(env ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")

/** The environment a text names, and the lines that aren't NAME=value. */
export function envOf(text: string): { env: Record<string, string>; bad: string[] } {
  const env: Record<string, string> = {}
  const bad: string[] = []
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (m) env[m[1]] = m[2]
    else bad.push(line)
  }
  return { env, bad }
}

/** Arguments as written, split on spaces, with "quoted words" kept whole. */
export const argsOf = (text: string) => [...text.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2])
export const argsText = (args: string[] | undefined) => (args ?? []).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")

/** How it's started: environment and extra arguments. `noArgs` for a command of your own, whose arguments are in it. */
export function LaunchFields({ env, args, onEnv, onArgs, testid, envError, noArgs }: { env: string; args: string; onEnv: (t: string) => void; onArgs: (t: string) => void; testid: string; envError?: string; noArgs?: boolean }) {
  return (
    <div className="space-y-3" data-testid={testid}>
      <label className="block space-y-1.5">
        <span className="block text-xs text-ink-2">Environment</span>
        <textarea
          rows={3}
          value={env}
          onChange={(e) => onEnv(e.target.value)}
          placeholder={"ANTHROPIC_BASE_URL=https://…\nMAX_THINKING_TOKENS=64000"}
          spellCheck={false}
          className={cn(control, "resize-y py-1.5 font-mono text-2xs leading-5")}
          aria-invalid={envError ? true : undefined}
          data-testid={`${testid}-env`}
        />
        {envError ? <span className="block text-2xs text-fail">{envError}</span> : <span className="block text-2xs text-ink-4">One NAME=value a line, added to the keys you gave raea for it.</span>}
      </label>
      {!noArgs && (
        <label className="block space-y-1.5">
          <span className="block text-xs text-ink-2">Extra arguments</span>
          <input value={args} onChange={(e) => onArgs(e.target.value)} placeholder="--verbose" spellCheck={false} className={cn(control, "h-8 font-mono text-2xs")} data-testid={`${testid}-args`} />
          <span className="block text-2xs text-ink-4">Added to the command that starts it.</span>
        </label>
      )}
    </div>
  )
}

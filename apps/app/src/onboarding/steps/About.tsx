import { useState } from "react"
import { COPY } from "../copy"
import { Choice, Frame } from "../Frame"
import type { Answers, Makes } from "../state"

// About you (raea docs/onboarding.feature OB1): four questions as large choices, each saying what it changes, all
// skippable; then how they heard, for attribution only. What's picked is saved as it's picked, so quitting keeps it.

const c = COPY.about

// A group labelled by its question (role=group, as a fieldset is): Blitz lays a fieldset's <legend> out as a flex item,
// where Chrome keeps it out of the flex flow, so the legend's gap differed by 8 pt (docs/onboarding.feature OB-3 notes).
function Question({ id, label, hint, children }: { id: string; label: string; hint: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-labelledby={`onb-q-${id}`} aria-describedby={`onb-q-${id}-hint`} className="flex flex-col gap-1">
      <p id={`onb-q-${id}`} className="text-sm font-medium text-ink">{label}</p>
      <p id={`onb-q-${id}-hint`} className="text-xs text-ink-3">{hint}</p>
      <div className="flex flex-wrap gap-2 pt-1.5">{children}</div>
    </div>
  )
}

const field = "h-9 w-full rounded-lg border border-line-strong bg-raised px-3 text-sm text-ink placeholder:text-ink-4 focus:border-accent focus:outline-none"

export function About({ answers, change, next, back, skip }: { answers: Answers; change: (a: Answers) => void; next: () => void; back?: () => void; skip: () => void }) {
  const [a, setA] = useState<Answers>(answers)
  const set = (p: Answers) => {
    const n = { ...a, ...p }
    setA(n)
    change(p)
  }
  const makes = a.makes ?? []
  const toggle = (m: Makes) => set({ makes: makes.includes(m) ? makes.filter((x) => x !== m) : [...makes, m] })
  return (
    <Frame step="about" title={c.title} body={c.body} action={{ label: c.save, run: next }} back={back} skip={skip} wide>
      <div className="flex flex-col gap-6">
        <Question id="makes" label={c.makes.label} hint={c.makes.hint}>
          {(Object.keys(c.makes.options) as Makes[]).map((k) => (
            <Choice key={k} testid={`onb-makes-${k}`} on={makes.includes(k)} label={c.makes.options[k]} onClick={() => toggle(k)} />
          ))}
        </Question>
        <Question id="for" label={c.for.label} hint={c.for.hint}>
          {(Object.keys(c.for.options) as NonNullable<Answers["for"]>[]).map((k) => (
            <Choice key={k} testid={`onb-for-${k}`} on={a.for === k} label={c.for.options[k]} onClick={() => set({ for: a.for === k ? undefined : k })} />
          ))}
        </Question>
        <Question id="team" label={c.team.label} hint={c.team.hint}>
          {(Object.keys(c.team.options) as NonNullable<Answers["team"]>[]).map((k) => (
            <Choice key={k} testid={`onb-team-${k}`} on={a.team === k} label={c.team.options[k]} onClick={() => set({ team: a.team === k ? undefined : k })} />
          ))}
        </Question>
        {/* the two optional fields side by side: each says what it's for under it */}
        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">{c.site.label}</span>
            <input data-testid="onb-site" className={field} placeholder={c.site.placeholder} value={a.site ?? ""} onChange={(e) => set({ site: e.target.value })} inputMode="url" autoCapitalize="off" spellCheck={false} />
            <span className="text-xs text-ink-3">{c.site.hint}</span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-ink">{c.source.label}</span>
            <input data-testid="onb-source" className={field} value={a.source ?? ""} onChange={(e) => set({ source: e.target.value })} />
          </label>
        </div>
      </div>
    </Frame>
  )
}

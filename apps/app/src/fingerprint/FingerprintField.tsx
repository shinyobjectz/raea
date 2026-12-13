// A project's fingerprint, set where the project is set (Shane 11-15: "the fingerprints tab or button in the right
// panel needs to move out of there. I think that's a project setting ... if I create a project, I can set a
// fingerprint"): Edit project and New project pick one of the person's fingerprints to keep with the project
// (host/fingerprint.ts keep: committed with its folder, so the team's raea judges its pieces with it too; docs/
// fingerprint.feature FP8a, FP14e). Unpicked, the project is judged by what `raea fingerprint which` finds, which the
// field names with why. Nothing shows before the person has a fingerprint.
import { useEffect, useState } from "react"
import Check from "~icons/solar/check-read-linear"
import { workspaceNameOf } from "@/model/workspace"
import { host } from "@/settings/ui"
import { cn } from "@/lib/cn"
import type { Judge } from "./types"

type Mine = { name: string; about?: string }

/** Keeps one of the person's fingerprints with a project (its folder must be there). */
export const keepFingerprint = (project: string, fp: string) => host<Judge | null>("/host/fingerprint", { op: "keep", fp, place: "project", workspace: workspaceNameOf(project), project })

/** The person's fingerprints as chips, the one picked marked; for a project that's there, what judges it now and why. */
export function FingerprintField({ project, value, onChange, testid }: { project?: string; value: string | undefined; onChange: (fp: string | undefined) => void; testid: string }) {
  const [mine, setMine] = useState<Mine[]>([])
  const [judge, setJudge] = useState<Judge | null>(null)
  useEffect(() => {
    let live = true
    host<Mine[]>("/host/fingerprint", { op: "list" }).then((m) => live && setMine(m ?? []), () => {})
    if (project) host<Judge | null>("/host/fingerprint", { op: "which", workspace: workspaceNameOf(project), project }).then((j) => live && setJudge(j), () => {})
    return () => {
      live = false
    }
  }, [project])
  if (!mine.length) return null
  // the one it's judged by now, when it's kept with this project
  const kept = judge?.level === "project" ? judge.name : undefined
  const picked = value ?? kept
  return (
    <div className="flex flex-col gap-1.5" data-testid={testid}>
      <span className="text-xs text-ink-2">Fingerprint</span>
      <div role="radiogroup" aria-label="Fingerprint" className="flex flex-wrap gap-1.5">
        {mine.map((m) => (
          <button
            key={m.name}
            type="button"
            role="radio"
            aria-checked={picked === m.name}
            title={m.about}
            onClick={() => onChange(picked === m.name && m.name !== kept ? undefined : m.name)}
            className={cn("flex h-8 items-center gap-1.5 rounded-md border border-line px-2 text-xs text-ink-3 transition-colors duration-150 hover:border-line-strong hover:text-ink", picked === m.name && "border-accent/60 bg-selected text-ink")}
            data-testid={`${testid}-${m.name}`}
          >
            {picked === m.name && <Check className="size-3.5" />}
            {m.name}
          </button>
        ))}
      </div>
      <span className="text-2xs text-ink-4" data-testid={`${testid}-why`}>
        {picked ? "Kept with the project's folder, so your team's raea judges its pieces with it too" : judge ? `Judged by ${judge.name}: ${judge.why}` : "Judged by your own until one is picked"}
      </span>
    </div>
  )
}

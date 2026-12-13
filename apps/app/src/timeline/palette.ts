// What the editor offers by name (raea docs/timeline.feature TL11a): raea's easings, speed curves and transitions,
// then what each approved, enabled plugin adds in its manifest, then the curves saved in the timeline's workspace (TL5c).
import { useMemo } from "react"
import { useInstalled } from "@/plugins/installed"
import { useSavedCurves } from "./curves"
import { palette, readAdds } from "./sdk"

export function usePalette() {
  const { plugins } = useInstalled()
  const { saved } = useSavedCurves()
  return useMemo(() => palette([...plugins.filter((p) => p.approved && p.enabled && !p.problems?.length).flatMap((p) => (p.manifest?.timeline ? [readAdds(p.manifest.timeline).adds] : [])), { eases: saved }]), [plugins, saved])
}

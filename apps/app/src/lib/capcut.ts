// A render's composition to CapCut (host/capcut.ts, raea integrations/capcut/specs/capcut.feature CC2), from a feed card's Export menu or
// the CapCut button on a render's page (Shane 11-11: "need ways to export to capcut"). The export renders the
// composition three ways, which takes a while: the window says so while it works and where the draft went when it's
// done, and a notification says so too when raea is in the background.
import { notify } from "@/lib/native"
import { tell } from "@/menus/ObjectMenu"

export interface CapcutDraft {
  name: string
  dir: string
  listed: boolean
  notes: string[]
}

const working = new Set<string>()

/** Exports `source` (a .tsx on the host) as a CapCut draft; the draft, or null when it wasn't made (said why). */
export async function exportToCapcut(source: string, title: string): Promise<CapcutDraft | null> {
  if (working.has(source)) {
    tell(`Already exporting “${title}” to CapCut`)
    return null
  }
  working.add(source)
  tell(`Exporting “${title}” to CapCut…`, 0)
  try {
    const r = await fetch("/host/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "capcut", source }) })
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be exported")
    const d = (await r.json()) as CapcutDraft
    const said = d.listed ? `In CapCut: “${d.name}” is in its projects, ready on the timeline` : `“${d.name}” is in CapCut's projects folder, but not on its list: open it from there`
    tell(d.notes.length ? `${said} (${d.notes.length} ${d.notes.length === 1 ? "thing shows" : "things show"} differently there)` : said, 8000)
    if (document.hidden) void notify("Exported to CapCut", d.name)
    return d
  } catch (e) {
    tell(`CapCut: ${(e as Error).message}`, 10000)
    return null
  } finally {
    working.delete(source)
  }
}

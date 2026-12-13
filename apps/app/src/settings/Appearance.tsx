// Settings › Appearance (11-26, one Settings): the theme, interface sounds, the notes beside every item, and picking
// parts in rendered videos. Each is kept where it always was (the settings store, the host), so nobody's choice resets.
import { useEffect, useState } from "react"
import PaletteIcon from "~icons/solar/palette-linear"
import SoundIcon from "~icons/solar/volume-loud-linear"
import NotesIcon from "~icons/solar/notes-linear"
import CursorIcon from "~icons/solar/cursor-square-linear"
import { setSounds } from "@/hardware/sound"
import { Segmented } from "@/ui/primitives"
import { osWords } from "@/lib/machine"
import { useSettings } from "./store"
import { host, Row, SetSwitch } from "./ui"

export function Appearance() {
  const { settings, set } = useSettings()
  return (
    <div className="set" data-testid="settings-appearance">
      <Row icon={<PaletteIcon />} label="Theme" hint={osWords("System follows this Mac")} testid="general-scheme" q="light dark mode colour">
        <Segmented
          label="Theme"
          testid="general-scheme"
          value={settings.scheme ?? "system"}
          options={[
            { value: "system", label: "System" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          onChange={(v) => set("scheme", v)}
        />
      </Row>
      <Row icon={<SoundIcon />} label="Interface sounds" hint="Buttons click as you press them. Films always play." testid="general-sounds" q="sound click audio">
        <SetSwitch
          checked={settings.sounds !== false}
          // set before the switch sounds, so turning it on is heard and turning it off isn't
          onChange={(on) => (setSounds(on), set("sounds", on))}
          label="Interface sounds"
          testid="general-sounds-switch"
        />
      </Row>
      <Row icon={<NotesIcon />} label="Notes beside every item" hint="N shows or hides them" testid="general-notes-row" q="notes rail">
        <SetSwitch checked={settings.notesRail} onChange={(on) => set("notesRail", on)} label="Notes beside every item" testid="general-notes" />
      </Row>
      <PickParts />
    </div>
  )
}

/** Pick parts in rendered videos (was "Selectable layers", raea docs/review.feature R2c): a setting of this computer's
 *  host, read by every render it makes. Off with a raea that can't write layers yet, saying so. */
function PickParts() {
  const [state, setState] = useState<{ on: boolean; known: boolean }>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    host<{ on: boolean; known: boolean }>("/host/desk", { op: "layers" }).then(setState, (e: Error) => setError(e.message))
  }, [])
  // as the host has it: the switch moves when the host has kept the change
  const change = (on: boolean) => host<{ on: boolean; known: boolean }>("/host/desk", { op: "layers", on }).then(setState, (e: Error) => setError(e.message))
  const hint = error ?? (state && !state.known ? "The next update of raea brings this" : "Select (P) picks any 3D part or text. Renders take a little longer.")
  return (
    <Row icon={<CursorIcon />} label="Pick parts in rendered videos" hint={hint} tone={error ? "fail" : undefined} testid="general-layers" q="selectable layers select">
      {state && <SetSwitch checked={state.on && state.known} onChange={change} disabled={!state.known} label="Pick parts in rendered videos" testid="general-layers-switch" />}
    </Row>
  )
}

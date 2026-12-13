// <Hardware> (docs/hardware.feature HW2c): the app's one root for the kit. It keeps the sounds in step with Settings ›
// General › Interface sounds (HW4a), plays a key's sounds from its `data-kit` going down and coming up (pointer, or
// Space and Enter), pops when a dialog, menu or list opens over the page, clicks as text is typed where a field asks
// for it (`data-kit-type`), and shows the kit's focus ring only while the keyboard moves focus. It draws nothing.
import { useEffect, type ReactNode } from "react"
import { useSettings } from "@/settings/store"
import { setSounds, sound, type Voice } from "./sound"

// the keys <Hardware> plays: going down, coming up (a switch, a latch, a selector and the rest play their own)
const PRESS: Record<string, [Voice, Voice]> = { key: ["down", "up"], primary: ["primary", "primaryUp"] }
// what opens over the page: Radix's dialogs, menus and selects (a tooltip is no popup)
const POPUP = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]'

// by what an element can do, not instanceof: raea's window has its own element classes (sdk/ui's dom)
const closest = (t: EventTarget | null, sel: string) => ((t as Element | null)?.closest?.(sel) as HTMLElement | null | undefined) ?? null
const isPopup = (n: Node) => !!(n as Element).matches?.(POPUP) || !!(n as Element).querySelector?.(POPUP)

export function Hardware({ children }: { children: ReactNode }) {
  const on = useSettings().settings.sounds !== false
  useEffect(() => setSounds(on), [on])

  useEffect(() => {
    const root = document.documentElement
    let held: HTMLElement | null = null
    const press = (el: HTMLElement | null) => {
      const v = el && PRESS[el.getAttribute("data-kit") ?? ""]
      if (!el || !v || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return
      held = el
      el.setAttribute("data-down", "")
      sound(v[0])
    }
    const release = () => {
      if (!held) return
      const v = PRESS[held.getAttribute("data-kit") ?? ""]
      held.removeAttribute("data-down")
      held = null
      if (v) sound(v[1])
    }
    const pointerdown = (e: PointerEvent) => {
      root.removeAttribute("data-keys")
      if (e.button === 0) press(closest(e.target, "[data-kit]"))
    }
    const keydown = (e: KeyboardEvent) => {
      if (e.key === "Tab" || e.key.startsWith("Arrow")) root.setAttribute("data-keys", "")
      if (e.repeat) return
      if (e.key === " " || e.key === "Enter") press(closest(document.activeElement, "[data-kit]"))
      if (e.metaKey || e.ctrlKey || !closest(e.target, "[data-kit-type]")) return
      if (e.key === " ") sound("space")
      else if (e.key === "Enter" || e.key === "Backspace") sound("enter")
      else if (e.key.length === 1) sound("key")
    }
    const keyup = (e: KeyboardEvent) => (e.key === " " || e.key === "Enter") && release()
    const popups = new MutationObserver((records) => {
      const opened = records.some((r) => Array.from(r.addedNodes).some(isPopup))
      const closed = records.some((r) => Array.from(r.removedNodes).some(isPopup))
      if (opened) sound("pop")
      else if (closed) sound("close")
    })
    popups.observe(document.body, { childList: true })
    document.addEventListener("pointerdown", pointerdown, true)
    window.addEventListener("pointerup", release, true)
    window.addEventListener("pointercancel", release, true)
    window.addEventListener("keydown", keydown, true)
    window.addEventListener("keyup", keyup, true)
    return () => {
      popups.disconnect()
      document.removeEventListener("pointerdown", pointerdown, true)
      window.removeEventListener("pointerup", release, true)
      window.removeEventListener("pointercancel", release, true)
      window.removeEventListener("keydown", keydown, true)
      window.removeEventListener("keyup", keyup, true)
    }
  }, [])

  return children
}

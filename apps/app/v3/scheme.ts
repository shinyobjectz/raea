// raea.app v3's light and dark (docs/app-v3.md): the scheme the person picked in Settings (the system's until they do),
// told to the window (the Tauri shell's window.scheme: src-tauri/src/native.rs), and what the dashboard writes as inline colours turned with it. Its
// stylesheets have dark twins (dark.ts).
export type Pick = "system" | "light" | "dark"

const dark = matchMedia("(prefers-color-scheme: dark)")

/** the window's scheme set: "system" follows the Mac's */
export function pickScheme(pick: Pick | undefined) {
  const engine = (globalThis as { __raea_engine?: { call(name: string, args?: unknown): Promise<unknown> } }).__raea_engine
  // (a window that has no such call stays light)
  engine?.call("window.scheme", { pick: pick ?? "system" }).catch(() => {})
}

/** the brand as the dashboard sets it (sheet.js setBrand), for a dark page: one too dark to see there is ink, as a
 *  workspace with no colour of its own has */
export function darkBrand(brand: string): Record<string, string> | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(brand)
  if (!m) return null
  const [r, g, b] = m.slice(1).map((x) => Number.parseInt(x, 16) / 255)
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
  if (l < 0.3 && Math.max(r, g, b) - Math.min(r, g, b) < 0.15) return { "--brand": "#f2f1ee", "--brand-fill": "#f2f1ee", "--on-brand": "#141416", "--brand-ink": "#f2f1ee" }
  // its own colour: its button as it is, its ink the colour itself
  return { "--brand-ink": brand }
}

const BRAND = ["--brand", "--brand-fill", "--on-brand", "--brand-ink"]

/** follows the scheme from here on */
export function installScheme(pick: Pick | undefined) {
  pickScheme(pick)
  const style = document.documentElement.style
  const set = style.setProperty.bind(style)
  const given: Record<string, string> = {}
  const apply = () => {
    const turned = (dark.matches && given["--brand"] && darkBrand(given["--brand"])) || {}
    for (const n of BRAND) if (given[n]) set(n, (turned as Record<string, string>)[n] ?? given[n])
  }
  style.setProperty = (n: string, v: string | null, p?: string) => {
    if (!BRAND.includes(n)) return set(n, v, p)
    given[n] = String(v)
    if (n === "--brand-ink") apply()
    else set(n, v, p)
  }
  dark.addEventListener("change", apply)
}

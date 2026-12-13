// The board's component library: every menu, dialog and toast comes from here, so they look and behave the same.
//   openMenu(items, at)          a menu at a point ({x, y}) or under an element ({anchor})
//   contextMenu(root, resolve)   right-click, the context-menu key, Shift+F10 and a touch long-press open resolve(target)'s
//                                items; resolve returns null to leave the browser's own menu (text fields, selected text)
//   dropdown(button, items)      a button that opens a menu under itself
//   ask, choose, form            a confirm, option cards, a short form: steps on the one sheet (sheet.js), re-exported
//   select({...}), pick(...)     the dropdown (select.js): searchable, keys, icons, groups, multi, synced lists
//   toast(text)                  a short note at the bottom
//   logo(app, size)              a tool's colour logo (Composio's SVGs; the API's /logo/ for the few Composio lacks)
// Option lists (choose, form's choice/multi) take an icon: HTML shown before the label (a logo(), a head).
// Menus keep one order everywhere: open / view; the thing's own actions (approve, run, pause); edit (edit, rename,
// look); copy (one "Copy" submenu once there are two or more); go to (related places); and delete last, on its own,
// in red. Every row has an icon: the item's own, or one read from its words (GUESS).
// An item: { label, icon (a PATHS name or HTML), onSelect, kbd?, checked?, danger?, disabled?, hidden?, items? (a submenu) } or "-" (a separator).
// There is no native <select> anywhere: a choice of more than five options is select.js's dropdown, fewer stay chips.
import { select as dropdownSelect, pick } from "/select.js"
export { dropdownSelect as select, pick }
export { ask, choose, form, flow } from "/sheet.js"
/** past this many options a choice is a dropdown rather than a row of chips */
export const CHIPS_UP_TO = 5

const CSS = `
.ui-menu { position: fixed; z-index: 1000; min-width: 200px; max-width: 320px; max-height: calc(100vh - 16px); overflow-y: auto;
  background: var(--card, #fff); border: 1px solid var(--line, #e6e5e1); border-radius: 10px; padding: 4px;
  box-shadow: 0 2px 4px rgba(20,20,22,.05), 0 18px 40px -12px rgba(20,20,22,.3);
  font: 400 13.5px/1.3 var(--sans, ui-sans-serif, system-ui, sans-serif); color: var(--ink, #141416);
  opacity: 0; transform: scale(.97); transform-origin: var(--ui-origin, top left); transition: opacity .12s, transform .12s cubic-bezier(.16,1,.3,1); }
.ui-menu.on { opacity: 1; transform: none; }
.ui-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 10px 7px 8px; border: 0; background: none;
  border-radius: 6px; text-align: left; cursor: default; color: inherit; font: inherit; outline: none; }
.ui-item:focus, .ui-item[aria-expanded="true"] { background: var(--col, #f1efea); }
.ui-item[data-danger]:focus { background: var(--bad-soft, #fde8e6); color: var(--bad, #b42318); }
.ui-item[data-danger] { color: var(--bad, #b42318); }
.ui-item[aria-disabled="true"] { color: var(--ink-4, #a9a8ae); }
.ui-item[aria-disabled="true"]:focus { background: none; }
.ui-check { width: 14px; flex: none; text-align: center; color: var(--ink, #141416); }
.ui-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-kbd { color: var(--ink-3, #75747b); font-size: 12px; font-variant-numeric: tabular-nums; }
.ui-sub { color: var(--ink-3, #75747b); }
.ui-sep { height: 1px; background: var(--line, #ecebe6); margin: 4px 6px; }
.ui-mi-ic { display: inline-flex; width: 18px; justify-content: center; margin-right: 9px; color: var(--ink-3, #75747b); flex: none; }
.ui-item[data-danger] .ui-mi-ic { color: inherit; }
.ui-item:hover .ui-mi-ic, .ui-item:focus .ui-mi-ic { color: inherit; }
.ui-ico { flex: none; }
.ui-logo { flex: none; display: inline-block; vertical-align: middle; object-fit: contain; border-radius: 4px; }
.ui-logo-l { display: inline-grid; place-items: center; background: var(--col, #ecebe6); color: var(--ink-2, #44434a); font-weight: 600; }
.ui-logo-s { display: inline-grid; place-items: center; flex: none; border-radius: 50%; }
.ui-ic { display: inline-flex; align-items: center; margin-right: 7px; vertical-align: -3px; }
.ui-toast { position: fixed; inset: auto auto 22px 50%; margin: 0; border: 0; overflow: visible; bottom: 22px; left: 50%; transform: translate(-50%, 20px); background: #141416; color: #fff; padding: 10px 16px;
  border-radius: 10px; font: 400 13.5px/1.3 var(--sans, system-ui); opacity: 0; transition: .25s cubic-bezier(.16,1,.3,1); z-index: 1100; pointer-events: none; }
.ui-toast.on { opacity: 1; transform: translate(-50%, 0); }
.ui-toast-undo { margin-left: 14px; padding: 0; border: 0; background: none; color: #fff; font: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; pointer-events: auto; }
`
let styled = false
function style() {
  if (styled) return
  styled = true
  const s = document.createElement("style")
  s.textContent = CSS
  document.head.append(s)
}


/* ---------- icons: Lucide's shapes (ISC), one 2px stroke, the studio's family ---------- */

const PATHS = {
  pin: "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
  pinoff: "M2 2l20 20M12 17v5M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h12M15 9.34V6h1a2 2 0 0 0 0-4H7.89",
  archive: "M3 4h18a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4",
  laptop: "M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16",
  help: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  panel: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM15 3v18",
  external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  plus: "M5 12h14M12 5v14",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
  webhook: "M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2M6 17l3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06M12 6l3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8",
  workflow: "M4.5 3h3A1.5 1.5 0 0 1 9 4.5v3A1.5 1.5 0 0 1 7.5 9h-3A1.5 1.5 0 0 1 3 7.5v-3A1.5 1.5 0 0 1 4.5 3zM16.5 15h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3a1.5 1.5 0 0 1 1.5-1.5zM9 6h4a3 3 0 0 1 3 3v6",
  edit: "M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z",
  rename: "M4 7V4h16v3M9 20h6M12 4v16",
  trash: "M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  copy: "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2",
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  check: "M20 6 9 17l-5-5",
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  again: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5",
  stop: "M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
  pause: "M8 5v14M16 5v14",
  play: "M6 4l14 8-14 8z",
  search: "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM21 21l-4.3-4.3",
  refresh: "M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5",
  gear: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  arrow: "M5 12h14M12 5l7 7-7 7",
  "arrow-up": "M12 19V5M5 12l7-7 7 7",
  terminal: "m4 17 6-6-6-6M12 19h8",
  globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z",
  board: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 3v18M15 3v18",
  form: "M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9 8h6M9 12h6M9 16h3",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6",
  user: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  building: "M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18zM6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4",
  bot: "M12 8V4H8M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM2 14h2M20 14h2M15 13v2M9 13v2",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z",
  palette: "M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2a2 2 0 0 0-1 3.7A1.6 1.6 0 0 1 14 22zM7.5 10.5h.01M12 7.5h.01M16.5 10.5h.01",
  sparkles: "M12 3l1.9 5.8L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.2zM19 3v4M21 5h-4",
  // Ideate (voicebox.js): a spark, for the place a thing to make or do starts (11-25; it was the waveform while Ideate
  // was a voice only)
  ideate: "M12 3c.7 4.9 3.4 7.6 9 9-5.6 1.4-8.3 4.1-9 9-.7-4.9-3.4-7.6-9-9 5.6-1.4 8.3-4.1 9-9z",
  // a voice's waveform
  waveform: "M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4",
  fingerprint: "M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  wallet: "M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4",
  gauge: "M12 14l4-4M3.34 19a10 10 0 1 1 17.32 0",
  power: "M12 2v10M18.4 6.6a9 9 0 1 1-12.77.04",
  plug: "M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z",
  briefcase: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
  key: "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4zM16.5 7.5h.01",
  claude: "M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4",
  models: "M8 3v2M16 3v2M8 19v2M16 19v2M3 8h2M3 16h2M19 8h2M19 16h2M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM9.5 9.5h5v5h-5z",
  gemini: "M12 3c.6 4.8 4.2 8.4 9 9-4.8.6-8.4 4.2-9 9-.6-4.8-4.2-8.4-9-9 4.8-.6 8.4-4.2 9-9Z",
  // Codex (OpenAI's coding agent): a terminal's prompt in a hexagon, not OpenAI's own mark
  openai: "M12 2.5 20.2 7.25v9.5L12 21.5l-8.2-4.75v-9.5zM8.5 10l2.5 2-2.5 2M12.5 15h3",
  send: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
  chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z",
  clock: "M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z",
  image: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM21 15l-5-5L5 21M10 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
  folder: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z",
  layers: "M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  hand: "M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15",
  more: "M6 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM20 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0z",
  dot: "M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  back: "M15 18l-6-6 6-6",
  close: "M18 6 6 18M6 6l12 12",
  chev: "M9 18l6-6-6-6",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  share: "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13",
}
/** each model provider a workspace signs in to (Settings › Models; harness/claude.ts Provider): its icon and the agent's name */
export const PROVIDERS = { claude: { icon: "claude", name: "Claude" }, google: { icon: "gemini", name: "Gemini" }, openai: { icon: "openai", name: "Codex" } }
export const providerOf = (p) => PROVIDERS[p] ?? PROVIDERS.claude
/** an icon as an <svg> (a name from PATHS; HTML passes through) */
/** Claude's own mark, in its colour (Anthropic's spark), wherever the dashboard names Claude */
const CLAUDE_D = "m50.228 170.321l50.357-28.257l.843-2.463l-.843-1.361h-2.462l-8.426-.518l-28.775-.778l-24.952-1.037l-24.175-1.296l-6.092-1.297L0 125.796l.583-3.759l5.12-3.434l7.324.648l16.202 1.101l24.304 1.685l17.629 1.037l26.118 2.722h4.148l.583-1.685l-1.426-1.037l-1.101-1.037l-25.147-17.045l-27.22-18.017l-14.258-10.37l-7.713-5.25l-3.888-4.925l-1.685-10.758l7-7.713l9.397.649l2.398.648l9.527 7.323l20.35 15.75L94.817 91.9l3.889 3.24l1.555-1.102l.195-.777l-1.75-2.917l-14.453-26.118l-15.425-26.572l-6.87-11.018l-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0l10.63 1.426l4.472 3.888l6.61 15.101l10.694 23.786l16.591 32.34l4.861 9.592l2.592 8.879l.973 2.722h1.685v-1.556l1.36-18.211l2.528-22.36l2.463-28.776l.843-8.1l4.018-9.722l7.971-5.25l6.222 2.981l5.12 7.324l-.713 4.73l-3.046 19.768l-5.962 30.98l-3.889 20.739h2.268l2.593-2.593l10.499-13.934l17.628-22.036l7.778-8.749l9.073-9.657l5.833-4.601h11.018l8.1 12.055l-3.628 12.443l-11.342 14.388l-9.398 12.184l-13.48 18.147l-8.426 14.518l.778 1.166l2.01-.194l30.46-6.481l16.462-2.982l19.637-3.37l8.88 4.148l.971 4.213l-3.5 8.62l-20.998 5.184l-24.628 4.926l-36.682 8.685l-.454.324l.519.648l16.526 1.555l7.065.389h17.304l32.21 2.398l8.426 5.574l5.055 6.805l-.843 5.184l-12.962 6.611l-17.498-4.148l-40.83-9.721l-14-3.5h-1.944v1.167l11.666 11.406l21.387 19.314l26.767 24.887l1.36 6.157l-3.434 4.86l-3.63-.518l-23.526-17.693l-9.073-7.972l-20.545-17.304h-1.36v1.814l4.73 6.935l25.017 37.59l1.296 11.536l-1.814 3.76l-6.481 2.268l-7.13-1.297l-14.647-20.544l-15.1-23.138l-12.185-20.739l-1.49.843l-7.194 77.448l-3.37 3.953l-7.778 2.981l-6.48-4.925l-3.436-7.972l3.435-15.749l4.148-20.544l3.37-16.333l3.046-20.285l1.815-6.74l-.13-.454l-1.49.194l-15.295 20.999l-23.267 31.433l-18.406 19.702l-4.407 1.75l-7.648-3.954l.713-7.064l4.277-6.286l25.47-32.405l15.36-20.092l9.917-11.6l-.065-1.686h-.583L44.07 198.125l-12.055 1.555l-5.185-4.86l.648-7.972l2.463-2.593l20.35-13.999z"
export const claudeLogo = (size = 16) => `<svg class="ui-ico ui-claude" width="${size}" height="${size}" viewBox="0 0 256 257" aria-hidden="true"><path fill="#D97757" d="${CLAUDE_D}"/></svg>`
/** Gemini's own four-point star, in its blue-to-rose gradient (each drawing its own gradient id) */
let geminiN = 0
export const geminiLogo = (size = 16) => {
  const id = `ui-gem-${++geminiN}`
  return `<svg class="ui-ico ui-gemini" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4285F4"/><stop offset=".55" stop-color="#9B72CB"/><stop offset="1" stop-color="#D96570"/></linearGradient></defs><path fill="url(#${id})" d="M12 24A14.3 14.3 0 0 0 0 12 14.3 14.3 0 0 0 12 0a14.3 14.3 0 0 0 12 12 14.3 14.3 0 0 0-12 12"/></svg>`
}
export function icon(name, size = 16) {
  if (!name) return ""
  if (name.startsWith("<")) return name
  if (name === "claude") return claudeLogo(size)
  if (name === "gemini") return geminiLogo(size)
  const d = PATHS[name] ?? PATHS.dot
  return `<svg class="ui-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`
}
/** the icon an item gets when it names none, read from its words, so no menu row is blank */
const GUESS = [
  [/new tab|↗|open (the )?(form|file|review|in )|open file/i, "external"], [/^open\b/i, "panel"],
  [/^(new|add|connect|invite)\b/i, "plus"], [/rename/i, "rename"], [/^edit|questions/i, "edit"],
  [/delete|remove|disconnect|stop syncing|revoke/i, "trash"], [/^copy|^duplicate/i, "copy"], [/link/i, "link"],
  [/approve|mark approved/i, "check"], [/send back/i, "undo"], [/again|resend/i, "again"], [/^stop\b/i, "stop"],
  [/^pause/i, "pause"], [/turn on|run now|resume/i, "play"], [/similar/i, "sparkles"], [/search|find/i, "search"],
  [/refresh/i, "refresh"], [/setting/i, "gear"], [/sign out/i, "logout"], [/signed in|signs off|who /i, "user"],
  [/workspace/i, "building"], [/go to|show its|see its/i, "arrow"], [/workflow/i, "workflow"], [/trigger/i, "webhook"], [/board/i, "board"], [/agent/i, "bot"],
  [/default/i, "star"], [/look/i, "palette"], [/files?\b/i, "file"], [/stops? for you/i, "hand"], [/draft/i, "file"],
  [/make admin|make member|role/i, "key"], [/title|id\b|path|address|curl|what it/i, "copy"],
]
const guess = (label) => GUESS.find(([re]) => re.test(label))?.[1] ?? "dot"

/* ---------- logos ---------- */

const COMPOSIO = { drive: "googledrive", dropbox: "dropbox", box: "box", slack: "slack", trello: "trello", asana: "asana", linear: "linear", jira: "jira", notion: "notion", airtable: "airtable", monday: "monday", clickup: "clickup", gmail: "gmail", github: "github" }
const DOMAIN = { frameio: "frame.io", s3: "aws.amazon.com", air: "air.inc" } // Composio serves a placeholder for these
export const APP_NAMES = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", linkedin: "LinkedIn", x: "X", facebook: "Facebook", threads: "Threads", pinterest: "Pinterest", twitter: "X", drive: "Google Drive", dropbox: "Dropbox", box: "Box", frameio: "Frame.io", s3: "Amazon S3", air: "Air", slack: "Slack", trello: "Trello", asana: "Asana", linear: "Linear", jira: "Jira", notion: "Notion", airtable: "Airtable", monday: "monday.com", clickup: "ClickUp", github: "GitHub" }
/** the social networks a post goes to, as their own marks (Simple Icons, CC0) on their colour: drawn here, so a
 *  logo never waits on a host or falls back to a letter (Share's card, the Publish page) */
const SOCIAL = {
  tiktok: ["#000", "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"],
  instagram: ["linear-gradient(45deg,#feda75,#fa7e1e 25%,#d62976 50%,#962fbf 75%,#4f5bd5)", "M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077"],
  youtube: ["#ff0000", "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"],
  linkedin: ["#0a66c2", "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"],
  x: ["#000", "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"],
  facebook: ["#0866ff", "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"],
  threads: ["#000", "M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221z"],
  pinterest: ["#e60023", "M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.354-.629-2.758-1.379l-.749 2.848c-.269 1.045-1.004 2.352-1.498 3.146 1.123.345 2.306.535 3.55.535 6.607 0 11.985-5.365 11.985-11.987C23.97 5.39 18.592.026 11.985.026L12.017 0z"],
  snapchat: ["#fffc00", "M12.206.793c.99 0 4.347.276 5.93 3.821.529 1.193.403 3.219.299 4.847l-.003.06c-.012.18-.022.345-.03.51.075.045.203.09.401.09.3-.016.659-.12 1.033-.301.165-.088.344-.104.464-.104.182 0 .359.029.509.09.45.149.734.479.734.838.015.449-.39.839-1.213 1.168-.089.029-.209.075-.344.119-.45.135-1.139.36-1.333.81-.09.224-.061.524.12.868l.015.015c.06.136 1.526 3.475 4.791 4.014.255.044.435.27.42.509 0 .075-.015.149-.045.225-.24.569-1.273.988-3.146 1.271-.059.091-.12.375-.164.57-.029.179-.074.36-.134.553-.076.271-.27.405-.555.405h-.03c-.135 0-.313-.031-.538-.074-.36-.075-.765-.135-1.273-.135-.3 0-.599.015-.913.074-.6.104-1.123.464-1.723.884-.853.599-1.826 1.288-3.294 1.288-.06 0-.119-.015-.18-.015h-.149c-1.468 0-2.427-.675-3.279-1.288-.599-.42-1.107-.779-1.707-.884-.314-.045-.629-.074-.928-.074-.54 0-.958.089-1.272.149-.211.043-.391.074-.54.074-.374 0-.523-.224-.583-.42-.061-.192-.09-.389-.135-.567-.046-.181-.105-.494-.166-.57-1.918-.222-2.95-.642-3.189-1.226-.031-.063-.052-.15-.055-.225-.015-.243.165-.465.42-.509 3.264-.54 4.73-3.879 4.791-4.02l.016-.029c.18-.345.224-.645.119-.869-.195-.434-.884-.658-1.332-.809-.121-.029-.24-.074-.346-.119-1.107-.435-1.257-.93-1.197-1.273.09-.479.674-.793 1.168-.793.146 0 .27.029.383.074.42.194.789.3 1.104.3.234 0 .384-.06.465-.105l-.046-.569c-.098-1.626-.225-3.651.307-4.837C7.392 1.077 10.739.807 11.727.807l.419-.015h.06z", "#000"],
  googleads: ["#4285f4", "M3.9998 22.9291C1.7908 22.9291 0 21.1383 0 18.9293s1.7908-3.9998 3.9998-3.9998 3.9998 1.7908 3.9998 3.9998-1.7908 3.9998-3.9998 3.9998zm19.4643-6.0004L15.4632 3.072C14.3586 1.1587 11.9121.5028 9.9988 1.6074S7.4295 5.1585 8.5341 7.0718l8.0009 13.8567c1.1046 1.9133 3.5511 2.5679 5.4644 1.4646 1.9134-1.1046 2.568-3.5511 1.4647-5.4644zM7.5137 4.8438L1.5645 15.1484A4.5 4.5 0 0 1 4 14.4297c2.5597-.0075 4.6248 2.1585 4.4941 4.7148l3.2168-5.5723-3.6094-6.25c-.4499-.7793-.6322-1.6394-.5878-2.4784z"],
  reddit: ["#ff4500", "M12 0C5.373 0 0 5.373 0 12c0 3.314 1.343 6.314 3.515 8.485l-2.286 2.286C.775 23.225 1.097 24 1.738 24H12c6.627 0 12-5.373 12-12S18.627 0 12 0Zm4.388 3.199c1.104 0 1.999.895 1.999 1.999 0 1.105-.895 2-1.999 2-.946 0-1.739-.657-1.947-1.539v.002c-1.147.162-2.032 1.15-2.032 2.341v.007c1.776.067 3.4.567 4.686 1.363.473-.363 1.064-.58 1.707-.58 1.547 0 2.802 1.254 2.802 2.802 0 1.117-.655 2.081-1.601 2.531-.088 3.256-3.637 5.876-7.997 5.876-4.361 0-7.905-2.617-7.998-5.87-.954-.447-1.614-1.415-1.614-2.538 0-1.548 1.255-2.802 2.803-2.802.645 0 1.239.218 1.712.585 1.275-.79 2.881-1.291 4.64-1.365v-.01c0-1.663 1.263-3.034 2.88-3.207.188-.911.993-1.595 1.959-1.595Zm-8.085 8.376c-.784 0-1.459.78-1.506 1.797-.047 1.016.64 1.429 1.426 1.429.786 0 1.371-.369 1.418-1.385.047-1.017-.553-1.841-1.338-1.841Zm7.406 0c-.786 0-1.385.824-1.338 1.841.047 1.017.634 1.385 1.418 1.385.785 0 1.473-.413 1.426-1.429-.046-1.017-.721-1.797-1.506-1.797Zm-3.703 4.013c-.974 0-1.907.048-2.77.135-.147.015-.241.168-.183.305.483 1.154 1.622 1.964 2.953 1.964 1.33 0 2.47-.81 2.953-1.964.057-.137-.037-.29-.184-.305-.863-.087-1.795-.135-2.769-.135Z"],
  twitter: null,
}
SOCIAL.twitter = SOCIAL.x
/** a network's mark as parts of an SVG (the player's safe-zone labels draw it inside their own SVG): its background (a
 *  flat colour: Instagram's gradient is drawn in its middle pink), its glyph's path and colour; null for one raea lacks */
export const socialGlyph = (app) => {
  const s = SOCIAL[app]
  return s ? { bg: s[0].startsWith("linear") ? "#d62976" : s[0], d: s[1], fg: s[2] ?? "#fff" } : null
}
const socialMark = (app, size) => {
  const [bg, d, fg = "#fff"] = SOCIAL[app]
  const g = Math.round(size * 0.58)
  return `<span class="ui-logo ui-logo-s" style="width:${size}px;height:${size}px;background:${bg}"><svg viewBox="0 0 24 24" width="${g}" height="${g}" fill="${fg}" aria-hidden="true"><path d="${d}"/></svg></span>`
}
/** a tool's logo as an <img>; a letter if it won't load */
export function logo(app, size = 18) {
  style()
  if (SOCIAL[app]) return socialMark(app, size)
  const src = COMPOSIO[app] ? `https://logos.composio.dev/api/${COMPOSIO[app]}` : DOMAIN[app] ? `${window.RAEA_API ?? ""}/logo/${DOMAIN[app]}` : null
  const letter = (APP_NAMES[app] ?? app ?? "?")[0].toUpperCase()
  if (!src) return `<span class="ui-logo ui-logo-l" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.55)}px">${letter}</span>`
  return `<img class="ui-logo" src="${src}" alt="" width="${size}" height="${size}" loading="lazy" onerror="this.outerHTML='<span class=&quot;ui-logo ui-logo-l&quot; style=&quot;width:${size}px;height:${size}px;font-size:${Math.round(size * 0.55)}px&quot;>${letter}</span>'">`
}

/* ---------- menus ---------- */

const stack = [] // open menus, outermost first: { el, items, parentItem }
let returnFocus = null
let onClose = null

/** drop hidden items and stray separators */
function tidy(items) {
  const out = []
  for (const it of items.filter((i) => i && !(i !== "-" && i.hidden))) {
    if (it === "-" && (!out.length || out.at(-1) === "-")) continue
    out.push(it)
  }
  while (out.at(-1) === "-") out.pop()
  return out
}

function build(items) {
  const m = document.createElement("div")
  m.className = "ui-menu"
  m.setAttribute("role", "menu")
  m.tabIndex = -1
  const checks = items.some((i) => i !== "-" && i.checked !== undefined)
  items.forEach((it) => {
    if (it === "-") return m.append(Object.assign(document.createElement("div"), { className: "ui-sep", role: "separator" }))
    const b = document.createElement("button")
    b.type = "button"
    b.className = "ui-item"
    b.setAttribute("role", it.checked !== undefined ? "menuitemcheckbox" : "menuitem")
    if (it.checked !== undefined) b.setAttribute("aria-checked", String(!!it.checked))
    if (it.danger) b.dataset.danger = ""
    if (it.disabled) b.setAttribute("aria-disabled", "true")
    if (it.items) { b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false") }
    b.innerHTML = `${checks ? `<span class="ui-check">${it.checked ? "✓" : ""}</span>` : ""}${it.icon === false ? "" : `<span class="ui-mi-ic">${icon(it.icon ?? guess(it.label))}</span>`}<span class="ui-label"></span>${it.kbd ? `<span class="ui-kbd"></span>` : ""}${it.items ? `<span class="ui-sub">›</span>` : ""}`
    b.querySelector(".ui-label").textContent = it.label
    if (it.kbd) b.querySelector(".ui-kbd").textContent = it.kbd
    b._item = it
    m.append(b)
  })
  return m
}

function place(m, at) {
  const W = innerWidth, H = innerHeight, r = m.getBoundingClientRect()
  let x, y, origin = "top left"
  if (at.anchor) {
    const a = at.anchor.getBoundingClientRect()
    if (at.side === "right") {
      x = a.right + 2; y = a.top - 5
      if (x + r.width > W - 8) { x = a.left - r.width - 2; origin = "top right" }
    } else {
      x = at.align === "end" ? a.right - r.width : a.left; y = a.bottom + 6
      if (y + r.height > H - 8) { y = a.top - r.height - 6; origin = "bottom left" }
    }
  } else {
    x = at.x; y = at.y
    if (x + r.width > W - 8) { x = at.x - r.width; origin = origin.replace("left", "right") }
    if (y + r.height > H - 8) { y = at.y - r.height; origin = origin.replace("top", "bottom") }
  }
  m.style.left = `${Math.max(8, Math.min(x, W - r.width - 8))}px`
  m.style.top = `${Math.max(8, Math.min(y, H - r.height - 8))}px`
  m.style.setProperty("--ui-origin", origin)
}

const itemsOf = (m) => [...m.querySelectorAll(".ui-item")]
const usable = (b) => b.getAttribute("aria-disabled") !== "true"

function focusItem(m, which) {
  const all = itemsOf(m).filter(usable)
  if (!all.length) return m.focus()
  const i = all.indexOf(document.activeElement)
  const next = which === "first" ? all[0] : which === "last" ? all.at(-1) : which === 1 ? all[(i + 1) % all.length] : all[(i - 1 + all.length) % all.length]
  next.focus()
}

function openSub(b, level) {
  closeFrom(level + 1)
  const sub = build(tidy(b._item.items))
  document.body.append(sub)
  place(sub, { anchor: b, side: "right" })
  b.setAttribute("aria-expanded", "true")
  stack.push({ el: sub, parentItem: b })
  wire(sub, level + 1)
  requestAnimationFrame(() => sub.classList.add("on"))
  return sub
}

function closeFrom(level) {
  while (stack.length > level) {
    const s = stack.pop()
    s.parentItem?.setAttribute("aria-expanded", "false")
    s.el.remove()
  }
}

function select(b) {
  const it = b._item
  if (!usable(b)) return
  if (it.items) return focusItem(openSub(b, stack.findIndex((s) => s.el === b.parentElement)), "first")
  closeMenu()
  it.onSelect?.()
}

function wire(m, level) {
  let hoverTimer
  m.addEventListener("pointermove", (e) => {
    const b = e.target.closest(".ui-item")
    if (!b || document.activeElement === b) return
    b.focus({ preventScroll: true })
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(() => {
      if (b._item.items && usable(b)) { if (b.getAttribute("aria-expanded") !== "true") openSub(b, level) }
      else closeFrom(level + 1)
    }, 110)
  })
  m.addEventListener("click", (e) => { const b = e.target.closest(".ui-item"); if (b) select(b) })
  m.addEventListener("contextmenu", (e) => e.preventDefault())
}

let typed = "", typedAt = 0
function onKey(e) {
  if (!stack.length) return
  const top = stack.at(-1).el
  const k = e.key
  if (k === "Escape") {
    e.preventDefault()
    e.stopPropagation() // only the menu closes, not a panel or dialog under it
    if (stack.length > 1) { const p = stack.at(-1).parentItem; closeFrom(stack.length - 1); p.focus() } else closeMenu()
    return
  }
  if (k === "Tab") { e.preventDefault(); closeMenu(); return }
  if (k === "ArrowDown") { e.preventDefault(); focusItem(top, 1) }
  else if (k === "ArrowUp") { e.preventDefault(); focusItem(top, -1) }
  else if (k === "Home") { e.preventDefault(); focusItem(top, "first") }
  else if (k === "End") { e.preventDefault(); focusItem(top, "last") }
  else if (k === "ArrowRight") { const b = document.activeElement; if (b?._item?.items && usable(b)) { e.preventDefault(); focusItem(openSub(b, stack.length - 1), "first") } }
  else if (k === "ArrowLeft") { if (stack.length > 1) { e.preventDefault(); const p = stack.at(-1).parentItem; closeFrom(stack.length - 1); p.focus() } }
  else if (k === "Enter" || k === " ") { const b = document.activeElement; if (b?.classList.contains("ui-item")) { e.preventDefault(); select(b) } }
  else if (k.length === 1 && /\S/.test(k)) {
    const now = performance.now()
    typed = now - typedAt < 600 ? typed + k.toLowerCase() : k.toLowerCase()
    typedAt = now
    const hit = itemsOf(top).filter(usable).find((b) => b._item.label.toLowerCase().startsWith(typed))
    hit?.focus()
  }
}
function onDown(e) { if (stack.length && !stack.some((s) => s.el.contains(e.target))) closeMenu() }
function onAway() { if (stack.length) closeMenu() }

export function closeMenu() {
  if (!stack.length) return
  closeFrom(0)
  document.removeEventListener("keydown", onKey, true)
  document.removeEventListener("pointerdown", onDown, true)
  removeEventListener("blur", onAway)
  removeEventListener("resize", onAway)
  document.removeEventListener("scroll", onAway, true)
  const f = returnFocus, c = onClose
  returnFocus = onClose = null
  c?.()
  if (f && document.contains(f)) f.focus({ preventScroll: true })
}

/** a menu at {x, y} or under {anchor}; closes any other */
export function openMenu(items, at, opts = {}) {
  style()
  closeMenu()
  const list = tidy(items)
  if (!list.length) return
  returnFocus = document.activeElement
  onClose = opts.onClose ?? null
  const m = build(list)
  document.body.append(m)
  place(m, at)
  stack.push({ el: m })
  wire(m, 0)
  requestAnimationFrame(() => m.classList.add("on"))
  opts.keyboard ? focusItem(m, "first") : m.focus({ preventScroll: true })
  document.addEventListener("keydown", onKey, true)
  document.addEventListener("pointerdown", onDown, true)
  addEventListener("blur", onAway)
  addEventListener("resize", onAway)
  document.addEventListener("scroll", onAway, true)
}

/** where the browser's own menu stays: text fields, and text someone had selected before right-clicking (a Mac's
 *  right-click selects the word under it first, so the selection is read at pointerdown, before that) */
let selectedBefore = ""
addEventListener("pointerdown", () => { selectedBefore = String(getSelection()) }, true)
const nativeHere = (t) => t.closest?.("input, textarea, select, [contenteditable]") || (selectedBefore && getSelection().containsNode(t, true))

/** rows every right-click gets first, by what's under it, ahead of the page's own (app.js: a picture's or a video's,
 *  media.js); none once a menu nearer the pointer has opened */
let first = null
export const menuFirst = (f) => (first = f)
const withFirst = (resolve) => (t, e) => {
  const items = resolve(t, e)
  const own = e?.defaultPrevented ? null : first?.(t, e)
  return own?.length ? (items?.length ? [...own, "-", ...items] : own) : items
}

/** right-click (and the keyboard and touch ways to it) on anything under root */
export function contextMenu(root, resolveOwn) {
  const resolve = withFirst(resolveOwn)
  root.addEventListener("contextmenu", (e) => {
    if (nativeHere(e.target)) return
    const items = resolve(e.target, e)
    if (!items) return
    e.preventDefault()
    openMenu(items, { x: e.clientX, y: e.clientY })
  })
  root.addEventListener("keydown", (e) => {
    if (!(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) return
    const t = document.activeElement
    if (!t || nativeHere(t)) return
    const items = resolve(t, e)
    if (!items) return
    e.preventDefault()
    const r = t.getBoundingClientRect()
    openMenu(items, { x: r.left + 12, y: r.top + Math.min(r.height, 28) }, { keyboard: true })
  })
  // touch: hold for half a second
  let timer = null, start = null, held = false
  root.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || nativeHere(e.target)) return
    start = { x: e.clientX, y: e.clientY }
    held = false
    timer = setTimeout(() => {
      const items = resolve(e.target, e)
      if (!items) return
      held = true
      navigator.vibrate?.(10)
      openMenu(items, { x: start.x, y: start.y })
    }, 500)
  })
  const cancel = () => clearTimeout(timer)
  root.addEventListener("pointermove", (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel() })
  root.addEventListener("pointerup", cancel)
  root.addEventListener("pointercancel", cancel)
  root.addEventListener("click", (e) => { if (held) { e.stopPropagation(); e.preventDefault(); held = false } }, true)
}

/** a button that opens items() under itself */
export function dropdown(button, items, opts = {}) {
  button.setAttribute("aria-haspopup", "menu")
  button.setAttribute("aria-expanded", "false")
  let openNow = false
  const show = (keyboard) => {
    openMenu(items(), { anchor: button, align: opts.align }, { keyboard, onClose: () => { openNow = false; button.setAttribute("aria-expanded", "false") } })
    openNow = true
    button.setAttribute("aria-expanded", "true")
  }
  button.addEventListener("pointerdown", (e) => { if (openNow) { e.stopPropagation(); e.preventDefault(); closeMenu() } }, true)
  button.addEventListener("click", (e) => { if (!openNow && e.detail !== 0) show(false) })
  button.addEventListener("keydown", (e) => { if (["Enter", " ", "ArrowDown"].includes(e.key)) { e.preventDefault(); show(true) } })
}

/* ---------- toasts ---------- */

let toastEl, toastTimer
/** a short word at the foot of the screen; `undo` gives it an Undo button (it stays a little longer) */
export function toast(text, undo) {
  style()
  if (!toastEl) { toastEl = Object.assign(document.createElement("div"), { className: "ui-toast", role: "status" }); document.body.append(toastEl) }
  toastEl.textContent = text
  if (undo) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "ui-toast-undo", textContent: "Undo" })
    b.onclick = () => { toastEl.classList.remove("on"); undo() }
    toastEl.append(b)
  }
  // in the top layer, raised again each time, so a toast shows over an open sheet as well as the page
  if (toastEl.showPopover) { toastEl.popover = "manual"; try { toastEl.hidePopover() } catch {} try { toastEl.showPopover() } catch {} }
  toastEl.classList.add("on")
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastEl.classList.remove("on"), undo ? 6000 : 2600)
}

export async function copy(text, what = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(what) } catch { toast("Couldn't copy") }
}

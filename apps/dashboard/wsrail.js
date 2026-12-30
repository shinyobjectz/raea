// The workspace, as the rail's first button, above + (Shane 11-24: raea cloud as raea.app has it): its logo or letter,
// and a menu of the workspaces to switch to. The avatar in the rail's foot is then the person alone.
//   railWorkspace({ state, switchTo, wsMark, dropdown, list?, extra? })
//     list()  -> [{ id, name, where? }]   the workspaces to offer (default: the API's, state.workspaces); a desktop's
//                                         carry where: "cloud" | "local" and are shown in those two groups
//     extra() -> menu items after them    (the desktop's "Add a cloud workspace…", "New workspace on this Mac…")
//   returns draw(), to call when the list or the open workspace changes
import { icon } from "/ui.js"
import { thisMachine } from "/base.js"

export function railWorkspace({ state, switchTo, wsMark, dropdown, list = () => state.workspaces, extra = () => [] }) {
  let btn = document.getElementById("r-ws")
  if (!btn) {
    document.getElementById("plus").insertAdjacentHTML("beforebegin", `<button type="button" class="r-ws" id="r-ws" data-testid="rail-ws" aria-haspopup="menu" title="Workspace"><span class="r-ws-mark" id="r-ws-mark"></span><span class="r-ws-chev">${icon("chev", 10)}</span></button>`)
    btn = document.getElementById("r-ws")
  }
  const draw = () => {
    const w = list().find((x) => x.id === state.ws)
    document.getElementById("r-ws-mark").innerHTML = wsMark(w?.name ?? state.ws ?? "·", state.ws, 30)
    btn.title = w ? (w.where ? `${w.name} (${w.where === "local" ? `on ${thisMachine}` : "raea cloud"})` : w.name) : "Workspace"
  }
  dropdown(btn, () => {
    const ws = list()
    const row = (w) => ({ label: w.name, raw: true, icon: wsMark(w.name, w.id), checked: w.id === state.ws, onSelect: () => switchTo(w.id).then(draw) })
    const grouped = ws.some((w) => w.where)
    const cloud = ws.filter((w) => w.where !== "local"), local = ws.filter((w) => w.where === "local")
    // staff's way to every client (it was in Settings' Switch menu, which the desktop no longer has: 11-26)
    const more = [...extra(), state.staff && { label: "Admin: every client", icon: "key", onSelect: () => (location.hash = "#/admin") }].filter((x) => x && !x.hidden)
    return [
      ...(grouped ? (cloud.length ? [{ label: "raea cloud", disabled: true }, ...cloud.map(row)] : []) : ws.map(row)),
      ...(grouped && local.length ? ["-", { label: `On ${thisMachine}`, disabled: true }, ...local.map(row)] : []),
      ...(more.length ? ["-", ...more] : []),
    ]
  })
  draw()
  // the list arrives after the first page draws: the mark is redrawn when it does
  const tick = setInterval(() => { if (state.workspaces.length) { draw(); clearInterval(tick) } }, 300)
  return draw
}

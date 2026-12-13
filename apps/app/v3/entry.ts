// raea.app v3: raea cloud's dashboard in raea's window (docs/app-v3.md). Order matters: the page runtime, what it
// lacks, the desktop's settings and the page's markup; then, once the desktop knows which cloud workspaces it's signed
// in to (desktop.ts ready), the dashboard's own modules, as its index.html loads them. Dynamic imports, not top-level
// await: the window's JS refuses that, and the build inlines them into the one file.
import "@raea/ui/dom-globals"
import "./engine"
import "./shims"
import { ready } from "./desktop"
import { installLinks } from "./links"
import { darken } from "./dark"
import { watch, type HasRule } from "./has"

// app.css's :has() rules, numbered by the build; the dashboard's own <style>s join them as they're added (has.ts)
declare const __V3_HAS_RULES__: HasRule[]
watch(new Map(__V3_HAS_RULES__.map((r) => [r.test, r])), darken)

void ready
  .then(() => import("/app.js"))
  .then(() => import("/console.js"))
  .then(() => {
    // the page up, for a packaged app's check (tools/raea-app/check.sh reads the window's data-testid values): how many
    // of this computer's own workspaces the host listed. Also in a shipped build: it shows nothing
    const local = (globalThis as { raeaDesktop?: { workspaces?: () => { where: string }[] } }).raeaDesktop?.workspaces?.().filter((w) => w.where === "local").length ?? 0
    const m = document.createElement("i")
    m.setAttribute("data-testid", `raea-app:local=${local}`)
    m.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px"
    document.body.appendChild(m)
    const desk = (globalThis as { raeaDesktop?: { welcome?: () => void; updates?: () => void } }).raeaDesktop
    desk?.welcome?.()
    desk?.updates?.()
    // raea:// links, once there's a dashboard to open them in
    void import("/app.js").then((m: { switchTo: (ws: string) => void }) => installLinks(m.switchTo))
  })

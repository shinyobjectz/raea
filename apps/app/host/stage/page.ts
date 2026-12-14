// The stage's own page (docs/app-tauri.md, "The live stage"): the whole of a headless raea-page-host's window is one
// <img data-raea-stage>, which the engine draws a composition or a game into (raea-page-stage). The Tauri app's page
// can't hold that picture itself, a webview's being its own, so the feed's host runs this beside it (host/stage/run.ts),
// passes the page's stage.* calls here as the `stage` action, and streams this window's frames back to the page.
import { ROOT, append, call, clear, create, emit, flush, on } from "@raea/ui/wire"
import { say } from "../../../../zoo/prompts.ts"

clear()
const img = 1
create(img, "img", { "data-raea-stage": "", alt: "", style: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", backgroundColor: "#000000" } })
append(ROOT, img)
flush()

emit("actions", [{ name: "stage", about: say("app.stage.call"), args: {} }])
on<{ id: number; name: string; args?: { name?: string; args?: unknown } }>("action", ({ id, name, args }) => {
  if (name !== "stage" || !args?.name?.startsWith("stage.")) return emit("actionDone", { id, error: `no action ${name}` })
  call(args.name, args.args ?? {}).then(
    (value) => emit("actionDone", { id, value: value === undefined ? null : value }),
    (e: unknown) => emit("actionDone", { id, error: String((e as Error)?.message ?? e) }),
  )
})

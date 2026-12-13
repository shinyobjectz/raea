// The dashboard's AI kit bundled for it: vendor/ai/chat.js (React, the kit, the Chat page)
// and ai.css (Tailwind's utilities for them, on the dashboard's own colours). The dashboard's build (../build.ts) runs
// this, after bun install here; the output isn't committed. Run: bun install && bun build.ts (in this folder)
import { rmSync, cpSync } from "node:fs"
import { $ } from "bun"
const here = import.meta.dir
const out = `${here}/../vendor/ai`
rmSync(out, { recursive: true, force: true })
const r = await Bun.build({
  entrypoints: [`${here}/src/chat.tsx`], outdir: out, target: "browser", format: "esm", splitting: true, minify: !process.env.DEV,
  naming: { entry: "chat.js", chunk: "[name]-[hash].js" }, define: { "process.env.NODE_ENV": JSON.stringify(process.env.DEV ? "development" : "production") },
})
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1) }
await $`bunx @tailwindcss/cli -i ${here}/src/ai.css -o ${out}/ai.css ${process.env.DEV ? [] : ["--minify"]}`.cwd(here).quiet()
cpSync(`${here}/node_modules/react/LICENSE`, `${out}/react-LICENSE`)
let total = 0
for (const o of r.outputs) total += o.size
console.log(`${r.outputs.length} files, ${(total / 1024).toFixed(0)} KB of script; entry ${(r.outputs.find((o) => o.path.endsWith("/chat.js"))!.size / 1024).toFixed(0)} KB; css ${(Bun.file(`${out}/ai.css`).size / 1024).toFixed(0)} KB`)

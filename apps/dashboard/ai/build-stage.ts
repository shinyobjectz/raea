// Ideate's stage's piece of the AI kit (src/stage.tsx: the run tree and the map of thoughts), bundled on its own into
// vendor/ai-stage/stage.js, like vendor/ai. Separate from build.ts so building it leaves the Chat
// page's bundle as it is. Its styles are vendor/ai/ai.css (build.ts compiles every component's classes into it).
//   bun install && bun build-stage.ts (in this folder)
import { rmSync } from "node:fs"
const here = import.meta.dir
const out = `${here}/../vendor/ai-stage`
rmSync(out, { recursive: true, force: true })
const r = await Bun.build({
  entrypoints: [`${here}/src/stage.tsx`], outdir: out, target: "browser", format: "esm", minify: !process.env.DEV,
  naming: { entry: "stage.js" }, define: { "process.env.NODE_ENV": JSON.stringify(process.env.DEV ? "development" : "production") },
})
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1) }
console.log(`stage.js ${(r.outputs[0].size / 1024).toFixed(0)} KB`)

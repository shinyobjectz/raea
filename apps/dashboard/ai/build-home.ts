// The homepage's piece of the AI kit (src/home.tsx: the party picker and the setup checklist), bundled
// on its own into vendor/ai-home/home.js, like vendor/ai-stage; and the two pages drawn with ReUI
// (src/pages: the Inbox's timeline, the Projects board), into vendor/ai-pages/ with React in one chunk they share,
// so the Inbox doesn't wait on the whole library. ai.css is built again with them, since it holds every component's
// classes (Tailwind reads src/).
//   bun install && bun build-home.ts (in this folder)
import { $ } from "bun"
import { rmSync } from "node:fs"
const here = import.meta.dir
const out = `${here}/../vendor/ai-home`
rmSync(out, { recursive: true, force: true })
const r = await Bun.build({
  entrypoints: [`${here}/src/home.tsx`], outdir: out, target: "browser", format: "esm", minify: !process.env.DEV,
  naming: { entry: "home.js" }, define: { "process.env.NODE_ENV": JSON.stringify(process.env.DEV ? "development" : "production") },
})
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1) }
const pages = `${here}/../vendor/ai-pages`
rmSync(pages, { recursive: true, force: true })
const pr = await Bun.build({
  entrypoints: [`${here}/src/pages/timeline.tsx`, `${here}/src/pages/board.tsx`], outdir: pages, target: "browser", format: "esm", splitting: true, minify: !process.env.DEV,
  naming: { entry: "[name].js", chunk: "[name]-[hash].js" }, define: { "process.env.NODE_ENV": JSON.stringify(process.env.DEV ? "development" : "production") },
})
if (!pr.success) { for (const l of pr.logs) console.error(l); process.exit(1) }
await $`bunx @tailwindcss/cli -i ${here}/src/ai.css -o ${here}/../vendor/ai/ai.css ${process.env.DEV ? [] : ["--minify"]}`.cwd(here).quiet()
console.log(`home.js ${(r.outputs[0].size / 1024).toFixed(0)} KB; ai-pages ${pr.outputs.map((o) => `${o.path.split("/").pop()} ${(o.size / 1024).toFixed(0)} KB`).join(", ")}; ai.css ${(Bun.file(`${here}/../vendor/ai/ai.css`).size / 1024).toFixed(0)} KB`)

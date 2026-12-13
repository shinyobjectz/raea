// The deck designer bundled for the dashboard: vendor/deck/designer.js (React, the slides, the designer) and a
// chunk the PowerPoint writer loads from when Export asks for it. The dashboard's build (../build.ts) runs this,
// after bun install here; the output isn't committed. Run: bun install && bun build.ts (in this folder)
import { rmSync, cpSync } from "node:fs"
const out = `${import.meta.dir}/../vendor/deck`
rmSync(out, { recursive: true, force: true })
const r = await Bun.build({ entrypoints: [`${import.meta.dir}/designer.tsx`], outdir: out, target: "browser", format: "esm", splitting: true, minify: true, naming: { entry: "designer.js", chunk: "[name]-[hash].js" }, define: { "process.env.NODE_ENV": '"production"' } })
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1) }
cpSync(`${import.meta.dir}/node_modules/react/LICENSE`, `${out}/react-LICENSE`)
cpSync(`${import.meta.dir}/node_modules/pptxgenjs/LICENSE`, `${out}/pptxgenjs-LICENSE`)
for (const o of r.outputs) console.log(`${(o.size / 1024).toFixed(0).padStart(5)} KB  ${o.path.slice(out.length + 1)}`)

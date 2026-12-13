// The kit's gallery, for looking at it: every piece on the dashboard's own colours, light and dark, in
// ai/.gallery (not committed). Run: bun gallery.ts, then serve .gallery
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { $ } from "bun"
import { darken } from "../dark.js"
const here = import.meta.dir
const out = `${here}/.gallery`
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const r = await Bun.build({
  entrypoints: [`${here}/src/gallery.tsx`], outdir: out, target: "browser", format: "esm", splitting: true, naming: { entry: "gallery.js", chunk: "c/[name]-[hash].js" }, define: { "process.env.NODE_ENV": '"production"' } })
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1) }
await $`bunx @tailwindcss/cli -i ${here}/src/ai.css -o ${out}/ai.css`.quiet()
const page = readFileSync(`${here}/../index.html`, "utf8")
const a = page.indexOf("<style>") + 7, b = page.indexOf("</style>", a)
writeFileSync(`${out}/index.html`, `<!doctype html><meta charset="utf-8"><title>raea AI kit</title><style>${darken(page.slice(a, b))}</style><link rel="stylesheet" href="ai.css">
<body style="padding:32px 40px;overflow:auto;height:auto;display:block"><div id="kit"></div>
<script type="module">import { gallery } from "./gallery.js"; const only = new URLSearchParams(location.search).get("only"); gallery(document.getElementById("kit"), only ? only.split(",") : undefined)</script>`)
console.log(`gallery: ${r.outputs.length} files in ${out}`)

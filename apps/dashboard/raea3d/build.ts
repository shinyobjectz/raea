// Ideate's 3D scene on raea's engine, bundled for the dashboard: vendor/raea3d/scene.js (React, raea's SDK
// components and @raea/web). raea's SDK is this checkout's (sdk/, three folders up; React from sdk/raea's install,
// as sdk-packages makes it): its names ("raea", "raea/<module>", "@raea/<package>") resolve by the SDK's own
// table (sdk/tsconfig.base.json), and React is the SDK's one copy. raea-web's engine module (raea_web.js and its
// .wasm) isn't bundled: it's served from R2 (too large for the dashboard's files) and imported by the address the page
// gives playScene.   Run: bun build.ts   (in this folder)
import { readFileSync, rmSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
const sdk = resolve(import.meta.dir, "../../../sdk")
const out = `${import.meta.dir}/../vendor/raea3d`
// the SDK's table of names: tsconfig comments and trailing commas aside, JSON
const base = JSON.parse(readFileSync(join(sdk, "tsconfig.base.json"), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"))
const paths = Object.entries(base.compilerOptions.paths as Record<string, string[]>)
function named(spec: string): string | null {
  for (const [k, [to]] of paths) {
    if (k === spec) return resolve(sdk, to)
    if (k.endsWith("/*") && spec.startsWith(k.slice(0, -1))) {
      const rest = spec.slice(k.length - 1)
      for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
        const p = resolve(sdk, to.replace("*", rest + ext))
        try { if (statSync(p).isFile()) return p } catch {}
      }
    }
  }
  return null
}
rmSync(out, { recursive: true, force: true })
const r = await Bun.build({
  entrypoints: [`${import.meta.dir}/scene.tsx`], outdir: out, target: "browser", format: "esm", minify: true,
  naming: { entry: "scene.js" }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "raea-sdk",
    setup(b) {
      b.onResolve({ filter: /^(react|react-dom|scheduler)(\/.*)?$/ }, (a) => ({ path: Bun.resolveSync(a.path, join(sdk, "raea")) }))
      b.onResolve({ filter: /^(raea|@raea\/[\w-]+)(\/.*)?$/ }, (a) => { const p = named(a.path); return p ? { path: p } : undefined })
    },
  }],
})
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1) }
for (const o of r.outputs) console.log(`${(o.size / 1024).toFixed(0).padStart(5)} KB  ${o.path.slice(out.length + 1)}`)

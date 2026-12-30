// raea cloud's app bundled for the dashboard: vendor/next/app.js (React, the screens) and app.css (Tailwind's utilities for
// them). The page is ../next.html; the dashboard's own modules it uses (transport.js, thumbs.js) stay outside the bundle.
// The dashboard's build (../build.ts) runs this, after bun install here; the output isn't committed.
import { cpSync, rmSync } from "node:fs"
import { $ } from "bun"
const here = import.meta.dir, out = `${here}/../vendor/next`
rmSync(out, { recursive: true, force: true })
const shared = {
  outdir: out, target: "browser", format: "esm", minify: !process.env.DEV, external: ["/transport.js", "/thumbs.js", "/effectscatalog.js", "/lang.js"],
  define: { "process.env.NODE_ENV": JSON.stringify(process.env.DEV ? "development" : "production") },
  plugins: [{ name: "styles", setup(b) { b.onLoad({ filter: /next\.css$/ }, () => ({ contents: "", loader: "js" })) } }], // Tailwind makes them, below
} satisfies Partial<Bun.BuildConfig>
const r = await Bun.build({ ...shared, entrypoints: [`${here}/src/main.tsx`], splitting: true, naming: { entry: "app.js", chunk: "[name]-[hash].js" } })
// a client's review link is one file, which raea cloud's API serves itself (../guest-build.ts)
const g = await Bun.build({ ...shared, entrypoints: [`${here}/src/guest.tsx`], naming: "guest.js" })
if (!g.success) { for (const l of g.logs) console.error(l); process.exit(1) }
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1) }
await $`bunx @tailwindcss/cli -i ${here}/src/next.css -o ${out}/app.css ${process.env.DEV ? [] : ["--minify"]}`.cwd(here).quiet()
cpSync(`${here}/src/pics`, out, { recursive: true })
cpSync(`${here}/node_modules/react/LICENSE`, `${out}/react-LICENSE`)
console.log(`next: ${(r.outputs.reduce((n, o) => n + o.size, 0) / 1024).toFixed(0)} KB of script, ${(Bun.file(`${out}/app.css`).size / 1024).toFixed(0)} KB of styles`)

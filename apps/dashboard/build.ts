// The dashboard as static files for app.raea.cloud (raea cloud deploys dist/ with its own Worker config): the page
// and its modules, plus what it shares with raea.cloud's site (shared/: the studio's editor and tool list, the pixel
// heads, the sprite-stacked bot, three.js, Tiptap, fonts; the site's build takes them from there) at the same paths the
// dev server serves them, so a page that works on :5190 works there. The API is api.raea.cloud, called from the browser
// with the sign-in cookie (app.js BASE). Run: bun apps/dashboard/build.ts
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { $ } from "bun"
// the dark twins of the page's own stylesheets, so a dark system's first paint is dark (scheme.js turns the modules')
import { darken } from "./dark.js"
import { effectsCatalog } from "./effectscatalog"
import { documentBundle } from "./document-build"
import { browserPage } from "./browser-build"
import { withCapabilities } from "./capabilities"

const here = import.meta.dir
const own = `${here}/shared`
const out = `${here}/dist`
// the React bundles, built into vendor/ (not committed): the AI kit and its pages, the deck designer, the 3D scene.
// ai/ and deck/ have their own packages: installed here first when they aren't (frozen, as a clean checkout has none)
for (const dir of ["ai", "deck"]) if (!existsSync(`${here}/${dir}/node_modules`)) await $`bun install --frozen-lockfile`.cwd(`${here}/${dir}`).quiet()
// each run in its own folder, as its chunks' names hash paths from there (so they match wherever the dashboard is)
for (const script of ["ai/build.ts", "ai/build-stage.ts", "ai/build-home.ts", "deck/build.ts", "raea3d/build.ts"]) {
  const [dir, file] = script.split("/")
  await $`bun ${file}`.cwd(`${here}/${dir}`).quiet()
}
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

// the page and its own modules and stylesheets (not the dev server, the build or its config)
writeFileSync(out+"/document.js", await documentBundle())
const skip = new Set(["server.ts", "build.ts", "wrangler.jsonc", "guest.js"]) // guest.js is a review link's (guest-build.ts)
for (const f of readdirSync(here)) if (/\.(html|js|css|svg|png)$/.test(f) && !skip.has(f)) cpSync(`${here}/${f}`, `${out}/${f}`)

cpSync(here+"/assistant/index.js",out+"/assistant/index.js")

// shared with the site (shared/), at the dev server's paths
const shared: [string, string][] = [
  ["studio/page.js", "studio/page.js"], ["studio/apps.js", "studio/apps.js"], ["studio/heads.js", "heads.js"],
  ["vendor/tiptap.js", "vendor/tiptap.js"], ["vendor/three.module.min.js", "vendor/three.module.min.js"], ["vendor/three.core.min.js", "vendor/three.core.min.js"], ["vendor/three-LICENSE", "vendor/three-LICENSE"], ["vendor/tone.js", "vendor/tone.js"], ["vendor/tone-LICENSE.md", "vendor/tone-LICENSE.md"],
  ...["avatar", "gear", "face", "stack"].map((n) => [`js/${n}.js`, `js/${n}.js`] as [string, string]),
]
for (const [from, to] of shared) { mkdirSync(`${out}/${to}`.replace(/\/[^/]+$/, ""), { recursive: true }); cpSync(`${own}/${from}`, `${out}/${to}`) }
cpSync(`${own}/fonts`, `${out}/fonts`, { recursive: true })
// the React bundles (vendor/: deck, ai, ai-stage, ai-home, ai-pages, raea3d)
cpSync(`${here}/vendor`, `${out}/vendor`, { recursive: true })

// the effects catalogue, made from raea's catalog.json (effectscatalog.ts)
writeFileSync(`${out}/effectscatalog.js`, effectsCatalog(here))
for (const f of ["details.css", "review.css", "editor.css"]) writeFileSync(`${out}/${f}`, darken(readFileSync(`${here}/${f}`, "utf8")))
{
  const page = await browserPage(out, readFileSync(`${here}/index.html`, "utf8"))
  const a = page.indexOf("<style>") + "<style>".length, b = page.indexOf("</style>", a)
  writeFileSync(`${out}/index.html`, withCapabilities(page.slice(0, a - 1) + " data-dark>" + darken(page.slice(a, b)) + page.slice(b)))
}

// no caching of the page itself, so a deploy shows at once; and the dashboard is never framed by another site
writeFileSync(`${out}/_headers`, "/\n  Cache-Control: no-cache\n  X-Frame-Options: DENY\n  Referrer-Policy: strict-origin-when-cross-origin\n/boot/*\n  Cache-Control: public, max-age=31536000, immutable\n")
// which code this is, as the API says it at /v1/health: this repo's commit and raea's (deploy.sh sets both), and when it was built
writeFileSync(`${out}/version.json`, JSON.stringify({ service: "raea-cloud-app", commit: process.env.DEPLOY_COMMIT ?? "", pin: process.env.RAEA_PIN ?? "", at: new Date().toISOString() }))
console.log(`built ${readdirSync(out).length} entries into ${out}`)

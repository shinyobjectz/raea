// The effects library's catalogue for Libraries › Effects (effects.js imports /effectscatalog.js): raea's
// sdk/raea/library/components/catalog.json cut to what the page shows (name, category, type, what it does, source).
// The build (build.ts) and the dev server (server.ts) both make it from the catalogue, so it is never committed. The
// clips it links are on media.raea.io/effects/v1 (NAME.mp4, NAME.jpg).
import { readFileSync } from "node:fs"

type Catalog = { sources: Record<string, { name?: string; url?: string; licence?: string }>; items: { name: string; category: string; type: string; says: string; from: string }[] }

/** the catalogue as the ES module the page imports */
export function effectsCatalog(here: string): string {
  const c = JSON.parse(readFileSync(`${here}/../../sdk/raea/library/components/catalog.json`, "utf8")) as Catalog
  const sources = Object.fromEntries(Object.entries(c.sources).map(([k, s]) => [k, { name: s.name ?? null, url: s.url ?? null, licence: s.licence ?? null }]))
  const items = c.items.map((i) => ({ n: i.name ?? null, c: i.category ?? null, t: i.type ?? null, s: i.says ?? null, f: i.from ?? null }))
  return `// generated from raea's sdk/raea/library/components/catalog.json by apps/dashboard/effectscatalog.ts: don't edit\nexport default ${JSON.stringify({ media: "https://media.raea.io/effects/v1", sources, items })}\n`
}

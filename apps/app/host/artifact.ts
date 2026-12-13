// An artifact an agent made: its own React file (.tsx), and any files of its own it imports, made here into one script
// the sandboxed frame runs (src/artifacts/frame.ts), with no dev server and nothing native: TypeScript turns each file
// into a CommonJS module, and Tailwind's compiler makes the CSS for the classes they use over the feed's own tokens
// (src/index.css), so the shipped app (tools/raea-app/build.sh) builds an artifact as the repo does. The frame
// supplies the only packages an artifact imports (react, react/jsx-runtime, react-dom/client, @raea/app), its own
// bundled copies. The page asks for the build and hands it to the frame, so the frame never fetches code; it asks
// again when a file changes, which is the frame's hot reload (raea:hmr). A file that doesn't compile answers with its
// message, file and line, shown in the frame's place.
// A plugin's app contribution (host/packages.ts) is built the same way, with a scope: it may also import the npm
// packages it depends on, and every file it links must be inside its own folder or the plugins' node_modules.
import { createHash } from "node:crypto"
import { existsSync, readFileSync, realpathSync, statSync, watch, type FSWatcher } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { contribution, pluginsDir } from "./packages.ts"
import { APP } from "./paths.ts"

export interface BuildError {
  message: string
  file?: string
  line?: number
  column?: number
}
export type Built = { version: number; code: string; css: string; error?: undefined } | { version: number; error: BuildError; code?: undefined; css?: undefined }

/** What a build may reach: a plugin's (its folder and the plugins' node_modules, and the packages there), or an
 *  artifact's (its own files, nowhere bounded, and no packages beyond the frame's). */
export interface Scope {
  roots?: string[]
  deps?: boolean
}

interface Entry {
  scope: Scope
  version: number
  built?: Promise<Built>
  files: string[]
  /** each file's content as the last build read it, hashed: a watcher's event that changes none is no new version */
  stamp: string
  debounce?: NodeJS.Timeout
  watchers: FSWatcher[]
  waiting: Set<() => void>
}
const entries = new Map<string, Entry>()

/** What an artifact may import that isn't its own file: the frame's copies. */
export const PACKAGES = ["react", "react/jsx-runtime", "react-dom/client", "@raea/app"] as const

/** The artifact's file as the host reads it: an absolute .tsx, or a sample's path inside the app (src/artifacts/samples). */
export function sourceOf(src: string): string {
  const file = path.isAbsolute(src) ? path.normalize(src) : path.join(APP, path.normalize(src).replace(/^([/\\]|\.\.[/\\])+/, ""))
  if (!/\.(tsx|jsx)$/.test(file)) throw new Error(`an artifact is a .tsx file: ${src}`)
  if (!existsSync(file) || !statSync(file).isFile()) throw new Error(`no artifact file at ${file}`)
  return file
}

/** A build error with where it happened. */
class AtError extends Error {
  at: { file: string; line?: number; column?: number }
  constructor(message: string, at: { file: string; line?: number; column?: number }) {
    super(message)
    this.at = at
  }
}

const at = (file: string, text: string, pos: number) => {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest)
  const { line, character } = sf.getLineAndCharacterOfPosition(pos)
  return { file, line: line + 1, column: character + 1 }
}

const stampOf = (files: string[]) =>
  files
    .map((f) => {
      try {
        return createHash("sha1").update(readFileSync(f)).digest("hex").slice(0, 12)
      } catch {
        return "-"
      }
    })
    .join("|")

const EXTS = ["", ".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".json", "/index.tsx", "/index.ts", "/index.jsx", "/index.js", "/index.mjs"]
function resolveLocal(from: string, spec: string): string | undefined {
  const base = path.resolve(path.dirname(from), spec)
  return EXTS.map((e) => base + e).find((f) => existsSync(f) && statSync(f).isFile())
}

// a package's file for a browser: its exports map (browser, import, module, default, require, in that order), else
// module or main
function conditions(v: unknown): string | undefined {
  if (typeof v === "string") return v
  if (Array.isArray(v)) return conditions(v[0])
  if (v && typeof v === "object") for (const c of ["browser", "import", "module", "default", "require"]) if (c in v) { const r = conditions((v as Record<string, unknown>)[c]); if (r) return r }
  return undefined
}
function exported(exp: unknown, key: string): string | undefined {
  if (exp == null) return undefined
  if (typeof exp === "string" || Array.isArray(exp)) return key === "." ? conditions(exp) : undefined
  const map = exp as Record<string, unknown>
  const keys = Object.keys(map)
  if (keys.length && !keys[0].startsWith(".")) return key === "." ? conditions(map) : undefined
  if (key in map) return conditions(map[key])
  for (const k of keys) {
    const star = k.indexOf("*")
    if (star < 0) continue
    const [a, b] = [k.slice(0, star), k.slice(star + 1)]
    if (key.startsWith(a) && key.endsWith(b) && key.length >= a.length + b.length) return conditions(map[k])?.replace("*", key.slice(a.length, key.length - b.length))
  }
  return undefined
}
function resolvePackage(from: string, spec: string): string | undefined {
  const parts = spec.split("/")
  const n = spec.startsWith("@") ? 2 : 1
  const [pkg, sub] = [parts.slice(0, n).join("/"), parts.slice(n).join("/")]
  for (let d = path.dirname(from); ; d = path.dirname(d)) {
    const dir = path.join(d, "node_modules", pkg)
    const pj = path.join(dir, "package.json")
    if (existsSync(pj)) {
      const j = JSON.parse(readFileSync(pj, "utf8")) as { exports?: unknown; module?: string; main?: string; browser?: unknown }
      const target = exported(j.exports, sub ? `./${sub}` : ".") ?? (sub || (typeof j.browser === "string" ? j.browser : undefined) || j.module || j.main || "index.js")
      return resolveLocal(path.join(dir, "package.json"), `./${target.replace(/^\.\//, "")}`)
    }
    if (d === path.dirname(d)) return undefined
  }
}
const inside = (f: string, roots: string[]) => {
  let real = f
  try {
    real = realpathSync(f)
  } catch {}
  return roots.some((r) => real === r || real.startsWith(r.endsWith(path.sep) ? r : r + path.sep))
}
const ownFile = (f: string) => !f.split(/[/\\]/).includes("node_modules")

/** The artifact's files linked into one script: run as `new Function("require", code)` with the frame's require for
 *  PACKAGES, it returns the artifact file's exports. Its CSS files are gathered for the stylesheet. */
function link(file: string, scope: Scope = {}): { code: string; files: string[]; css: string[]; text: string[]; stamp: string } {
  const roots = scope.roots?.map((r) => {
    try {
      return realpathSync(r)
    } catch {
      return path.resolve(r)
    }
  })
  const ids = new Map<string, number>()
  const mods: string[] = []
  const css: string[] = []
  const text: string[] = []
  const stamps = new Map<string, string>()
  const add = (f: string): number => {
    const known = ids.get(f)
    if (known !== undefined) return known
    const id = ids.size
    ids.set(f, id)
    const src = readFileSync(f, "utf8")
    const own = ownFile(f)
    if (own) (stamps.set(f, createHash("sha1").update(src).digest("hex").slice(0, 12)), text.push(src))
    if (f.endsWith(".json")) {
      mods[id] = `[function (module) { module.exports = ${src.trim() || "null"}; }, {}]`
      return id
    }
    const map: Record<string, number> = {}
    for (const imp of ts.preProcessFile(src, true, true).importedFiles) {
      const spec = imp.fileName
      if ((PACKAGES as readonly string[]).includes(spec)) continue
      const bare = !spec.startsWith(".") && !path.isAbsolute(spec)
      if (bare && !scope.deps) throw new AtError(`${spec} can't be imported here: an artifact imports its own files and ${PACKAGES.join(", ")}`, at(f, src, imp.pos))
      if (bare && spec.startsWith("node:")) throw new AtError(`${spec} is Node's: app code runs in the app's frame, not in Node`, at(f, src, imp.pos))
      const dep = bare ? resolvePackage(f, spec) : resolveLocal(f, spec)
      if (!dep) throw new AtError(bare ? `no package ${spec}: add it to the plugin's dependencies` : `no file for ${spec}`, at(f, src, imp.pos))
      if (roots && !inside(dep, roots)) throw new AtError(`${spec} is outside the plugin's folder`, at(f, src, imp.pos))
      if (dep.endsWith(".css")) {
        if (!css.includes(dep)) (css.push(dep), stamps.set(dep, stampOf([dep])))
        map[spec] = -1
      } else map[spec] = add(dep)
    }
    const out = ts.transpileModule(src, {
      fileName: /\.[mc]?js$/.test(f) ? f.replace(/\.[mc]?js$/, ".jsx") : f,
      reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, isolatedModules: true },
    })
    const d = out.diagnostics?.find((x) => x.category === ts.DiagnosticCategory.Error)
    if (d) throw new AtError(ts.flattenDiagnosticMessageText(d.messageText, "\n"), at(f, src, d.start ?? 0))
    mods[id] = `[function (module, exports, require) {\n${out.outputText}\n}, ${JSON.stringify(map)}]`
    return id
  }
  add(file)
  const code = `"use strict";
var process = { env: { NODE_ENV: "production" } };
var mods = [${mods.join(",\n")}];
var cache = {};
function load(id) {
  if (cache[id]) return cache[id].exports;
  var m = (cache[id] = { exports: {} });
  var map = mods[id][1];
  mods[id][0](m, m.exports, function (spec) { return spec in map ? (map[spec] < 0 ? {} : load(map[spec])) : require(spec); });
  return m.exports;
}
return load(0);
`
  // watched and stamped: the files of its own, not the packages it installed
  const files = [...ids.keys(), ...css].filter(ownFile)
  return { code, files, css, text, stamp: files.map((f) => stamps.get(f)).join("|") }
}

// the stylesheets Tailwind's compiler reads: the feed's (src/index.css) and Tailwind's own, from the app's folder in
// the repo and in raea.app alike (build.sh copies them there)
function stylesheet(id: string, base: string): { path: string; base: string; content: string } {
  const file = id.startsWith(".") || path.isAbsolute(id) ? path.resolve(base, id) : id === "tailwindcss" ? path.join(APP, "node_modules/tailwindcss/index.css") : path.join(APP, "node_modules", id)
  if (!existsSync(file)) throw new Error(`no stylesheet ${id}`)
  return { path: file, base: path.dirname(file), content: readFileSync(file, "utf8") }
}

/** The CSS for the classes the artifact's files use, over the feed's tokens; the feed's fonts are the frame's own. */
async function styles(text: string[], cssFiles: string[]): Promise<string> {
  const { compile } = await import("tailwindcss")
  const feed = readFileSync(path.join(APP, "src/index.css"), "utf8").replace(/^@import "@fontsource[^"]*";\n/gm, "")
  const own = cssFiles.map((f) => readFileSync(f, "utf8")).join("\n")
  const c = await compile(`${feed}\n${own}`, { base: path.join(APP, "src"), loadStylesheet: async (id, base) => stylesheet(id, base) })
  const candidates = new Set(text.flatMap((t) => t.split(/[\s"'`{}()<>;,]+/)).filter((w) => w && w.length < 120))
  return c.build([...candidates])
}

/** A build's error as the frame shows it: what's wrong, and where. */
export function errorOf(e: unknown, file: string): BuildError {
  if (e instanceof AtError) return { message: e.message, ...e.at }
  return { message: String((e as Error)?.message ?? e).split("\n")[0], file }
}

async function build(file: string, scope: Scope): Promise<{ code: string; css: string; files: string[]; stamp: string }> {
  const linked = link(file, scope)
  return { code: linked.code, css: await styles(linked.text, linked.css), files: linked.files, stamp: linked.stamp }
}

function entry(file: string, scope: Scope = {}): Entry {
  let e = entries.get(file)
  if (!e) entries.set(file, (e = { scope, version: 0, files: [], stamp: "", watchers: [], waiting: new Set() }))
  return e
}

function rewatch(file: string, e: Entry, files: string[]) {
  const same = files.length === e.files.length && files.every((f, i) => f === e.files[i])
  if (same && e.watchers.length) return
  e.watchers.forEach((w) => w.close())
  e.files = files
  e.watchers = files.flatMap((f) => {
    try {
      // an editor that saves by renaming replaces the file: the watcher sees a rename, and the next build watches anew
      return [watch(f, () => changed(file))]
    } catch {
      return []
    }
  })
}

function changed(file: string) {
  const e = entries.get(file)
  if (!e) return
  clearTimeout(e.debounce)
  e.debounce = setTimeout(() => {
    // a late event for a write the last build already read (the agent wrote the file, then posted it)
    if (e.stamp && stampOf(e.files) === e.stamp) return
    e.version++
    e.built = undefined
    e.waiting.forEach((wake) => wake())
    e.waiting.clear()
  }, 60)
}

/** The artifact's bundle at its current version: built once a version, kept until a file it was made from changes. */
export function bundle(src: string, scope?: Scope): Promise<Built> {
  const file = sourceOf(src)
  const e = entry(file, scope)
  if (!e.built) {
    const version = e.version
    e.built = build(file, e.scope).then(
      ({ code, css, files, stamp }) => ((e.stamp = stamp), rewatch(file, e, files), { version, code, css }),
      (err) => {
        // a broken file is still watched, so fixing it is a new version
        e.stamp = ""
        rewatch(file, e, [...new Set([file, ...e.files, ...(err instanceof AtError ? [err.at.file] : [])])])
        return { version, error: errorOf(err, file) }
      },
    )
  }
  return e.built
}

/** Answers when the artifact's version moves past `since` (a file changed), or after `ms` with the same version: the
 *  page's long poll, which works the same through raea-api's relay. */
export function next(src: string, since: number, ms = 25_000, scope?: Scope): Promise<{ version: number }> {
  const file = sourceOf(src)
  const e = entry(file, scope)
  if (!e.files.length) rewatch(file, e, [file])
  if (e.version !== since) return Promise.resolve({ version: e.version })
  return new Promise((ok) => {
    const wake = () => (clearTimeout(t), ok({ version: e.version }))
    const t = setTimeout(() => (e.waiting.delete(wake), ok({ version: e.version })), ms)
    e.waiting.add(wake)
  })
}

/** The host's /host/artifact: { op: "bundle", src } or { op: "next", src, version }; a plugin's contribution is named
 *  { plugin, id } in place of src, and its build carries what the person approved for it (permissions, network). */
export async function ask(b: Record<string, unknown>): Promise<unknown> {
  let src = String(b.src ?? "")
  let scope: Scope | undefined
  let approved: { permissions: string[]; network: string[] } | undefined
  if (typeof b.plugin === "string") {
    const c = contribution(b.plugin, String(b.id ?? ""))
    src = c.src
    approved = { permissions: c.permissions, network: c.network }
    scope = { deps: true, roots: [c.dir, path.join(pluginsDir(), "node_modules")] }
  }
  if (b.op === "bundle") return { ...(await bundle(src, scope)), ...approved }
  if (b.op === "next") return next(src, Number(b.version ?? 0), typeof b.ms === "number" ? b.ms : undefined, scope)
  throw new Error(`no artifact op ${String(b.op)}: bundle or next`)
}


/** Every watcher closed, when the host stops. */
export function closeArtifacts() {
  entries.forEach((e) => (clearTimeout(e.debounce), e.watchers.forEach((w) => w.close()), e.waiting.forEach((w) => w())))
  entries.clear()
}

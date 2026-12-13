// The code highlighter the kit uses (kit/panels.tsx), in place of all of shiki: its full bundle names every language
// it knows (about 390 files once split), and what a chat's folder holds is a handful. A language that isn't listed is
// drawn plain.
import { createBundledHighlighter } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"

const ts = () => import("shiki/langs/typescript.mjs")
const tsx = () => import("shiki/langs/tsx.mjs")
const js = () => import("shiki/langs/javascript.mjs")
const md = () => import("shiki/langs/markdown.mjs")
const py = () => import("shiki/langs/python.mjs")
const sh = () => import("shiki/langs/bash.mjs")
const yaml = () => import("shiki/langs/yaml.mjs")
export const bundledLanguages = {
  typescript: ts, ts, tsx, javascript: js, js, jsx: () => import("shiki/langs/jsx.mjs"), json: () => import("shiki/langs/json.mjs"),
  css: () => import("shiki/langs/css.mjs"), html: () => import("shiki/langs/html.mjs"), markdown: md, md, python: py, py, bash: sh, sh, yaml, yml: yaml,
  rust: () => import("shiki/langs/rust.mjs"), toml: () => import("shiki/langs/toml.mjs"),
}
export const bundledThemes = {
  "github-light": () => import("shiki/themes/github-light.mjs"),
  "github-dark": () => import("shiki/themes/github-dark.mjs"),
}
export const createHighlighter = createBundledHighlighter({ langs: bundledLanguages, themes: bundledThemes, engine: () => createJavaScriptRegexEngine() })

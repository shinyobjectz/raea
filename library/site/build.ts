// The library's pages: bun library/site/build.ts OUT. The marks, Geist and the sample cuts are the site's own.
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { transform } from "@solidjs/compiler";
import {
  ALL,
  about,
  BRAND,
  build,
  command,
  curl,
  files,
  GROUPS,
  type Kind,
  kinds,
  NAMES,
  named,
  takes,
  uses,
} from "../build.ts";
import { ICONS } from "../core/icons.ts";
import { needs } from "../needs.ts";
import type { Table } from "../props.ts";

const out = process.argv[2],
  here = import.meta.dir;
await build(out);
mkdirSync(join(out, "components"), { recursive: true });
for (const f of ["before.jpg", "after.jpg", "react.svg"])
  cpSync(join(here, f), join(out, "components", f));
const svg = (path: string) =>
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`,
  icon = (name: string) => svg(about(name).icon),
  safe = (t: string) =>
    t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
  code = (is: string, name = "") =>
    `<div class="code"${name && ` data-name="${name}"`}><button type="button" data-copy>Copy</button><pre tabindex="0"><code>${safe(is.trim())}</code></pre></div>`,
  /** shown for the framework that's chosen, unless there's one */
  only = (name: string, kind: string) => (kinds(name).length > 1 ? ` data-for="${kind}"` : ""),
  inline = (t: string) => safe(t).replace(/`([^`]+)`/g, "<code>$1</code>"),
  /** What our own pages use of Markdown: headings, lists, code and paragraphs. */
  html = (md: string) =>
    md
      .trim()
      .split(/(```[\s\S]*?```)/)
      .map((part) =>
        part.startsWith("```")
          ? code(part.replace(/^```\w*\n|```$/g, ""))
          : part
              .split(/\n{2,}/)
              .filter((x) => x.trim())
              .map((x) => {
                if (x.trim().startsWith("## ")) return `<h2>${inline(x.trim().slice(3))}</h2>`;
                if (x.trim().startsWith("- "))
                  return `<ul>${x
                    .trim()
                    .split(/\n- |^- /)
                    .filter(Boolean)
                    .map((l) => `<li>${inline(l)}</li>`)
                    .join("")}</ul>`;
                return `<p>${inline(x.trim())}</p>`;
              })
              .join(""),
      )
      .join(""),
  /** What a part takes, as tables. */
  table = (
    t: Table,
  ) => `<h3><code>${t.is === "part" ? safe(`<${t.name}>`) : t.name}</code></h3>${t.says && `<p>${inline(t.says)}</p>`}
    ${t.type ? code(t.is === "call" ? t.type : `type ${t.name} = ${t.type}`) : ""}
    ${
      t.props.length
        ? `<table><thead><tr><th>Prop</th><th>Type</th><th>What it is</th></tr></thead><tbody>${t.props
            .map(
              (p) =>
                `<tr><td><code>${p.name}</code>${p.needed ? "<small>needed</small>" : ""}</td><td><code>${safe(p.type)}</code>${p.or ? `<small>${safe(p.or)} unless you say</small>` : ""}</td><td>${inline(p.says)}</td></tr>`,
            )
            .join("")}</tbody></table>`
        : ""
    }${
      t.rest
        ? `<p class="rest">${t.rest.startsWith("<") ? `Everything else goes to its <code>${safe(t.rest)}</code>, a class of yours too.` : `It takes all that <code>&lt;${t.rest}&gt;</code> takes too.`}</p>`
        : ""
    }`,
  link = (n: string, at: string, title: string, mark: string) =>
    `<a href="/components${n && `/${n}`}"${n === at ? ' aria-current="page"' : ""}>${mark}${title}</a>`,
  list = (at: string) =>
    link("", at, "Overview", svg("M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z")) +
    link(BRAND, at, about(BRAND).title, icon(BRAND)) +
    Object.entries(GROUPS)
      .map(
        ([group, names]) =>
          `<b>${group}</b>${names.map((n) => link(n, at, about(n).title, icon(n))).join("")}`,
      )
      .join(""),
  choice = `<div class="tabs kinds" role="radiogroup" aria-label="Framework"><label><input type="radio" name="kind" value="react" checked><img src="/components/react.svg" alt="" width="18" height="16">React</label><label><input type="radio" name="kind" value="solid"><img src="/marks/solid.svg" alt="" width="17" height="16">Solid</label></div>`,
  /** The main button: all an agent needs to know, with what to do with it. */
  agent = (name: string, says: string) =>
    `<button type="button" class="copy" data-agent="${name}" data-says="${says}"${name === BRAND ? "" : " data-solid"}>Copy for agent</button>`,
  /** The same for each framework, shown for the one that's chosen. */
  each = (name: string, is: (k: Kind) => string) =>
    kinds(name)
      .map((k) => `<div${only(name, k)}>${is(k)}</div>`)
      .join(""),
  install = (name: string) =>
    each(
      name,
      (k) => `${code(command(name, k))}<p class="or">or, without npx</p>${code(curl(name, k))}`,
    ),
  /** The front page: which parts are on it, in what order, and how many of its twelve columns each one has. */
  GRID: [name: string, columns: number][] = [
    ["matrix", 7],
    ["player", 5],
    ["stories", 12],
    ["stat", 7],
    ["say", 5],
    ["compare", 7],
    ["comment", 5],
    ["button", 6],
    ["tag", 6],
    ["dots", 7],
    ["search", 5],
    ["segment", 4],
    ["menu", 4],
    ["toast", 4],
    ["canvas", 12],
  ],
  page = readFileSync(join(here, "page.html"), "utf8"),
  put = (at: string, is: Record<string, string>) =>
    Bun.write(
      join(out, `components${at}.html`),
      page.replace(/\{\{(\w+)\}\}/g, (_, k) => is[k]),
    );

await put("", {
  title: "Components for creative review",
  says: "Free components for showing creative work, taking comments and getting it approved.",
  path: "/components",
  list: list(""),
  main: `<div class="hero"><h1>Show the work. <em>Get the yes.</em></h1><p>The parts we use to review creative with clients. Free, and yours to change.</p>${agent(ALL, "Add these components to my app. Read this first, then the page of each part you use.")}</div>
    <div class="grid">${GRID.map(([n, wide]) => `<section style="--wide: ${wide}"><div class="live raea" data-demo="${n}" data-tile></div><a href="/components/${n}">${icon(n)}${about(n).title}<span>${safe(about(n).says)}</span></a></section>`).join("")}</div>
    <div class="across"><h2>All ${NAMES.length} at once</h2>${choice}</div>${install(ALL)}`,
});
for (const name of NAMES) {
  const { title, says } = about(name),
    /** what the props that can be tried may be, by the types */
    may: Record<string, string[] | "icons"> = Object.fromEntries(
      takes(name, "solid")
        .toReversed()
        .flatMap((t) => t.props)
        .flatMap((p): [string, string[] | "icons"][] =>
          p.type === "IconName" ? [[p.name, "icons"]] : p.options ? [[p.name, p.options]] : [],
        ),
    );
  await put(`/${name}`, {
    title,
    says: safe(says),
    path: `/components/${name}`,
    list: list(name),
    main: `<div class="title"><div><h1>${title}</h1><p>${safe(says)}</p></div>${agent(name, `Add this component to my app and connect it to the data I already have. Read all of this first, and do what &quot;Check it&quot; says before you tell me it's done.`)}</div>
      <div class="across"><div class="tabs" role="tablist"><button type="button" role="tab" aria-selected="true" aria-controls="preview">Preview</button><button type="button" role="tab" aria-selected="false" tabindex="-1" aria-controls="code">Code</button></div><button type="button" class="look" data-dark aria-pressed="false" aria-label="Dark">${svg(ICONS.moon)}</button>${kinds(name).length > 1 ? choice : ""}</div>
      <div id="preview" role="tabpanel"><div class="demo raea" data-demo="${name}"></div></div>
      <script type="application/json" id="may">${JSON.stringify(may)}</script>
      <div id="code" role="tabpanel" hidden>${each(name, (k) =>
        files(name, k)
          .filter((f) => f.at === `${name}.tsx` || f.at === `${name}.css`)
          .map((f) => code(f.is, f.at))
          .join(""),
      )}</div>
      <h2>Install</h2>${install(name)}
      ${each(name, (k) => {
        const [use, right] = uses(name, k).split(/(?=## Get it right)/);
        return `${html(use)}<h2>Props</h2>${takes(name, k).map(table).join("")}${html(right)}`;
      })}`,
  });
}
/** The variables, as base.css has them. */
const vars = [
  ...readFileSync(join(here, "../css/base.css"), "utf8")
    .split(":where(:root) {")[1]
    .split("\n}")[0]
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .matchAll(/(--\w[\w-]*):\s*([^;]+);/g),
].map(([, name, is]) => ({ name: named(name), is: named(is.replace(/\s+/g, " ")) }));
await put(`/${BRAND}`, {
  ...{ title: about(BRAND).title, says: safe(about(BRAND).says), path: `/components/${BRAND}` },
  list: list(BRAND),
  main: `<div class="title"><div><h1>${about(BRAND).title}</h1><p>${safe(about(BRAND).says)}</p></div>${agent(BRAND, "Give the components in components/raea my brand&#39;s look, in light and in dark. Take its colours, corners and typeface from what this project already has.")}</div>
    <div class="brand-try" data-brand></div>
    ${html(about(BRAND).body)}
    <h2>Every variable</h2><table class="vars"><thead><tr><th>Name</th><th>Light and dark</th><th>Unless you say</th></tr></thead><tbody>${vars
      .map(({ name, is }) => {
        const colour = /^(#|light-dark\((#|oklch|rgb))/.test(is);
        return `<tr><td><code>${name}</code></td><td>${colour ? ["light", "dark"].map((l) => `<i style="color-scheme: ${l}; background: ${is}"></i>`).join("") : ""}</td><td><code>${safe(is)}</code></td></tr>`;
      })
      .join("")}</tbody></table>`,
});
const css = [
  join(here, "page.css"),
  ...needs(join(here, "page.tsx")).filter((f) => f.endsWith(".css")),
];
await Bun.write(join(out, "components.css"), css.map((f) => readFileSync(f, "utf8")).join("\n"));
const made = await Bun.build({
  entrypoints: [join(here, "page.tsx")],
  minify: true,
  target: "browser",
  plugins: [
    {
      name: "library",
      setup(b) {
        // the styles are in the page's own file
        b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
        b.onLoad({ filter: /\.tsx$/ }, async (a) => ({
          contents: transform(readFileSync(a.path, "utf8"), { filename: a.path }).code,
          loader: "ts",
        }));
      },
    },
  ],
});
if (!made.success) throw new AggregateError(made.logs);
await Bun.write(join(out, "components.js"), made.outputs[0]);

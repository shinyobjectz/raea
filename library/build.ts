// The library as people get it: bun library/build.ts OUT. For each part, in React and in Solid: a file shadcn's command
// reads, a script for curl, and the page an agent reads. It works on what's in this folder and nothing else.
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { needs } from "./needs.ts";
import { listed, props, type Table } from "./props.ts";

const here = import.meta.dir,
  read = (f: string) => readFileSync(join(here, f), "utf8"),
  HOME = "https://renderanything.ai";
export type Name = string;
/** The variables the parts go by. They're short here, as the app has them. What's handed out has `raea-` in each, so none is
 *  somebody else's `--text`. */
const VARS = new Set(
  readdirSync(join(here, "css")).flatMap(
    (f) => read(`css/${f}`).match(/(?<=--)(?!raea-)[a-z][\w-]*/g)!,
  ),
);
export const named = (t: string) =>
  t.replace(/(?<![\w-])--([a-z][\w-]*)/g, (was, name) => (VARS.has(name) ? `--raea-${name}` : was));
/** Every part with a page of its own in docs/, as they're listed. */
export const GROUPS: Record<string, Name[]> = {
  Review: ["matrix", "player", "markup", "comment", "stories", "timeline", "viewer", "compare"],
  Numbers: ["stat", "bars", "dots"],
  "Press and fill in": [
    ...["button", "chip", "segment", "switch", "field", "search", "say", "picture", "dropzone"],
  ],
  "Names and pictures": ["icon", "tag", "face", "logo", "thumb"],
  "Lay out": ["top", "section", "row", "card", "rail", "canvas", "divider", "empty"],
  "Over the page": ["popover", "menu", "dialog", "toast", "tooltip"],
};
export const NAMES: Name[] = Object.values(GROUPS).flat();
/** A page that isn't a part's: how the library takes on a brand. */
export const BRAND = "brand";
for (const f of readdirSync(join(here, "docs")).map((f) => basename(f, ".md")))
  if (f !== BRAND && !NAMES.includes(f)) throw new Error(`docs/${f}.md is in none of the groups`);
export type Kind = "react" | "solid";
const at = (name: Name, kind: Kind) => join(here, kind, `${name}.tsx`);
/** What a part is there for. One without a file in react/ is for Solid alone. */
export const kinds = (name: Name) =>
  (["react", "solid"] as const).filter((k) => name === ALL || existsSync(at(name, k)));
export const item = (name: Name, kind: Kind) => (kind === "solid" ? `${name}-solid` : name);
export const command = (name: Name, kind: Kind) =>
  `npx shadcn@latest add ${HOME}/r/${item(name, kind)}.json`;
export const curl = (name: Name, kind: Kind) => `curl -fsSL ${HOME}/r/${item(name, kind)}.sh | sh`;

/** Every part at once. */
export const ALL = "all";
export function about(name: Name) {
  if (name === ALL)
    return {
      title: "Every component",
      says: `All ${NAMES.length} parts of the library at once.`,
      icon: "",
      body: "",
    };
  const [, head, body] = /^---\n(.*?)\n---\n(.*)$/s.exec(named(read(`docs/${name}.md`)))!,
    is = Object.fromEntries(head.split("\n").map((l) => l.split(/: (.*)/s)));
  return { title: is.title as string, says: is.says as string, icon: is.icon as string, body };
}
/** What a part takes, itself first. */
export function takes(name: Name, kind: Kind): Table[] {
  const all: Table[] = JSON.parse(
      named(
        JSON.stringify(
          props(
            at(name, kind),
            NAMES.filter((n) => kinds(n).includes(kind)).map((n) => at(n, kind)),
          ),
        ),
      ),
    ),
    first = (t: Table) => +(t.name.toLowerCase() !== name);
  return all.toSorted((a, b) => first(a) - first(b));
}
/** How it's used, for one framework. The pages in docs/ are written for React. In Solid what changes is read by calling it,
 *  and a few names are the browser's own; where that isn't all, there's code for each. */
export function uses(name: Name, kind: Kind) {
  const body = about(name)
      .body.replace(/```tsx (react|solid)\n([\s\S]*?)```\n*/g, (_, k, code) =>
        k === kind ? `\`\`\`tsx ${k}\n${code}\`\`\`\n\n` : "",
      )
      .replace(/```tsx\n([\s\S]*?)```/g, (was, code: string) =>
        kind === "react" ? was : `\`\`\`tsx\n${solid(code)}\`\`\``,
      )
      .replace(/```tsx (react|solid)/g, "```tsx")
      .trim(),
    // the parts it's shown with, which don't come with it
    here = files(name, kind).map((f) => f.at),
    also = [...body.matchAll(/components\/raea\/([\w-]+)"/g)]
      .map(([, n]) => n)
      .filter((n) => !here.includes(`${n}.tsx`) && !here.includes(`${n}.ts`));
  return also.length
    ? body.replace(
        /(```tsx[\s\S]*?```)/,
        (code) =>
          `${code}\n\nIt's shown here with ${also.map((n) => `\`${n}\``).join(" and ")}, which ${also.length > 1 ? "don't" : "doesn't"} come with it. Get ${also.length > 1 ? "them" : "it"} the same way.`,
      )
    : body;
}
/** What has a `setOpen` is `open()`. */
const solid = (code: string) =>
  [...code.matchAll(/\bset([A-Z])(\w*)/g)]
    .map(([, a, b]) => a.toLowerCase() + b)
    .reduce(
      (t, name) =>
        t
          .split(/("[^"\n]*")/)
          .map((x, i) =>
            i % 2
              ? x
              : x.replace(new RegExp(`(?<=[{(!] ?|\\? )${name}(?![\\w=:(])`, "g"), `${name}()`),
          )
          .join(""),
      code,
    )
    .replaceAll("popoverTarget", "popovertarget")
    .replaceAll("autoPlay", "autoplay");
/** What an agent is told: how to get it, how it's used, and how to see that it works. */
export function told(name: Name, kind: Kind) {
  const { title, says } = about(name),
    page = uses(name, kind).replace(
      "## Get it right",
      () => `## Props\n\n${listed(takes(name, kind))}\n\n## Get it right`,
    );
  return `# ${title}, for ${kind === "solid" ? "Solid 2" : "React"}

${says} Part of Render Anything's components, free to use and change (Apache 2.0).

## Get it

\`\`\`sh
${command(name, kind)}
\`\`\`

or, without npx:

\`\`\`sh
${curl(name, kind)}
\`\`\`

It puts a few files in \`${FOLDER}\` that are yours to change. Nothing else is installed. If this project keeps its components elsewhere, move the folder there. The project's own global styles have to be loaded before the components', as they are when its first file imports them first. Its colours, corners and type are variables, which you set in your own styles: ${HOME}/components/${BRAND}.md says how. The page's \`color-scheme\`, or a \`dark\` class, decides between light and dark.

${name === ALL ? `## The parts\n\nRead the page of each one before you use it.\n\n${listOf([kind])}` : page}
`;
}
/** Every part with its page, by group. */
const listOf = (of: Kind[]) =>
  Object.entries(GROUPS)
    .map(
      ([group, names]) =>
        `### ${group}\n\n${names
          .filter((n) => of.some((k) => kinds(n).includes(k)))
          .map((n) => {
            const links = kinds(n)
              .filter((k) => of.includes(k))
              .map(
                (k) =>
                  `[${k === "solid" ? "Solid" : "React"}](${HOME}/components/${item(n, k)}.md)`,
              );
            return `- ${about(n).title}: ${about(n).says} ${links.join(", ")}`;
          })
          .join("\n")}`,
    )
    .join("\n\n");
const FOLDER = "components/raea";

/** All it's made of. They're in one folder there, so what they import is beside them. */
export const files = (name: Name, kind: Kind) =>
  [
    ...new Set((name === ALL ? NAMES : [name]).flatMap((n) => [...needs(at(n, kind))].reverse())),
    join(here, "LICENSE"),
  ].map((f) => ({
    at: basename(f),
    is: named(readFileSync(f, "utf8")).replace(
      /^((?:im|ex)port [^;]*?")\.[^"]*\/([^"/]+?)(?:\.tsx?)?";/gm,
      '$1./$2";',
    ),
  }));
/** The same files by curl: they go beside the components there are, and never over a file that's different. */
function script(name: Name, kind: Kind) {
  return `#!/bin/sh
# ${about(name).title}, from ${HOME}/components
set -eu
to=${FOLDER}
[ ! -d src ] || to=src/$to
new=$(mktemp -d)
trap 'rm -rf "\${new:?}"' EXIT
${files(name, kind)
  .map((f) => `cat >"$new/${f.at}" <<'RAEA_END'\n${f.is.trimEnd()}\nRAEA_END`)
  .join("\n")}
for f in "$new"/*; do
  has=$to/$(basename "$f")
  if [ -f "$has" ] && ! cmp -s "$f" "$has"; then
    echo "$has is there and different: move it first. Nothing was changed." >&2
    exit 1
  fi
done
mkdir -p "$to"
cp "$new"/* "$to/"
echo "${about(name).title} is in $to. How to use it: ${HOME}/components/${item(name, kind)}.md"
`;
}

export async function build(out: string) {
  mkdirSync(join(out, "r"), { recursive: true });
  const names = [...NAMES, ALL],
    all = names.flatMap((name) =>
      kinds(name).map((kind) => {
        const { title, says } = about(name);
        return {
          name: item(name, kind),
          // a file of its own place, so it goes in a project with no components.json too
          type: "registry:item",
          title: kind === "solid" ? `${title} for Solid` : title,
          description: says,
          docs: `How to use it: ${HOME}/components/${item(name, kind)}.md`,
          files: files(name, kind).map((f) => ({
            path: `${FOLDER}/${f.at}`,
            target: `~/${FOLDER}/${f.at}`,
            type: "registry:file",
            content: f.is,
          })),
        };
      }),
    ),
    write = (f: string, is: string) => Bun.write(join(out, f), is);
  for (const x of all)
    await write(
      `r/${x.name}.json`,
      JSON.stringify({ $schema: "https://ui.shadcn.com/schema/registry-item.json", ...x }, null, 2),
    );
  await write(
    "r/registry.json",
    JSON.stringify(
      {
        $schema: "https://ui.shadcn.com/schema/registry.json",
        name: "raea",
        homepage: `${HOME}/components`,
        items: all.map((x) => ({ ...x, files: x.files.map(({ content: _, ...f }) => f) })),
      },
      null,
      2,
    ),
  );
  for (const name of names)
    for (const kind of kinds(name)) {
      await write(`r/${item(name, kind)}.sh`, script(name, kind));
      await write(`components/${item(name, kind)}.md`, told(name, kind));
    }
  await write(
    `components/${BRAND}.md`,
    `# ${about(BRAND).title}\n\n${about(BRAND).says}\n${about(BRAND).body}`,
  );
  await write(
    "components/llms.txt",
    `# Render Anything's components\n\n> Parts for apps where people make, compare and approve creative work. React and Solid 2, Apache 2.0.\n\nAll of them at once: ${kinds(
      ALL,
    )
      .map((k) => `[${k === "solid" ? "Solid" : "React"}](${HOME}/components/${item(ALL, k)}.md)`)
      .join(
        ", ",
      )}. In a brand's own colours: [brand](${HOME}/components/${BRAND}.md)\n\n${listOf(["react", "solid"])}\n`,
  );
}
if (import.meta.main) await build(process.argv[2] ?? join(here, "out"));

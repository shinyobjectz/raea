// raea's own Convex project, with the parts of the clients that have one put in: each is a component by its workspace's name.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)),
  write = (at, text) => {
    if (!existsSync(at) || readFileSync(at, "utf8") !== text) writeFileSync(at, text);
  };
/** They're all built together, so a part may only bring in what's its own: else it could read somebody else's code. */
function kept(from) {
  for (const f of readdirSync(from, { recursive: true, withFileTypes: true })) {
    const at = join(f.parentPath, f.name),
      it = relative(from, at);
    if (/^(_generated|node_modules)\b/.test(it)) continue;
    if (f.isSymbolicLink()) throw new Error(`convex/${it} is a link: put the file itself there`);
    if (!f.isFile() || !/\.[cm]?[jt]sx?$/.test(f.name)) continue;
    const loader = /x$/.test(f.name) ? "tsx" : "ts";
    for (const { path } of new Bun.Transpiler({ loader }).scanImports(readFileSync(at, "utf8")))
      if (
        path.startsWith(".")
          ? relative(from, join(f.parentPath, path)).startsWith("..")
          : !/^(convex\/(server|values)|@raea\/clouds\/part)$/.test(path)
      )
        throw new Error(
          `convex/${it} brings in ${path}: a part has its own files, convex/server, convex/values and @raea/clouds/part`,
        );
  }
}
/** `parts` is each workspace's name and the folder its part is in. What's in `to` afterwards can go live as it is. */
export function assemble(to, parts) {
  const names = Object.keys(parts).sort();
  for (const n of names)
    if (!/^[a-z][a-z0-9]*$/.test(n) || n === "app")
      throw new Error(`${n}: a part is named in small letters and numbers`);
  for (const n of names) kept(join(parts[n], "convex"));
  cpSync(join(here, "app"), to, { recursive: true });
  for (const n of names) {
    mkdirSync(join(to, "parts", n), { recursive: true });
    cpSync(join(parts[n], "convex"), join(to, "parts", n), {
      recursive: true,
      filter: (f) => !/_generated|tsconfig\.json$/.test(f),
    });
    write(
      join(to, "parts", n, "convex.config.ts"),
      `import { defineComponent } from "convex/server";\n\nexport default defineComponent("${n}");\n`,
    );
  }
  write(join(to, "convex/parts.ts"), `export const PARTS: string[] = ${JSON.stringify(names)};\n`);
  write(
    join(to, "convex/convex.config.ts"),
    `import { defineApp } from "convex/server";
import { v } from "convex/values";
${names.map((n) => `import ${n} from "../parts/${n}/convex.config.js";\n`).join("")}
const app = defineApp({ env: { RAEA_KEY: v.string() } });
${names.map((n) => `app.use(${n});\n`).join("")}export default app;
`,
  );
}

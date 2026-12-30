#!/usr/bin/env bun
// A client's own part, from nothing to ready:
//   part get NAME [DIR]       a client's code, for somebody who builds it. It asks you to sign in to raea in your browser, the first time
//   part who                  every workspace, and the applications each has
//   part screen DIR           begins an application: DIR is WORKSPACE/screens/NAME
//   part put DIR [WORDS]      a new version of it, to look at. WORDS say what's new
//   part live DIR N           everybody in its workspace has version N. 0 takes it down
//   part new DIR              makes one, or adds what's missing to a workspace that's there. Nothing in it is changed
//   part dev DIR [PORT]       raea itself, on this computer, with the part in it. What you save is there at once
//   part check DIR [--data BACKUP.zip]   whether it can go live: with the live data too, when it's given a backup of it
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  watch,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { get, key, live, put, screen, who } from "./get.mjs";
import { assemble } from "./parts.mjs";
import { up } from "./up.mjs";

const here = import.meta.dir;
const linked = (at) => {
  if (!existsSync(join(at, "node_modules")))
    symlinkSync(join(here, "node_modules"), join(at, "node_modules"));
};
/** Whether raea can ask this of it, as its server does. */
const asks = (db, of) => {
  Object.assign(process.env, { RAEA_DATA: db.url, RAEA_DATA_KEY: db.key, RAEA_WORKSPACE: of });
  delete process.env.RAEA_DOOR;
};

export function make(dir) {
  cpSync(join(here, "new"), dir, { recursive: true, force: false });
  for (const f of ["workflow/products", "workflow/steps", "skills"])
    mkdirSync(join(dir, f), { recursive: true });
  // a package can't have a file of this name in it
  if (!existsSync(join(dir, ".gitignore"))) cpSync(join(dir, "gitignore"), join(dir, ".gitignore"));
  rmSync(join(dir, "gitignore"), { force: true });
  linked(dir);
}

export async function dev(dir, port = 4400) {
  const name = basename(dir),
    at = join(dir, ".data"),
    put = () => assemble(at, { [name]: dir });
  mkdirSync(at, { recursive: true });
  linked(at);
  linked(dir);
  put();
  const db = await up(at);
  // so an editor knows its types
  const types = () =>
    cpSync(join(at, "parts", name, "_generated"), join(dir, "convex/_generated"), {
      recursive: true,
    });
  types();
  let soon;
  const eye = watch(join(dir, "convex"), { recursive: true }, (_, f) => {
    if (f?.startsWith("_generated")) return;
    clearTimeout(soon);
    soon = setTimeout(() => {
      try {
        put();
        setTimeout(types, 3000);
      } catch (e) {
        console.error(e.message);
      }
    }, 100);
  });
  asks(db, name);
  const { serve } = await import("../sdk/serve.ts"),
    s = serve(dir, { port });
  return {
    url: `${s.url}`,
    convex: db.convex,
    stop() {
      eye.close();
      s.stop();
      db.stop();
    },
  };
}

/** What's wrong with it, or nothing. */
export async function check(dir, data) {
  const name = basename(dir),
    at = mkdtempSync(join(tmpdir(), "part-")),
    bad = [];
  let db;
  try {
    linked(at);
    assemble(at, { [name]: dir });
    db = await up(at, { quiet: true });
    if (data) db.convex("import", "--replace-all", "--yes", resolve(data));
    asks(db, name);
    const { own } = await import("../sdk/own.ts"),
      { ICONS } = await import("../ui/icons.ts"),
      { settings, tools } = await own(),
      twice = (all) => all.find((x, i) => all.indexOf(x) !== i);
    for (const p of settings) {
      if (!Object.hasOwn(ICONS, p.icon)) bad.push(`settings, ${p.at}: raea has no icon ${p.icon}`);
      const same = twice(p.rows.map((r) => r.name));
      if (same) bad.push(`settings, ${p.at}: two rows are called ${same}`);
      for (const r of p.rows)
        if (r.kind === "one" && !r.of.includes(r.is))
          bad.push(`settings, ${p.at}: ${r.name} is ${r.is}, which isn't one of its choices`);
    }
    for (const t of tools) if (!t.says) bad.push(`tools, ${t.name}: it doesn't say what it does`);
    const { flow } = await import("../sdk/edit/steps.ts"),
      { products, steps } = flow(dir),
      known = new Set(steps.map((s) => s.name));
    for (const p of products)
      for (const s of p.path)
        if (!known.has(s)) bad.push(`workflow, ${p.name}: there's no step ${s}`);
    if (!bad.length)
      console.log(
        `It can go live: ${settings.length} pages, ${tools.length} tools, ${products.length} products, ${steps.length} steps${data ? ", and the live data fits" : ""}.`,
      );
  } catch (e) {
    bad.push(e.message);
  } finally {
    db?.stop();
    rmSync(at, { recursive: true, force: true });
  }
  return bad;
}

if (import.meta.main) {
  const [what, where, ...more] = process.argv.slice(2),
    dir = where && resolve(where);
  const does = {
    who,
    key: () => key(where, more[0], more[1]),
    get: async () => {
      const at = await get(where, resolve(more[0] ?? where));
      // one that's only just been begun has nothing in it
      if (!existsSync(join(at, "AGENTS.md"))) make(at);
      linked(at);
      console.log(`${at} is ready: AGENTS.md in it says how to go on.`);
    },
    screen: () => {
      screen(dir);
      console.log(`${dir} is ready: open its index.html with bun to see it.`);
    },
    put: () => put(dir, more.join(" ")),
    live: () => live(dir, +more[0]),
  }[what];
  if (does && (where || what === "who")) {
    try {
      if (what === "live" && !/^\d+$/.test(more[0] ?? ""))
        throw new Error("which version? 0 takes it down");
      await does();
      process.exit(0);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  }
  if (!dir || !["new", "dev", "check"].includes(what)) {
    console.error(
      readFileSync(import.meta.path, "utf8")
        .match(/^\/\/.*$/gm)
        .slice(0, 9)
        .join("\n")
        .replace(/^\/\/ ?/gm, ""),
    );
    process.exit(1);
  }
  if (what === "new") {
    make(dir);
    console.log(`${dir} is ready: AGENTS.md in it says how to go on.`);
  } else if (what === "dev") {
    const it = await dev(dir, +more[0] || undefined);
    console.log(it.url);
    for (const how of ["SIGTERM", "SIGINT"])
      process.once(how, () => {
        it.stop();
        process.exit(0);
      });
  } else {
    const bad = await check(dir, more[0] === "--data" ? more[1] : undefined);
    for (const b of bad) console.error(b);
    process.exit(bad.length ? 1 : 0);
  }
}

#!/usr/bin/env bun
import { transform } from "@solidjs/compiler";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "./path.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { command as onProject, COMMANDS, factorsOf, loaded, moment } from "./edit/commands.ts";
import { beatsOf } from "./edit/beats.ts";
import { find, named, open, Refused, start } from "./edit/project.ts";
import { rendered } from "./edit/review.ts";
import { SAY } from "./edit/say.ts";
import { turn, turnsAt } from "./turns.ts";

const OPTIONS = {
  help: { type: "boolean", short: "h" },
  version: { type: "boolean" },
  at: { type: "string" },
  out: { type: "string", short: "o" },
  input: { type: "string" },
  record: { type: "string" },
  hidden: { type: "boolean" },
  live: { type: "boolean" },
  prints: { type: "string" },
  words: { type: "string" },
  after: { type: "string" },
  in: { type: "string" },
  set: { type: "string", multiple: true },
  why: { type: "string" },
  note: { type: "string" },
  person: { type: "string" },
  over: { type: "string" },
  early: { type: "string" },
  late: { type: "string" },
  seen: { type: "boolean" },
  with: { type: "string", multiple: true },
  seconds: { type: "string" },
  shape: { type: "string" },
  size: { type: "string" },
  price: { type: "boolean" },
  on: { type: "string" },
  ink: { type: "string" },
  re: { type: "string" },
  like: { type: "string" },
  pick: { type: "string", multiple: true },
  accounts: { type: "boolean" },
  all: { type: "boolean" },
  json: { type: "boolean" },
  port: { type: "string" },
  socket: { type: "string" },
};
const HELP = `raea render SCENE.tsx OUT.mp4            a film to a video
raea render SCENE.tsx OUT.mp4 --all      every video there is: each name's values with each of the others', in each of the film's sizes
raea render SCENE.tsx OUT.png --at TIME  one moment of it, as 0:14.5; or several side by side, as 0:01,0:02.5,0:04
raea render GAME.tsx OUT.mp4 --input KEYS  a game, as it was played
raea play SCENE.tsx [--record KEYS]      a film or a game in a window
raea page SCENE.tsx [--port 4200]        a film or a game in a browser, which follows every change to it
raea page SCENE.tsx FOLDER               the same as a folder, for any place that serves files: nothing is rendered
raea work [claude|codex|opencode]        has an agent do what the project needs: its brief, or the notes to answer
raea send                                does a step that only sends something, to where the step says
raea generate MODEL TEXT OUT.png         a picture, film, voice or music, made by a model (raea generate video lists them), --with FILE or @IDENTITY
raea phone open|see|play|film|done        the workspace's own Android phone, where there's one
raea own [NAME WHAT=…]                   what this workspace has that no other does, or one of them done
raea research [AGENT]                    in a space: what those it watches run, sorted by its factors
raea workflow TEXT [AGENT]               in a workspace: changes what it makes, and the steps that goes through, as you say
raea identity LINK [AGENT]               who a brand, an app or a channel is, from its site, store page or channel: identities/NAME
raea restore FOLDER [WORKSPACE] [--at T] what was kept in the bucket, as it was then
raea migrate [FOLDER]                    what in it was made for 0.2 or earlier, and what 0.3 has instead: nothing is changed
raea mcp [FOLDER]                        a workspace, for an agent outside raea: Claude Code, Codex, Cursor
raea skill [FOLDER]                      how raea is used, put where those agents look, or in a folder's own
raea serve [FOLDER] [--port 4100]        a workspace: a folder of spaces, for its page and for others to ask of

On the project this folder is in, in its space (raea.db):
${Object.values(COMMANDS)
  .map((c) => `raea ${c}`)
  .join("\n")}

Where there are several videos, --in opening=price,size=1080x1080 says which.
raea help scene shows a drawn scene, raea help 3d one in 3D, raea help water one with water,
raea help game a game and raea help cut one with footage, each with everything in it; raea help use is how to write an automation, and raea help NAME one command.
Any edit takes --why TEXT, --note N (the note it's for) and --person NAME (whose it is; an agent's otherwise).
With --json, a command prints its data: times in it are in samples, 48,000 a second.`;
/** A setting, as what it is: 3, true, or words. */
const settled = ([name, is = "true"]) => [
  name,
  /^(true|false|-?\d+(\.\d+)?)$/.test(is) ? JSON.parse(is) : is,
];
const say = console.error;
// what stopped the scene is said once, below
console.error = (...a) => /REACTIVITY_HALTED/.test(`${a[0]}`) || say(...a);
globalThis.TONE_SILENCE_LOGGING = true;
globalThis.reportError = () => {}; // Solid says a mistake before it throws it, and once is enough
const fail = (m) => {
  console.error(m);
  process.exit(1);
};
process.removeAllListeners("warning").on("warning", (w) => {
  if (w.name !== "ExperimentalWarning") console.error(`${w.name}: ${w.message}`);
});
let given;
try {
  given = parseArgs({ allowPositionals: true, options: OPTIONS });
} catch (e) {
  fail(e.message.split(". ")[0]);
}
const {
    values: v,
    positionals: [command, ...args],
  } = given,
  [file, out = v.out] = args;
if (v.version) {
  console.log(
    JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version,
  );
  process.exit(0);
}
if (!command || command === "help" || v.help) {
  const show = (...f) =>
      f
        .map((n) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), n), "utf8"))
        .join("\n"),
    [on] = args;
  console.log(
    /^(scene|3d|water|game|cut)$/.test(on)
      ? show(`help/${on}.tsx`)
      : on === "use" || on === "automations"
        ? `raea ${COMMANDS.use}\n\nOne of your own is automations/NAME.ts in the project. What it can use, and raea's own:\n\n${show("automation.d.ts", "automations/pauses.ts", "automations/fillers.ts", "automations/repeats.ts", "automations/retakes.ts", "automations/beats.ts")}`
        : COMMANDS[on]
          ? `raea ${COMMANDS[on]}`
          : HELP,
  );
  process.exit(0);
}
const cwd = process.cwd(),
  told = (what) => console.log(`${what}\n\n`),
  stopped = (e) => e instanceof Refused || e.name === "Spent";
/** Does something with the project this folder is in, which is closed again whatever comes of it. */
const held = async (does) => {
  const p = open(find(cwd) ?? start(cwd), cwd);
  try {
    return await does(p);
  } finally {
    p.close();
  }
};
/** Looks at what those a space watches run, and has an agent sort it. */
const researched = async (space) => {
  const { research } = await import("./identity.ts"),
    { sort } = await import("./agent.ts");
  await research(space, told);
  await sort(space, file, told);
};
/** An app's own things, or one of raea's own, as an agent asks for them too. */
const used = async (line) => console.log(await (await import("./relay.ts")).use(line));
/** The commands that are no edit of a cut and no scene. Each does all it's for, and then it's over. */
const ALONE = {
  mcp: async () => (await import("./mcp.ts")).mcp(file),
  skill: async () => console.log((await import("./mcp.ts")).skill(file).join("\n")),
  app: () => used(process.argv.slice(3)),
  generate: () =>
    used([
      command,
      JSON.stringify({
        model: file,
        prompt: out,
        out: args[2],
        with: v.with,
        seconds: v.seconds && +v.seconds,
        shape: v.shape,
        size: v.size,
        price: v.price,
        set: Object.fromEntries((v.set ?? []).map((x) => settled(x.split(/=(.*)/s)))),
      }),
    ]),
  own: () => used(process.argv.slice(2)),
  async phone() {
    if (file !== "keep") return used(process.argv.slice(2));
    (await import("./phone.ts")).keep(out, resolve(args[2]));
    await new Promise(() => {});
  },
  send: async () => (await import("./send.ts")).send(cwd, told),
  async work() {
    const { work } = await import("./agent.ts"),
      { budget, letMake, Spent } = await import("./budget.ts"),
      { carry, moved, now, stage, undone } = await import("./edit/steps.ts"),
      { watched } = await import("./identity.ts");
    // one agent carries it as far as the next person
    for (let on = true; on; ) {
      const { ready, apps, space, was, ...may } = await held((p) => {
        const { ready = [], apps = [] } = now(stage(p)) ?? {};
        return { ready, apps, space: p.space, was: moved(p), most: budget(p), made: letMake(p) };
      });
      // with nobody to look at, whoever does the step asks who it should be
      if (ready.includes("research") && watched(space).length) await researched(space);
      try {
        await work(cwd, file, told, undefined, undefined, {
          ...may,
          apps,
          reports: ready.includes("research"),
          undone: () => held((p) => undone(p, was)),
        });
      } catch (e) {
        if (!(e instanceof Spent && e.ask)) throw e;
        // somebody says whether it's worth more
        const asks = { op: "ask", text: e.message };
        return held((p) => p.edit({ by: "agent", who: "raea" }, () => [asks]));
      }
      on = await held((p) => carry(p, was));
    }
  },
  async identity() {
    const { begin, look, cited } = await import("./identity.ts"),
      { study } = await import("./agent.ts"),
      // in an identity's own folder it looks again
      again = existsSync("identity.md");
    if (!again && !file) throw new Refused("raea identity LINK");
    const dir = again ? cwd : resolve("identities", begin(cwd, file)),
      { posts, pages } = await look(dir, told);
    if (!posts.length && !pages.length) return;
    await study(dir, again ? file : out, told);
    cited(dir);
  },
  async workflow() {
    if (!file)
      throw new Refused(
        'what should be different? raea workflow "the client approves the script first"',
      );
    const { reshape } = await import("./agent.ts"),
      { faults } = await import("./edit/steps.ts"),
      { app, has } = await import("./outside.ts"),
      dir = existsSync("workflow") ? resolve("workflow") : cwd,
      // what it writes of an app is tried first, by looking
      apps = has("apps") ? (await app("accounts").catch(() => [])).map((a) => a.app) : [];
    await reshape(dir, file, out, told, apps);
    const wrong = faults(dirname(dir));
    if (wrong.length) await reshape(dir, wrong.join("\n"), out, told, apps);
  },
  async research() {
    if (!existsSync("space.md")) throw new Refused("this isn't a space: there's no space.md");
    await researched(cwd);
  },
  async restore() {
    const { bucket, restore } = await import("./keep.ts"),
      from = bucket();
    if (!file || !from)
      throw new Refused(
        "raea restore FOLDER [WORKSPACE] [--at 2027-01-09T10:00Z], with S3_BUCKET and its keys",
      );
    const at = v.at && { at: new Date(v.at) };
    console.log(`${await restore(resolve(file), from, { only: out, ...at })} files are back`);
  },
  async migrate() {
    const { scan, said } = await import("./migrate.ts"),
      found = scan(resolve(file ?? "."));
    console.log(v.json ? JSON.stringify(found) : said(found));
    // what's from 0.2 is for a check to act on, as a broken finding is in raea check
    if (found.length) process.exit(1);
  },
  async page() {
    if (!file) throw new Refused("raea page SCENE.tsx [FOLDER]");
    if (!existsSync(file)) throw new Refused(`there's no file ${file}`);
    const { serve, write } = await import("./player/page.ts"),
      how = { which: v.in, port: v.port && +v.port };
    if (out) {
      await write(file, resolve(out), how);
      return console.log(`${out}/index.html, for any place that serves files`);
    }
    console.log((await serve(file, how)).url);
    await new Promise(() => {});
  },
  async serve() {
    const s = (await import("./serve.ts")).serve(file ?? ".", {
      ...(v.port && { port: +v.port }),
      ...(v.person && { person: v.person }),
      ...(v.socket && { socket: resolve(v.socket) }),
    });
    // so an agent outside it can have something shown here: raea mcp
    if (!v.socket) (await import("./mcp.ts")).opened({ url: s.url, root: resolve(file ?? ".") });
    console.log(s.url);
    // whatever it started ends with it
    const end = () => {
      s.stop();
      process.exit(0);
    };
    for (const how of ["SIGTERM", "SIGINT"]) process.once(how, end);
    // and it with the door that started it, however that went
    if (process.env.RAEA_DOOR) process.stdin.once("end", end).resume();
    await new Promise(() => {});
  },
};
if (Object.hasOwn(ALONE, command)) {
  try {
    await ALONE[command]();
  } catch (e) {
    // in an agent's work and in the server, what isn't for whoever asked is raea's own mistake
    const ours = [
      "work",
      "identity",
      "workflow",
      "research",
      "restore",
      "migrate",
      "serve",
    ].includes(command);
    if (ours && !stopped(e)) throw e;
    fail(e.message);
  }
  process.exit(0);
}
// a scene is somebody's code, so where there's a wall it runs behind one, with its own space and no internet
if ((command === "render" || (command === "check" && file)) && !process.env.RAEA_WALLED) {
  const { walled } = await import("./wall.ts"),
    { SECRET } = await import("./outside.ts"),
    { MODELS } = await import("../zoo/models.ts"),
    from = dirname(resolve(file ?? ".")),
    turns = turnsAt(),
    change = [dirname(find(from) ?? start(from)), turns],
    line = walled(process.argv, {
      change,
      see: [MODELS, join(dirname(change[0]), "identities")],
    });
  if (line.length > process.argv.length) {
    mkdirSync(turns, { recursive: true });
    const [status, how] = await once(
      spawn(line[0], line.slice(1), {
        stdio: "inherit",
        env: {
          ...process.env,
          RAEA_WALLED: "1",
          RAEA_MODELS: MODELS,
          RAEA_TURNS: turns,
          HOME: "/tmp",
          RAEA_DOOR: undefined,
          ...Object.fromEntries(SECRET.map((k) => [k, undefined])),
        },
      }),
      "close",
    );
    process.exit(status ?? (how ? 1 : 0));
  }
}
if (!["render", "play"].includes(command) && !COMMANDS[command])
  fail(`there's no command ${command}\n\n${HELP}`);

/** Reading and rendering wait their turn on this computer. */
const mine = () => turn(() => console.error("waiting for a turn"));
const sdk = dirname(fileURLToPath(import.meta.url)),
  /** Where a file or a package of raea's own is. */
  own = (name) => Bun.resolveSync(name, sdk),
  three = (name) => own(`../node_modules/three/build/${name}`),
  dir = mkdtempSync(join(tmpdir(), "raea-")),
  sounds = [],
  models = [],
  media = [];
const said = (o) => JSON.stringify(o),
  path = (p) => p && resolve(p);
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
// stopped is an exit too, or what was built stays behind
for (const how of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(how, () => process.exit(1));
const MEDIA = /\.(mp4|mov|webm|wav|mp3|m4a|ogg|png|jpe?g|webp|svg|woff2?|ttf|otf|ttc|glb|cube)$/i,
  OURS = ["sdk", "zoo", "node_modules"].map((d) => `${realpathSync(join(sdk, "..", d))}/`),
  AGAIN = /\?again$/,
  /** Whether a file is raea's and not the film's. */
  ours = (f) => OURS.some((d) => f.startsWith(d)),
  /** A scene's tags as calls. */
  drawn = (file) =>
    transform(readFileSync(file, "utf8"), {
      filename: file,
      generate: "universal",
      moduleName: join(sdk, "scene.ts"),
    }).code;
/** Where the pieces of a video that's in no workspace are kept, for a render that was stopped to go on from: this person's own, in
 *  the folder the system clears by itself, which an agent may write in too. */
const aside = () => {
  const at = join(tmpdir(), `raea-pieces-${process.getuid?.() ?? ""}`);
  try {
    mkdirSync(at, { recursive: true, mode: 0o700 });
    // where everybody has one folder for it, one somebody else made is no place for them
    if (!process.getuid || statSync(at).uid === process.getuid()) return at;
  } catch {}
};
/** Bundles a scene with what's to be done with it, and says which files it's made of. */
const made = async (scene, run) => {
  if (!existsSync(scene)) fail(`there's no file ${scene}`);
  const start = fileURLToPath(new URL("film-to-run.ts", import.meta.url)); // there's no such file: `files` has it
  const first = fileURLToPath(new URL("dice-first.ts", import.meta.url));
  const { metafile } = await Bun.build({
    entrypoints: [start],
    files: {
      [first]: `import { loading } from "./dice"; loading();`,
      [start]: `import "./dice-first.ts"; import { loaded, loading } from "./dice"; import film from ${said(resolve(scene))}; loading(); if (film.frames) film.dry = (await import(${said(`again:${resolve(scene)}`)})).default; loaded(); ${run}`,
    },
    metafile: true,
    target: "bun",
    outdir: dir,
    naming: "film.mjs",
    conditions: ["browser"],
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "raea",
        setup(b) {
          // a film's own files are in it twice. It's gone through once before it's drawn, and what its code keeps from
          // that, like how far a list of random numbers has got, isn't what it's drawn with
          b.onResolve({ filter: /^again:/ }, (a) => ({
            path: `${a.path.slice(6)}?again`,
            namespace: "again",
          }));
          b.onResolve({ filter: /^\.{1,2}\// }, (a) => {
            if (!AGAIN.test(a.importer) || MEDIA.test(a.path)) return;
            const path = Bun.resolveSync(a.path, dirname(a.importer));
            return ours(path) ? { path } : { path: `${path}?again`, namespace: "again" };
          });
          b.onLoad({ filter: /\?again$/, namespace: "again" }, (a) => {
            const [, file, kind] = a.path.match(/^(.*\.[cm]?(\w+))\?again$/);
            return kind === "tsx"
              ? { contents: drawn(file), loader: "ts" }
              : { contents: readFileSync(file, "utf8"), loader: kind };
          });
          b.onResolve({ filter: /^raea$/ }, () => ({ path: own("./index.tsx") }));
          // whichever Rapier is asked for, it's the quick one: they come out the same on any computer
          b.onResolve({ filter: /^@dimforge\/rapier3d(-[a-z-]+)?$/ }, () => ({
            path: own("@dimforge/rapier3d-simd-compat"),
          }));
          b.onResolve({ filter: /^raea\/water$/ }, () => ({ path: own("./water/index.ts") }));
          b.onResolve({ filter: /^standardized-audio-context$/ }, () => ({
            path: own("./tone-host.ts"),
          }));
          // the one that draws: asked as Bun would ask, it's the one for a server
          b.onResolve({ filter: /^solid-js$/ }, () => ({
            path: own("../node_modules/solid-js/dist/solid.js"),
          }));
          b.onResolve({ filter: /^three(\/webgpu|\/tsl)?$/ }, (a) => ({
            path: three(a.path === "three/tsl" ? "three.tsl.js" : "three.webgpu.js"),
          }));
          b.onResolve({ filter: /^three\/addons\// }, (a) => ({
            path: three(a.path.replace("three/addons", "../examples/jsm")),
          }));
          b.onResolve(
            { filter: /^(@kmamal\/(gpu|sdl)|node-web-audio-api|@takumi-rs\/core)$/ },
            (a) => ({
              path: a.kind === "require-call" ? own(a.path) : import.meta.resolve(a.path),
              external: true,
            }),
          );
          // Three.js's own way to solid words is by fonts it no longer comes with, or a reader it fetches as it's asked for.
          // With no font it makes a plain block
          const words =
            'words in 3D are a tag, in any font the film has: <mesh><textGeometry args={["OPEN", { size: 1, depth: 0.2, weight: 800 }]} /></mesh>';
          b.onResolve({ filter: /^three\/examples\/fonts\/|^https:.*\/opentype/ }, () => {
            throw new Error(words);
          });
          b.onLoad({ filter: /geometries\/TextGeometry\.js$/ }, (a) => ({
            contents: readFileSync(a.path, "utf8").replace(
              "super();",
              `throw new Error(${JSON.stringify(words)});`,
            ),
          }));
          b.onResolve({ filter: MEDIA }, (a) => {
            const its = AGAIN.test(a.importer) ? dirname(a.importer) : a.resolveDir;
            let path = resolve(its, a.path);
            // or a package's, wherever above the scene that's put
            const from = a.path.replace(/^.*node_modules\//, "");
            if (!existsSync(path) && !from.startsWith("."))
              for (let d = its; ; d = dirname(d)) {
                const p = join(d, "node_modules", from);
                if (existsSync(p)) path = p;
                if (existsSync(p) || d === dirname(d)) break;
              }
            if (!existsSync(path)) throw new Error(`there's no file ${a.path}`);
            return { path, namespace: "media" };
          });
          // a scene is anywhere, and has raea's packages as if it were here
          b.onResolve({ filter: /^[@\w][^:]*$/ }, (a) => {
            if (a.importer.includes("node_modules")) return;
            try {
              const path = own(a.path);
              if (path.includes("node_modules")) return { path };
            } catch {}
            if (AGAIN.test(a.importer))
              return { path: Bun.resolveSync(a.path, dirname(a.importer)) };
          });
          b.onLoad({ filter: /.*/, namespace: "media" }, (a) => {
            media.push(a.path);
            if (/\.(wav|mp3|m4a|ogg)$/i.test(a.path)) sounds.push(a.path);
            if (/\.glb$/i.test(a.path)) models.push(a.path);
            return { contents: `export default ${said(a.path)}`, loader: "js" };
          });
          b.onLoad({ filter: /\.tsx$/ }, (a) => ({
            contents: drawn(a.path),
            loader: "ts",
          }));
        },
      },
    ],
  }).catch((e) =>
    fail(
      // a film's own files are in it twice, and what's wrong is said once
      [
        ...new Set(
          (e.errors ?? [e]).map(({ position: at, message }) => {
            const file = at?.file && relative(process.cwd(), at.file.replace(AGAIN, ""));
            return at?.line
              ? `${file}:${lineOf(at)}: ${missing(message, at.lineText)}\n    ${at.lineText.trim()}`
              : `${file ? `${file}: ` : ""}${message}`;
          }),
        ),
      ].join("\n"),
    ),
  );
  // raea's own files aren't part of it: going back to how a film was would put them back too. They're told by where they
  // really are, which is how they were found
  const // in an order of their own: a bundler's is another each time
    all = Object.keys(metafile.inputs)
      .filter((f) => existsSync(f))
      .map((f) => resolve(f))
      .sort(),
    files = all.filter((f) => !ours(f)),
    stamps = (l) => l.map((f) => `${f} ${statSync(f).size} ${statSync(f).mtimeMs}`).join("\n");
  // what a film reads for itself, from a file or the computer, may be other each time, and there's no telling
  const reads = files.some(
    (f) =>
      /\.[jt]sx?$/.test(f) &&
      !/node_modules/.test(f) &&
      /["'](node:)?(fs|child_process)(\/promises)?["']|process\.env\b|\bBun\.|\bfetch\(/.test(
        readFileSync(f, "utf8"),
      ),
  );
  // what a kept piece was made by, for whether it still is what it would be
  return {
    files,
    media,
    made: stamps(all.filter(ours)),
    code: `${stamps([...files, ...media.sort()])}${reads ? `\n${Date.now()} ${process.pid}` : ""}`,
  };
};

/** The line it's on as it was written, which is another once the scene is made into plain code. */
const lineOf = ({ file, line, lineText }) =>
  (existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .findIndex((l) => l.trim() === lineText.trim()) + 1
    : 0) || line;
/** What isn't in a package, by the package's name and not where it's kept. */
const missing = (message, line) =>
  message.replace(
    /^No matching export in ".*" for import "(.+)"$/,
    (_, name) =>
      `${/from\s*["'](.+?)["']/.exec(line)?.[1] ?? "it"} has no "${name}"${name === "Index" ? ": it's <For each={…} keyed={false}>" : ""}`,
  );
/** A mistake, with the part of whose scene it's in: raea's own insides say nothing to whoever wrote it. */
function placed(e) {
  // Solid's own words for it are its insides
  if (/evaluating '\w+\.effect'/.test(e.message))
    e.message =
      "createEffect takes two functions: what it reads, and what it does with that, as in createEffect(() => frame(), (f) => …)";
  if (process.platform === "linux" && `${e.stack}`.includes("node-web-audio-api/load-native"))
    return "music here needs two of the system's own libraries: sudo apt install libasound2t64 libpipewire-0.3-0";
  const built = join(dir, "film.mjs"),
    lines = existsSync(built) ? readFileSync(built, "utf8").split("\n") : [];
  for (const [, , name, at] of `${e.stack}`.matchAll(
    /at (async )?(?:(\S+) \()?\S*film\.mjs:(\d+)/g,
  )) {
    // each file that went in begins with its name
    const from = lines.slice(0, +at).findLast((l) => /^\/\/ \S.*\.[jt]sx?(\?again)?$/.test(l)),
      file = from && resolve(from.slice(3).replace(/^again:|\?again$/g, ""));
    if (
      file &&
      existsSync(file) &&
      !file.startsWith(join(sdk, "..") + sep) &&
      !/node_modules/.test(file)
    )
      return `${relative(process.cwd(), file)}${name && name !== "<anonymous>" ? `, in ${name}` : ""}: ${e.message}`;
  }
  // one raea made says it all
  if (e.constructor?.name === "Error" && e.message) return e.message;
  // sometimes a stack has only where, and not what
  return e.stack?.includes(e.message) ? e.stack : `${e.message ?? e}\n${e.stack ?? ""}`;
}

try {
  if (COMMANDS[command]) {
    if (command === "add") {
      // a link is to a folder or a file in an app that's connected
      const { bring, isLink } = await import("./apps.ts"),
        db = find(process.cwd()) ?? start(process.cwd()),
        p = open(db, process.cwd()),
        read = p.files(),
        all = [];
      p.close();
      for (const a of args)
        all.push(
          ...(isLink(a)
            ? await bring(dirname(db), a, (s) => console.error(`${s}\n\n`), read)
            : [a]),
        );
      args.splice(0, args.length, ...all);
      if (!all.length) process.exit(0);
      await mine();
    }
    const answer = async () => {
      if (command !== "check" || !file) return onProject(command, args, v);
      const from = dirname(resolve(file)),
        db = find(from) ?? (existsSync(join(from, "brief.md")) && start(from)),
        p = db && open(db, from),
        want = factorsOf(v.in),
        found = p ? await p.check(want) : [];
      await made(file, 'import { tried } from "./render"; export default await tried(film);');
      globalThis.raea = {
        placed,
        beats: beatsOf,
        project: p && loaded(p, p.videos(want)[0]),
        sounds,
        models,
      };
      return [...found, ...(await import(pathToFileURL(join(dir, "film.mjs")).href)).default];
    };
    const data = await answer();
    if (command === "check")
      data.sort((a, b) =>
        a.level > b.level ? 1 : a.level < b.level ? -1 : (a.at ?? 0) - (b.at ?? 0),
      );
    console.log(v.json ? JSON.stringify(data) : SAY[command](data));
    if (command === "check" && data.some((f) => f.level === "broken")) process.exit(1);
    process.exit(0);
  }
} catch (e) {
  if (command === "check" && file) fail(`broken  ${placed(e)}`);
  fail(e instanceof Refused || e.name === "Lost" ? e.message : (e.stack ?? e));
}
if (!file || (command === "render" && !out && !v.live)) {
  console.error(HELP);
  process.exit(2);
}
let at, want;
try {
  want = factorsOf(v.in);
  at = (v.at ?? "0")
    .split(",")
    .map((t) => (/^f\d+$/.test(t) ? { frame: +t.slice(1) } : { seconds: moment(t) / 48000 }));
} catch (e) {
  fail(e.message);
}
if (command === "render" && out) mkdirSync(dirname(resolve(out)), { recursive: true });
let played;
try {
  played = v.input && JSON.parse(readFileSync(v.input, "utf8"));
  if (played && !(played.frames > 0 && played.events?.every(Array.isArray))) throw 0;
} catch {
  fail(
    `${v.input} isn't what was played: raea play --record makes one, or write {"frames":120,"events":[[20,"down","space"],[26,"up","space"],[40,"press",620,830],[44,"release",620,830]]}, each with its frame`,
  );
}
const db = find(dirname(resolve(file)));
// a page looks for them in its space, which may have no database yet
const space = db ? dirname(db) : v.live && dirname(dirname(resolve(file)));
const shelf = space ? join(space, ".pieces") : aside();
const { files, ...by } = await made(
  file,
  command === "play"
    ? `import { play } from "./play"; console.log(await play(film, { ...${said({ record: path(v.record), played, hidden: v.hidden, prints: path(v.prints) })}, sounds: globalThis.raea.sounds, models: globalThis.raea.models })); process.exit(0);`
    : `import { write } from "./render"; const { all, done, models, tell } = globalThis.raea; if (!(await all?.(film))) { const how = await write(film, ${said(path(out ?? ""))}, { ...${said({ at, played, file: path(file), prints: path(v.prints), pieces: shelf ?? dir, kept: !!shelf })}, models, tell }); if (!tell) console.log(how); await done?.(film); } process.exit(0);`,
);
if (command === "render" && !v.all && v.at === undefined) await mine();
setInterval(() => {}, 1e3); // work on other threads doesn't keep Node running
/** Renders each video on its own, five at a time, named for what it is. True when that was asked for. */
const all = (p) => async (film) => {
  if (!v.all) return false;
  // in every size the film has, though the cut may only name one of them
  const each = [
    ...new Map(
      (p?.videos(want) ?? [want])
        .flatMap((f) =>
          want.size || !film.sizes
            ? [f]
            : [...film.sizes, f.size ?? []].flat().map((size) => ({ ...f, size })),
        )
        .map((f) => [named(f), f]),
    ).values(),
  ];
  // what several of them show is made once, by whichever comes to it first
  const together = randomUUID();
  const next = async () => {
    for (let f; (f = each.shift()); ) {
      const to = out.replace(
        /(\.\w+)$/,
        `${Object.values(f)
          .map((x) => `-${x.replace(/[^\p{L}\p{N}]+/gu, "-")}`)
          .join("")}$1`,
      );
      const [status] = await once(
        spawn(
          process.execPath,
          [
            fileURLToPath(import.meta.url),
            "render",
            file,
            to,
            ...(named(f) ? ["--in", named(f)] : []),
          ],
          { stdio: "inherit", env: { ...process.env, RAEA_TOGETHER: together } },
        ),
        "close",
      );
      if (status) process.exit(status);
    }
  };
  await Promise.all(Array.from({ length: 5 }, next));
  return true;
};
try {
  const p = db && open(db, dirname(resolve(file))),
    wrong = p ? (await p.check(want)).filter((f) => f.level === "broken") : [];
  if (wrong.length) throw new Refused(`not rendered:\n${wrong.map((f) => f.what).join("\n")}`);
  const factors = p ? p.videos(want)[0] : want,
    head = p?.head(),
    project = p && loaded(p, factors);
  const done = async (film) => {
    if (v.live) return;
    if (named(factors)) console.log(`the video is ${named(factors)}`);
    if (!p || !film.frames || !/\.(mp4|mov)$/.test(out)) return;
    p.still = false;
    console.log(
      `r${await rendered(p, out, head, factors, project.cut, Math.round((film.frames * 48000) / (film.fps ?? 30)), p.kept(files))}`,
    );
  };
  const tell = v.live && ((o) => console.log(JSON.stringify(o)));
  globalThis.raea = {
    beats: beatsOf,
    sounds,
    models,
    project,
    factors,
    all: all(p),
    done,
    tell,
    ...by,
  };
  // a page that's watching can draw it itself, before any of it is made here
  if (tell) {
    const [{ bundle }, { pack }] = await Promise.all([
        import("./player/build.ts"),
        import("./player/player.ts"),
      ]),
      is = await bundle(resolve(file), { project, factors }).catch(() => {});
    console.log(JSON.stringify({ drawn: is?.bundle ?? null, files: [...(is?.files ?? [])] }, pack));
  }
  await import(pathToFileURL(join(dir, "film.mjs")).href);
} catch (e) {
  fail(e instanceof Refused || e.name === "Lost" ? e.message : placed(e));
}

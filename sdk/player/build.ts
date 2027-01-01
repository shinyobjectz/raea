// What a browser is given: the engine once, in files that stay the same from film to film, and each film as its own code
// alone, which is small and takes the engine's modules by name.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { transform } from "@solidjs/compiler";
import { normalize } from "node:path";
import { fileURLToPath } from "node:url";
import type { BuildConfig, BunPlugin } from "bun";
import { basename, dirname, join, resolve } from "../path.ts";
import { AUDIO, MEDIA, mediaKind, mediaPath } from "../media";
import type { Loaded } from "../edit/commands";

const here = dirname(fileURLToPath(import.meta.url)),
  sdk = dirname(here),
  modules = join(sdk, "../node_modules"),
  // written as the system writes them: a file by two names is two modules, each with a state of its own
  three = (name: string) => normalize(join(modules, "three/build", name)),
  seam = (name: string) => normalize(join(here, "seams", `${name}.ts`));

/** The parts of the engine that know they're on a computer, and what stands in for each. */
const SEAMS: Record<string, string> = {
  [join(sdk, "gpu")]: seam("gpu"),
  [join(sdk, "ffmpeg")]: seam("ffmpeg"),
  [join(sdk, "frames")]: seam("ffmpeg"),
  [join(sdk, "footage")]: seam("footage"),
  [join(sdk, "rays/chip")]: seam("rays"),
  [join(sdk, "rays/clean")]: seam("clean"),
  [join(sdk, "paint")]: seam("paint"),
  [join(sdk, "pieces")]: seam("pieces"),
  [join(sdk, "../zoo/models")]: seam("models"),
};
/** The names a film's code has for the engine, and what each is. */
const NAMES: Record<string, string> = {
  raea: `export * from ${JSON.stringify(join(sdk, "index.tsx"))}`,
  "raea/audio": `export * from ${JSON.stringify(join(sdk, "audio/index.ts"))}`,
  "raea/scene": `export * from ${JSON.stringify(join(sdk, "scene.ts"))}`,
  "solid-js": `export * from "solid-js"`,
  "three/webgpu": `export * from "three/webgpu"`,
  "three/tsl": `export * from "three/tsl"`,
};
/** The flat player has no Three.js: a film of footage, words and pictures needs none, nor WebGPU. */
const FLAT: Record<string, string> = {
  ...SEAMS,
  [join(sdk, "gpu")]: seam("flat/gpu"),
  [join(here, "seams/gpu")]: seam("flat/gpu"),
  [join(sdk, "footage")]: seam("flat/footage"),
  [join(sdk, "model")]: seam("flat/model"),
  [join(sdk, "rays")]: seam("flat/rays"),
  [join(sdk, "care")]: seam("flat/care"),
  [join(sdk, "letters")]: seam("flat/letters"),
};
/** Windows says who asks for a module its own way. */
const same = (path: string) => path.replaceAll("\\", "/");
const jsx = (moduleName: string): BunPlugin => ({
  name: "jsx",
  setup(b) {
    b.onLoad({ filter: /\.tsx$/ }, ({ path }) => ({
      contents: transform(readFileSync(path, "utf8"), {
        filename: path,
        generate: "universal",
        moduleName,
      }).code,
      loader: "ts",
    }));
  },
});
const seams = (flat: boolean): BunPlugin => ({
  name: "seams",
  setup(b) {
    b.onResolve({ filter: /^\.{1,2}\// }, (a) => {
      const at = join(a.resolveDir, a.path).replace(/\.ts$/, "");
      // what stands in for a part may build on that part
      if (
        same(a.importer).startsWith(join(here, "seams")) &&
        at.startsWith(sdk) &&
        !at.startsWith(here) &&
        at !== join(sdk, "scene")
      )
        return;
      const path = (flat ? FLAT : SEAMS)[at];
      return path ? { path } : undefined;
    });
    b.onResolve({ filter: /^node:/ }, () => ({ path: seam("node") }));
    b.onResolve({ filter: /^@takumi-rs\/core$/ }, () => ({ path: seam("takumi") }));
    b.onResolve({ filter: /^standardized-audio-context$/ }, () => ({
      path: normalize(join(sdk, "tone-host.ts")),
    }));
    b.onResolve({ filter: /^node-web-audio-api$/ }, () => ({ path: seam("webaudio") }));
    b.onResolve({ filter: /^three(\/webgpu|\/tsl)?$/ }, (a) => ({
      path: flat
        ? seam("flat/three")
        : same(a.importer) === join(sdk, "stage.ts") && a.path === "three/webgpu"
          ? seam("three")
          : three(a.path === "three/tsl" ? "three.tsl.js" : "three.webgpu.js"),
    }));
    b.onResolve({ filter: /^three\/addons\// }, (a) => ({
      path: flat ? seam("flat/three") : three(a.path.replace("three/addons", "../examples/jsm")),
    }));
  },
});
const built = async (options: BuildConfig) => {
  const { outputs } = await Bun.build({
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    ...options,
  });
  return Promise.all(
    outputs.map(async (o) => [basename(o.path), new Uint8Array(await o.arrayBuffer())] as const),
  );
};

/** The names a film's code takes the engine by. */
const namesOf = (flat: boolean) =>
  Object.keys(NAMES).filter((n) => !flat || !n.startsWith("three"));
/** The engine for a browser, as files by name. */
async function engine(flat: boolean) {
  const names = namesOf(flat),
    /** there are no such files: `files` has them */
    named = Object.fromEntries(
      names.map((n) => [join(here, `${n.replace("/", "-")}.ts`), NAMES[n]]),
    );
  const [all, thread] = await Promise.all([
    built({
      entrypoints: [join(here, "start.ts"), ...Object.keys(named)],
      files: named,
      splitting: true,
      minify: true,
      naming: { entry: "[name].[ext]", chunk: "[hash].[ext]" },
      plugins: [seams(flat), jsx(join(sdk, "scene.ts"))],
    }),
    built({
      entrypoints: [join(here, "mixing.ts")],
      minify: true,
      format: "iife",
      plugins: [
        {
          name: "mixing",
          setup(b) {
            b.onResolve({ filter: /^\.\/(ffmpeg\.ts|music)$/ }, () => ({ path: seam("mixed") }));
          },
        },
      ],
    }),
  ]);
  const files = new Map<string, Uint8Array>([...all, ...thread]);
  files.set("takumi.wasm", readFileSync(join(modules, "@takumi-rs/wasm/pkg/takumi_wasm_bg.wasm")));
  return files;
}

type Engine = { files: Map<string, Uint8Array>; names: string[]; at: string };
const engines = new Map<boolean, Promise<Engine>>();
/** Bun's names for the parts say where the program was started, and the door and a workspace differ in that: a program of its
 *  own, always started here, makes them. */
async function made(flat: boolean): Promise<Engine> {
  const by = Bun.spawn([process.execPath, fileURLToPath(import.meta.url), `${flat}`], {
      cwd: dirname(sdk),
      stderr: "inherit",
    }),
    text = await new Response(by.stdout).text();
  if (await by.exited) throw new Error("the engine for a browser couldn't be made");
  const files = new Map<string, Uint8Array>(
      Object.entries<string>(JSON.parse(text)).map(([name, b]) => [name, Buffer.from(b, "base64")]),
    ),
    sum = createHash("md5").update(text).digest("hex").slice(0, 12);
  return { files, names: namesOf(flat), at: `engine/${flat ? "flat" : "whole"}-${sum}/` };
}
if (import.meta.main)
  await Bun.write(
    Bun.stdout,
    JSON.stringify(
      Object.fromEntries(
        [...(await engine(process.argv[2] === "true"))].map(([name, b]) => [
          name,
          Buffer.from(b).toString("base64"),
        ]),
      ),
    ),
  );
/** The engine a film needs, made once, and the folder it's in: another engine has another name, so any copy of it is good. */
export const engineFor = (flat: boolean) =>
  engines.get(flat) ?? engines.set(flat, made(flat)).get(flat)!;
/** One of the engine's files, for anybody: a film's frame is nobody to the server, and there's nothing in it but raea. */
export async function served(path: string) {
  const [, folder, kind, name] = /^\/?(engine\/(flat|whole)-\w+\/)([\w.-]+)$/.exec(path) ?? [];
  if (!folder) return;
  const { at, files } = await engineFor(kind === "flat"),
    b = at === folder && files.get(name);
  if (b)
    return new Response(b as Uint8Array<ArrayBuffer>, {
      headers: {
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=31536000, immutable",
        "content-type": name.endsWith(".js") ? "text/javascript" : "application/wasm",
      },
    });
}

type Told = Omit<Loaded, "named" | "gone"> & {
  named: Record<string, ReturnType<Loaded["named"]>>;
  gone: Record<string, string>;
};
export type Bundle = {
  code: string;
  /** the files read before it starts, and those of them that are models; its sounds, for a game */
  whole: string[];
  models: string[];
  sounds: string[];
  /** it's footage, words and pictures alone, which the flat player can draw */
  flat: boolean;
  /** its code keeps something from one frame to the next, so a frame is only right after those before it */
  keeps: boolean;
  project?: Told;
  told: { factors?: Record<string, string> };
  /** bytes of the graphics chip's memory for frames drawn ahead */
  memory?: number;
};
/** What in a scene's code remembers: with any of it, a seek runs the frames between. */
const KEEPS =
  /\b(createSignal|createStore|createEffect|createRenderEffect|createMemo|onFrame|onChip|onKey|useKey|usePointer|createOptimistic|Math\.random|Date\.now|performance\.now)\b|createElement\("model"/;

/** Tags that are part of a page, or of a film's sound. Any other is Three.js's own. */
const PAGE =
  /^(div|span|p|b|i|em|strong|u|s|small|br|h[1-6]|ul|ol|li|section|header|footer|main|article|a|label|img|video|sound|music)$/;
const isFlat = (code: string) =>
  !/from ?"three\/|\b(shader|depth|onClick)\b|\b(grade|lut|game)\(/.test(code) &&
  [...code.matchAll(/\bcreateElement\d*\("([^"]+)"/g)].every(([, tag]) => PAGE.test(tag));

/** A film's code for the player, and the files it may read, each by a name that says nothing of this computer. */
export async function bundle(
  scene: string,
  {
    project,
    factors,
    env = {},
    memory,
  }: {
    project?: Loaded;
    factors?: Record<string, string>;
    env?: Record<string, string>;
    memory?: number;
  } = {},
): Promise<{ bundle: Bundle; files: Map<string, string> }> {
  const files = new Map<string, string>(),
    media: string[] = [];
  /** A changed file has another name, so nothing old is kept. */
  const name = (path: string) => {
    if (!existsSync(path)) throw new Error(`there's no file ${path}`);
    const { mtimeMs, size } = statSync(path),
      id = `${createHash("md5").update(`${path} ${mtimeMs} ${size}`).digest("hex").slice(0, 12)}/${basename(path)}`;
    files.set(id, path);
    return id;
  };
  const [[, own]] = await built({
    entrypoints: [resolve(scene)],
    // it would say each file's place on this computer in a comment
    minify: { whitespace: true },
    external: Object.keys(NAMES),
    banner: `const process={env:${JSON.stringify(env)}};`,
    plugins: [
      {
        name: "film",
        setup(b) {
          b.onResolve({ filter: /^three$/ }, () => ({ path: "three/webgpu", external: true }));
          b.onResolve({ filter: /^three\/addons\// }, (a) => ({
            path: three(a.path.replace("three/addons", "../examples/jsm")),
          }));
          // a scene is anywhere, and has raea's packages as if it were here
          b.onResolve({ filter: /^[@\w][^:]*$/ }, (a) => {
            // it's big, so it goes with the films that have it, and takes the engine by name as they do
            if (a.path === "raea/audio/kit") return { path: join(sdk, "audio/kit.ts") };
            if (a.path === "raea/water") return { path: join(sdk, "water/index.ts") };
            if (/^@dimforge\/rapier3d(-[a-z-]+)?$/.test(a.path))
              return { path: Bun.resolveSync("@dimforge/rapier3d-simd-compat", sdk) };
            if (NAMES[a.path] || a.importer.includes("node_modules")) return;
            try {
              return { path: Bun.resolveSync(a.path, sdk) };
            } catch {}
          });
          b.onResolve({ filter: MEDIA }, (a) => {
            const path = resolve(a.resolveDir, mediaPath(a.path));
            if (!existsSync(path)) throw new Error(`there's no file ${a.path}`);
            return { path, namespace: mediaKind(a.path) };
          });
          for (const namespace of ["media", "sample"])
            b.onLoad({ filter: /.*/, namespace }, (a) => {
              const id = name(a.path);
              if (namespace === "media") media.push(id);
              return { contents: `export default ${JSON.stringify(id)}`, loader: "js" };
            });
        },
      },
      jsx("raea/scene"),
    ],
  });
  const code = new TextDecoder().decode(own),
    of = (kind: RegExp) => media.filter((f) => kind.test(f));
  return {
    files,
    bundle: {
      code,
      whole: of(/\.(png|jpe?g|webp|svg|woff2?|ttf|otf|ttc|glb|cube)$/i),
      models: of(/\.glb$/i),
      sounds: of(AUDIO),
      flat: isFlat(code),
      keeps: KEEPS.test(code),
      project: project && told(project, code, name),
      told: { factors },
      memory,
    },
  };
}
/** The cut as plain data. What a scene is tied to is asked here, for everything written in its code. */
function told(p: Loaded, code: string, name: (path: string) => string): Told {
  const named: Told["named"] = {},
    gone: Told["gone"] = {};
  for (const [, of] of code.matchAll(/["'`]((?:p|s\d+:)?[\d.,\s-]+)["'`]/g))
    try {
      named[of] = p.named(of);
      if (!named[of].spans.length && !named[of].pick) gone[of] = p.gone(of);
    } catch {} // not something of the cut's, or something the scene will be refused for
  const used = new Set([...p.cut.parts, ...p.cut.pictures].map((q) => q.source));
  return {
    ...p,
    named,
    gone,
    files: new Map(
      [...p.files]
        .filter(([id]) => used.has(id))
        .map(([id, f]) => [id, { ...f, path: name(f.path) }]),
    ),
  };
}

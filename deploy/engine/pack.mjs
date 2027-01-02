// raea as somebody installs it: raea itself, the packages it runs on without what nobody runs, Bun, and the FFmpeg in
// the folder that's given, from ffmpeg.sh. It goes in deploy/out/raea, as the installers at raea.io unpack it: bin/raea
// and share/raea. Then it's tried, and put in deploy/out/raea.tar.gz, or raea.zip on Windows.
//
//   bun deploy/engine/pack.mjs FFMPEG_FOLDER [render]     render: only what makes a film into a video, for a server
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const [ffmpeg, only] = process.argv.slice(2),
  { platform, execPath, env } = process,
  here = import.meta.dir,
  repo = resolve(here, "../.."),
  out = join(repo, "deploy/out/raea"),
  to = join(out, "share/raea"),
  packages = join(to, "node_modules"),
  system = `${platform}-${process.arch}`,
  exe = platform === "win32" ? ".exe" : "";
if (!ffmpeg || (only && only !== "render"))
  throw new Error("bun deploy/engine/pack.mjs FFMPEG_FOLDER [render]");
/** Every file in a folder, by its path from there with "/" in it. */
const filesOf = (cwd) =>
  [...new Bun.Glob("**/*").scanSync({ cwd, dot: true })].map((f) => f.replaceAll("\\", "/"));
/** Runs a program to its end, and stops everything if it can't do it. */
const run = (line, options = {}) => {
  if (!Bun.spawnSync(line, { stdio: ["ignore", "inherit", "inherit"], ...options }).success)
    throw new Error(`${line.join(" ")} didn't work`);
};

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "bin"), { recursive: true });
for (const f of ["sdk", "skills", "zoo", "package.json", "bun.lock", "tsconfig.json", "LICENSE"])
  cpSync(join(repo, f), join(to, f), { recursive: true });
if (!only)
  for (const f of ["ui", "library"]) cpSync(join(repo, f), join(to, f), { recursive: true });
run([execPath, "install", "--production", "--frozen-lockfile"], { cwd: to });

/** Packages nothing here runs: the same done another way, and what only those ask for. */
const never = [
  ".bin",
  "@babel",
  "@emnapi",
  "@napi-rs",
  "@protobufjs",
  "@solidjs/compiler-wasm32-wasi",
  "@takumi-rs/core-linux-x64-musl",
  "@types",
  "@tybys",
  "automation-events",
  "csstype",
  "flatbuffers",
  "guid-typescript",
  "long",
  "platform",
  "protobufjs",
  "seroval",
  "seroval-plugins",
  "standardized-audio-context", // sdk/tone-host.ts is in its place
  "undici-types",
];
/** What a server that only renders has no use for: a window, a page, and models that look and listen. */
const forPeople = [
  "@kmamal/sdl",
  `@kmamal/sdl-${system}`,
  "@solidjs/web",
  "@takumi-rs/wasm",
  "mediabunny",
  "onnxruntime-common",
  "onnxruntime-web",
];
/** What's run of a package, where that isn't all of it. The rest is for a browser, or for whoever works on it. */
const some = {
  "@dimforge/rapier3d-simd-compat": /^dist\/rapier\.mjs$/,
  "@kmamal/sdl": /^src\/javascript\//,
  "@solidjs/signals": /^dist\/prod\//,
  "@solidjs/universal": /^dist\/universal\.js$/,
  "@solidjs/web": /^dist\/web\.js$/,
  "@takumi-rs/wasm": /^(dist\/.*\.mjs|pkg\/.*\.wasm)$/,
  mediabunny: /^dist\/modules\/(src|shared)\/.*\.js$/,
  "node-web-audio-api": RegExp(`^(js/.*|[\\w-]+\\.js|.*\\.${system}[\\w-]*\\.node)$`),
  "onnxruntime-common": /^dist\/esm\//,
  "onnxruntime-web": /^dist\/(ort\.node\.min\.mjs|ort-wasm-simd-threaded\.(wasm|mjs))$/,
  "solid-js": /^dist\/(solid|internal)\.js$/,
  // draco's and basis' own programs are asked for by where three.js is on a site, and a film isn't on one
  typescript: /^lib\/typescript\.js$/, // parse scenes for migrate, without running them
  three: /^(build\/three\.(core|nodes|tsl|webgpu)\.js|examples\/jsm\/(?!libs\/(draco|basis)\/).*)$/,
  "three-waterworks": /^lib\/.*\.js$/,
  tone: /^build\/esm\//,
};
for (const name of [...never, ...(only ? forPeople : [])])
  rmSync(join(packages, name), { recursive: true, force: true });
for (const f of filesOf(packages)) {
  const [, name, file] = /^((?:@[^/]+\/)?[^/]+)\/(.+)$/.exec(f);
  if (/^(package\.json|(licen[cs]e|notice|copying).*)$/i.test(file)) continue;
  if (
    /\.(map|md|markdown|flow|py[co]?|pyi|ipynb)$|\.d\.[cm]?ts$/i.test(file) ||
    some[name]?.test(file) === false
  )
    rmSync(join(packages, f));
  // names in a library, for whoever looks for a mistake in it
  else if (/\.(node|dylib|so[.\d]*)$/.test(file) && platform !== "win32")
    run(["strip", platform === "darwin" ? "-x" : "--strip-unneeded", join(packages, f)]);
}

if (platform === "win32") {
  const raea = join(out, "bin/raea.exe");
  run(["rustc", "-O", "-C", "target-feature=+crt-static", join(here, "raea.rs"), "-o", raea]);
  cpSync(raea, join(to, "sdk/bin/raea.exe"));
} else cpSync(join(here, "raea.sh"), join(out, "bin/raea"));
writeFileSync(
  join(out, "README.txt"),
  "raea, the Render Anything Engine. Start with: raea help\nhttps://github.com/shinyobjectz/raea\n",
);
// a Linux has a package for it
const headers = join(resolve(ffmpeg), "include");
if (platform !== "linux")
  cpSync(ffmpeg, join(to, "bin"), { recursive: true, filter: (f) => resolve(f) !== headers });
// the chip's own ray tracing
run(["bash", join(here, "rays.sh"), "library", join(to, "bin")]);
// what draws on a video's own frames, for the FFmpeg beside it or a Linux's own. Windows' go by way of FFmpeg
if (platform !== "win32")
  run(["bash", join(here, "frames.sh"), join(to, "bin")], {
    env: { ...env, FFMPEG_HEADERS: headers },
  });
cpSync(execPath, join(to, `bin/bun${exe}`), { dereference: true });
/** A program or library of a Mac's, which Apple wants signed one by one. */
const runs = (f) => readFileSync(f).subarray(0, 4).toString("hex") === "cffaedfe";
if (env.APPLE_SIGNING_IDENTITY)
  for (const f of filesOf(to).map((f) => join(to, f)))
    if (runs(f)) {
      const how = ["--force", "--options", "runtime", "--timestamp"],
        by = ["--entitlements", join(here, "entitlements.plist"), "-s"];
      run(["codesign", ...how, ...by, env.APPLE_SIGNING_IDENTITY, f]);
    }

const scripts = filesOf(to).filter((path) => /\.(py[co]?|pyi|ipynb)$/i.test(path));
if (scripts.length)
  throw Error("Unexpected Python in the installed package: " + scripts.join(", "));

// what it can't do without is missed here, and not by whoever installs it
const tried = mkdtempSync(join(tmpdir(), "raea-tried-"));
cpSync(join(here, "try.tsx"), join(tried, "try.tsx"));
cpSync(join(here, "../../tests/unit/films/light.tsx"), join(tried, "light.tsx"));
run([join(out, `bin/raea${exe}`), "render", "try.tsx", "try.mp4"], { cwd: tried });
run([join(out, `bin/raea${exe}`), "render", "light.tsx", "light.png", "--at", "0:00"], {
  cwd: tried,
  env: { ...env, RAYS: "4" },
});
if (!only) {
  // Run the installed JS from a different project. Exercise the actual banks
  // and native Tone host without a network, a model or a checkout in the path.
  const raea = join(out, `bin/raea${exe}`);
  cpSync(join(to, "sdk/help/score.tsx"), join(tried, "score.tsx"));
  run([raea, "migrate", ".", "--json"], { cwd: tried });
  run([raea, "audio", "score.tsx", "--out", "song"], { cwd: tried });
  run(
    [raea, "foley", "--palette", "builtin", "--note", "ceramic mug", "--takes", "1", "--out", "fx"],
    { cwd: tried },
  );
  for (const file of ["song/score.mid", "song/mix.wav", "fx/take-1.wav", "fx/CREDITS.txt"])
    if (!statSync(join(tried, file)).size) throw Error("Missing audio output " + file);
  run([join(out, `bin/raea${exe}`), "page", "try.tsx", "page"], { cwd: tried });
  run([join(to, `bin/bun${exe}`), join(here, "try.mjs"), to, join(tried, "try.mp4")], {
    env: { ...env, PATH: `${join(to, "bin")}${delimiter}${env.PATH}` },
  });
}
rmSync(tried, { recursive: true });

const archive = `${out}${exe ? ".zip" : ".tar.gz"}`,
  cwd = resolve(out, "..");
rmSync(archive, { force: true });
if (exe) run(["7z", "a", "-tzip", "-mx=9", "-bso0", archive, "raea"], { cwd });
else {
  // without what a Mac adds to a file, which a tar elsewhere would leave beside it
  const tar = Bun.spawnSync(["tar", "-cf", "-", "raea"], {
    cwd,
    env: { ...env, COPYFILE_DISABLE: "1" },
  }).stdout;
  writeFileSync(archive, Bun.gzipSync(tar, { library: "libdeflate", level: 12 }));
}
/** What a download may be, in MB: a little over what it is. More is for a reason, or a mistake. */
// 0.3.3 adds 17 MB of sounds, so that films stop sharing the same few.
// 0.3.2 includes the first 5 MB of them, 2.6 MB of instruments, the audio
// tools and Three's separate nodes module. Keep the banks to their own budgets.
for (const [bank, limit] of [
  ["foley", 22500000],
  ["kit", 2600000],
]) {
  const dir = join(to, "sdk/audio", bank);
  const bytes = filesOf(dir).reduce((sum, file) => sum + statSync(join(dir, file)).size, 0);
  if (bytes > limit) throw Error(bank + " bank exceeds " + limit + " bytes");
}
// A Mac's has the cleaner's network twice, the second as its Neural Engine reads it: 1.8 MB
const MOST = { darwin: 101, linux: 108, win32: 119 }[platform],
  size = statSync(archive).size / 1e6,
  whole = filesOf(out).reduce((n, f) => n + statSync(join(out, f)).size, 0) / 1e6;
console.log(`${size.toFixed(1)} MB to download and ${whole.toFixed(1)} MB in place: ${archive}`);
if (size > MOST) throw new Error(`that's over the ${MOST} MB it may be: deploy/engine/pack.mjs`);

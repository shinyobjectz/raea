// A client's code, on the computer of somebody who builds it. They sign in to raea in their browser, and git asks raea for a key each time it
// needs one: it's for that client's repo and no other, lasts an hour, and is never written down.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const APP = process.env.RAEA_APP ?? "https://app.renderanything.ai",
  hands = () => join(process.env.RAEA_HOME ?? join(homedir(), ".raea"), "builds.json"),
  held = () => (existsSync(hands()) ? JSON.parse(readFileSync(hands(), "utf8")) : {});
const ask = (app, path, body, hand) =>
  fetch(new URL(path, app), {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(hand && { authorization: `Bearer ${hand}` }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(60e3),
  });
const said = async (r) => {
  const is = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(is.error ?? `raea answered ${r.status}`);
  return is;
};

async function signIn(app) {
  const { code, says, at, every } = await said(await ask(app, "/sign-in/code", {}));
  // to where git shows it too, and never among what git reads
  console.error(`Sign in to raea, and check it shows ${says}:\n${at}`);
  if (!process.env.RAEA_NO_BROWSER)
    spawnSync(
      ...(process.platform === "darwin"
        ? ["open", [at]]
        : process.platform === "win32"
          ? ["explorer", [at]]
          : ["xdg-open", [at]]),
      { stdio: "ignore" },
    );
  let gap = every;
  for (const until = Date.now() + 5 * 60e3; Date.now() < until; ) {
    await new Promise((r) => setTimeout(r, gap * 1000));
    const is = await said(await ask(app, "/sign-in/code", { code }));
    if (is.hand) {
      mkdirSync(dirname(hands()), { recursive: true });
      writeFileSync(hands(), JSON.stringify({ ...held(), [app]: is.hand }), { mode: 0o600 });
      return is.hand;
    }
    // it's asking for more time between
    if (is.wait === "slow_down") gap += 5;
  }
  throw new Error("nobody said yes in five minutes: try again");
}
/** Asks as whoever is signed in here, and has them sign in where nobody is. */
async function as(app, path, body) {
  const r = await ask(app, path, body, held()[app]);
  return said(r.status === 401 ? await ask(app, path, body, await signIn(app)) : r);
}
/** Where a client's code is, and a key to it. */
const may = (name, app) => as(app, `/@${name}/code`, {});

/** Every workspace, and the applications each has. */
export async function who() {
  for (const w of await as(APP, "/admin/api")) {
    console.log(`${w.of} (${w.title})`);
    for (const s of w.screens)
      console.log(
        `  ${s.id}: ${s.title}, ${s.live ? `version ${s.live} is live` : "not live"}, newest is ${s.versions[0].n}${s.versions[0].says ? `: ${s.versions[0].says}` : ""}`,
      );
  }
}
/** The workspace an application is for, and its name: DIR is `WORKSPACE/screens/NAME`. */
const placed = (dir) => ({ of: basename(dirname(dirname(dir))), id: basename(dir) });
export function screen(dir) {
  if (existsSync(dir)) throw new Error(`there's a ${dir} already`);
  if (basename(dirname(dir)) !== "screens")
    throw new Error(
      "an application goes in the screens folder of a workspace's code: oak/screens/shot-list",
    );
  cpSync(join(import.meta.dir, "screen"), dir, { recursive: true });
}
/** Makes it one page, with everything it uses inside. */
export function pack(dir) {
  const at = mkdtempSync(join(tmpdir(), "screen-")),
    { status, stderr, stdout } = spawnSync(
      process.execPath,
      [
        "build",
        "--compile",
        "--target=browser",
        "--minify",
        "index.html",
        `--outfile=${join(at, "it.html")}`,
      ],
      { cwd: dir, encoding: "utf8" },
    );
  try {
    if (status) throw new Error(`${stderr || stdout}`.trim());
    return readFileSync(join(at, readdirSync(at)[0]), "utf8");
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}
/** Puts a new version where its workspace can be shown it. It isn't live until somebody says so. */
export async function put(dir, says = "") {
  const { title, icon } = JSON.parse(readFileSync(join(dir, "screen.json"), "utf8")),
    commit = spawnSync("git", ["-C", dir, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }),
    { of, id } = placed(dir),
    is = await as(APP, "/admin/api", {
      do: "put",
      of,
      id,
      title,
      icon,
      says,
      commit: commit.status ? undefined : commit.stdout.trim(),
      page: pack(dir),
    }),
    { n } = is.versions[0];
  console.log(
    `version ${n} of ${is.title} is ready to look at: ${APP}/@${of}/#/~screen/${id}/${n}`,
  );
}
export async function live(dir, n) {
  const { of, id } = placed(dir),
    is = await as(APP, "/admin/api", { do: "live", of, id, n });
  console.log(
    is.live ? `everybody in ${of} has version ${is.live} of ${is.title}` : `${is.title} is down`,
  );
}

export async function get(name, dir) {
  if (!/^[a-z][a-z0-9]*$/.test(name))
    throw new Error("a client's name is small letters and numbers");
  if (existsSync(dir)) throw new Error(`there's a ${dir} already`);
  const { remote } = await may(name, APP),
    quoted = [process.execPath, join(import.meta.dir, "part.mjs"), "key", name, APP].map(
      (s) => `'${s.replaceAll("'", "'\\''")}'`,
    ),
    // for where the code is and nowhere else, so another remote is never shown it. The empty one is so no other helper keeps it
    helper = `credential.${new URL(remote).origin}.helper`,
    { status } = spawnSync(
      "git",
      ["clone", "-q", "-c", `${helper}=`, "-c", `${helper}=!${quoted.join(" ")}`, remote, dir],
      { stdio: "inherit" },
    );
  if (status) throw new Error("git couldn't get it");
  return dir;
}
/** What git asks for a key. */
export async function key(name, app, what) {
  if (what !== "get") return;
  const it = await may(name, app);
  // the end of it is only when it stops
  console.log(`username=x\npassword=${it.key.replace(/\?.*/, "")}`);
}

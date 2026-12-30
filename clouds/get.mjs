// A client's code, on the computer of somebody who builds it. They sign in to raea in their browser, and git asks raea for a key each time it
// needs one: it's for that client's repo and no other, lasts an hour, and is never written down.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const APP = process.env.RAEA_APP ?? "https://app.renderanything.ai",
  hands = () => join(process.env.RAEA_HOME ?? join(homedir(), ".raea"), "builds.json"),
  held = () => (existsSync(hands()) ? JSON.parse(readFileSync(hands(), "utf8")) : {});
const ask = (app, path, body, hand) =>
  fetch(new URL(path, app), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(hand && { authorization: `Bearer ${hand}` }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30e3),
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
/** Where a client's code is, and a key to it. */
async function may(name, app) {
  let r = await ask(app, `/@${name}/code`, {}, held()[app]);
  if (r.status === 401) r = await ask(app, `/@${name}/code`, {}, await signIn(app));
  return said(r);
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

// A client's space on this computer, with nobody's account: its database, its people and its videos.
import { spawn, spawnSync } from "node:child_process";
import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

const ISSUER = "https://sign-in.test",
  b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
/** What says somebody is signed in, for an hour. */
export function token(email, key) {
  const now = Math.floor(Date.now() / 1000),
    said = `${b64({ alg: "RS256", kid: "a", typ: "JWT" })}.${b64({ iss: ISSUER, sub: email, email, iat: now, exp: now + 3600 })}`;
  return `${said}.${sign("sha256", Buffer.from(said), createPrivateKey(key)).toString("base64url")}`;
}

/** What raea's own servers say to a client's database. */
export const talks =
  (site, key) =>
  async (what, args, as = key) => {
    const r = await fetch(`${site}/raea`, {
      method: "POST",
      headers: { authorization: `Bearer ${as}` },
      body: JSON.stringify({ do: what, ...args }),
    });
    return r.ok ? (await r.json()).is : { status: r.status, ...(await r.json().catch(() => ({}))) };
  };

/** A stand-in for a sign-in service: what signs, and what the database is told so it can check. */
export function signer() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 }),
    jwk = { ...publicKey.export({ format: "jwk" }), kid: "a", alg: "RS256", use: "sig" },
    keys = Buffer.from(JSON.stringify({ keys: [jwk] })).toString("base64");
  return {
    signs: privateKey.export({ type: "pkcs8", format: "pem" }),
    env: { SIGN_IN: ISSUER, SIGN_IN_KEYS: `data:text/plain;charset=utf-8;base64,${keys}` },
  };
}

/** Two ports that nothing's on. */
const free = async () => {
  const on = await Promise.all(
      [0, 0].map(
        () =>
          new Promise((go) => {
            const s = createServer().listen(0, "127.0.0.1", () => go(s));
          }),
      ),
    ),
    [cloud, site] = on.map((s) => s.address().port);
  await Promise.all(on.map((s) => new Promise((go) => s.close(go))));
  return { cloud, site };
};

/** Starts the database in `dir`, or starts it again as it was. `convex` in there is put in it each time it's saved. */
export async function up(dir, { quiet = false } = {}) {
  const kept = join(dir, ".convex/space.json"),
    // never the live one, whatever this computer is signed in to
    env = { ...process.env, CONVEX_AGENT_MODE: "anonymous" },
    cli = join(dir, "node_modules/.bin/convex"),
    convexSays = (input, ...a) => {
      const r = spawnSync(cli, a, { cwd: dir, env, input, encoding: "utf8", timeout: 90000 });
      if (r.status !== 0) throw new Error(`convex ${a.join(" ")}\n${r.stdout}${r.stderr}`);
      return r.stdout;
    },
    convex = (...a) => convexSays("", ...a);
  delete env.CONVEX_DEPLOYMENT;
  delete env.CONVEX_DEPLOY_KEY;
  if (!existsSync(kept)) {
    const { signs, env } = signer(),
      its = { raea: randomUUID(), signs };
    // two that begin at once are after the same ports, until each has ports of its own
    for (let i = 0; ; i++)
      try {
        convex("init");
        break;
      } catch (e) {
        if (i === 4) throw e;
        await new Promise((go) => setTimeout(go, 200 + Math.random() * 1500));
      }
    const at = join(dir, ".convex/local/default/config.json"),
      config = JSON.parse(readFileSync(at, "utf8"));
    config.ports = await free();
    writeFileSync(at, JSON.stringify(config));
    const all = Object.entries({ RAEA_KEY: its.raea, ...env }).map(([k, x]) => `${k}='${x}'`);
    convexSays(all.join("\n"), "env", "set");
    mkdirSync(join(dir, ".convex"), { recursive: true });
    writeFileSync(kept, JSON.stringify(its), { mode: 0o600 });
  }
  const its = JSON.parse(readFileSync(kept, "utf8")),
    dev = spawn(cli, ["dev", "--typecheck", "enable"], { cwd: dir, env }),
    stop = () => {
      try {
        dev.kill("SIGINT");
      } catch {}
    };
  await new Promise((go, no) => {
    let said = "",
      ready = false,
      more;
    const late = setTimeout(
        () => no(new Error(`the database isn't up after 60 s\n${said}`)),
        60000,
      ),
      heard = (b) => {
        said += b;
        if (ready) return quiet || process.stderr.write(b);
        if (/functions ready/i.test(said)) {
          ready = true;
          clearTimeout(late);
          go();
        } else if (/✖|error TS/.test(said)) {
          // what's wrong comes after the word that something is, and there may be more of it
          clearTimeout(more);
          more = setTimeout(
            () => ready || no(new Error(said)),
            /error TS|Error:/.test(said) ? 700 : 8000,
          );
        }
      };
    dev.stdout.on("data", heard);
    dev.stderr.on("data", heard);
    dev.on("exit", () => no(new Error(said)));
  }).catch((e) => {
    stop();
    throw e;
  });
  const urls = Object.fromEntries(
    [...readFileSync(join(dir, ".env.local"), "utf8").matchAll(/^(CONVEX_\w+)=(\S+)/gm)].map(
      ([, k, x]) => [k, x],
    ),
  );
  return {
    url: urls.CONVEX_URL,
    key: its.raea,
    signs: its.signs,
    as: (email) => token(email, its.signs),
    convex,
    raea: talks(urls.CONVEX_SITE_URL, its.raea),
    stop,
  };
}

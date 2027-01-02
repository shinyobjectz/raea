// The door to several workspaces: who's there, which of them they may go into, and as what. Behind it each workspace is a
// raea serve of its own, held by a wall to its own folder, so nothing that runs in one can get at another.
//
// Somebody may go in if there's a page for them in the workspace's people folder with the email they signed in by, and
// they run it if that page says `role: admin`. So asking someone in is adding their page, and putting it away is the end
// of it, on their very next click. WorkOS only says whose email it is.
import { type ChildProcess, spawn } from "node:child_process";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, real } from "./path.ts";
import { fileURLToPath } from "node:url";
import { models, MODELS } from "../zoo/models.ts";
import { page as told, pages, Refused } from "./edit/project.ts";
import { bucket, keeper, workspacesIn } from "./keep.ts";
import { kept as keyed, placeOf, type Program, programs } from "./keys.ts";
import { gate, has, KINDS } from "./outside.ts";
import { served } from "./player/build.ts";
import { type Ask, may, screens } from "./screens.ts";
import { walled } from "./wall.ts";

const CLI = fileURLToPath(new URL("./cli.mjs", import.meta.url)),
  DAYS = 30;
export const json = (what: unknown, status = 200) => Response.json(what ?? null, { status });
/** Answers at a port of this computer's, or at a socket. What goes wrong is in the log, and none of raea's insides are said
 *  to whoever asked. */
export const listen = (
  { port, socket }: { port: number; socket?: string },
  fetch: (req: Request) => Promise<Response>,
) =>
  Bun.serve({
    ...((socket ? { unix: socket } : { port, hostname: "127.0.0.1" }) as object),
    idleTimeout: 0,
    maxRequestBodySize: 64e9,
    development: false,
    fetch,
    error(e) {
      if (e instanceof URIError) return json({ error: "that isn't an address" }, 400);
      console.error(e);
      return json({ error: "raea went wrong: its own log says how" }, 500);
    },
  });
/** What's said to another site open in the same browser: it can't reach in, by its own name or by one it points here. */
export function strange(req: Request, address?: string) {
  const url = new URL(req.url),
    origin = req.headers.get("origin"),
    from = address ? new URL(address) : url,
    here = address
      ? req.headers.get("host") === from.host
      : /^(localhost|127\.0\.0\.1)$/.test(url.hostname);
  if (!here || (origin && origin !== from.origin))
    return json({ error: "this only answers its own page" }, 403);
}
/** What a workspace's own raea is told of the world outside. The door's own keys stay with it. */
const TOLD = /^(PATH|LANG|TZ|TMPDIR|SDL_AUDIODRIVER|RAEA_(AT_ONCE|VIDEO_DEVICE|NVIDIA))$/;
type Person = {
  name: string;
  admin: boolean /** what they signed in by */;
  email?: string;
  builds?: boolean;
  client?: boolean;
};

export function door(
  root: string,
  { port = 4100, person, socket }: { port?: number; person: string; socket?: string },
) {
  root = real(root);
  const {
      WORKOS_API_KEY: secret,
      WORKOS_CLIENT_ID: client,
      WORKOS_API: workos = "https://api.workos.com",
      RAEA_URL: address,
      // where keys to clients' code come from: clouds/code
      RAEA_CODE: code,
      RAEA_CODE_KEY: codeKey,
    } = process.env,
    // on a computer of your own there's nobody to ask
    asks = !!(secret && client),
    staff = (process.env.RAEA_STAFF ?? "")
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean);
  if (address && !asks)
    throw new Error("at an address others can reach, it needs WORKOS_API_KEY and WORKOS_CLIENT_ID");
  const names = () => workspacesIn(root),
    own = join(root, ".door"),
    run = mkdtempSync(join(tmpdir(), "raea-door-")),
    turns = join(own, "turns");
  mkdirSync(turns, { recursive: true, mode: 0o700 });

  // who somebody is, kept by their own browser, with a seal only this can put on it
  const file = join(own, "key");
  if (!existsSync(file)) writeFileSync(file, randomBytes(32), { mode: 0o600 });
  const key = readFileSync(file),
    sign = (s: string) => createHmac("sha256", key).update(s).digest("base64url"),
    seal = (what: object, seconds: number) => {
      const s = Buffer.from(
        JSON.stringify({ ...what, until: Date.now() + seconds * 1000 }),
      ).toString("base64url");
      return `${s}.${sign(s)}`;
    },
    opened = (sealed = ""): any => {
      const [s, mark = ""] = sealed.split("."),
        [a, b] = [Buffer.from(mark), Buffer.from(sign(s))];
      if (a.length !== b.length || !timingSafeEqual(a, b)) return;
      const is = JSON.parse(`${Buffer.from(s, "base64url")}`);
      return is.until > Date.now() ? is : undefined;
    },
    kept = (req: Request, name: string) =>
      new Bun.CookieMap(req.headers.get("cookie") ?? "").get(name) ?? undefined,
    cookie = (name: string, value: string, seconds: number) =>
      `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${address?.startsWith("https:") ? "; Secure" : ""}`,
    leave = (to: string, ...cookies: string[]) => {
      const headers = new Headers({ location: to });
      for (const c of cookies) headers.append("set-cookie", c);
      return new Response(null, { status: 302, headers });
    };
  /** Who somebody is in a workspace, if they may go in. */
  const within = (name: string, by?: string): Person | undefined => {
    if (!asks) return { name: person, admin: true };
    if (!by) return;
    const them = pages(join(root, name), "people").find(
      (p) => p.email?.toLowerCase() === by && !p.archived,
    );
    if (staff.includes(by))
      return {
        name: them?.name ?? by.replace(/@.*/, "").replace(/\W+/g, "-"),
        admin: true,
        email: by,
      };
    return (
      them && {
        name: them.name,
        admin: them.role === "admin",
        email: by,
        // somebody who only sees what they're sent
        client: them.role?.toLowerCase() === "client" || them.spaces.length > 0,
        builds: them.builds,
      }
    );
  };

  // whoever has a page here is somebody WorkOS lets in, though it lets nobody sign up. It writes to no one
  const known = new Set<string>();
  const introduce = () =>
    Promise.all(
      [...staff, ...names().flatMap((n) => pages(join(root, n), "people"))].map(async (p) => {
        const email = (typeof p === "string" ? p : p.archived ? "" : (p.email ?? "")).toLowerCase();
        if (!email || known.has(email)) return;
        const r = await fetch(`${workos}/user_management/users`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
          body: JSON.stringify({ email }),
          signal: AbortSignal.timeout(5e3),
        }).catch(() => undefined);
        // 422 is that it knew them already
        if (r?.ok || r?.status === 422 || r?.status === 409) known.add(email);
      }),
    );
  const workosSays = async (path: string, body: object) => {
    const r = await fetch(`${workos}/user_management/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_id: client, ...body }),
      signal: AbortSignal.timeout(20e3),
    });
    return (await r.json()) as any;
  };
  /** Whose a code is. */
  async function whose(body: object) {
    const is = await workosSays("authenticate", body);
    // somebody in several organizations there has to be in one of them, and which makes no difference here
    return is.code === "organization_selection_required"
      ? workosSays("authenticate", {
          client_secret: secret,
          grant_type: "urn:workos:oauth:grant-type:organization-selection",
          pending_authentication_token: is.pending_authentication_token,
          organization_id: is.organizations[0].id,
        })
      : is;
  }
  /** Somebody's terminal, which can't be sent to a page and back: it shows them a short code to say yes to in their browser, and asks here
   * until they have. What it's given is good for the code of the workspaces they build for, and isn't a way in to anything else. */
  async function terminal(req: Request) {
    const { code: device } = (await req.json()) as { code?: string };
    if (!device) {
      await introduce();
      const is = await workosSays("authorize/device", {});
      return is.device_code
        ? json({
            code: is.device_code,
            says: is.user_code,
            at: is.verification_uri_complete,
            every: is.interval ?? 5,
          })
        : json({ error: "signing in from a terminal isn't answering" }, 502);
    }
    const is = await whose({
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: device,
    });
    const why = is.error ?? is.code;
    if (why === "authorization_pending" || why === "slow_down") return json({ wait: why }, 202);
    if (!is.user?.email || is.user.email_verified === false)
      return json({ error: "that didn't sign you in: try again" }, 403);
    return json({ hand: seal({ builds: is.user.email.toLowerCase() }, DAYS * 86400) });
  }
  /** A key to one workspace's code, for somebody who builds it. Asked each time, so taking them out is the end of it. */
  async function codeOf(name: string, req: Request) {
    const by = opened(req.headers.get("authorization")?.replace(/^Bearer /, ""))?.builds as
      | string
      | undefined;
    if (!by) return json({ error: "sign in first" }, 401);
    const who = names().includes(name) ? within(name, by) : undefined;
    // who changes one application needs the code it's in
    if (
      !who ||
      (!who.admin && !who.builds && !theirs.list(name).some((s) => may(s, who, "edit"))) ||
      who.client
    )
      return json({ error: `you don't build for ${name}: ask whoever runs it` }, 403);
    if (!code || !codeKey) return json({ error: "nobody's code is kept here" }, 404);
    const r = await fetch(code, {
      method: "POST",
      headers: { authorization: `Bearer ${codeKey}`, "content-type": "application/json" },
      // raea's own people begin one where there's none
      body: JSON.stringify({ of: name, make: staff.includes(by) }),
      signal: AbortSignal.timeout(20e3),
    });
    console.error(`${who.name} has a key to ${name}'s code: ${r.status}`);
    return json(await r.json(), r.status);
  }
  /** To WorkOS, and back with whose email it is. */
  async function signIn(url: URL, req: Request) {
    const back = `${address ?? url.origin}/sign-in`,
      code = url.searchParams.get("code"),
      way = opened(kept(req, "raea-way"));
    if (!code) {
      await introduce();
      const mark = randomBytes(16).toString("hex"),
        to = url.searchParams.get("to") ?? "/",
        q = new URLSearchParams({
          client_id: client!,
          redirect_uri: back,
          response_type: "code",
          provider: "authkit",
          state: mark,
        });
      return leave(
        `${workos}/user_management/authorize?${q}`,
        // only ever back to a page of its own
        cookie("raea-way", seal({ mark, to: /^\/@[\w%.-]+\/$/.test(to) ? to : "/" }, 900), 900),
      );
    }
    if (!way || way.mark !== url.searchParams.get("state")) return leave("/sign-in");
    const is = await whose({ grant_type: "authorization_code", code, client_secret: secret });
    if (!is.user?.email || is.user.email_verified === false) {
      console.error(`nobody was signed in: ${is.code ?? is.error ?? "no email"}`);
      return plain("That didn’t sign you in", "Try again", "/sign-in", 403);
    }
    return leave(
      way.to,
      cookie("raea", seal({ email: is.user.email.toLowerCase() }, DAYS * 86400), DAYS * 86400),
      cookie("raea-way", "", 0),
    );
  }
  const theirs = screens(join(own, "screens")),
    /** Whether somebody looks after every workspace: on a computer of your own, you do. */
    runs = (by?: string) => !asks || (!!by && staff.includes(by));
  /** What's done with applications, from the Admin page or by somebody's agent. raea's own people do anything, in any workspace. Whoever was
   * asked to change one may put versions of that one there, and live. */
  async function administer(by: string | undefined, req: Request) {
    if (asks && !by) return json({ error: "sign in first" }, 401);
    const all = runs(by),
      /** the ones they may change */
      its = (of: string) => {
        const who = within(of, by);
        return who ? theirs.list(of).filter((s) => all || may(s, who, "edit")) : [];
      },
      no = () => json({ error: "this is for whoever looks after raea" }, 403);
    try {
      if (req.method === "POST") {
        const it = (await req.json()) as Ask,
          there = names().includes(it.of);
        if (!all) {
          if (!there || !["put", "live"].includes(it.do)) return no();
          if (!its(it.of).some((s) => s.id === it.id)) return no();
        }
        if (!there) throw new Refused(`there's no workspace called ${it.of}`);
        if (it.do === "allow") {
          const known = new Set(pages(join(root, it.of), "people").map((p) => p.name)),
            odd = Object.keys(it.people ?? {}).find((p) => !known.has(p));
          if (odd !== undefined) throw new Refused(`there's nobody called ${odd} there`);
        }
        const is = theirs.do(it, within(it.of, by)!.name);
        console.error(`${by ?? person}: ${it.do} ${it.of}/${it.id}`);
        return json(is);
      }
      const places = names().flatMap((of) => {
        const screens = its(of);
        if (!all && !screens.length) return [];
        const { title, factors } = told(join(root, of, "workspace.md")),
          files = `/@${encodeURIComponent(of)}/files/`;
        return {
          of,
          title,
          logo: factors.logo && `${files}${factors.logo}`,
          screens,
          people: all
            ? pages(join(root, of), "people")
                .filter((p) => !p.archived)
                .map(({ name, title, email, role, photo, spaces }) => ({
                  name,
                  title,
                  email,
                  role,
                  spaces,
                  photo: photo && `${files}${photo}`,
                }))
            : [],
        };
      });
      return all || places.length ? json(places) : no();
    } catch (e) {
      if (e instanceof Refused) return json({ error: e.message }, 400);
      throw e;
    }
  }
  /** Where a workspace's own accounts are kept, and the programs that may ask here for it. */
  const secrets = (what: "makers" | "programs", of: string) => join(own, what, `${of}.json`);
  const plain = (says: string, does: string, to: string, status: number) =>
    new Response(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>raea</title><style>:root{color-scheme:light dark}body{display:grid;gap:16px;place-content:center;justify-items:center;min-height:90vh;font:15px system-ui;text-align:center}a{color:inherit}</style><b>${says.replace(/[<&]/g, "")}</b><a href="${to}">${does}</a>`,
      { status, headers: { "content-type": "text/html; charset=utf-8" } },
    );

  const there = bucket(),
    keep = there && keeper(root, there);
  void keep?.go();

  // each workspace's own raea, started again if it ever stops
  const running = new Map<string, { child: ChildProcess; at: string }>();
  const gates = new Map<string, { stop: (now: boolean) => void }>();
  let over = false;
  function begin(name: string) {
    const folder = join(root, name),
      home = join(root, ".homes", name),
      at = join(run, name),
      sock = join(at, "raea.sock");
    for (const d of [home, at]) mkdirSync(d, { recursive: true, mode: 0o700 });
    rmSync(sock, { force: true });
    // what it asks of others goes by here, where the keys are
    if (!gates.has(name)) {
      const unix = join(at, "door.sock"),
        fetch = gate(name, secrets("makers", name));
      rmSync(unix, { force: true });
      gates.set(name, Bun.serve({ unix, idleTimeout: 0, maxRequestBodySize: 1e9, fetch } as any));
    }
    const [first, ...line] = walled([process.execPath, CLI, "serve", folder, "--socket", sock], {
        change: [folder, home, at, turns],
        see: [MODELS],
        net: true,
        nvidia: asks ? process.env.RAEA_NVIDIA === "1" : process.env.RAEA_NVIDIA !== "0",
        must: !!asks,
      }),
      child = spawn(first, line, {
        // the first stays open as long as the door does, so none of them outlives it
        stdio: ["pipe", "inherit", "inherit"],
        env: {
          ...Object.fromEntries(Object.entries(process.env).filter(([k]) => TOLD.test(k))),
          // on your own computer an agent is signed in already
          HOME: asks ? home : process.env.HOME,
          RAEA_HOME: join(home, ".raea"),
          RAEA_MODELS: MODELS,
          ...(asks && { RAEA_HELD: "1" }),
          RAEA_TURNS: turns,
          RAEA_DOOR: join(at, "door.sock"),
          RAEA_HAS: KINDS.filter((k) => has(k, name)).join(),
          RAEA_AT: `${address ?? server.url.origin}/@${encodeURIComponent(name)}/`,
        } as any,
      });
    running.set(name, { child, at: sock });
    child.on("exit", () => {
      if (over) return;
      console.error(`${name} stopped, and is started again`);
      setTimeout(() => !over && existsSync(folder) && begin(name), 1000);
    });
  }
  // what every one of them reads and none can change. They don't wait for it to be here: only what needs one of them does
  mkdirSync(MODELS, { recursive: true });
  if (asks)
    void models(process.env.GROQ_API_KEY ? /^(tiny|silero)|tzf/ : undefined).catch((e) =>
      console.error(`some models aren't here: ${e.message}`),
    );
  // once the server that's below has its address
  queueMicrotask(() => {
    for (const n of names()) if (!running.has(n)) begin(n);
  });

  async function pass(
    name: string,
    who: Person | undefined,
    req: Request,
    path: string,
    program?: Program,
  ) {
    const headers = new Headers(req.headers);
    for (const h of [
      ...["cookie", "host", "origin", "accept-encoding", "authorization"],
      ...["x-raea-email", "x-raea-program", "x-raea-most"],
    ])
      headers.delete(h);
    if (program) {
      headers.set("x-raea-program", program.name);
      headers.set("x-raea-most", `${program.most}`);
    }
    headers.set("x-raea-person", encodeURIComponent(who?.name ?? ""));
    headers.set("x-raea-admin", who?.admin ? "yes" : "no");
    if (who?.email) headers.set("x-raea-email", who.email);
    // it may only just have been started, on a computer with a lot to do
    for (let tries = 0; ; tries++) {
      const w = running.get(name);
      if (w && existsSync(w.at)) break;
      if (tries > 600)
        return json({ error: "this workspace isn’t up: try again in a minute" }, 503);
      await new Promise((r) => setTimeout(r, 100));
    }
    // what's only in the bucket is had back first: the file somebody asks for, or all that a space's work may need
    const [what, space = "", ...rest] = decodeURIComponent(
      path.replace(/\?.*/, "").replace(/^for\/[^/]*\//, ""),
    ).split("/");
    if (keep && what === "files" && req.method === "GET") {
      const file = [name, space, ...rest].join("/");
      // not for the sake of a small picture of it
      if (/[?&]still=/.test(path) && keep.away(file)) return json({ error: "it’s put away" }, 404);
      await keep.back(file);
    }
    if (keep && what === "api" && /^(add|render|check|work|step|answer)$/.test(rest[0] ?? ""))
      await keep.back(`${name}/${space}`);
    // whoever's generated with is one of these, and may have been put away since
    if (keep && (program || (what === "api" && rest[0] === "work")))
      await keep.back(`${name}/identities`);
    const r = await fetch(`http://raea/${path}`, {
      unix: running.get(name)!.at,
      method: req.method,
      headers,
      body: req.body,
      signal: req.signal,
      redirect: "manual",
      // it goes on as it came, and says itself how it's packed
      decompress: false,
    } as RequestInit);
    return new Response(r.body, { status: r.status, headers: r.headers });
  }

  const server = listen({ port, socket }, async (req) => {
    const url = new URL(req.url),
      // the same for anybody, signed in or not
      engine = await served(url.pathname);
    if (engine) return engine;
    const no = strange(req, address);
    if (no) return no;
    // the way in says how somebody came to it
    if (address?.startsWith("https:") && req.headers.get("x-forwarded-proto") === "http")
      return leave(`${new URL(address).origin}${url.pathname}${url.search}`);
    if (asks && url.pathname === "/sign-in") return signIn(url, req);
    // what somebody's agent reads first. It says nothing that isn't in raea's own repo
    const says = { "/agents.md": "../clouds/start.md", "/api.md": "../clouds/api.md" }[
      url.pathname
    ];
    if (says)
      return new Response(
        readFileSync(new URL(says, import.meta.url), "utf8").replaceAll(
          "APP",
          address ?? url.origin,
        ),
        { headers: { "content-type": "text/markdown; charset=utf-8" } },
      );
    // a client's own program has a key of its own, and nothing but /v1 with it
    if (url.pathname.startsWith("/v1/")) {
      const its = placeOf(req),
        program =
          its &&
          names().includes(its.of) &&
          programs(secrets("programs", its.of), its.of).whose(its.key);
      return program
        ? pass(its.of, undefined, req, `${url.pathname.slice(1)}${url.search}`, program)
        : json({ error: "that isn't a key: one is made in Settings, under Generating" }, 401);
    }
    if (url.pathname === "/admin/api")
      return administer(
        opened(req.headers.get("authorization")?.replace(/^Bearer /, ""))?.builds ??
          opened(kept(req, "raea"))?.email,
        req,
      );
    if (asks && req.method === "POST") {
      if (url.pathname === "/sign-in/code") return terminal(req);
      const its = /^\/@([a-z][a-z0-9]*)\/code$/.exec(url.pathname);
      if (its) return codeOf(its[1], req);
    }
    if (asks && url.pathname === "/sign-out")
      return leave("/sign-in", ...(req.method === "POST" ? [cookie("raea", "", 0)] : []));
    const by = asks ? (opened(kept(req, "raea"))?.email as string | undefined) : undefined,
      guest = /^\/@([^/]+)\/(for\/.*)$/.exec(url.pathname);
    // somebody with a link to one project has that and nothing else, whoever they are
    if (guest) {
      const n = decodeURIComponent(guest[1]);
      return names().includes(n)
        ? pass(n, undefined, req, `${guest[2]}${url.search}`)
        : json({ error: "there’s nothing here" }, 404);
    }
    const mine = () => names().filter((n) => within(n, by)),
      [, at = "", path] = /^\/@([^/]*)\/(.*)$/.exec(url.pathname) ?? [],
      name = decodeURIComponent(at),
      page = path === undefined || path === "";
    if (asks && !by)
      return page
        ? leave(`/sign-in?to=${encodeURIComponent(url.pathname)}`)
        : json({ error: "sign in first" }, 401);
    const who = names().includes(name) ? within(name, by) : undefined;
    if (!who) {
      const [first] = mine();
      if (!page) return json({ error: "there’s no such workspace" }, 404);
      return first
        ? leave(`/@${encodeURIComponent(first)}/`)
        : plain(
            `${by ?? "You"} can’t go into any workspace yet. Ask whoever runs yours to add you.`,
            "Sign in as somebody else",
            "/sign-in",
            403,
          );
    }
    if (path === "api/makers" || path === "api/programs") {
      if (!who.admin) return json({ error: "this is for whoever runs the workspace" }, 403);
      const what = path === "api/makers" ? "makers" : "programs",
        at = { file: secrets(what, name), of: name, by: who.name, far: runs(by) };
      try {
        return json(await keyed(what, req, at));
      } catch (e) {
        if (e instanceof Refused || e instanceof SyntaxError)
          return json({ error: e.message }, 400);
        throw e;
      }
    }
    if (path === "api/screens")
      return json({
        // whether they've an Admin page
        runs: runs(by),
        // where everything here is, for an agent to be told
        from: address ?? url.origin,
        of: theirs.list(name).flatMap((s) => {
          const edits = runs(by) || may(s, who, "edit");
          return s.live && (edits || may(s, who, "open"))
            ? [{ id: s.id, title: s.title, icon: s.icon, live: s.live, edits }]
            : [];
        }),
      });
    const [, id, n] = /^screens\/([a-z][a-z0-9-]*)(?:\/(\d+))?$/.exec(path ?? "") ?? [];
    if (id) {
      // one that isn't live is only for whoever makes them
      const is = theirs.read(name, id),
        edits = !!is && (runs(by) || may(is, who, "edit")),
        its =
          is &&
          (edits || (!n && may(is, who, "open"))) &&
          theirs.page(name, id, n ? +n : undefined);
      return its
        ? new Response(its, {
            headers: {
              "content-type": "text/html; charset=utf-8",
              "content-security-policy":
                "sandbox allow-scripts allow-forms allow-popups allow-downloads; frame-ancestors 'self'",
              "cache-control": "no-store",
            },
          })
        : json({ error: "there’s no such application" }, 404);
    }
    if (path === "api/workspaces")
      return json(
        mine().map((n) => {
          const { title, factors } = told(join(root, n, "workspace.md")),
            at = `/@${encodeURIComponent(n)}/`;
          return {
            at,
            name: title,
            logo: factors.logo && `${at}files/${factors.logo}`,
            here: n === name,
          };
        }),
      );
    if (req.method === "POST" && path === "api/workspace") {
      if (asks && !staff.includes(by!))
        return json({ error: "ask raea for another workspace" }, 403);
      const { name = "" } = (await req.json()) as { name?: string },
        folder = name
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, "-")
          .replace(/^-|-$/g, "");
      if (!folder || existsSync(join(root, folder)))
        return json({ error: folder ? `there's a ${folder} already` : "it needs a name" }, 400);
      mkdirSync(join(root, folder));
      writeFileSync(
        join(root, folder, "workspace.md"),
        `---\nname: ${name.replace(/\s+/g, " ").trim()}\n---\n`,
      );
      begin(folder);
      return json({ at: `/@${encodeURIComponent(folder)}/` });
    }
    return pass(name, who, req, `${path}${url.search}`);
  });
  return {
    url: socket ?? `${server.url}`,
    stop() {
      over = true;
      keep?.stop();
      server.stop(true);
      for (const { child } of running.values()) child.kill();
      for (const g of gates.values()) g.stop(true);
      rmSync(run, { recursive: true, force: true });
    },
  };
}

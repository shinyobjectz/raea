// What raea asks of others: what's said in footage, lookups, mail, and the apps a workspace is connected to. The keys are
// the door's. A workspace asks it by a socket of its own, so nothing that runs in there can read a key, or use an
// account that's another workspace's. With no door, on a computer of your own, it's the same with the keys that are there.
import { type App, merge, posts } from "./market.ts";
import { KEYS, known, makersOf, MAKERS, type Maker, onward } from "./keys.ts";
import { part } from "./own.ts";
import { accountOf, zernio } from "./zernio.ts";

const TO = {
  /** hears what's said */
  groq: ["GROQ_API_KEY", "https://api.groq.com/openai/v1"],
  /** looks brands, posts and ads up */
  monid: ["MONID_API_KEY", "https://api.monid.ai/v1"],
  /** the quick model an idea is talked through with */
  brain: ["OPENROUTER_API_KEY", "https://openrouter.ai/api/v1"],
  /** says what a picture or a few words are like */
  seen: ["OPENROUTER_API_KEY", "https://openrouter.ai/api/v1"],
  /** finds what's like something else: Turbopuffer, where each workspace has an index of its own */
  index: ["TURBOPUFFER_API_KEY", "https://aws-eu-central-1.turbopuffer.com/v2/namespaces"],
  /** hears and speaks while somebody talks */
  voice: ["CARTESIA_API_KEY", "https://api.cartesia.ai"],
  mail: ["RESEND_API_KEY", "https://api.resend.com"],
  /** Composio, which holds the sign-ins of every connected account */
  apps: ["COMPOSIO_API_KEY", "https://backend.composio.dev/api/v3.1"],
  /** ad networks and social accounts, which are asked for as apps like any other */
  zernio: ["ZERNIO_API_KEY", "https://api.zernio.com/v2"],
  /** the workspaces that have an Android phone here, each kept at a socket of its own */
  phone: ["RAEA_PHONES", "/run/raea-phone"],
  /** what a workspace has that no other does, in raea's own database */
  own: ["RAEA_DATA_KEY", ""],
} as const;
export type Kind = keyof typeof TO;
export const KINDS = Object.keys(TO) as Kind[],
  /** what the keys are called */
  SECRET = [
    ...Object.values(TO).map(([key]) => key),
    ...Object.values(MAKERS).map(({ env }) => env as string),
  ];

const phones = () => (process.env.RAEA_PHONES ?? "").split(/[\s,]+/);
/** Which of them there are here, for a workspace. */
export const has = (kind: Kind, workspace = process.env.RAEA_WORKSPACE ?? "mine") =>
  process.env.RAEA_DOOR
    ? (process.env.RAEA_HAS ?? "").split(",").includes(kind)
    : kind === "phone"
      ? phones().includes(workspace)
      : !!process.env[TO[kind][0]];
let own: ReturnType<typeof gate>;
/** Asks one of them something: `outside("groq/models")`. Words that are sent are JSON. */
export function outside(path: string, init: RequestInit = {}): Promise<Response> {
  const req = new Request(`http://door/${path}`, init),
    unix = process.env.RAEA_DOOR;
  if (typeof init.body === "string") req.headers.set("content-type", "application/json");
  return unix
    ? fetch(req, { unix } as RequestInit)
    : (own ??= gate(process.env.RAEA_WORKSPACE ?? "mine"))(req);
}

/** The most mail a workspace sends in a day. One that has more to say than that has something wrong with it. */
const MAIL = 300;
/** Every app there is, had once a day for all the workspaces here. */
let market: { at: number; has: Promise<App[]> } | undefined;
/** The ones of these headers that there are. */
const some = (all: Headers, ...names: string[]) =>
  Object.fromEntries(names.flatMap((h) => (all.has(h) ? [[h, all.get(h)!]] : [])));
const no = (error: string, status = 400) => Response.json({ error }, { status });
/** What answers one workspace. `keys` is the file its own accounts with those who make things are in. */
export function gate(workspace: string, keys = KEYS()) {
  const user = `${process.env.COMPOSIO_PREFIX ?? ""}${workspace}`,
    at = (kind: Kind) =>
      process.env.RAEA_OUTSIDE ? `${process.env.RAEA_OUTSIDE}/${kind}` : TO[kind][1];
  let day = "",
    sent = 0;
  const apps = async (path: string, method = "GET", body?: object) => {
    const r = await fetch(`${at("apps")}/${path}`, {
      method,
      headers: { "x-api-key": process.env.COMPOSIO_API_KEY!, "content-type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(180e3),
    });
    const is: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(is.error?.message ?? is.message ?? `${r.status}`);
    return is;
  };
  const hub = zernio(user, workspace);
  const listed = async (path: string) => {
    const out: any[] = [];
    let next = "";
    do {
      const is = await apps(`${path}${next && `&cursor=${encodeURIComponent(next)}`}`);
      out.push(...is.items);
      next = is.next_cursor;
    } while (next);
    return out;
  };
  type Signed = { id: string; app: string; since: string; who?: string };
  const accounts = async (): Promise<Signed[]> =>
    (
      await apps(
        `connected_accounts?limit=100&statuses=ACTIVE&user_ids=${encodeURIComponent(user)}`,
      )
    ).items
      // it's asked for only this workspace's, and held to it here
      .filter((a: any) => a.user_id === user && a.status === "ACTIVE")
      .map((a: any) => ({ id: a.id, app: a.toolkit.slug, since: a.created_at }))
      .sort((a: any, b: any) => (a.since < b.since ? 1 : -1));
  const account = async (app: string) => accountOf(app, await accounts());
  /** One of an app's own tools, by its name, as long as it is that app's. */
  const tool = async (app: string, slug: string) => {
    const is = await apps(`tools/${encodeURIComponent(slug)}`);
    if (is.toolkit?.slug !== app) throw new Error(`${app} has no ${slug}`);
    return is;
  };
  const asked: Record<string, (body: any, rest: string[]) => Promise<unknown>> = {
    accounts: async () => [
      ...(await accounts()),
      // one of the two not answering is no reason to say nothing's connected
      ...(process.env.ZERNIO_API_KEY ? await hub.accounts().catch(() => []) : []),
    ],
    catalogue: () => {
      if (!market || market.at < Date.now() - 864e5) {
        const has = Promise.all([
          listed("toolkits?limit=1000&sort_by=usage"),
          listed("auth_configs?limit=100"),
        ]).then(([all, own]) =>
          merge(all, new Set(own.map((x) => x.toolkit.slug)), !!process.env.ZERNIO_API_KEY),
        );
        market = { at: Date.now(), has };
        has.catch(() => (market = undefined));
      }
      return market.has;
    },
    /** Where a space's results can come from: ad accounts, and the social ones its videos can be posted to. */
    adaccounts: async () => [
      ...(await hub.adAccounts()),
      ...(await hub.accounts())
        .filter((a: any) => posts(a.app))
        .map((a: any) => ({ id: `${a.app}/${a.id}`, name: a.who })),
    ],
    posted: ({ account }) => hub.posted(account),
    ads: ({ account }) => hub.ads(account),
    post: ({ app, account, url, title, text }) => hub.post(app, account, url, title, text),
    /** What an app can do that's like what's asked for, as an agent reads it. */
    tools: async ({ app, like }) =>
      (
        await apps(
          `tools?toolkit_slug=${encodeURIComponent(app)}&limit=30&query=${encodeURIComponent(like)}`,
        )
      ).items
        .filter((t: any) => !t.is_deprecated && !t.tags?.includes("destructiveHint"))
        .slice(0, 8)
        .map((t: any) => ({
          tool: t.slug,
          does: t.description,
          changes: !t.tags?.includes("readOnlyHint"),
          takes: Object.fromEntries(
            Object.entries<any>(t.input_parameters?.properties ?? {}).map(([k, v]) => [
              k,
              [v.type, v.enum?.join(" | "), v.description?.slice(0, 160)]
                .filter(Boolean)
                .join(", "),
            ]),
          ),
          needs: t.input_parameters?.required ?? [],
        })),
    /** Where somebody signs in to an app, to connect it. */
    connect: async ({ app, back }) => {
      if (hub.has(app)) return hub.connect(app, back);
      const { session_id } = await apps("tool_router/session", "POST", {
        user_id: user,
        toolkits: { enable: [app] },
        manage_connections: { enable: false },
        workbench: { enable: false },
      });
      return {
        link: (
          await apps(`tool_router/session/${session_id}/link`, "POST", {
            toolkit: app,
            callback_url: back,
          })
        ).redirect_url,
      };
    },
    forget: async ({ app }) =>
      hub.has(app)
        ? hub.forget(app)
        : apps(`connected_accounts/${encodeURIComponent(await account(app))}`, "DELETE"),
    /** Does one of an app's own things: GOOGLEDRIVE_FIND_FILE. */
    run: async ({ app, args, may }, [name]) => {
      // an agent looks, or adds and changes, and takes nothing away
      if (may) {
        const { tags = [] } = await tool(app, name);
        if (tags.includes("destructiveHint")) throw new Error(`${name} takes something away`);
        if (may === "read" && !tags.includes("readOnlyHint"))
          throw new Error(`${name} changes something: here you may only look`);
      }
      const is = await apps(`tools/execute/${encodeURIComponent(name)}`, "POST", {
        user_id: user,
        connected_account_id: await account(app),
        arguments: args,
      });
      if (is.successful === false) throw new Error(is.error ?? "it didn't work");
      return is.data ?? {};
    },
    /** Part of a file, as the account that's connected may read it: where that part can be had for a while. */
    part: async ({ app, url, from, to }) => {
      const is = await apps("tools/execute/proxy", "POST", {
        connected_account_id: await account(app),
        method: "GET",
        endpoint: url,
        parameters: [{ name: "Range", value: `bytes=${from}-${to - 1}`, type: "header" }],
      });
      if (!is.binary_data?.url)
        throw new Error(is.data?.error?.message ?? `it answered ${is.status}`);
      return { url: is.binary_data.url };
    },
  };
  /** Asks one of those who make things, by the key this workspace has there. */
  const makes = async (id: Maker, req: Request, { search }: URL, rest: string[]) => {
    const k = makersOf(keys).find((x) => x.id === id);
    if (!k) return no(`${MAKERS[id].name} isn't set up here`, 503);
    const to = onward(k, { method: req.method, path: rest.join("/"), search });
    if (!to) return no("there's nothing like that", 404);
    const r = await fetch(to.url, {
      method: req.method,
      headers: { ...to.headers, ...some(req.headers, "content-type", "idempotency-key") },
      body: req.method === "GET" ? undefined : await req.arrayBuffer(),
      // an address somebody gave us may not send us on to another
      redirect: id === "mine" ? "manual" : "follow",
      // a picture is made while it's waited for
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(600e3)]),
    });
    return new Response(r.body, {
      status: r.status,
      headers: some(r.headers, "content-type", "retry-after"),
    });
  };
  let its: ReturnType<typeof part>;
  const answer = async (req: Request): Promise<Response> => {
    const url = new URL(req.url),
      [, kind, ...rest] = url.pathname.split("/") as [string, Kind, ...string[]];
    if ((kind as string) === "makers") return Response.json(known(keys));
    if (Object.hasOwn(MAKERS, kind)) return makes(kind as unknown as Maker, req, url, rest);
    if (!Object.hasOwn(TO, kind) || kind === "zernio") return no("there's nothing like that", 404);
    const key = process.env[TO[kind][0]];
    if (!key) return no(`${kind} isn't set up here`, 503);
    if (kind === "apps") {
      const does = Object.hasOwn(asked, rest[0]) && asked[rest[0]];
      if (!does) return no("there's nothing like that", 404);
      try {
        const body = req.method === "POST" ? await req.json() : {};
        return Response.json((await does(body, rest.slice(1))) ?? {});
      } catch (e: any) {
        return no(e.message, 502);
      }
    }
    if (kind === "mail") {
      const { to, subject, html, text, name, reply } = (await req.json()) as any,
        today = new Date().toISOString().slice(0, 10);
      if (today !== day) [day, sent] = [today, 0];
      if ((sent += [to].flat().length) > MAIL)
        return no(`more than ${MAIL} emails in a day: no more until tomorrow`, 429);
      return fetch(`${at("mail")}/emails`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: `${`${name}`.replace(/[^\p{L}\p{N} .&'-]/gu, "")} <${process.env.RAEA_MAIL ?? "hello@raea.io"}>`,
          to,
          subject,
          html,
          text,
          ...(reply && { reply_to: reply }),
        }),
        signal: AbortSignal.timeout(30e3),
      });
    }
    if (kind === "own")
      return (its ??= part(workspace, process.env.RAEA_DATA ?? "", answer))(
        rest[0],
        await req.json(),
        req.headers.get("x-raea-agent") === "yes",
      );
    if (kind === "phone") {
      if (!phones().includes(workspace)) return no("there's no phone here", 503);
      try {
        return await fetch(`http://phone/${rest.join("/")}`, {
          unix: `${process.env.RAEA_PHONE_AT ?? TO.phone[1]}/${workspace}.sock`,
          method: req.method,
          headers: { "x-raea-agent": req.headers.get("x-raea-agent") ?? "no" },
          body: req.method === "GET" ? undefined : await req.arrayBuffer(),
          signal: req.signal,
        } as RequestInit);
      } catch {
        return no("the phone isn't there just now: try again in a minute", 503);
      }
    }
    // which index it is gets said here, so nobody can ask for another workspace's
    const index = { write: "", query: "/query" }[rest.join("/")];
    if (kind === "index" && (index === undefined || req.method !== "POST"))
      return no("there's nothing like that", 404);
    const r = await fetch(
      kind === "index"
        ? `${at(kind)}/raea-${encodeURIComponent(workspace)}${index}`
        : `${at(kind)}/${rest.join("/")}${url.search}`,
      {
        method: req.method,
        headers: {
          authorization: `Bearer ${key}`,
          ...some(req.headers, "content-type", "cartesia-version"),
        },
        body: req.method === "GET" ? undefined : await req.arrayBuffer(),
        // nobody pays for an answer that nobody waits for
        signal: AbortSignal.any([req.signal, AbortSignal.timeout(180e3)]),
      },
    );
    return new Response(r.body, {
      status: r.status,
      headers: some(r.headers, "content-type", "retry-after"),
    });
  };
  return answer;
}

/** Asks something of a connected app, and says plainly when it can't be. */
export async function app<T = any>(path: string, body?: object): Promise<T> {
  const r = await outside(`apps/${path}`, body && { method: "POST", body: JSON.stringify(body) }),
    is: any = await r.json();
  if (!r.ok) throw new Error(is.error);
  return is;
}

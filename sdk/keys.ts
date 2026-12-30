// Whose models a workspace makes things with, in the order they're asked: accounts of its own, by their keys, and then
// raea's. The keys are the door's, in a file no workspace can read, and are never said again once they're given. On a
// computer of your own they're in ~/.raea, or in the environment.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { Refused } from "./edit/project.ts";
import { dirname, home, join } from "./path.ts";

export const MAKERS = {
  made: { name: "made.app", env: "MADE_API_KEY" },
  fal: { name: "fal.ai", env: "FAL_KEY" },
  openrouter: { name: "OpenRouter", env: "OPENROUTER_API_KEY" },
  /** any address that answers as OpenAI's does: a computer of one's own, or a service raea has never heard of */
  mine: { name: "Your own address", env: "RAEA_MAKER_KEY" },
} as const;
export type Maker = keyof typeof MAKERS;
export type Key = { id: Maker; key: string; at?: string /** dollars for each */; price?: number };
/** What's said of one, which is never its key. */
export type Known = { id: Maker; name: string; yours: boolean; at?: string; price?: number };

/** A file only raea reads, whole or not at all. */
export function secret<T>(file: string, none: T) {
  return {
    read: (): T => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : none),
    write(is: T) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(`${file}.part`, JSON.stringify(is), { mode: 0o600 });
      renameSync(`${file}.part`, file);
    },
  };
}
export const KEYS = () => join(home(), "keys.json");
/** The ones raea itself pays for. Behind the door only those it's told to. */
const raeas = (): Key[] => {
  const { RAEA_MAKERS, RAEA_URL, RAEA_MAKER_AT: at, RAEA_MAKER_PRICE: price } = process.env,
    may = (RAEA_MAKERS || (RAEA_URL ? "made" : Object.keys(MAKERS).join())).split(/[\s,]+/);
  return (Object.keys(MAKERS) as Maker[]).flatMap((id) => {
    const key = process.env[MAKERS[id].env] ?? "";
    return may.includes(id) && (id === "mine" ? at : key)
      ? [{ id, key, ...(id === "mine" && { at, price: +(price ?? 0) }) }]
      : [];
  });
};
/** All of a workspace's, its own first. One it has an account of its own at is never asked on raea's. */
export function makersOf(file: string): (Key & { yours: boolean })[] {
  const own = secret<Key[]>(file, []).read();
  return [
    ...own.map((k) => ({ ...k, yours: true })),
    ...raeas()
      .filter((k) => !own.some((o) => o.id === k.id))
      .map((k) => ({ ...k, yours: false })),
  ];
}
export const known = (file: string): Known[] =>
  makersOf(file).map(({ id, yours, at, price }) => ({
    id,
    yours,
    name: MAKERS[id].name,
    ...(yours && { at }),
    price,
  }));

/** Where each is asked, how it's told the key, and what of it a workspace has any use for: the rest is the account's. */
const ID = "[\\w-]+",
  /** a model by its name, which has no way up and out of it */
  MODEL = "[\\w-][\\w.-]*(?:/[\\w-][\\w.-]*)+",
  TO: Record<Exclude<Maker, "mine">, [starts: string, at: string, may: string][]> = {
    made: [
      [
        "",
        "https://www.made.app/api",
        `GET v1/models|POST v1/(cost|generations|media)|GET v1/generations/${ID}|POST v1/(generations/${ID}/cancel|media/${ID}/confirm)`,
      ],
    ],
    fal: [
      ["queue/", "https://queue.fal.run", `POST ${MODEL}|GET ${MODEL}|PUT ${MODEL}/cancel`],
      ["upload/", "https://rest.fal.ai", "POST storage/upload/initiate"],
      ["", "https://api.fal.ai/v1", "GET models|POST models/pricing/estimate"],
    ],
    openrouter: [
      [
        "",
        "https://openrouter.ai/api/v1",
        `GET (videos|images)/models|GET images/models/${MODEL}(:free)?/endpoints|POST (videos|images)|GET videos/${ID}(/content)?`,
      ],
    ],
  };
/** The request as whoever makes it is to have it, or nothing when it's none of a workspace's business. */
export function onward(k: Key, req: { method: string; path: string; search: string }) {
  const mock = process.env.RAEA_OUTSIDE,
    ways: [string, string, string][] =
      k.id === "mine"
        ? [["", k.at!.replace(/\/$/, ""), "GET models|POST (images/generations|audio/speech)"]]
        : TO[k.id],
    way = ways.find(([starts]) => req.path.startsWith(starts))!,
    path = req.path.slice(way[0].length);
  if (path.includes("..") || !new RegExp(`^(${way[2]})$`).test(`${req.method} ${path}`)) return;
  return {
    url: mock ? `${mock}/${k.id}/${req.path}${req.search}` : `${way[1]}/${path}${req.search}`,
    headers: (k.key
      ? { authorization: `${k.id === "fal" ? "Key" : "Bearer"} ${k.key}` }
      : {}) as Record<string, string>,
  };
}

/** Asks somebody's account something that costs nothing, to know whether the key is one. */
const TRY: Record<Maker, [method: string, url: string, body?: object]> = {
  made: ["GET", "https://www.made.app/api/v1/balance"],
  fal: ["POST", "https://api.fal.ai/v1/models/pricing/estimate", { items: [] }],
  openrouter: ["GET", "https://openrouter.ai/api/v1/key"],
  mine: ["GET", "/models"],
};
async function works(k: Key) {
  const [method, to, body] = TRY[k.id],
    mock = process.env.RAEA_OUTSIDE,
    url = mock ? `${mock}/${k.id}/try` : k.id === "mine" ? `${k.at!.replace(/\/$/, "")}${to}` : to,
    r = await fetch(url, {
      method,
      headers: {
        "content-type": "application/json",
        ...(k.key && { authorization: `${k.id === "fal" ? "Key" : "Bearer"} ${k.key}` }),
      },
      body: body && JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(15e3),
    }).catch(() => undefined);
  const { name } = MAKERS[k.id];
  if (!r || r.status >= 500 || (k.id === "mine" && !r.ok))
    throw new Refused(`${k.id === "mine" ? k.at : name} isn't answering`);
  if (r.status === 401 || r.status === 403) throw new Refused(`${name} doesn't know that key`);
}
export type Change = { do: "put" | "first" | "away"; id: Maker } & Partial<Key>;
/** Changes which there are. `far` is whoever may name an address for raea's own server to ask: nobody else, since what's
 *  near it answers to it. */
export async function change(file: string, it: Change, far: boolean): Promise<Known[]> {
  const kept = secret<Key[]>(file, []),
    rest = kept.read().filter((k) => k.id !== it.id),
    was = kept.read().find((k) => k.id === it.id);
  if (!Object.hasOwn(MAKERS, it.id)) throw new Refused("there's nobody like that");
  if (it.do === "away") kept.write(rest);
  else if (it.do === "first" && was) kept.write([was, ...rest]);
  else if (it.do === "put") {
    const k: Key = { id: it.id, key: `${it.key ?? ""}`.trim() };
    if (it.id === "mine") {
      if (!far) throw new Refused("ask raea to add an address of your own");
      k.at = `${it.at ?? ""}`.trim();
      k.price = Math.max(0, +(it.price ?? 0) || 0);
      const { protocol = "" } = URL.canParse(k.at) ? new URL(k.at) : {};
      if (!/^https?:$/.test(protocol)) throw new Refused("that isn't an address");
      if (process.env.RAEA_URL && protocol !== "https:")
        throw new Refused("it has to be an https address");
    } else if (!/^[\x21-\x7e]{8,400}$/.test(k.key)) throw new Refused("that isn't a key");
    await works(k);
    kept.write([k, ...rest]);
  } else throw new Refused("there's nothing like that to do");
  return known(file);
}

/** A program of a client's own that makes things here: what it's called, and what it may spend in a month. */
export type Program = { name: string; most: number; by: string; since: string; ends: string };
type Kept = Program & { hash: string };
const hashed = (key: string) => new Bun.CryptoHasher("sha256").update(key).digest("hex"),
  said = ({ hash: _, ...p }: Kept): Program => p;
/** The programs of a workspace. Only what's needed to know a key again is kept, so it's shown once. */
export function programs(file: string, of: string) {
  const kept = secret<Kept[]>(file, []);
  return {
    list: () => kept.read().map(said),
    /** Which one a key is of. */
    whose: (key: string) => {
      const hash = hashed(key),
        is = kept.read().find((p) => p.hash === hash);
      return is && said(is);
    },
    add(name = "", most = 0, by = ""): Program & { key: string } {
      const is = name
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, "-")
          .replace(/^-|-$/g, ""),
        all = kept.read();
      if (!is) throw new Refused("it needs a name");
      if (all.some((p) => p.name === is)) throw new Refused(`there's a ${is} already`);
      if (!(most > 0)) throw new Refused("say what it may spend in a month");
      const key = `raea_${of}_${Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("hex")}`,
        p = { name: is, most, by, since: new Date().toISOString(), ends: key.slice(-4) };
      kept.write([...all, { ...p, hash: hashed(key) }]);
      return { ...p, key };
    },
    away(name: string) {
      kept.write(kept.read().filter((p) => p.name !== name));
    },
  };
}
/** The workspace a key says it's of, which is only to know where to look it up. */
export const placeOf = (req: Request) => {
  const [, key, of] =
    /^Bearer (raea_(.+)_[0-9a-f]{48})$/.exec(req.headers.get("authorization") ?? "") ?? [];
  return key ? { key, of } : undefined;
};
/** What Settings asks of both, for somebody who runs the workspace. */
export async function kept(
  what: "makers" | "programs",
  req: Request,
  at: { file: string; of: string; by: string; far: boolean },
): Promise<unknown> {
  const it = req.method === "POST" ? await req.json() : undefined;
  if (what === "makers") return it ? change(at.file, it, at.far) : known(at.file);
  const all = programs(at.file, at.of);
  if (it?.do === "add") return all.add(it.name, +it.most, at.by);
  if (it?.do === "away") all.away(`${it.name}`);
  return all.list();
}

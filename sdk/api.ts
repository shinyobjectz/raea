// What a client's own programs ask, at /v1: the same as raea generate, with the same words. A program has a key of its own,
// which the door knows it by, and what it spends is in the workspace's spent.csv under its name. What's made is kept a week.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { identities, kindOf, Refused } from "./edit/project.ts";
import { type Bill, finish, models, plan, put, start, type Wanted } from "./generate.ts";
import { ledger, purse } from "./identity.ts";
import { thisMonth } from "./budget.ts";
import { MAKERS, type Program } from "./keys.ts";
import { type Going, having, type Kind } from "./makers.ts";
import { join } from "./path.ts";

const WEEK = 7 * 864e5,
  /** the biggest file one may send, and all that are waiting to be used */
  FILE = 100e6,
  FILES = 2e9,
  ENDS: Record<Kind, string> = { image: ".png", video: ".mp4", audio: ".mp3" };
type Asks = Wanted & {
  kind?: Kind;
  /** in dollars: it isn't made if it's more */
  max_cost?: number;
  /** the same again is the same one, and paid for once */
  request_id?: string;
};
type Job = {
  id: string;
  status: "making" | "made" | "failed";
  model: string;
  by?: string;
  cost?: number;
  error?: string;
  /** what the model had no room for */
  without?: string[];
  since: string;
  /** none of what follows is said to anybody */
  own: { program: string; asked: string; file?: string; going?: Going; bill?: Bill };
};
const json = (is: unknown, status = 200) => Response.json(is, { status }),
  hash = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex"),
  shown = ({ own, ...j }: Job) => ({
    ...j,
    ...(j.status === "made" && { file: `/v1/generations/${j.id}/file` }),
  });

const text = (x: unknown) => typeof x === "string" && x.trim() !== "",
  count = (x: unknown) => Number.isFinite(x) && (x as number) > 0,
  /** What each field is, for whoever sends something else. */
  FIELDS: [keyof Asks, (x: any) => boolean, string][] = [
    ["model", text, "a model's name"],
    ["prompt", text, "some words"],
    ["kind", (x) => Object.hasOwn(ENDS, x), "image, video or audio"],
    ["with", (x) => Array.isArray(x) && x.every(text), "a list of names and ids"],
    ["seconds", count, "a number"],
    ["shape", text, 'like "9:16"'],
    ["size", text, 'like "720p"'],
    ["set", (x) => x !== null && typeof x === "object" && !Array.isArray(x), "an object"],
    ["max_cost", count, "a number of dollars"],
    ["request_id", text, "some words"],
  ];
async function wanted(req: Request): Promise<Asks & { model: string; prompt: string }> {
  const w = await req.json().catch(() => undefined);
  if (!w || typeof w !== "object") throw new Refused("it's asked with JSON");
  const odd = Object.keys(w).find((k) => !FIELDS.some(([f]) => f === k));
  if (odd) throw new Refused(`there's no ${odd}: it has ${FIELDS.map(([f]) => f).join(", ")}`);
  for (const [f, is, says] of FIELDS)
    if (f in w ? !is(w[f]) : f === "model" || f === "prompt") throw new Refused(`${f} is ${says}`);
  return w;
}

/** What answers the programs of one workspace. */
export function programmed(root: string) {
  const at = join(root, ".made"),
    media = join(at, "media"),
    fileOf = (id: string) => join(at, `${id}.json`),
    // those being waited for by this raea
    on = new Set<string>(),
    coming = new Map<string, Promise<Job>>();
  const read = (id: string, program: string): Job | undefined => {
    if (!/^[0-9a-f]{32}$/.test(id) || !existsSync(fileOf(id))) return;
    const j: Job = JSON.parse(readFileSync(fileOf(id), "utf8"));
    return j.own.program === program ? j : undefined;
  };
  const write = (j: Job) => {
    mkdirSync(at, { recursive: true });
    writeFileSync(`${fileOf(j.id)}.part`, JSON.stringify(j));
    renameSync(`${fileOf(j.id)}.part`, fileOf(j.id));
    return j;
  };
  const tidy = () => {
    const each = existsSync(media) ? readdirSync(media).map((d) => join(media, d)) : [];
    for (const d of [at, ...each])
      for (const f of existsSync(d) ? readdirSync(d, { withFileTypes: true }) : [])
        if (f.isFile() && statSync(join(d, f.name)).mtimeMs < Date.now() - WEEK)
          rmSync(join(d, f.name), { force: true });
  };
  const moneyOf = (program: string) => purse(root, `~api/${program}`);
  /** Waits for one that's being made, and writes down how it ended. */
  const carry = async (j: Job, is: Parameters<typeof finish>[0]) => {
    if (on.has(j.id)) return;
    on.add(j.id);
    const bill = j.own.bill!;
    try {
      const out = join(at, j.own.file!);
      await put(out, await finish(is, bill, moneyOf(j.own.program), Date.parse(j.since)));
      write({ ...j, status: "made", cost: bill.usd });
    } catch (e: any) {
      if (!(e instanceof Refused)) console.error(e);
      const error = e instanceof Refused ? e.message : "raea went wrong: its own log says how";
      write({ ...j, status: "failed", cost: bill.usd, error });
    } finally {
      on.delete(j.id);
    }
  };
  /** One as it is now. One that was being waited for when raea stopped is waited for again. */
  const now = (j: Job): Job => {
    if (j.status !== "making" || on.has(j.id)) return j;
    if (j.own.going) void carry(j, j.own.going);
    else
      return write({
        ...j,
        status: "failed",
        error: "raea was started again while it was made: ask for it again",
      });
    return j;
  };

  const settled = async (w: Awaited<ReturnType<typeof wanted>>, p: Program) => {
    let { kind } = w;
    for await (const l of kind ? [] : having(w.model))
      if ((kind = l.find((o) => o.makes)?.makes)) break;
    if (!kind || !Object.hasOwn(ENDS, kind))
      throw new Refused("say what kind it is: image, video or audio");
    const files = (f: string) => {
      const is =
        /^[0-9a-f]{32}\.\w+$/.test(f) &&
        existsSync(join(media, p.name, f)) &&
        join(media, p.name, f);
      if (!is) throw new Refused(`there's no ${f}: send files to /v1/media first`);
      return is;
    };
    return { kind, is: await plan(root, { ...w, model: w.model, prompt: w.prompt, kind }, files) };
  };
  const make = async (
    id: string,
    w: Awaited<ReturnType<typeof wanted>>,
    p: Program,
    asked: string,
  ): Promise<Job> => {
    const money = moneyOf(p.name);
    money.check();
    const { kind, is } = await settled(w, p);
    if (w.max_cost !== undefined && is.usd > w.max_cost)
      throw new Refused(`that's $${is.usd.toFixed(3)}, which is more than max_cost`);
    // from here to where it's written down nothing's waited for, so two at once can't both have the last of it
    money.check(is.usd);
    const had = ledger(root)
      .filter((l) => l.whose === `~api/${p.name}` && thisMonth(l))
      .reduce((n, l) => n + l.usd, 0);
    if (had + is.usd > p.most)
      throw new Refused(
        `${p.name} has spent $${had.toFixed(2)} of the $${p.most} it may in a month, and this is $${is.usd.toFixed(2)}`,
      );
    const j: Job = {
      id,
      status: "making",
      model: is.one.name,
      by: MAKERS[is.one.by].name,
      cost: is.usd,
      ...(is.without.length && { without: is.without }),
      since: new Date().toISOString(),
      own: { program: p.name, asked, file: `${id}${ENDS[kind]}` },
    };
    // a picture is made while it's asked for, which is longer than anybody waits for an answer
    on.add(id);
    write(j);
    void start(is, money)
      .then(({ is: going, bill }) => {
        const mine = { ...j, own: { ...j.own, bill, ...(!("is" in going) && { going }) } };
        write(mine);
        on.delete(id);
        return carry(mine, going);
      })
      .catch((e: any) => {
        if (!(e instanceof Refused)) console.error(e);
        const error =
          e instanceof Refused
            ? e.message
            : "nothing was heard back: it may be made twice if it's asked for again";
        write({ ...j, status: "failed", ...(e instanceof Refused && { cost: 0 }), error });
        on.delete(id);
      });
    return j;
  };

  return async (req: Request, url: URL, [what, id, file]: string[], p: Program) => {
    const how = `${req.method} ${what}`;
    if (how === "GET models")
      return json(
        await models(url.searchParams.get("like") ?? url.searchParams.get("kind") ?? "image"),
      );
    if (how === "GET identities")
      return json(
        identities(root)
          .filter((i) => !i.archived)
          .map((i) => ({
            name: `@${i.name}`,
            kind: kindOf(i),
            title: i.title,
            about: i.about,
            pictures: [i.pictures ?? i.logo ?? []].flat().length,
            voice: !!i.voice,
          })),
      );
    if (how === "POST media") {
      const type = (req.headers.get("content-type") ?? "").split(";")[0],
        end = {
          "image/png": ".png",
          "image/jpeg": ".jpg",
          "image/webp": ".webp",
          "video/mp4": ".mp4",
          "audio/mpeg": ".mp3",
          "audio/wav": ".wav",
        }[type],
        dir = join(media, p.name);
      if (!end)
        return json({ error: "it's a png, jpeg, webp, mp4, mp3 or wav, by its content-type" }, 415);
      if (+(req.headers.get("content-length") ?? 0) > FILE)
        return json({ error: `a file is ${FILE / 1e6} MB at most` }, 413);
      tidy();
      const body = new Uint8Array(await req.arrayBuffer());
      if (body.length > FILE) return json({ error: `a file is ${FILE / 1e6} MB at most` }, 413);
      mkdirSync(dir, { recursive: true });
      const had = readdirSync(dir).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
      if (had + body.length > FILES)
        return json({ error: `it has ${FILES / 1e9} GB here already, each kept a week` }, 413);
      // the same file twice is one
      const name = `${new Bun.CryptoHasher("md5").update(body).digest("hex")}${end}`;
      writeFileSync(join(dir, name), body);
      return json({ id: name }, 201);
    }
    if (how === "POST cost") {
      const { is } = await settled(await wanted(req), p);
      return json({
        model: is.one.name,
        by: MAKERS[is.one.by].name,
        cost: is.usd,
        ...(is.without.length && { without: is.without }),
      });
    }
    if (how === "POST generations" && !id) {
      const w = await wanted(req),
        asked = hash(JSON.stringify(w)),
        one = hash(w.request_id ? `${p.name} ${w.request_id}` : crypto.randomUUID()).slice(0, 32),
        had = read(one, p.name);
      if (had && had.own.asked !== asked)
        return json({ error: "that request_id was for something else" }, 409);
      if (had) return json(shown(now(had)), 202);
      tidy();
      // asked twice at once, it's the one that's coming
      const is = coming.get(one) ?? make(one, w, p, asked);
      coming.set(one, is);
      try {
        return json(shown(await is), 202);
      } finally {
        coming.delete(one);
      }
    }
    if (how === "GET generations" && id) {
      const j = read(id, p.name);
      if (!j) return json({ error: "there's no such one, or it was more than a week ago" }, 404);
      if (!file) return json(shown(now(j)));
      if (file !== "file" || j.status !== "made")
        return json({ error: "there's no file: it isn't made" }, 404);
      const is = Bun.file(join(at, j.own.file!));
      return new Response(is, { headers: { "cache-control": "private, max-age=604800" } });
    }
    return json({ error: "there's nothing like that" }, 404);
  };
}

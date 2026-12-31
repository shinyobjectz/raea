// Pictures, film, voices, music and sounds that a model makes: raea generate. Whoever has the model makes it (makers.ts), on
// an account of the workspace's own or on raea's, and what it used is a line in the workspace's spent.csv. Each is priced
// before it's made, and never costs more than that.
import { existsSync, lstatSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, real, resolve, sep } from "./path.ts";
import { Spent } from "./budget.ts";
import { type Cast, cast, share } from "./cast.ts";
import { Refused } from "./edit/project.ts";
import { ffmpeg } from "./ffmpeg.ts";
import { ledger, purse } from "./identity.ts";
import { MAKERS } from "./keys.ts";
import {
  type Asked,
  every,
  type Going,
  having,
  type Kind,
  makers,
  type One,
  roleFor,
  SOURCES,
  type State,
} from "./makers.ts";

export type Wanted = {
  /** a model, by raea's name for it or its source's own */
  model?: string;
  prompt?: string;
  out?: string;
  /** what it goes by, in order: files, and identities as @mara */
  with?: string[];
  seconds?: number;
  shape?: string;
  size?: string;
  set?: Record<string, unknown>;
  /** only what it would cost */
  price?: boolean;
};
/** The most one may cost, and what a project may spend before somebody says whether to go on, in dollars. */
export const ONE = 5;
const EACH = 15,
  /** the longest one is waited for */
  LONGEST = 15 * 60e3;
export const KINDS: Record<string, Kind> = {
  ".png": "image",
  ".jpg": "image",
  ".webp": "image",
  ".mp4": "video",
  ".mp3": "audio",
  ".wav": "audio",
};
/** how each kind of file begins */
const MADE: [kind: string, begins: RegExp][] = [
    [".jpg", /^\xff\xd8/],
    [".png", /^\x89/],
    [".wav", /^RIFF[^]{4}WA/],
    [".webp", /^RIFF/],
  ],
  dollars = (n: number) => `$${n.toFixed(2)}`,
  /** what a line in spent.csv begins with: paid by raea, or on an account of the workspace's own */
  PAID = /^(generate|yours) /;

/** A file of the project's own, and nowhere else, whatever a link in it points at. */
export const own = (dir: string, f: string) => {
  const at = resolve(dir, f),
    folder = dirname(at),
    inside = (x: string) => x.startsWith(real(dir) + sep),
    link = lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink();
  // where it is and where it leads, both: a link outside that comes back in isn't the project's, and one that leads to
  // nothing yet would have what's written land there
  if (
    !existsSync(folder) ||
    !inside(join(real(folder), basename(at))) ||
    (existsSync(at) ? !inside(real(at)) : link)
  )
    throw new Refused(`${f} isn't in this project`);
  return at;
};
/** What was made, as the kind of file that was asked for: a model may give another. */
export async function put(out: string, bytes: Uint8Array) {
  const head = Buffer.from(bytes.subarray(0, 12)).toString("latin1"),
    is = MADE.find(([, begins]) => begins.test(head))?.[0];
  if (!is || is === extname(out).toLowerCase()) return void writeFileSync(out, bytes);
  await ffmpeg(["-i", "-", out], bytes).catch(() => {
    throw new Refused(`it was made, and couldn't be turned into ${basename(out)}`);
  });
}
/** What there is to make things with, by kind or by a word in its name. The same model at two sources is said once. */
export async function models(like: string) {
  const all = new Map<string, object>(),
    names = (o: One) => Object.keys(o.takes);
  for (const o of await every(like)) {
    const at = `${o.makes} ${o.name}`,
      had: any = all.get(at);
    if (had) {
      had.by = [...new Set([...had.by, MAKERS[o.by].name])];
      had.with = [...new Set([...(had.with ?? []), ...names(o)])];
      continue;
    }
    all.set(at, {
      model: o.name,
      makes: o.makes,
      by: [MAKERS[o.by].name],
      price: o.price,
      shapes: o.shapes,
      sizes: o.sizes?.length ? o.sizes : undefined,
      seconds: o.seconds,
      with: names(o).length ? names(o) : undefined,
      needs: o.needs.length ? o.needs : undefined,
      set: o.set?.length ? o.set : undefined,
    });
  }
  return [...all.values()];
}

/** A file somebody says to go by, and which part of a model it's for where they say so. */
type Given = { said?: string; at: string };
/** What's to be made, and by whom: settled, handed over and priced, and nothing paid yet. */
export type Plan = {
  one: One;
  w: Asked;
  body: any;
  usd: number;
  yours: boolean;
  without: string[];
};
/** Settles which model it is, of the ways it can be had and those who have it, by what it's to go by. */
async function choose(model: string, kind: Kind, given: Given[], who: Cast[]) {
  let not = "";
  for await (const l of having(model)) {
    const fit = l
      .filter((o) => !o.makes || o.makes === kind)
      .flatMap((one) => {
        const files = given.map((g) => ({ role: roleFor(one, g.said, g.at), at: g.at })),
          wrong = files.findIndex((f) => !f.role),
          pictures = one.takes.picture ?? one.takes.first,
          takes = Object.keys(one.takes).join(", ") || "nothing",
          count = (r: string) => files.filter((f) => f.role === r).length,
          over = files.find((f) => f.role && count(f.role) > one.takes[f.role].most),
          got = new Set([
            ...files.map((f) => f.role),
            ...(who.some((c) => c.pictures.length) ? ["picture", "first"] : []),
            ...(who.some((c) => c.voice) ? ["sound"] : []),
          ]),
          needs = one.needs.find((n) => !got.has(n));
        if (wrong >= 0)
          not = `${model} doesn't go by ${given[wrong].said ?? basename(given[wrong].at)}: it takes ${takes}`;
        else if (over) not = `${model} goes by ${one.takes[over.role!].most} ${over.role} at most`;
        else if (needs) not = `${model} needs a ${needs} to go by`;
        else if (who.length && !pictures) not = `${model} doesn't go by pictures`;
        else return [{ one, files: files as Asked["files"] }];
        return [];
      });
    if (!fit.length) {
      not ||= `${model} doesn't make ${kind}`;
      continue;
    }
    // of the ways it can be had: one with room for a voice there is, then one that goes by a picture and doesn't begin on it
    // unless that's what was said, and then the one that takes the least besides
    const room = ({ one, files }: (typeof fit)[number]) =>
      (who.some((c) => c.voice) && !one.takes.sound ? 100 : 0) +
      ((who.length && !one.takes.picture) ||
      files.some((f, i) => f.role === "first" && !given[i].said)
        ? 50
        : 0) +
      Object.keys(one.takes).length;
    return fit.sort((a, b) => room(a) - room(b))[0];
  }
  throw new Refused(
    not || `there's no ${model} here that makes ${kind}: raea generate ${kind} has the models`,
  );
}
export async function plan(
  root: string,
  w: Wanted & { model: string; prompt: string; kind: Kind },
  file: (f: string) => string,
  id: string = crypto.randomUUID(),
): Promise<Plan> {
  const all = await makers();
  if (!all.length)
    throw new Refused(
      "nothing can be generated here: nobody who makes things is set up in Settings",
    );
  const given: Given[] = [],
    who: Cast[] = [];
  for (const f of w.with ?? []) {
    if (f.startsWith("@")) {
      who.push(cast(root, f));
      continue;
    }
    const said = /^(\w+)=(.+)$/.exec(f),
      name = said?.[2] ?? f,
      at = file(name);
    if (!existsSync(at)) throw new Refused(`there's no ${name}`);
    given.push({ said: said?.[1], at });
  }
  const { one, files: own } = await choose(w.model, w.kind, given, who),
    { files, prompt, without } = share(one, who, own, w.prompt),
    { yours, price } = all.find((m) => m.id === one.by)!,
    asked: Asked = {
      ...{ kind: w.kind, files, prompt, id },
      ...{ seconds: w.seconds, shape: w.shape, size: w.size, set: w.set },
    },
    source = SOURCES[one.by],
    body = await source.body(one, asked),
    // an address of one's own costs what whoever set it up says it does
    usd = one.by === "mine" ? (price ?? 0) : await source.price(one, asked, body);
  if (usd === undefined || !Number.isFinite(usd))
    throw new Refused(
      `${MAKERS[one.by].name} doesn't say beforehand what ${one.name} costs, so it isn't made`,
    );
  if (usd > ONE)
    throw new Refused(
      `that's ${dollars(usd)}, and one may cost ${dollars(ONE)}: make it shorter or smaller`,
    );
  return { one, w: asked, body, usd, yours, without };
}
type Money = ReturnType<typeof purse>;
export type Bill = { what: string; usd: number };
/** Has it made. It's written down before it's asked for, so of several at once none goes past what there is, and one that
 *  nobody waits for to the end is paid for all the same. */
export async function start(p: Plan, money: Money) {
  const bill: Bill = { what: `${p.yours ? "yours" : "generate"} ${p.one.name}`, usd: p.usd };
  money.pay(bill.what, bill.usd);
  try {
    const is = await SOURCES[p.one.by].start(p.one, p.w, p.body, p.usd);

    settle(money, bill, is.cost);
    return { is, bill };
  } catch (e) {
    // it was said no to. When nothing's heard at all it may be being made, and stays paid for
    if (e instanceof Refused) settle(money, bill, 0);
    throw e;
  }
}
/** What it came to in the end, where that's another sum. */
export function settle(money: Money, bill: Bill, usd?: number) {
  if (usd === undefined || Math.abs(usd - bill.usd) < 1e-6) return;
  if (usd > bill.usd) money.pay(bill.what, usd - bill.usd);
  else money.back(bill.what, bill.usd - usd);
  bill.usd = usd;
}
/** Waits for one, and has what was made. What wasn't made isn't paid for. */
export async function finish(
  is: Going | Extract<State, { is: "made" }>,
  bill: Bill,
  money: Money,
  since = Date.now(),
): Promise<Uint8Array> {
  let state: State = "is" in is ? is : { is: "making" };
  if (!("is" in is))
    for (let wrong = 0; state.is === "making"; ) {
      const source = SOURCES[is.by];
      if (Date.now() - since > LONGEST) {
        await source.stop?.(is).catch(() => {});
        settle(money, bill, 0);
        throw new Refused("it took too long, and was stopped");
      }
      await Bun.sleep(2000);
      try {
        state = await source.how(is);
        wrong = 0;
      } catch (e) {
        // one answer that got lost is no reason to lose what's paid for
        if (++wrong > 5) throw e;
      }
    }
  if (state.is === "failed") {
    settle(money, bill, 0);
    throw new Refused(`it couldn't be made: ${state.why}`);
  }
  if (state.is !== "made") throw new Refused("it couldn't be made");
  settle(money, bill, state.cost);
  const r = await state.get();
  if (!r.ok) throw new Refused(`it was made, and couldn't be fetched: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
/** Makes one, for a project in a workspace, and says what it cost. `asked` is how often somebody has let it go on. */
export async function generate(dir: string, w: Wanted, asked = 0) {
  if (!w.prompt) return models(w.model ?? "");
  if (!w.model || !w.out)
    throw new Refused(
      'raea generate MODEL "what to make" OUT.png: raea generate image has the models',
    );
  const kind = KINDS[extname(w.out).toLowerCase()],
    out = own(dir, w.out);
  if (!kind) throw new Refused(`${w.out} should end in ${Object.keys(KINDS).join(", ")}`);
  if (existsSync(out)) throw new Refused(`there's a ${w.out} already: give it another name`);
  const space = dirname(dir),
    root = dirname(space),
    whose = `${basename(space)}/${basename(dir)}`,
    money = purse(root, whose),
    may = EACH * (1 + asked);
  money.check();
  const p = await plan(root, { ...w, model: w.model, prompt: w.prompt, kind }, (f) => own(dir, f)),
    by = MAKERS[p.one.by].name,
    without = p.without.length ? { without: p.without } : {};
  if (w.price) return { price: dollars(p.usd), by, ...without };
  money.check(p.usd);
  const had = ledger(root)
    .filter((l) => l.whose === whose && PAID.test(l.what))
    .reduce((n, l) => n + l.usd, 0);
  if (had + p.usd > may)
    throw new Spent(
      `It has generated ${dollars(had)} worth for this, and the next one would go past ${dollars(may)}. Answer to let it go on, and say if it should do less.`,
      true,
    );
  const { is, bill } = await start(p, money);
  await put(out, await finish(is, bill, money));
  return {
    file: w.out,
    cost: dollars(bill.usd),
    by: p.yours ? `${by}, on your own account` : by,
    ...without,
    project: `${dollars(had + bill.usd)} of ${dollars(may)}`,
  };
}

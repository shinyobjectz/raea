// How a space's videos did: read once a day from the accounts somebody picked for it, `ads: [metaads/6b31, tiktok/77a0]` in
// its space.md, into its ads.json. Those are where its ads run and where it posts, and nothing's posted anywhere else. An agency's sign-in sees every client's accounts, so whose is whose is never guessed.
// An ad is the video its name says, as the file was named, or the one a person said. One that fits two, or none, counts for
// nothing.
import { renameSync, writeFileSync } from "node:fs";
import { basename, join } from "./path.ts";
import type { Factors } from "./edit/cut.ts";
import { COUNTS, type Counts, type Result } from "./edit/learned.ts";
import { json, page, Refused } from "./edit/project.ts";
import { type Post, scored } from "./identity.ts";
import { NETWORKS, posts as social } from "./market.ts";
import { app as ask } from "./outside.ts";

export type Ad = { id: string; on: string; name: string; counts: Counts };
/** An ad account, or a social one, which has no currency: by its network and what it's called there. */
export type Account = { id: string; name: string; currency?: string };
/** A place something is about to be posted, before a person says so. */
export type Posting = { app: string; to?: string; wrong?: string };
/** A post on one of its social accounts, and what raea called it when it posted it. */
export type Posted = Post & { account: string; sent?: string };
type Kept = {
  /** the ones it was last asked to read */
  asked: string[];
  accounts: Account[];
  ads: Ad[];
  posts: Posted[];
  /** which video an ad is, where a person said so: "" is none of them */
  said: Record<string, string>;
  read?: number;
  tried?: number;
  /** older days are still on their way, so it's read again soon */
  more?: boolean;
  error?: string;
};

const DAY = 864e5,
  HOUR = 36e5,
  num = (v: any) => +v || 0;

/** One thing somebody did goes by several names, the widest first: one name goes for a whole account, never a sum of them. */
const NAMES = {
  sales: [
    "omni_purchase",
    "purchase",
    "offsite_conversion.fb_pixel_purchase",
    "complete_payment",
    "total_purchase",
  ],
  signups: [
    "omni_complete_registration",
    "complete_registration",
    "offsite_conversion.fb_pixel_complete_registration",
    "user_registration",
    "total_registration",
    "lead",
    "lead_gen",
    "offsite_conversion.fb_pixel_lead",
  ],
  installs: ["omni_app_install", "mobile_app_install", "app_install", "real_time_app_install"],
};
/** An account's ads, as what each did. */
function counts(rows: any[]): Ad[] {
  const did = rows.map((r) => r.metrics ?? {}),
    name = (l: string[]) => l.find((t) => did.some((m) => m.actions?.[t] !== undefined)),
    [sales, signups, installs] = [NAMES.sales, NAMES.signups, NAMES.installs].map(name),
    // some networks only say how many did what the ad was for: it's sales where money came of it
    plain = !sales && !signups && !installs && did.some((m) => num(m.conversions)),
    paid = plain && did.some((m) => num(m.purchaseValue)),
    // it leaves out what there was none of. Where the account counts a thing at all, none is an answer
    none = (type: string | undefined, m: any) => (type ? num(m.actions?.[type]) : undefined);
  return rows.map((r, i) => {
    const m = did[i];
    return {
      id: `${r.platformAdId ?? r.id}`,
      on: nameOf(r.platform).replace(/ Ads$/, ""),
      name: `${r.name ?? ""}`,
      counts: {
        spend: num(m.spend),
        seen: num(m.impressions),
        clicks: num(m.inlineLinkClicks) || num(m.clicks),
        held: num(m.actions?.video_view) || num(m.video2SecWatchedActions),
        ended: num(m.videoP100WatchedActions),
        sales: paid ? num(m.conversions) : none(sales, m),
        value: paid
          ? num(m.purchaseValue)
          : sales
            ? num(m.actionValues?.[sales]) || num(m.purchaseValue)
            : undefined,
        signups: plain && !paid ? num(m.conversions) : none(signups, m),
        installs: none(installs, m),
      },
    };
  });
}
/** An account's posts, as those raea finds anywhere else are kept. */
const postsOf = (app: string, account: string, rows: any[]): Posted[] =>
  rows.flatMap((r) => {
    const m = r.metrics ?? {},
      n = (v: unknown) => (typeof v === "number" ? v : undefined),
      did = [m.likes, m.comments, m.shares, m.saves].flatMap((v) => n(v) ?? []);
    return r.platformPostId && r.publishedAt && r.isOwner !== false && !r.isAd
      ? {
          id: `${app}-${r.platformPostId}`,
          on: app as Post["on"],
          account,
          sent: r.postId ?? undefined,
          url: r.platformPostUrl ?? "",
          text: `${r.post?.content ?? ""}`.slice(0, 2000),
          cover: r.post?.thumbnailUrl ?? "",
          at: Date.parse(r.publishedAt),
          // some networks count how often it was shown, and don't say how often it was watched
          views: n(m.views) || n(m.impressions) || undefined,
          likes: n(m.likes),
          comments: n(m.comments),
          did: did.length ? did.reduce((a, b) => a + b) : undefined,
        }
      : [];
  });
const nameOf = (app: string) =>
    ["facebook", "instagram"].includes(app) ? "Meta Ads" : (NETWORKS[app]?.name ?? app),
  plainly = (app: string, e: any) =>
    /isn't connected|expired|revoked|access token/i.test(e.message)
      ? `${nameOf(app)} isn't connected: somebody who runs the workspace connects it in Settings`
      : `${nameOf(app)} said no: ${e.message}`.slice(0, 300);

const kept = (space: string): Kept => ({
    asked: [],
    accounts: [],
    ads: [],
    posts: [],
    said: {},
    ...json<Kept>(join(space, "ads.json")),
  }),
  /** Keeps what changed. It's read again first, since a person may say which video an ad is while an account is read. */
  keep = (space: string, now: (k: Kept) => Partial<Kept>) => {
    const was = kept(space),
      to = join(space, "ads.json");
    writeFileSync(`${to}.new`, JSON.stringify({ ...was, ...now(was) }, null, 1));
    renameSync(`${to}.new`, to);
  },
  picked = (space: string) => page(join(space, "space.md")).lists.ads ?? [];

/** Whether it's time to read a space's ad accounts: a day after the last time, or once others are picked. */
export function due(space: string) {
  const ids = picked(space),
    { asked, tried = 0, more } = kept(space);
  return ids.join() !== asked.join() || (!!ids.length && tried < Date.now() - (more ? HOUR : DAY));
}
/** Reads them. When that fails, what was read last stays, with what went wrong. */
export async function read(space: string) {
  const ids = picked(space);
  let error: string | undefined;
  const accounts: Account[] = [],
    ads: Ad[] = [],
    posts: Posted[] = [];
  let more = false;
  for (const id of ids) {
    const [app, account] = id.split("/");
    if (!account) {
      error = `there's no account ${id}`;
      break;
    }
    try {
      const is = (await choices()).find((a) => a.id === id);
      if (!is) throw new Error(`the account that's connected can't see ${account}`);
      const got = await ask(social(app) ? "posted" : "ads", { account });
      accounts.push(is);
      if (social(app)) posts.push(...postsOf(app, id, got.rows));
      else ads.push(...counts(got.rows));
      more ||= got.more;
    } catch (e: any) {
      error = plainly(app, e);
      break;
    }
  }
  const money = new Set(accounts.flatMap((a) => a.currency ?? []));
  if (!error && money.size > 1)
    error = `they count in ${[...money].join(" and ")}, which can't be added up: pick accounts with one currency`;
  // picked again while this was reading
  if (picked(space).join() !== ids.join()) return;
  const now = Date.now();
  keep(space, (k) =>
    error
      ? {
          asked: ids,
          tried: now,
          error,
          // what was read stays, but never another account's
          ads: k.accounts.some((a) => !ids.includes(a.id)) ? [] : k.ads,
          posts: k.posts.filter((x) => ids.includes(x.account)),
          accounts: k.accounts.filter((a) => ids.includes(a.id)),
        }
      : { asked: ids, accounts, ads, posts, more, read: now, tried: now, error: undefined },
  );
}
/** A person says which video an ad or a post is, as PROJECT/FILE, or that it's none of them. */
export function say(space: string, ad: string, video: string | undefined) {
  const { ads, posts } = kept(space);
  if (![...ads, ...posts].some((a) => a.id === ad)) throw new Refused(`there's no ad ${ad}`);
  keep(space, (k) => ({ said: { ...k.said, [ad]: video ?? "" } }));
}
/** The accounts that can be picked: what each sign-in sees. */
export const choices = () => ask<Account[]>("adaccounts");

const plain = (s: string) =>
    s
      .toLowerCase()
      .replace(/\.(mp4|mov|webm|m4v|jpe?g|png)\b/g, " ")
      .match(/[\p{L}\p{N}]+/gu)
      ?.join(" ") ?? "",
  SIZE = / (\d{1,2}x\d{1,2}|\d{3,4}x\d{3,4})$/;
/** Which video an ad is, by its name: the longest name of a video's in it. A name under three words is only that video's
 *  when it's all the ad is called. */
export function matcher(videos: { video: string; id: string }[]) {
  const known = new Map<string, { video: string; id: string }[]>();
  for (const v of videos) {
    // a number in front of a file only keeps it in order, and an ad may not say which size it ran
    const whole = plain(basename(v.video).replace(/^\d+-/, ""));
    for (const n of new Set([whole, whole.replace(SIZE, "")]))
      if (n) known.set(n, [...(known.get(n) ?? []), v]);
  }
  const names = [...known.keys()].sort((a, b) => b.length - a.length);
  return (ad: string) => {
    const a = plain(ad),
      hits = names.filter(
        (n) => a === n || (n.split(" ").length > 2 && ` ${a} `.includes(` ${n} `)),
      );
    // two named in one ad: neither is meant for sure, unless one name is just the longer way to say the other
    if (!hits.length || hits.some((n) => !` ${hits[0]} `.includes(` ${n} `))) return;
    const l = known.get(hits[0])!;
    // several files may be one video made again, or its sizes
    return new Set(l.map((v) => v.id)).size === 1 ? l.at(-1)!.video : undefined;
  };
}
export type Ads = {
  accounts: Account[];
  read?: number;
  error?: string;
  /** the ones that aren't a video made here, as far as anybody knows, the most spent first */
  others: { id: string; on: string; name: string; spend?: number; views?: number }[];
};
/** The account a space posts to on a network: only one that was picked for it, and never a guess between two. */
export function postsTo(space: string, app: string, which = ""): string {
  const { title } = page(join(space, "space.md")),
    all = picked(space).filter((id) => id.startsWith(`${app}/`)),
    its = which ? all.filter((id) => id === `${app}/${which}`) : all;
  if (its.length === 1) return its[0].slice(app.length + 1);
  throw new Refused(
    its.length
      ? `${title} has ${its.length} ${nameOf(app)} accounts: the step has to say which, as "${its[0].replace("/", " ")}"`
      : `no ${nameOf(app)} account is picked for ${title}: pick it under Accounts, in Learning`,
  );
}
/** Where a step posts to, by the name somebody knows each account by, or what's in the way. */
export const postings = (space: string, step?: { by: string; to: string[] }): Posting[] =>
  (step?.by === "send" ? step.to : []).flatMap((to) => {
    const [app, which] = to.split(" ");
    if (!social(app)) return [];
    try {
      const id = `${app}/${postsTo(space, app, which)}`;
      return { app, to: kept(space).accounts.find((a) => a.id === id)?.name ?? "" };
    } catch (e: any) {
      return { app, wrong: e.message };
    }
  });
/** What a space's ads say of its videos. One video in five ads is one thing that was tried, so they're added up. */
export function ran(
  space: string,
  made: Map<string, Factors>,
  /** which video each post is that raea made itself */
  sent: Map<string, string> = new Map(),
  /** when the first of them was made: no post from before that can be one */
  since = Number.POSITIVE_INFINITY,
): { ads: Ads; results: Result[]; posts: (Posted & { video?: string })[] } {
  const { accounts, read, error, ads, posts, said } = kept(space),
    videos = [...made].map(([video, { size: _, ...f }]) => ({
      video,
      id: `${video.split("/")[0]} ${JSON.stringify(Object.entries(f).sort())}`,
    })),
    find = matcher(videos),
    two = new Set(ads.map((a) => a.on)).size > 1,
    all = new Map<string, Result>(),
    others: Ads["others"] = [];
  for (const { id, on, name, counts } of ads) {
    const video = said[id] ?? find(name);
    if (!video || !made.has(video)) {
      if (said[id] !== "") others.push({ id, on, name, spend: counts.spend ?? 0 });
      continue;
    }
    const key = `${on} ${videos.find((v) => v.video === video)!.id}`,
      r = all.get(key) ?? {
        name: basename(video).replace(/^\d+-|\.\w+$/g, ""),
        video,
        factors: two ? { network: on } : {},
        runs: 0,
      };
    r.runs = (r.runs ?? 0) + 1;
    for (const c of COUNTS) if (counts[c] !== undefined) r[c] = (r[c] ?? 0) + counts[c];
    all.set(key, r);
  }
  const did = accounts
    .flatMap((a) => scored(posts.filter((x) => x.account === a.id)) as Posted[])
    .map((x) => {
      const video = said[x.id] ?? sent.get(x.sent ?? "") ?? find(x.text);
      return { ...x, ...(video && made.has(video) && { video }) };
    });
  return {
    // the money is whatever the ad accounts count in
    ads: {
      accounts: accounts.toSorted((a, b) => +!!b.currency - +!!a.currency),
      read,
      error,
      others: [
        ...others.sort((a, b) => b.spend! - a.spend!),
        ...did
          .filter((x) => !x.video && x.at > since && said[x.id] !== "")
          .map((x) => ({ id: x.id, on: x.on, name: x.text.slice(0, 80), views: x.views ?? 0 })),
      ],
    },
    results: [...all.values()],
    // each against its own account's usual. A view isn't a sale, so they're never added to what ads did
    posts: did,
  };
}

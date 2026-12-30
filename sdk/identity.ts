// raea identity LINK: who a brand, an app or a channel is, found from its link. Its kit (name, logo, colours, type, where
// it posts) comes from a lookup, and what it says and how that did from its own pages, posts, ads and comments. An agent
// reads all of it and writes found.md. What a person wrote in identity.md is never written over, and goes over both.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFile } from "node:child_process";
import { basename, dirname, join } from "./path.ts";
import { promisify } from "node:util";
import { answer, copies, each, learn, see, snap, vectors } from "./alike.ts";
import { book, thisMonth } from "./budget.ts";
import { plays, RATE } from "./edit/cut.ts";
import { shape } from "./edit/learned.ts";
import { said } from "./edit/listen.ts";
import { filesIn, json, learned, opened, page, type Project, Refused } from "./edit/project.ts";
import { times } from "./edit/report.ts";
import { PIECES, videosOf } from "./edit/review.ts";
import { encoder, ffmpeg, probe } from "./ffmpeg.ts";
import { has } from "./outside.ts";

export type Post = {
  /** as it's cited: tiktok-7702572562949131551 */
  id: string;
  on: "tiktok" | "instagram" | "youtube" | "ads";
  url: string;
  text: string;
  cover: string;
  /** when it went up, and an ad's last day, in milliseconds */
  at: number;
  until?: number;
  views?: number;
  likes?: number;
  comments?: number;
  /** likes, comments, shares and saves */
  did?: number;
  /** its cover, kept beside identity.md */
  picture?: string;
  /** where its video is, or its pictures when it has several. These last a day or so, so they're fetched at once */
  sources?: string[];
  /** its shape, as far as what's kept of it says: 9:16 */
  size?: string;
  /** the same, kept here, and when they were */
  files?: string[];
  kept?: number;
  /** what's said in its video: "" where nobody talks, and nothing where it wasn't listened to */
  said?: string;
  /** against its account's usual, 1; an ad's is the share of its ended ads that it outlasted */
  score?: number;
  /** its views, or its likes when it has none, over its account's usual */
  times?: number;
  says?: string;
  /** what's plain from that, one way or the other. Most did neither, or it can't be known */
  went?: "well" | "badly";
  /** the ad this is another copy of */
  same?: string;
};
export type Found = {
  when: string;
  pages: { url: string; title: string; text: string }[];
  posts: Post[];
  comments: { on: string; text: string; likes: number }[];
};
const DAY = 86400e3,
  SOCIAL = ["tiktok", "instagram", "youtube"] as const;
type Social = (typeof SOCIAL)[number];
type Link = { site: string } | { app: string } | { play: string } | { on: Social; handle: string };

/** What a link is of: a site, an app in a store, or a channel. */
export function linked(text: string): Link {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//.test(text) ? text : `https://${text}`);
  } catch {
    throw new Refused(`${text} isn't a link`);
  }
  const host = u.hostname.replace(/^(www|m)\./, ""),
    [first = "", second = ""] = u.pathname.split("/").filter(Boolean),
    on = SOCIAL.find((s) => host === `${s}.com`);
  if (!/\.[a-z]{2,}$/.test(host)) throw new Refused(`${text} isn't a link`);
  if (host === "apps.apple.com") {
    const id = /\/id(\d+)/.exec(u.pathname)?.[1];
    if (id) return { app: id };
  } else if (host === "play.google.com") {
    const id = u.searchParams.get("id");
    if (id) return { play: id };
  } else if (!on) return { site: host };
  else {
    const handle = ["c", "user", "channel"].includes(first) ? second : first.replace(/^@/, "");
    if (handle && !["p", "reel", "watch", "explore"].includes(handle)) return { on, handle };
  }
  throw new Refused(`${text} isn't an app's or a channel's own page`);
}

/** Makes a place for who a link is of, or finds the one it has: its folder's name. */
export function begin(root: string, link: string, kind = "identities") {
  const l = linked(link),
    // an app's link has its name in it, before its number
    called = /\/app\/([\w-]+)\/id\d/.exec(link)?.[1],
    is = "site" in l ? l.site.split(".")[0] : "app" in l ? l.app : "play" in l ? l.play : l.handle,
    name = (called ?? is).replace(/[^\w-]+/g, "-").toLowerCase(),
    at = join(root, kind, name, "identity.md");
  if (!existsSync(at)) {
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, `---\nlink: ${link.trim()}\n---\n`);
  } else if (page(at).factors.link !== link.trim())
    throw new Refused(`${kind} has another ${name} already`);
  return name;
}

// What's looked up or generated is paid for by the call, and each is a line in the workspace's spent.csv.
/** Everything that was ever paid for. */
export const ledger = (root: string) => book(join(root, "spent.csv"));
/** What's been spent this month: by what it was for, or by what it was. */
export function spent(root: string, by: "whose" | "what" = "whose"): Record<string, number> {
  const all: Record<string, number> = {};
  for (const l of ledger(root).filter(thisMonth)) {
    const [name] = l[by].split(by === "whose" ? "/" : " ");
    all[name] = (all[name] ?? 0) + l.usd;
  }
  return all;
}
export type Purse = Pick<ReturnType<typeof purse>, "check" | "pay">;
/** What a workspace pays others with: whether there's any left this month, and what was paid. */
export function purse(root: string, whose: string) {
  const limit = +page(join(root, "workspace.md")).factors.limit || Number.POSITIVE_INFINITY;
  const put = (what: string, usd: number) =>
    appendFileSync(
      join(root, "spent.csv"),
      `${new Date().toISOString()},${whose},${what},${+usd.toFixed(6)}\n`,
    );
  return {
    /** Whether there's any left, or enough for something at this price. */
    check(usd = 0) {
      const had = Object.values(spent(root)).reduce((a, b) => a + b, 0);
      if (had >= limit || had + usd > limit)
        throw new Refused(
          had >= limit
            ? `This month’s limit, $${limit}, is spent.`
            : `That would go past this month’s limit, $${limit}.`,
        );
    },
    pay(what: string, usd: number) {
      if (usd > 0) put(what, usd);
    },
    /** What was paid for something that then wasn't made. */
    back(what: string, usd: number) {
      if (usd > 0) put(what, -usd);
    },
  };
}
const DONE = ["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"];
function lookups(root: string, whose: string, tell: (what: string) => void) {
  const money = purse(root, whose);
  /** An answer, or nothing if there isn't one: one source that's down doesn't stop the others. */
  return async (what: string, provider: string, endpoint: string, input: object) => {
    if (!has("monid")) return;
    money.check();
    try {
      let r = await answer("monid/run", { provider, endpoint, input });
      for (let i = 0; i < 60 && !DONE.includes(r.status); i++) {
        await new Promise((f) => setTimeout(f, 1000));
        r = await answer(`monid/runs/${encodeURIComponent(r.runId)}`);
      }
      const { reportedCost: c } = r.billing ?? {},
        usd = c ? (c.unit === "MICRO_DOLLAR" ? c.value / 1e6 : +c.value) : (r.cost?.value ?? 0);
      money.pay(what, usd);
      if (r.status !== "COMPLETED") throw new Error(r.status);
      return r.output;
    } catch (e: any) {
      tell(`${what} couldn't be looked up (${e.message})`);
    }
  };
}

const text = (x: unknown, most = 2000) =>
    typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, most) : "",
  count = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined),
  hex = (x: any) => (/^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : undefined);
/** A page's own words and pictures, as it's sent: for when nothing's paid for, and Google's store. */
async function plain(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20e3) }),
    meta: Record<string, string> = {};
  let title = "",
    words = "",
    icon = "";
  await new HTMLRewriter()
    .on("meta", {
      element(e) {
        const k = e.getAttribute("property") ?? e.getAttribute("name");
        if (k) meta[k] ??= e.getAttribute("content") ?? "";
      },
    })
    .on("link[rel~=icon], link[rel=apple-touch-icon]", {
      element(e) {
        const at = new URL(e.getAttribute("href") ?? "", r.url).href;
        if (!icon || e.getAttribute("rel") === "apple-touch-icon") icon = at;
      },
    })
    .on("title", {
      text(t) {
        title += t.text;
      },
    })
    .on("h1, h2, h3, p, li", {
      text(t) {
        words += t.text + (t.lastInTextNode ? "\n" : "");
      },
    })
    .transform(r)
    .text();
  return {
    title: meta["og:site_name"] || title.trim(),
    about: text(meta["og:description"] || meta.description),
    icon,
    image: meta["og:image"],
    color: hex(meta["theme-color"]),
    words,
  };
}

const CALLS = { tiktok: "profile_videos", instagram: "user_posts", youtube: "channel_videos" };
/** A page of posts, whichever place they're from, as one kind of thing. */
export function postsOf(on: Post["on"], out: any): Post[] {
  const all: any[] =
    out?.data?.[on === "instagram" ? "posts" : on === "ads" ? "ads" : "videos"] ?? [];
  return all
    .filter((p) => p?.id)
    .map((p) => {
      const parts = [p.likes, p.comments, p.shares ?? p.reshares, p.saves].map(count),
        media: any[] = p.media ?? [],
        film = p.videoUrl ?? media.find((m) => m.videoUrl)?.videoUrl,
        pictures = media.flatMap((m) => m.url ?? []);
      return {
        id: `${on}-${p.id}`,
        on,
        url: p.url ?? `https://www.facebook.com/ads/library/?id=${p.id}`,
        text: text(p.caption && on !== "ads" ? p.caption : (p.text ?? p.title)),
        cover: p.image ?? p.thumbnail ?? pictures[0] ?? "",
        ...((film || pictures.length > 1) && { sources: film ? [film] : pictures.slice(0, 20) }),
        at: (p.createdUtc ?? p.publishedUtc ?? p.startDate ?? 0) * 1000,
        ...(on === "ads" && !p.active && { until: p.endDate * 1000 }),
        views: count(p.views),
        likes: parts[0],
        comments: parts[1],
        did: parts.some((x) => x !== undefined)
          ? parts.reduce((a: number, b) => a + (b ?? 0), 0)
          : undefined,
      };
    });
}
/** The middle one of five or more. */
const usual = (l: (number | undefined)[]) => {
  const s = l.filter((x): x is number => !!x).sort((a, b) => a - b);
  return s.length < 5 ? undefined : (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
/** How long an ad ran, or has so far. */
const lasted = (p: Post, now = Date.now()) => (p.until ?? now) - p.at;
/** How each did, against its own account's usual and nobody else's: a post's views and how many of those did something,
 *  once it's a week old; an ad by how long it ran, since nobody pays for long for one that doesn't work. YouTube says only
 *  how often something was seen, and ads are seen there too, so nothing's made of that. */
export function scored(posts: Post[], now = Date.now()): Post[] {
  const ran = (x: Post) => lasted(x, now) / DAY,
    // an ad that ran in twenty copies is one ad
    each = posts.filter((x) => !x.same);
  return posts.map(({ times: _, score: __, says: ___, went: ____, ...p }) => {
    if (p.on === "youtube")
      return {
        ...p,
        says: p.views
          ? `${new Intl.NumberFormat("en", { notation: "compact" }).format(p.views)} views, maybe paid for`
          : undefined,
      };
    const same = each.filter((x) => x.on === p.on);
    if (p.on === "ads") {
      const ended = same.filter((x) => x.until && x.id !== p.id),
        long = ran(p),
        days = Math.max(1, Math.round(long)),
        score =
          ended.length < 4 ? undefined : ended.filter((x) => ran(x) < long).length / ended.length;
      return {
        ...p,
        score,
        says: `${p.until ? "Ran" : "Running"} ${days} day${days === 1 ? "" : "s"}`,
        went:
          // with too few that ended to lay it beside, it takes two months
          days >= 60 || (score !== undefined && score >= 0.75 && days >= 30)
            ? "well"
            : score !== undefined && score <= 0.25 && days <= 7 && p.until
              ? "badly"
              : undefined,
      };
    }
    // a picture has no views, so its likes are what's compared
    const old = same.filter((x) => now - x.at >= 7 * DAY),
      by = p.views ? "views" : "likes",
      rate = (x: Post) => (x.views && x.did !== undefined ? x.did / x.views : undefined),
      seen = usual(old.map((x) => (by === "views" || !x.views ? x[by] : undefined))),
      did = usual(old.map(rate)),
      reach = p[by] && seen ? p[by] / seen : undefined,
      care = rate(p) !== undefined && did ? rate(p)! / did : undefined,
      fresh = now - p.at < 7 * DAY,
      // many more saw it and few of them cared: that's how it looks when it ran as an ad
      bought = reach !== undefined && reach >= 2 && care !== undefined && care < 0.5;
    return {
      ...p,
      times: reach,
      // what's new isn't done yet, so it's told and not counted
      score:
        reach === undefined || fresh || bought ? undefined : Math.sqrt(reach * (care ?? reach)),
      says: reach
        ? `${times(reach)} its usual ${by}${bought ? ", maybe paid for" : fresh ? " so far" : ""}`
        : fresh
          ? "Under a week old"
          : undefined,
      // one that's new can have done well already, and never badly yet
      went:
        reach === undefined || bought
          ? undefined
          : reach >= 2
            ? "well"
            : reach <= 0.5 && !fresh
              ? "badly"
              : undefined,
    };
  });
}
/** Finds the copies among what was found, and says how each of the others did. */
export async function weighed(dir: string, posts: Post[], pay: Purse, tell: (s: string) => void) {
  await see(dir, posts, pay, tell);
  // the one that ran the longest stands for them all
  const same = copies(
    posts.toSorted((a, b) => lasted(b) - lasted(a)),
    vectors(dir),
  );
  const all = scored(posts.map((p) => ({ ...p, same: same.get(p.id) })));
  // an ad's copies say the same, so only one of them is listened to
  await listened(dir, all);
  await see(dir, all, pay, tell);
  return all;
}
/** The best of them first: posts by how they did, ads by how long they ran, and the same ad only once. */
export function best(posts: Post[], ads: boolean, n: number) {
  const all = posts
    .filter((p) => (p.on === "ads") === ads)
    .sort((a, b) =>
      ads ? lasted(b) - lasted(a) : (b.score ?? -1) - (a.score ?? -1) || b.at - a.at,
    );
  return all.filter((p, i) => !ads || all.findIndex((x) => x.text === p.text) === i).slice(0, n);
}
/** The pages of a site's own that say most of who it is. */
export const worth = (words: string, site: string) => {
  const urls = [...words.matchAll(/\]\((\S+?)[)\s]/g)].flatMap(([, u]) =>
    URL.canParse(u, `https://${site}`) ? new URL(u, `https://${site}`) : [],
  );
  const own = urls
    .filter(
      (u) =>
        u.hostname.replace(/^www\./, "") === site &&
        /about|story|mission|how-it-works|faq|products?|collections?|pricing/i.test(u.pathname) &&
        !/\.\w{3,4}$|cart|account|login|polic/i.test(u.pathname),
    )
    .map((u) => `https://${site}${u.pathname.replace(/\/$/, "")}`)
    .sort((a, b) => +/about|story|mission/i.test(b) - +/about|story|mission/i.test(a));
  return [...new Set(own)].slice(0, 3);
};

/** Keeps a picture beside identity.md, named by what it is. */
async function keep(dir: string, url: string | undefined, as: string) {
  if (!url || !/^https:/.test(url)) return;
  const r = await fetch(url, { signal: AbortSignal.timeout(20e3) }).catch(() => undefined),
    kind = /^image\/(png|jpe?g|webp|svg|x-icon|vnd|gif|heic)/.exec(
      r?.headers.get("content-type") ?? "",
    );
  if (!r?.ok || !kind) return;
  // TikTok's are in a kind most programs can't show
  const heic = kind[1] === "heic",
    name = `${as}.${{ jpeg: "jpg", heic: "jpg", "x-icon": "ico", vnd: "ico" }[kind[1]] ?? kind[1]}`,
    bytes = Buffer.from(await r.arrayBuffer());
  mkdirSync(dirname(join(dir, name)), { recursive: true });
  if (!heic) await Bun.write(join(dir, name), bytes);
  else {
    const half = join(dir, `${as}.heic`);
    await Bun.write(half, bytes);
    const to = join(dir, name);
    await ffmpeg(["-i", half, "-frames:v", "1", to])
      // an older FFmpeg can't read them, and Linux has a small program that does
      .catch(() => promisify(execFile)("heif-convert", ["-q", "90", half, to]))
      .catch(() => {})
      .finally(() => rmSync(half, { force: true }));
    // one picture that can't be read is no reason to have none of the rest
    if (!existsSync(to)) return;
  }
  return name;
}

/** Keeps a post as it was: its cover, and its video or each of its pictures. One that can't be had isn't worth stopping for. */
export async function store(dir: string, p: Post) {
  const at = `posts/${p.id}`,
    film = p.sources?.length === 1 ? p.sources[0] : undefined;
  p.picture ??= await keep(dir, p.cover, at);
  if (film && /^https:/.test(film)) {
    const half = join(dir, `${at}.half`),
      to = join(dir, `${at}.mp4`);
    try {
      mkdirSync(dirname(to), { recursive: true });
      const r = await fetch(film, { signal: AbortSignal.timeout(120e3) });
      if (!r.ok) throw new Error(`${r.status}`);
      await Bun.write(half, r);
      // pictures set to a song come as the song
      const { video } = await probe(half);
      if (!video) throw new Error("only sound");
      const as =
        video.codec === "h264" ? ["-c", "copy"] : [...encoder(), ..."-b:v 8M -c:a aac".split(" ")];
      await ffmpeg(["-i", half, ...as, "-movflags", "+faststart", to]);
      p.files = [`${at}.mp4`];
      if (!p.picture) {
        await ffmpeg(["-i", to, "-frames:v", "1", join(dir, `${at}.jpg`)]);
        p.picture = `${at}.jpg`;
      }
    } catch {
      // half a video is worse than none
      if (!p.files) rmSync(to, { force: true });
    }
    rmSync(half, { force: true });
  } else if (p.sources) {
    const all = await Promise.all(p.sources.map((u, i) => keep(dir, u, `${at}-${i + 1}`)));
    p.files = all.filter((f) => f !== undefined);
  }
  if (p.files?.length || p.picture) p.kept = Date.now();
}
/** The shape something was posted in. TikTok crops its covers and YouTube's are all wide, so there only the video tells. */
export async function shaped(dir: string, p: Pick<Post, "on" | "files" | "picture">) {
  const film = p.files?.find((f) => f.endsWith(".mp4")),
    of = film ?? (p.on === "ads" || p.on === "instagram" ? (p.files?.[0] ?? p.picture) : undefined);
  if (!of || !existsSync(join(dir, of))) return;
  const { video } = await probe(join(dir, of)).catch(() => ({ video: undefined }));
  return video && shape(video.width, video.height);
}
/** Hears what's said in the videos nobody has listened to yet. One that can't be heard is tried again next time. */
export async function listened(dir: string, posts: Post[]) {
  if (!has("groq")) return;
  await each(posts, 3, async (p) => {
    const film = p.files?.find((f) => f.endsWith(".mp4"));
    if (p.said === undefined && !p.same && film && existsSync(join(dir, film)))
      p.said = await said(join(dir, film)).catch(() => undefined);
  });
}
/** How long a post's video is kept with nobody having added it to what the space learns from. */
const WAITS = 30 * DAY;
/** Clears away the videos of posts nobody added. Their covers stay, and so does all that's known of them. */
export function tidy(space: string, now = Date.now()) {
  const at = join(space, "research");
  if (!existsSync(at)) return;
  const on = new Set(learned(space).research.map((r) => r.id));
  for (const name of filesIn(at))
    for (const p of foundIn(join(at, name))?.posts ?? [])
      if (p.kept && now - p.kept > WAITS && !on.has(p.id))
        for (const f of p.files ?? []) rmSync(join(at, name, f), { force: true });
}
const foundIn = (dir: string) => json<Found>(join(dir, "found.json"));

/** Finds all there is about the identity whose folder this is, and fills in what identity.md doesn't say yet. */
export async function look(
  dir: string,
  tell: (what: string) => void,
  root = dirname(dirname(dir)),
  whose = basename(dir),
) {
  const about = join(dir, "identity.md"),
    told = page(about),
    has = { ...told.lists, ...told.factors } as Record<string, string | string[]>;
  if (!told.factors.link) throw new Refused("identity.md has no link to look from");
  const link = linked(told.factors.link),
    lookup = lookups(root, whose, tell),
    kit: Record<string, string | string[] | undefined> = {};
  let says = "",
    title = "",
    mark: string | undefined,
    wide: string | undefined;
  const handles: Partial<Record<Social, string>> = {},
    pages: Found["pages"] = [];
  const brand = async (site: string) => {
    // it's most of what looking costs, and it only fills in what the page about them lacks: once a month will do
    const kept = join(dir, "brand.json"),
      old = json<any>(kept),
      [b, s] =
        old && old.site === site && Date.now() - old.at < 30 * DAY
          ? old.is
          : await Promise.all(
              ["/brand/retrieve", "/web/styleguide"].map((of, i) =>
                lookup(["its brand", "its style"][i], "context.dev", of, {
                  queryParams: { domain: site },
                }),
              ),
            );
    if (b && s && b !== old?.is?.[0])
      writeFileSync(kept, JSON.stringify({ at: Date.now(), site, is: [b, s] }));
    const is = b?.brand;
    for (const { url } of is?.socials ?? []) {
      try {
        const l = linked(url);
        if ("on" in l) handles[l.on] ??= l.handle;
      } catch {} // a place raea doesn't read
    }
    const g = s?.styleguide,
      logo = (kind: string) => is?.logos?.find((l: any) => l.type === kind)?.url;
    title = text(is?.title, 80);
    says = text(is?.description);
    mark = logo("icon") ?? logo("logo");
    wide = logo("logo");
    kit.slogan = text(is?.slogan, 200);
    kit.email = text(is?.email, 200);
    kit.colors = [
      ...new Set(
        [g?.colors?.accent, ...(is?.colors ?? []).map((c: any) => c.hex)].flatMap(
          (c) => hex(c) ?? [],
        ),
      ),
    ].slice(0, 6);
    kit.accent = hex(g?.colors?.accent);
    kit.background = hex(g?.colors?.background);
    kit.text = hex(g?.colors?.text);
    kit.heading = text(g?.typography?.headings?.h1?.fontFamily, 80);
    kit.font = text(g?.typography?.p?.fontFamily, 80);
    kit.radius = text(g?.components?.button?.primary?.borderRadius, 20);
  };
  const read = async (url: string) => {
    const r = await lookup("a page", "context.dev", "/web/scrape/markdown", {
      queryParams: { url, useMainContentOnly: true, includeLinks: true },
    });
    if (r?.markdown)
      pages.push({ url, title: text(r.metadata?.title, 200), text: r.markdown.slice(0, 20000) });
    return `${r?.markdown ?? ""}`;
  };

  tell("Reading its page");
  if ("site" in link) {
    const [, home] = await Promise.all([
      brand(link.site),
      read(`https://${link.site}/`).then(async (words) => {
        await Promise.all(worth(words, link.site).map(read));
        return words;
      }),
    ]);
    // nothing looked it up, so it's what the page itself sends
    if (!title && !home) {
      const p = await plain(`https://${link.site}/`);
      title = p.title;
      says = p.about;
      mark = p.icon || p.image;
      kit.colors = p.color ? [p.color] : [];
      pages.push({ url: `https://${link.site}/`, title, text: p.words.slice(0, 20000) });
    }
  } else if ("app" in link) {
    const r: any = await (await fetch(`https://itunes.apple.com/lookup?id=${link.app}`)).json(),
      a = r.results?.[0];
    if (!a) throw new Refused("the App Store has no such app");
    // how it looks is how whoever sells it does, and the rest is the app's own
    const l = a.sellerUrl && linked(a.sellerUrl);
    if (l && "site" in l) await brand(l.site);
    wide = undefined;
    title = text(a.trackName, 80);
    says = text(`${a.description}`.trim().split("\n")[0], 400);
    mark = a.artworkUrl512;
    pages.push({ url: told.factors.link, title, text: `${a.description}`.slice(0, 20000) });
    for (const [i, u] of (a.screenshotUrls ?? []).slice(0, 6).entries())
      await keep(dir, u, `screens/${i + 1}`);
  } else if ("play" in link) {
    const p = await plain(`https://play.google.com/store/apps/details?id=${link.play}`);
    title = p.title.replace(/ - Apps on Google Play$/, "");
    says = p.about;
    mark = p.image;
    pages.push({ url: told.factors.link, title, text: p.words.slice(0, 20000) });
  } else {
    handles[link.on] = link.handle;
    const r = await lookup(
        "its channel",
        "anyapi",
        `/${link.on}.${link.on === "youtube" ? "channel" : "profile"}`,
        { body: { handle: link.handle } },
      ),
      c = r?.data;
    title = text(c?.displayName ?? c?.title, 80) || link.handle;
    says = text(c?.bio ?? c?.description);
    mark = c?.avatarUrl;
  }
  for (const s of SOCIAL) kit[s] = text(has[s], 100) || handles[s];

  const [logo, long] = await Promise.all([
      has.logo ? undefined : keep(dir, mark, "logo"),
      has.wordmark || !wide || wide === mark ? undefined : keep(dir, wide, "wordmark"),
    ]),
    // someone may have written more while this was reading
    now = readFileSync(about, "utf8"),
    head = /^---\n(?:([^]*?)\n)??---\n?/.exec(now),
    lines = (head?.[1] ?? "").split("\n").filter(Boolean);
  for (const [k, v] of Object.entries({ name: title, logo, wordmark: long, ...kit }))
    if (v?.length && !lines.some((l) => l.startsWith(`${k}:`)))
      lines.push(`${k}: ${Array.isArray(v) ? `[${v.join(", ")}]` : v}`);
  const body = now.slice(head?.[0].length ?? 0).trim();
  writeFileSync(
    about,
    `---\n${lines.join("\n")}\n---\n${/^(?!- )\S/m.test(body) ? body : `${says}\n\n${body}`.trim()}\n`,
  );

  tell("Reading its posts, ads and comments");
  const who = page(about).title,
    had = foundIn(dir);
  const got = await Promise.all([
    ...SOCIAL.map(async (on) => {
      const handle = kit[on];
      if (!handle) return [];
      const ask = (cursor?: string) =>
          lookup(`its ${on}`, "anyapi", `/${on}.${CALLS[on]}`, {
            body: {
              handle,
              ...(on === "youtube" && { sort: "latest" }),
              ...(cursor && { cursor }),
            },
          }),
        first = await ask(),
        next = first?.data?.nextCursor,
        // the first time, a page further back, to know what's usual
        more = next && !had?.posts.some((p) => p.on === on && p.kept) ? await ask(next) : undefined;
      return [...postsOf(on, first), ...postsOf(on, more)];
    }),
    "app" in link || "play" in link
      ? []
      : Promise.all(
          // the newest, those that have run for two months and still do, and those that ended
          [
            { status: "ALL" },
            {
              status: "ACTIVE",
              endDate: new Date(Date.now() - 60 * DAY).toISOString().slice(0, 10),
            },
            { status: "INACTIVE" },
          ].map((which) =>
            lookup("its ads", "anyapi", "/facebook.company_ads", {
              body: { companyName: who, sortBy: "recent", ...which },
            }),
          ),
        ).then((all) => {
          // companies share names, so an ad is its own if its page is called the same or it leads to its site
          const plainly = (s: unknown) => `${s ?? ""}`.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""),
            ads = all
              .flatMap((r) => r?.data?.ads ?? [])
              .filter(
                (a: any) =>
                  plainly(a.pageName) === plainly(who) ||
                  ("site" in link && `${a.linkUrl}`.includes(link.site)),
              );
          return postsOf("ads", { data: { ads } });
        }),
  ]);
  const was = new Map(had?.posts.map((p) => [p.id, p])),
    every = new Map([...(had?.posts ?? []), ...got.flat()].map((p) => [p.id, p])),
    posts = scored([...every.values()]).sort((a, b) => b.at - a.at),
    // where people said the most, of late and of the best
    top = [...best(posts, false, 12), ...best(posts, true, 8)];
  // each is kept once, a few at a time, so what's been cleared away since isn't fetched again
  await each(posts, 8, async (p) => {
    const { picture, files, kept, size, said } = was.get(p.id) ?? {};
    Object.assign(p, { picture, files, kept, size, said });
    if (!kept || (p.sources && !files?.length)) await store(dir, p);
    p.size ??= await shaped(dir, p);
    delete p.sources;
  });
  const heard = await Promise.all(
    [...new Set([...top, ...posts.filter((p) => Date.now() - p.at < 30 * DAY)])]
      .filter((p) => (p.on === "tiktok" || p.on === "instagram") && p.comments! > 2)
      .sort((a, b) => b.comments! - a.comments!)
      .slice(0, 10)
      .map(async (p) => {
        const r = await lookup(
          "comments",
          "anyapi",
          p.on === "tiktok" ? "/tiktok.video_comments" : "/instagram.post_comments",
          { body: { url: p.url } },
        );
        return ((r?.data?.comments ?? []) as any[])
          .map((c) => ({ on: p.id, text: text(c.text, 500), likes: count(c.likes) ?? 0 }))
          .filter((c) => c.text);
      }),
  );
  const comments = heard
    .flat()
    .concat(had?.comments ?? [])
    .filter((c, i, l) => l.findIndex((x) => x.on === c.on && x.text === c.text) === i)
    .sort((a, b) => b.likes - a.likes);
  const found: Found = {
    when: new Date().toISOString(),
    pages: pages.length ? pages : (had?.pages ?? []),
    posts: await weighed(dir, posts, purse(root, whose), tell),
    comments,
  };
  writeFileSync(join(dir, "found.json"), `${JSON.stringify(found, null, 1)}\n`);
  return found;
}
/** What was cited has to be there: a post nobody found is taken out of what was written. */
export function cited(dir: string) {
  const file = join(dir, "found.md");
  if (!existsSync(file)) throw new Refused("the agent wrote nothing");
  const known = new Set(foundIn(dir)!.posts.map((p) => p.id));
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(
      / ?\[((?:tiktok|instagram|youtube|ads)-[\w-]+)\]/g,
      (all, id) => (known.has(id) ? all : ""),
    ),
  );
}
/** Whom a space watches. */
export const watched = (space: string) => page(join(space, "space.md")).lists.watch ?? [];
/** The same as they're shown: what each is called, its logo, and pictures of the best it posted. */
export const watching = (space: string) => {
  const links = watched(space),
    at = join(space, "research");
  return filesIn(at).flatMap((name) => {
    const { title, factors } = page(join(at, name, "identity.md")),
      { link, logo } = factors,
      posts = filesIn(join(at, name, "posts")).slice(0, 6);
    if (!links.includes(link)) return [];
    return { name, title, link, logo, posts: posts.map((f) => `posts/${f}`) };
  });
};
/** Looks at everyone a space watches, for its agent to sort. Theirs are in research/, and what it costs is the space's. */
export async function research(space: string, tell: (what: string) => void) {
  const watch = watched(space);
  if (!watch.length) throw new Refused("nobody is watched here yet: add someone under Learning");
  if (!has("monid"))
    throw new Refused("Posts and ads can’t be looked up here yet: the lookups aren’t set up.");
  const names = watch.map((link) => begin(space, link, "research"));
  tell(`Looking at ${names.join(", ")}`);
  const all = await Promise.all(
    names.map((n) => look(join(space, "research", n), tell, dirname(space), basename(space))),
  );
  if (!all.some((f) => f.posts.length))
    throw new Refused(
      `No posts or ads were found for ${all.length > 1 ? "any of them" : watch[0]}. Links to their own channels work best.`,
    );
  await pictured(space);
}
/** How much of the footage is one moment of it, in seconds. */
const MOMENT = 10;
/** Where what a space has of its own is known by how it looks and what's said in it: the videos it made, by project and
 *  file, and every ten seconds of its footage, as s5@120. */
export const OURS = { made: "research/own", footage: "research/footage" } as const;
const momentsOf = (p: Project): Parameters<typeof learn>[1] =>
  p.rows().flatMap((r) => {
    const file = p.file(r.id),
      { words } = p.sources().get(r.id)!;
    if (!existsSync(file)) return [];
    return Array.from({ length: Math.ceil(r.length / RATE / MOMENT) }, (_, i) => {
      const t = i * MOMENT,
        look = async () => [
          await snap(file, Math.max(0, Math.min(t + MOMENT / 2, r.length / RATE - 0.2))),
        ];
      return {
        id: `s${r.id}@${t}`,
        ...(r.width && { look }),
        said: words
          .filter((w) => w.from >= t * RATE && w.from < (t + MOMENT) * RATE)
          .map((w) => w.text)
          .join(" "),
      };
    });
  });
/** Each video of a project as it was last made, if it's still there. A report or a picture is none. */
const films = (p: Project) =>
  videosOf(p).flatMap(({ factors, versions }) => {
    const last = versions.findLast((x) => x.there);
    if (!last || PIECES.test(last.file)) return [];
    return { factors, file: last.file, seconds: last.length / RATE };
  });
/** Looks at whatever is new of a space's own, so it's found by what's meant as others' posts are. */
export async function gather(space: string) {
  if (!has("seen") || !existsSync(join(space, "raea.db"))) return;
  const pay = purse(dirname(space), basename(space)),
    dirs = Object.fromEntries(Object.entries(OURS).map(([k, d]) => [k, join(space, d)])),
    made: Parameters<typeof learn>[1] = [],
    footage: Parameters<typeof learn>[1] = [];
  for (const [name, p] of opened(space)) {
    // footage is the whole space's, so any of its projects knows all of it
    if (!footage.length) footage.push(...momentsOf(p));
    for (const { file, seconds: s, factors } of films(p))
      made.push({
        id: `${name}/${file}`,
        look: () => Promise.all([0.3, s / 3, (s * 2) / 3].map((t) => snap(join(p.dir, file), t))),
        said: p
          .cut(factors)
          .words.filter(plays)
          .map((w) => w.text)
          .join(" "),
      });
  }
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true });
  await learn(dirs.made, made, pay);
  // one at a time: footage is big, and nobody's waiting for this
  await learn(dirs.footage, footage, pay, undefined, 2);
}
/** What was made here is sorted beside what others run, by three moments of each video. A report or a picture has none. */
export async function pictured(space: string) {
  for (const [name, p] of opened(space))
    for (const { file, seconds: s } of films(p)) {
      const sheet = join(space, "research/own", name, `${file}.jpg`);
      if (existsSync(sheet)) continue;
      mkdirSync(dirname(sheet), { recursive: true });
      await ffmpeg([
        ...[0.5, s / 3, (s * 2) / 3].flatMap((t) => ["-ss", `${t}`, "-i", join(p.dir, file)]),
        "-filter_complex",
        "[0]scale=360:-2[a];[1]scale=360:-2[b];[2]scale=360:-2[c];[a][b][c]hstack=3",
        ...["-frames:v", "1", sheet],
      ]);
    }
}

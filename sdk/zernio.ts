// Ad networks and social accounts, by Zernio. Each workspace has a profile of its own there, and everything that's asked
// names it, so one never sees another's. Ads are only ever read: nothing here can make, change or pay for one.
import { createHash, randomUUID } from "node:crypto";
import { NETWORKS } from "./market.ts";

/** The one of these accounts that's an app's. */
export function accountOf(app: string, all: { app: string; id: string }[]) {
  const is = all.find((a) => a.app === app);
  if (!is) throw new Error(`${app} isn't connected`);
  return is.id;
}
/** A day, as 2027-01-04. */
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
export function zernio(workspace: string, name: string) {
  const ask = async (path: string, method = "GET", body?: object, key: string = randomUUID()) => {
    const at = process.env.RAEA_OUTSIDE
        ? `${process.env.RAEA_OUTSIDE}/zernio`
        : "https://api.zernio.com/v2",
      r = await fetch(`${at}/${path}`, {
        method,
        headers: {
          authorization: `Bearer ${process.env.ZERNIO_API_KEY}`,
          "content-type": "application/json",
          ...(method !== "GET" && { "idempotency-key": key }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(120e3),
      }),
      is: any = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(is.error?.message ?? `${r.status}`), is.error);
    return is;
  };
  let mine: Promise<string> | undefined;
  /** This workspace's own profile, made the first time something's connected. */
  const found = async () =>
      (await ask(`profiles?externalId=${encodeURIComponent(workspace)}`)).data[0]?.id as
        | string
        | undefined,
    profile = () =>
      (mine ??= found()
        .then(
          async (id) =>
            id ??
            (await ask("profiles", "POST", { name, externalId: workspace }, `raea-${workspace}`))
              .id,
        )
        .catch((e) => {
          mine = undefined;
          throw e;
        }));
  const accounts = async () => {
    const id = await found();
    return id
      ? (await ask(`accounts?profileId=${id}&limit=100`)).data
          .filter((a: any) => a.profileId === id && a.isActive && a.isEnabled !== false)
          .map((a: any) => ({
            id: a.id as string,
            app: a.platform as string,
            since: a.createdAt as string,
            who: (a.displayName || a.username) as string,
          }))
      : [];
  };
  /** Every page of a list. */
  const all = async (path: string) => {
    const out: any[] = [];
    let more = false;
    for (let next = "", n = 0; n < 200; n++) {
      const is = await ask(`${path}${next && `&cursor=${encodeURIComponent(next)}`}`);
      out.push(...is.data);
      more ||= !!is.meta?.backfillPending;
      next = is.pagination?.nextCursor;
      if (!next) return { rows: out, more };
    }
    throw new Error("there's more in it than raea can read");
  };
  return {
    has: (app: string) => !!process.env.ZERNIO_API_KEY && Object.hasOwn(NETWORKS, app),
    accounts,
    connect: async (app: string, back: string): Promise<{ link: string }> => {
      const said: Record<string, unknown> = {
        platform: app,
        profileId: await profile(),
        // it adds what happened to the address itself
        redirectUrl: back.replace(/\?.*$/, ""),
        hostedSelection: true,
        ...(NETWORKS[app].ads && { access: "ads_read" }),
      };
      // ads on X are read by the account that posts there
      if (app === "xads") {
        const x = (await accounts()).find((a: any) => a.app === "twitter");
        if (!x) throw new Error("connect X first, and then its ads");
        said.accountId = x.id;
      }
      for (;;)
        try {
          return { link: (await ask("connections", "POST", said)).authUrl };
        } catch (e: any) {
          // not every network has a choice to make, or more than one kind of access
          const may = ["hostedSelection", "access"].includes(e.param) && e.param in said;
          if (e.code !== "unknown_field" || !may) throw e;
          delete said[e.param];
        }
    },
    forget: async (app: string) => ask(`accounts/${accountOf(app, await accounts())}`, "DELETE"),
    /** The ad accounts its sign-ins see. */
    adAccounts: async () => {
      const id = await found();
      return id
        ? (await all(`ad-accounts?profileId=${id}&limit=100`)).rows.map((a) => ({
            // Facebook's and Instagram's ads are one account
            id: `${a.platform === "facebook" ? "metaads" : a.platform}/${a.id}`,
            name: a.name || a.platformAdAccountId,
            currency: a.currency || "USD",
          }))
        : [];
    },
    /** Every ad in one, with what it did over the two years that can be read. */
    ads: async (of: string) => {
      const now = Date.now();
      return all(
        `ad-accounts/${encodeURIComponent(of)}/ads?profileId=${await profile()}&limit=100&include=metrics&fromDate=${day(now - 729 * 864e5)}&toDate=${day(now)}`,
      );
    },
    /** What an account posted in the last year, whoever posted it and from where, with what came of each. */
    posted: async (account: string) =>
      all(
        `metrics/posts?profileId=${await profile()}&accountId=${encodeURIComponent(account)}&include=post&sort=published-desc&limit=100&fromDate=${day(Date.now() - 365 * 864e5)}`,
      ),
    /** Posts a video at an address to one of the connected accounts. The same one twice is posted once. */
    post: async (app: string, account: string, url: string, title: string, text: string) => {
      if (!(await accounts()).some((a: any) => a.app === app && a.id === account))
        throw new Error(`the ${app} account that's picked isn't connected any more`);
      return ask(
        "posts",
        "POST",
        {
          title,
          content: text,
          publishNow: true,
          mediaItems: [{ type: /\.(png|jpe?g|webp)$/i.test(url) ? "image" : "video", url }],
          platforms: [{ platform: app, accountId: account }],
        },
        createHash("sha256").update(`${workspace} ${account} ${url}`).digest("hex"),
      );
    },
  };
}

// Every app a workspace can be connected to, as one list. Two services hold the sign-ins: Zernio has the ad networks and the
// social accounts, since it says how an ad did in the same words on all of them, and Composio has everything else. An app
// they both have is here once, and nobody who picks one has to know which it is.
export type App = {
  id: string;
  name: string;
  says: string;
  group: string;
  /** what its picture is called */
  logo: string;
  /** its maker wants an app of ours registered with them first, and there's none yet */
  soon?: boolean;
};

/** Zernio's: what each is called, what its picture is, and what Composio calls the same thing. */
const ADS = "How videos did as ads, in Learning",
  POSTS = "Finished videos, posted";
export const NETWORKS: Record<
  string,
  { name: string; ads?: boolean; logo: string; twin?: string }
> = {
  metaads: { name: "Meta Ads", ads: true, logo: "metaads", twin: "metaads" },
  googleads: { name: "Google Ads", ads: true, logo: "googleads", twin: "googleads" },
  tiktokads: { name: "TikTok Ads", ads: true, logo: "tiktok_ads", twin: "tiktok_ads" },
  linkedinads: { name: "LinkedIn Ads", ads: true, logo: "linkedin_ads", twin: "linkedin_ads" },
  pinterestads: { name: "Pinterest Ads", ads: true, logo: "pinterest_ads", twin: "pinterest_ads" },
  redditads: { name: "Reddit Ads", ads: true, logo: "reddit_ads", twin: "reddit_ads" },
  snapchatads: { name: "Snapchat Ads", ads: true, logo: "snapchat" },
  xads: { name: "X Ads", ads: true, logo: "twitter" },
  amazonads: { name: "Amazon Ads", ads: true, logo: "amazon" },
  microsoftads: { name: "Microsoft Ads", ads: true, logo: "microsoft" },
  appleads: { name: "Apple Ads", ads: true, logo: "apple" },
  instagram: { name: "Instagram", logo: "instagram", twin: "instagram" },
  tiktok: { name: "TikTok", logo: "tiktok", twin: "tiktok" },
  youtube: { name: "YouTube", logo: "youtube", twin: "youtube" },
  facebook: { name: "Facebook", logo: "facebook", twin: "facebook" },
  linkedin: { name: "LinkedIn", logo: "linkedin", twin: "linkedin" },
  twitter: { name: "X", logo: "twitter", twin: "twitter" },
  threads: { name: "Threads", logo: "threads", twin: "threads" },
  pinterest: { name: "Pinterest", logo: "pinterest", twin: "pinterest" },
  bluesky: { name: "Bluesky", logo: "bluesky" },
  googlebusiness: { name: "Google Business Profile", logo: "google" },
};
/** Whether an app is one that finished videos can be posted to. */
export const posts = (app: string) => Object.hasOwn(NETWORKS, app) && !NETWORKS[app].ads;

/** Composio sorts its apps into a hundred kinds. These are the ones somebody would look under. */
const GROUPS: [name: string, is: RegExp][] = [
  ["Files", /file management|content & files/],
  ["Messages", /team chat|communication|email|phone & sms|notifications|video conferencing/],
  ["Social", /social/],
  ["Ads", /^ads/],
  ["Shops", /commerce|payment/],
  ["Sales", /crm|sales|contact management|people & contact|company data|customer/],
  ["Marketing", /marketing|newsletters|seo|url short|reviews|forms & surveys|event/],
  [
    "Planning",
    /project management|task management|team collab|productivity|product management|calendar|notes|documents$|spreadsheets|scheduling|time track/,
  ],
  ["Media", /video|images|audio|transcription|generation/],
  ["Numbers", /analytics|business intel|dashboards|market data/],
  ["Research", /search|scraping|creator data/],
  ["AI", /^ai |artificial/],
  ["Developers", /developer|databases|monitoring|it operations|app build|website|security|model/],
];
type Listed = {
  slug: string;
  name: string;
  no_auth?: boolean;
  auth_schemes?: string[];
  composio_managed_auth_schemes?: string[];
  meta?: { description?: string; categories?: { name: string }[] };
};
/** The two as one, the most used first. `own` are the apps that ours is registered with. */
export function merge(listed: Listed[], own: Set<string>, networks: boolean): App[] {
  const all = new Set(listed.map((x) => x.slug)),
    twins = new Set(networks ? Object.values(NETWORKS).flatMap((n) => n.twin ?? []) : []);
  return [
    ...(networks
      ? Object.entries(NETWORKS).map(
          ([id, n]): App => ({
            id,
            name: n.name,
            says: n.ads ? ADS : POSTS,
            group: n.ads ? "Ads" : "Social",
            logo: n.logo,
          }),
        )
      : []),
    ...listed.flatMap((x): App[] => {
      // the same app by another way in, and what has no account to connect
      if (twins.has(x.slug) || x.no_auth) return [];
      if (x.slug.endsWith("_mcp") && all.has(x.slug.slice(0, -4))) return [];
      const kinds = (x.meta?.categories ?? []).map((c) => c.name.toLowerCase()),
        says = (x.meta?.description ?? "").split(/(?<=\.)\s/)[0],
        ready =
          !!x.composio_managed_auth_schemes?.length ||
          !!x.auth_schemes?.some((s) => !/^(S2S_)?OAUTH/.test(s)) ||
          own.has(x.slug);
      return [
        {
          id: x.slug,
          name: x.name.replace(/ MCP$/i, ""),
          says: says.length > 120 ? `${says.slice(0, 118).replace(/\s+\S*$/, "")}…` : says,
          group: GROUPS.find(([, is]) => kinds.some((k) => is.test(k)))?.[0] ?? "More",
          logo: x.slug,
          ...(!ready && { soon: true }),
        },
      ];
    }),
  ];
}

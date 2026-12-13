// Each network's publishing guidelines beyond what its API refuses: the shapes it shows, its lengths, how its caption
// is read (hashtags, mentions, links, topic tags) and where its own interface covers the video (the safe zone). The
// checks in checks.ts read these; raea-api's limits (GET /v1/publish/networks) still decide what it will send.
//
// Safe zones are fractions of the frame the network's buttons, captions and profile row sit over on a phone, from the
// networks' own creative guides (TikTok, Reels, Shorts: 1080x1920 templates). Text or faces there get covered.

export interface Zone {
  top: number
  bottom: number
  left: number
  right: number
}

export interface Spec {
  /** the shapes it shows full screen or in the feed, as w:h names; the first is the one it's made for */
  aspects: string[]
  /** the widest and narrowest it takes without bars (w/h) */
  ratio?: [number, number]
  minDuration?: number
  maxDuration?: number
  /** a shorter length the feed favours (Shorts, Reels in the feed), said as advice */
  sweetSpot?: number
  maxBytes?: number
  caption: number
  /** counted in graphemes (Bluesky) rather than UTF-16 units */
  graphemes?: boolean
  hashtags?: { max?: number; advice?: [number, number] }
  mentions?: number
  /** links in the caption aren't clickable there */
  deadLinks?: boolean
  /** Threads: one topic tag per post */
  topicTags?: number
  /** where its interface covers a vertical video */
  safe?: Zone
  /** shown as a reminder, not checked */
  notes?: string[]
}

const VERTICAL: Zone = { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 }

export const SPECS: Record<string, Spec> = {
  youtube: {
    aspects: ["16:9", "9:16", "1:1"],
    maxBytes: 256 * 1024 ** 3,
    caption: 5000,
    hashtags: { max: 15, advice: [1, 3] },
    // a vertical upload of 3 minutes or less becomes a Short; its zone is the Shorts template's
    safe: { top: 0.1, bottom: 0.25, left: 0.04, right: 0.14 },
    sweetSpot: 180,
    notes: ["A vertical video of 3 minutes or less is published as a Short."],
  },
  tiktok: {
    aspects: ["9:16"],
    ratio: [9 / 16, 9 / 16],
    minDuration: 3,
    maxDuration: 600,
    maxBytes: 4 * 1024 ** 3,
    caption: 2200,
    hashtags: { advice: [3, 5] },
    deadLinks: true,
    safe: { top: 0.07, bottom: 0.25, left: 0.05, right: 0.13 },
  },
  instagram: {
    aspects: ["9:16", "4:5", "1:1"],
    ratio: [0.01, 10],
    minDuration: 3,
    maxDuration: 900,
    sweetSpot: 90,
    maxBytes: 1024 ** 3,
    caption: 2200,
    hashtags: { max: 30, advice: [3, 5] },
    mentions: 20,
    deadLinks: true,
    safe: VERTICAL,
    notes: ["The grid shows a 3:4 crop of the cover."],
  },
  facebook: {
    aspects: ["9:16", "16:9", "1:1", "4:5"],
    minDuration: 1,
    maxDuration: 4 * 3600,
    sweetSpot: 90,
    maxBytes: 10 * 1024 ** 3,
    caption: 63206,
    hashtags: { advice: [1, 3] },
    safe: VERTICAL,
  },
  threads: {
    aspects: ["9:16", "4:5", "1:1", "16:9"],
    ratio: [0.01, 10],
    maxDuration: 300,
    maxBytes: 1024 ** 3,
    caption: 500,
    topicTags: 1,
    notes: ["Threads takes one topic tag: the first #tag becomes the post's topic, the rest stay text."],
  },
  linkedin: {
    aspects: ["16:9", "1:1", "4:5", "9:16"],
    ratio: [1 / 2.4, 2.4],
    minDuration: 3,
    maxDuration: 600,
    maxBytes: 5 * 1024 ** 3,
    caption: 3000,
    hashtags: { advice: [3, 5] },
  },
  bluesky: {
    aspects: ["16:9", "9:16", "1:1"],
    maxDuration: 180,
    maxBytes: 100 * 1024 ** 2,
    caption: 300,
    graphemes: true,
  },
  x: {
    aspects: ["16:9", "1:1", "9:16"],
    ratio: [1 / 3, 3],
    minDuration: 0.5,
    maxDuration: 140,
    maxBytes: 512 * 1024 ** 2,
    caption: 280,
    hashtags: { advice: [1, 2] },
  },
  slack: { aspects: [], maxBytes: 1024 ** 3, caption: 4000 },
  discord: { aspects: [], maxBytes: 10 * 1024 ** 2, caption: 2000, notes: ["Servers without boosts take files up to 10 MB."] },
}

export const specOf = (network: string): Spec => SPECS[network] ?? { aspects: [], caption: 2200 }

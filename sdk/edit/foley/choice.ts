import type { SoundAction } from "../../audio/library";
import type { Direction } from "../foley.ts";

export type Material = {
  name: string;
  action: SoundAction;
  words: string;
  cuts: number[];
  // Optional pairs of word groups. Hearing both "glass" and "break" is
  // stronger evidence than hearing either one in isolation.
  pair?: [string, string];
  prefer?: Record<string, number[]>;
  weight?: number;
  width?: number;
  gainDb?: number;
  fallback?: boolean;
  friction?: [cut: number, db: number];
  rate?: number;
  room?: number;
  body?: number;
  grains?: [density: number, decay: number, vessel: number];
  heat?: [bodyHz: number, bubbleRate: number, steamHz: number];
  layer?: [cut: number, db: number];
  edges?: [open: number, close: number];
};
export type ResponseModes = [lowHz: number, middleHz: number, highHz: number, decayMs: number];
export type Drive = [hz: number, spinSeconds: number, grit: number];
export type Palette = {
  weights: string;
  /** Only entries explicitly added by the author. Never read paths from a palette or plan. */
  recordings?: Map<number, { file: string; key: string; attack?: number; credit?: string }>;
  cuts: [start: number, samples: number, attack: number, load: number, peak: number, rms: number][];
  timbres?: [body: number, brightness: number][];
  /** The cuts of a second bank, more.opus, which are numbered from here. */
  more?: { first: number; count: number };
  contact?: string;
  pressure?: string;
  // Index into an optional small stream of handling and release sounds.
  scene?: {
    first: number;
    boundary: number;
    details: Record<string, number[]>;
    surfaces?: Record<string, ResponseModes>;
    tone?: string;
    center?: number[];
    drives?: Record<string, Drive>;
  };
  materials: Material[];
};

// The author can describe any sound. The words on a palette entry describe
// that specific edit, including actions that generic recording titles miss.
function stem(s: string) {
  if (s.length <= 3) return s;
  if (/^footfalls?$/.test(s)) return "footstep";
  if (/^tap(?:e|ed|es|ing)$/.test(s)) return "tape";
  // Only strip a verb suffix if a pronounceable root remains. Otherwise
  // "swing" and "spring" lose their last syllable while their plurals keep it.
  const singular = s
    .replace(/ies$/, "y")
    .replace(/(ch|sh|ss|x|z)es$/, "$1")
    .replace(/(?<!s)s$/, "");
  const root = singular.replace(/(?:ing|ed)$/, "");
  const base = /[aeiouy]/.test(root) ? root : singular;
  return base.replace(/([bdfgmnprt])\1$/, "$1").replace(/e$/, "");
}
const words = (s: string) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).map(stem);

const vocabulary = new WeakMap<Material, ReturnType<typeof parse>>();
function parse(m: Material) {
  const [main, context = ""] = m.words.split("/");
  return {
    text: m.words,
    left: m.pair?.[0],
    right: m.pair?.[1],
    primary: words(main),
    support: words(context),
    pair: m.pair?.map(words),
    verb: stem(m.action),
    action: m.action,
  };
}
function describe(m: Material) {
  let v = vocabulary.get(m);
  if (
    !v ||
    v.text !== m.words ||
    v.action !== m.action ||
    v.left !== m.pair?.[0] ||
    v.right !== m.pair?.[1]
  ) {
    v = parse(m);
    vocabulary.set(m, v);
  }
  return v;
}

// Use the same positive direction for material character and timing. A note
// such as "gently, no heavy slam" should not make the microphone back off.
export function positive({ note, tags }: Direction) {
  const parts = [
    note,
    ...Object.entries(tags ?? {})
      .filter(([key]) => !control.test(key) && !negative.test(key))
      .map(([, value]) => value),
  ];
  return parts
    .join(", ")
    .split(clauses)
    .map((s) => s.split(negation)[0])
    .join(" ");
}
const control =
  /^(weight|force|distance|distanceEnd|pan|panEnd|width|travel|gainDb|room|occlusion|offsetMs|timing|perspective|region|indicator|until|drive|pressure|landing|count|scene|stems|bed|handlingTone|match|detailsDb|bedDb|layer(?:[. _-]?\d+)?)$/i;
const negative = /^(avoid|exclude|except|negative|without|not)$/i;
const clauses = /[,.;\n]|\bbut\b/i;
const negation = /\b(?:avoid|without|except|not|no)\b/i;

export function rank({ note, tags }: Direction, palette: Palette, percussive: number) {
  const foreground = new Set<string>();
  const yes: string[] = [],
    no: string[] = [];
  for (const [key, value] of [["", note ?? ""], ...Object.entries(tags ?? {})]) {
    if (control.test(key)) continue;
    const exclude = negative.test(key);
    for (const phrase of (value || key).split(clauses)) {
      const parts = phrase.split(negation);
      if (!exclude) {
        // A surface or location usually carries less information about the
        // leading action. Keep it available to disambiguate similar edits.
        const subject = parts[0].split(/\b(?:on|onto|into|across|against|through|down)\b/i)[0];
        for (const word of words(subject)) foreground.add(word);
      }
      (exclude ? no : yes).push(...words(parts[0]));
      no.push(...parts.slice(1).flatMap(words));
    }
  }
  const wanted = new Set(yes),
    unwanted = new Set(no);
  return palette.materials
    .map((m, index) => {
      const { primary, support, pair, verb } = describe(m);
      const opposed = [...unwanted].filter((w) => primary.includes(w));
      // A matching action helps distinguish a glass striking a table
      // from liquid pouring into one. An action on its own is too vague.
      const present = (w: string) => wanted.has(w) && !unwanted.has(w);
      const paired = pair?.[0].some(
        (a) => present(a) && pair[1].some((b) => b !== a && present(b)),
      );
      const matches = [...wanted].filter(
        (w) =>
          primary.includes(w) ||
          support.includes(w) ||
          (paired && pair?.some((group) => group.includes(w))),
      );
      const actionMatch =
        matches.length > 0 &&
        foreground.has(verb) &&
        !matches.includes(verb) &&
        !unwanted.has(verb);
      // A weak picture prior breaks ties. Direct wording can always outweigh it.
      const sustained = [
        "flow",
        "strokes",
        "rub",
        "fold",
        "scatter",
        "drip",
        "bed",
        "motor",
        "friction",
        "roll",
      ].includes(m.action);
      const prior = sustained ? 1 - percussive : percussive;
      const exact = [note, tags?.material, tags?.sound].some(
        (text) => text?.toLowerCase().trim() === m.name.toLowerCase(),
      );
      const score =
        (exact ? 3 : 0) +
        (paired ? 1.7 : 0) +
        (m.pair && !paired && !primary.some((w) => wanted.has(w)) ? -0.4 : 0) +
        (actionMatch ? 0.65 : 0) +
        matches.reduce(
          (s, w) => s + (primary.includes(w) ? 1 : 0.35) * (foreground.has(w) ? 1 : 0.78),
          0,
        ) -
        opposed.length * 1.5 +
        0.3 * prior;
      return {
        index,
        name: m.name,
        action: m.action,
        exact,
        score: +score.toFixed(4),
        matches: actionMatch ? [...matches, verb] : matches,
        opposed,
      };
    })
    .sort((a, b) => {
      // A named sound is an author decision. Leave every alternative visible.
      const named = tags?.sound?.trim().toLowerCase();
      return (
        (named
          ? Number(b.name.toLowerCase() === named) - Number(a.name.toLowerCase() === named)
          : 0) || b.score - a.score
      );
    });
}

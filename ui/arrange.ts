// What happened in a project and how it stands, in words, and the matrix as it is here: where something was and its shape are
// plain facts, so they come after what it's like.
import { arrange as laid, axes as sorted, type Group, type View } from "../library/core/arrange.ts";
import { FACTS } from "../sdk/edit/learned.ts";
import type { Standing, Video } from "../sdk/edit/review.ts";

export {
  type Axis,
  called,
  flipped,
  type Group,
  same,
  spoken,
  STANDINGS as STANDS,
  tone,
  type View,
  within,
} from "../library/core/arrange.ts";

type Has = { factors: Group };
export const axes = (videos: Has[]) => sorted(videos, FACTS);
/** `whole` leaves out what has no value for something that's on, instead of giving it a place without a name. */
export const arrange = <T extends Has>(videos: T[], view?: View, whole = false) =>
  laid(videos, view, { whole, facts: FACTS });

/** A project in a few words, by whatever is most worth knowing. */
export function summary(videos: Video[]) {
  const n = (s: Standing) => videos.filter((v) => v.standing === s).length;
  if (!videos.some((v) => v.versions.length))
    return { standing: "unmade" as const, text: "Just started" };
  for (const [s, text] of [
    ["review", "to review"],
    ["changes", "to change"],
    ["changing", "being changed"],
  ] as const)
    if (n(s)) return { standing: s, text: `${n(s)} ${text}` };
  return { standing: "approved" as const, text: "Approved" };
}
/** So many of something. */
export const many = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

const DAY = 864e5,
  start = (t: number) => new Date(t).setHours(0, 0, 0, 0);
/** Whole days from today: 0 is today, -1 was yesterday. */
export const days = (t: number, now = Date.now()) => Math.round((start(t) - start(now)) / DAY);
/** A weekday when it's within the week, a date otherwise. */
export function named(t: number, now = Date.now()) {
  const n = days(t, now);
  return (
    { 0: "Today", 1: "Tomorrow", [-1]: "Yesterday" }[n] ??
    new Date(t).toLocaleDateString(
      "en-US",
      Math.abs(n) < 7 ? { weekday: "long" } : { month: "short", day: "numeric" },
    )
  );
}
export const hour = (t: number) =>
  new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
/** A day this week and the time of it, as somebody would say when something was last looked at. */
export const seenAt = (t: number | string) =>
  new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
/** What there is of these, with something between them. */
export const joined = (between: string, ...parts: unknown[]) => parts.filter(Boolean).join(between);
/** A day as it's written in a brief, by the clock here. */
export const day = (due: string) => new Date(`${due}T12:00`).getTime();

type Did = {
  id: number;
  op: string;
  by: string;
  who: string;
  when?: string;
  stands: boolean;
  text?: string;
  for?: Record<string, string>;
};
/** Things done by the same hand, one after another, told as one. */
export type Act = {
  op: string;
  by: string;
  who: string;
  at: number;
  ids: number[];
  words: string[];
  /** the videos it was done to, each once */
  videos: string[];
};
export type Entry = { id: number; at: number; acts: Act[] };
const TOLD = ["render", "note", "answer", "approve"],
  QUIET_HOUR = 36e5;
/** What happened in a project, newest first: an hour in which nothing did ends an entry. */
export function entries(log: Did[]): Entry[] {
  const out: Entry[] = [];
  let last = Number.POSITIVE_INFINITY;
  for (const e of log.toReversed()) {
    if (!TOLD.includes(e.op) || !e.stands || !e.when) continue;
    const at = Date.parse(e.when);
    if (last - at > QUIET_HOUR) out.push({ id: e.id, at, acts: [] });
    last = at;
    const { acts } = out.at(-1)!,
      had = acts.find(
        (a) => a.op === e.op && a.by === e.by && (e.by !== "person" || a.who === e.who),
      ),
      act = had ?? { op: e.op, by: e.by, who: e.who, at, ids: [], words: [], videos: [] },
      video = JSON.stringify(e.for);
    if (!had) acts.push(act);
    act.ids.push(e.id);
    if (!act.videos.includes(video)) act.videos.push(video);
    if (e.text && !act.words.includes(e.text)) act.words.push(e.text);
  }
  return out;
}

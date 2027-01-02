// The kinds of thing a report shows, each named as what it is. An idea, a pattern and a reference are there to be decided
// on: starred, or not for them. The rest is evidence.
import { uiText } from "./lang.ts";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import type { Liked } from "../sdk/edit/learned.ts";
import { here, type Space } from "./api.ts";
import { act, Icon, type IconName, person, yes } from "./parts.tsx";
import { decide, type Found } from "./posts.tsx";

export const KINDS = {
  idea: ["Idea", "clapper"],
  pattern: ["Pattern", "layers"],
  reference: ["Reference", "clip"],
  comments: ["Comments", "comments"],
  chart: ["Chart", "rise"],
} satisfies Record<string, [string, IconName]>;
export type Kind = keyof typeof KINDS;

export const Kinds = (p: {
  is: Kind;
  /** what it's of, in a few words */
  note?: string;
  star?: JSX.Element;
  children: JSX.Element;
}) => (
  <section class={["kind card", { open: p.is === "comments" }]} aria-label={KINDS[p.is][0]}>
    <header>
      <Icon name={KINDS[p.is][1]} />
      <b>{KINDS[p.is][0]}</b>
      <small class="cut">{p.note}</small>
      {p.star}
    </header>
    <div class="stack">{p.children}</div>
  </section>
);

/** Who starred something, or said it isn't for them; of several posts together, whoever starred every one of them. */
export const stars = (starred: Liked[], is: Liked["kind"], what: string[]) =>
  (is === "reference" ? what.map((id) => ["", id]) : [what])
    .map(
      ([project, title]) =>
        starred.find((x) => x.kind === is && x.project === project && x.title === title)?.who ?? [],
    )
    .reduce((a, b) => a.filter((w) => b.includes(w)));
/** What a group of factors is starred as: a pattern somebody put together, instead of a report. */
export const mix = (factors: Record<string, string>) => [
  "",
  Object.entries(factors)
    .sort(([a], [b]) => a.localeCompare(b))
    .map((x) => x.join("="))
    .join("; "),
];
/** Stars an idea or a pattern by its project and title, or posts as references by their ids; with how many people have.
 *  Where it's to be decided on, it can be said not to be for them too. */
export const Star = (p: {
  space: Space;
  known: Found;
  is: Liked["kind"];
  what: string[];
  decide?: boolean;
  /** only the star, where there's no room to say it */
  bare?: boolean;
}) => {
  const who = () => stars(p.known.liked, p.is, p.what),
    not = () => stars(p.known.passed, p.is, p.what),
    mine = (l: string[]) => l.includes(here().person),
    say = (does: "like" | "pass", l: string[]) =>
      void act(decide(p.space, mine(l) ? "unlike" : does, [p.is, ...p.what])),
    names = (l: string[]) => l.map((w) => person(w).name).join(", ");
  return (
    <Show when={!here().guest}>
      <span class="picks">
        <button
          type="button"
          class="star"
          aria-pressed={yes(mine(who()))}
          data-tip={names(who()) || `You like this ${p.is}, and want more like it`}
          onClick={() => say("like", who())}
        >
          <Icon name="star" />
          <Show when={!p.bare}>{mine(who()) ? uiText("Starred") : `Star ${p.is}`}</Show>
          {who().length > 0 && <small>{who().length}</small>}
        </button>
        <Show when={p.decide}>
          <button
            type="button"
            class="star no"
            aria-pressed={yes(mine(not()))}
            data-tip={names(not()) || "raea won’t suggest it again"}
            onClick={() => say("pass", not())}
          >
            <Icon name="close" />
            Not for us
          </button>
        </Show>
      </span>
    </Show>
  );
};

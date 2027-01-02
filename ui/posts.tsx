// The posts research found: each one's picture, whose it is and how it did, a group of them to go through, and one up close.
// Their videos are kept here, so nothing leads out of the page to be seen.
import { uiText } from "./lang.ts";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { chosen, type Heard, type Learned, type Research } from "../sdk/edit/learned.ts";
import { act as change, ask, changed, file, here, of, type Space, steady } from "./api.ts";
import { fared, stat } from "../sdk/edit/report.ts";
import { axes, called, spoken, tone } from "./arrange.ts";
import { act, Button, Icon, type IconName, Logo, menu, Names, Rail, Tag } from "./parts.tsx";
import { Stat as Number } from "../library/solid/stat.tsx";
import { Viewer as Up } from "../library/solid/viewer.tsx";
import { Star, stars } from "./kinds.tsx";
import { Whom } from "./subject.tsx";

export type Found = Pick<
  Learned,
  "research" | "proposed" | "left" | "liked" | "passed" | "loose" | "heard" | "meanings"
>;
const NONE: Found = {
  research: [],
  proposed: { research: [], meanings: {} },
  left: { research: [], meanings: {}, factors: [] },
  liked: [],
  passed: [],
  loose: [],
  heard: [],
  meanings: {},
};
/** What's known of a space's research. Somebody outside is only told of what the report they were sent rests on. */
export const found = (space: Space) =>
  steady(
    async (): Promise<Found> => {
      changed(space.name);
      return of(space.name, "learn").catch(() => NONE);
    },
    () => space.name,
  );
export const everyone = (f: Found) => [...f.proposed.research, ...f.research];
export const decide = (
  space: Space,
  does: "add" | "leave" | "back" | "like" | "unlike" | "pass",
  what: string[],
) =>
  change(
    space.name,
    "learn",
    { args: [does, ...what] },
    { of: "learn", is: (was) => chosen(was, does, what, here().person) },
  );

/** The posts that look like one of them, or like what's said, by their ids, the nearest first. */
export const alike = async (space: Space, what: string): Promise<string[]> =>
  here().guest
    ? []
    : ask(space.name, "alike", { args: [what] })
        .then((x) => x.posts)
        .catch(() => []);
/** Whether somebody left it out. */
export const isOut = (known: Found, r: Research) => known.left.research.some((x) => x.id === r.id);
/** What can be done to a post by a right-click, wherever on the page it is: whatever shows one says which by data-post. */
export const onPost = (space: Space, known: () => Found) => (e: MouseEvent) => {
  const on = (e.target as Element).closest<HTMLElement>("[data-post], [data-id]")?.dataset,
    id = on?.post ?? on?.id,
    { research, proposed, left, loose } = known(),
    r = [...research, ...proposed.research, ...left.research, ...loose].find((x) => x.id === id);
  if (!r || here().guest) return;
  const mine = stars(known().liked, "reference", [r.id]).includes(here().person),
    out = isOut(known(), r);
  menu(
    e,
    [
      [
        {
          label: mine ? "Take your star back" : "Star reference",
          icon: "star",
          onPick: () => void act(decide(space, mine ? "unlike" : "like", ["reference", r.id])),
        },
        // the space's own posts aren't on its matrix, so there's nothing to leave them out of
        !loose.includes(r) && {
          label: out ? "Put back in research" : "Leave out of research",
          icon: out ? "plus" : "minus",
          onPick: () => void act(decide(space, out ? "back" : "leave", [r.id])),
        },
      ],
    ],
    r.who,
  );
};

export const place = (r: Research) => r.id.split("-")[0];
export const beside = (r: Research, f: string) => file(r.from, f);
export const pic = (r: Research) => r.picture && beside(r, r.picture);
/** Its picture, or what's there for one without. */
export const Pic = (p: { of?: Research; children?: JSX.Element }) => (
  <Show when={p.of && pic(p.of)} fallback={p.children}>
    {(src) => <img src={src()} alt="" loading="lazy" />}
  </Show>
);
/** What a post is called by whoever can't see it. */
export const titled = (r: Research) => `${r.who}: ${r.text.slice(0, 80)}`;
/** Those that did best first. */
export const better = (a: Research, b: Research) => (b.score ?? 0) - (a.score ?? 0);
export const film = (r: Research) => r.files?.find((f) => f.endsWith(".mp4"));
/** The player of whoever has it, for one that isn't kept here. */
function player(r: Research) {
  const [, code] = /\/(?:p|reels?|tv)\/([\w-]+)/.exec(r.url) ?? [],
    id = r.id.slice(r.id.indexOf("-") + 1);
  return {
    tiktok: `https://www.tiktok.com/player/v1/${id}?rel=0`,
    youtube: `https://www.youtube-nocookie.com/embed/${id}`,
    instagram: code && `https://www.instagram.com/p/${code}/embed`,
  }[place(r)];
}
export const Who = (p: { space: Space; of: Research }) => (
  <Show
    when={p.space.watching?.find((w) => p.of.from.endsWith(`/research/${w.name}`))}
    fallback={<Logo name={p.of.who} />}
  >
    {(w) => <Whom space={p.space} of={w()} />}
  </Show>
);
/** What a number looks like, and the colour of its icon where it has one of its own. */
const LOOKS: Record<string, IconName> = {
  views: "eye",
  likes: "heart",
  comments: "comments",
  usual: "level",
  days: "clock",
  reacted: "heart",
};
const COLOURS: Record<string, string> = {
  views: "var(--views)",
  likes: "var(--likes)",
  reacted: "var(--likes)",
  comments: "var(--replies)",
};
const FARED: Record<string, IconName> = { good: "rise", bad: "fall" };
/** A number of a post's, or of a few together, as it was looked up. */
export const Stat = (p: { of: Research[]; by: string; onOpen?: () => void }) => (
  <Show when={stat(p.of, p.by)}>
    {(says) => {
      const [n, ...what] = says().split(" ");
      return (
        <Number
          says={n}
          label={what.join(" ")}
          icon={(p.by === "usual" && FARED[fared(p.of) ?? ""]) || LOOKS[p.by]}
          tone={p.by === "usual" || p.by === "days" ? fared(p.of) : undefined}
          style={{ "--c": COLOURS[p.by] }}
          data-tip={p.of.length > 1 ? `${p.of.length} posts together` : p.of[0].who}
          onOpen={p.onOpen}
        />
      );
    }}
  </Show>
);
/** What people said, in their own words. */
export const Said = (p: { of: Heard[]; under?: (h: Heard) => JSX.Element }) => (
  <Show when={p.of.length}>
    <div class="said">
      <For each={p.of}>
        {(h) => (
          <div>
            <p>{h.text}</p>
            <small class="across">
              {p.under?.(h)}
              <Show when={h.likes}>
                <Icon name="heart" /> {h.likes}
              </Show>
            </small>
          </div>
        )}
      </For>
    </div>
  </Show>
);

/** Somebody's post. Its video plays while it's pointed at. */
export function Post(p: {
  space: Space;
  of: Research;
  all: Research[];
  onOpen: () => void;
  /** what it's sorted as is said too */
  sorted?: boolean;
  /** it was left out of the research */
  out?: boolean;
  onKeep?: (on: boolean) => void;
}) {
  const [over, setOver] = createSignal(false);
  return (
    <figure
      class={["post stack", { out: !!p.out }]}
      data-post={p.of.id}
      onPointerEnter={(e) => e.pointerType === "mouse" && setOver(true)}
      onPointerLeave={() => setOver(false)}
    >
      <span class="face-of">
        <Pic of={p.of}>
          <q>{p.of.text}</q>
        </Pic>
        <Show when={over() && film(p.of)}>
          {(f) => <video src={beside(p.of, f())} muted autoplay loop playsinline />}
        </Show>
        {(film(p.of) || (player(p.of) && place(p.of) !== "instagram")) && <Icon name="play" />}
      </span>
      <button
        type="button"
        class="over"
        aria-label={`Open ${titled(p.of)}`}
        onClick={() => p.onOpen()}
      />
      <Show when={p.onKeep}>
        <button
          type="button"
          class="tick middle"
          aria-label={`${p.out ? "Put back" : "Leave out"} ${titled(p.of)}`}
          data-tip={p.out ? "Put it back" : uiText("Leave it out")}
          onClick={() => p.onKeep!(!!p.out)}
        >
          <Icon name={p.out ? "plus" : "minus"} />
        </button>
      </Show>
      <figcaption class="stack">
        <span class="across">
          <Who space={p.space} of={p.of} />
          <b class="cut">{p.of.who}</b>
        </span>
        <small class={fared([p.of])}>
          <Show when={FARED[fared([p.of]) ?? ""]}>{(name) => <Icon name={name()} />}</Show>
          {p.of.says}
          <Show when={p.of.copies}>
            {(l) => (
              <span data-tip="Other sizes and cuts of it. It counts once">
                {" "}
                · {l().length + 1} versions
              </span>
            )}
          </Show>
        </small>
        <Show when={p.sorted}>
          <span class="tags">
            <Names of={called(p.of.factors, axes(p.all)).slice(0, 2)} all={axes(p.all)} />
          </span>
        </Show>
      </figcaption>
    </figure>
  );
}
/** Posts that belong together, to go along. */
export const Group = (p: {
  space: Space;
  title: string;
  of: Research[];
  all: Research[];
  /** the ones somebody left out */
  out: (r: Research) => boolean;
  onOpen: (r: Research) => void;
}) => (
  <Rail title={p.title} count={p.of.length}>
    <For each={p.of} keyed={(r) => r.id}>
      {(r) => (
        <Post space={p.space} of={r()} all={p.all} out={p.out(r())} onOpen={() => p.onOpen(r())} />
      )}
    </For>
  </Rail>
);
/** The posts that look most like it. */
function Alike(p: {
  space: Space;
  at: Research;
  all: Research[];
  known: Found;
  onAt: (r: Research) => void;
}) {
  const ids = createMemo(() => alike(p.space, p.at.id)),
    of = () =>
      ids()
        .flatMap((id) => p.all.find((r) => r.id === id) ?? [])
        .slice(0, 6);
  return (
    <Loading>
      <Show when={of().length}>
        <Group
          space={p.space}
          title={uiText("More like it")}
          of={of()}
          all={p.all}
          out={(r) => isOut(p.known, r)}
          onOpen={p.onAt}
        />
      </Show>
    </Loading>
  );
}
/** Posts to be seen up close: what opens one among others, and what shows it. */
export function viewer(
  space: Space,
  known: () => Found,
  all: () => Research[] = () => everyone(known()),
) {
  const [open, setOpen] = createSignal<{ of: Research[]; at: Research }>();
  return {
    look: (of: Research[], at: Research) => void setOpen({ of, at }),
    Viewer: () => (
      <Show when={open()}>
        {(x) => (
          <Viewer
            space={space}
            {...x()}
            all={all()}
            known={known()}
            onAt={(at) => setOpen({ of: x().of, at })}
            onClose={() => setOpen()}
          />
        )}
      </Show>
    ),
  };
}
/** One of them up close, with the others it was among on either side. */
function Viewer(p: {
  space: Space;
  of: Research[];
  at: Research;
  all: Research[];
  known: Found;
  onAt: (r: Research) => void;
  onClose: () => void;
}) {
  const talk = () => p.known.heard.filter((h) => h.on === p.at.id);
  return (
    <Up
      class="seen"
      label={p.at.who}
      items={p.of}
      value={p.at}
      onChange={p.onAt}
      onClose={p.onClose}
      media={(r) => <Shown space={p.space} of={r} />}
      foot={
        <>
          <Star space={p.space} known={p.known} is="reference" what={[p.at.id]} />
          <Show when={!here().guest}>
            <Show
              when={isOut(p.known, p.at)}
              fallback={
                <Show when={everyone(p.known).some((r) => r.id === p.at.id)}>
                  <Button onClick={() => void act(decide(p.space, "leave", [p.at.id]), "Left out")}>
                    Leave out
                  </Button>
                </Show>
              }
            >
              <Tag tone="calm">{uiText("Left out")}</Tag>
              <Button onClick={() => void act(decide(p.space, "back", [p.at.id]), "Put back")}>
                {uiText("Put back")}
              </Button>
            </Show>
          </Show>
        </>
      }
      aside={
        talk().length > 0 && (
          <section class="heard stack" aria-label={uiText("Comments")}>
            <h3>
              {uiText("Comments")}{" "}
              <small>
                {talk().length < (p.at.comments ?? 0)
                  ? `${talk().length} of ${p.at.comments}`
                  : talk().length}
              </small>
            </h3>
            <Said of={talk()} />
          </section>
        )
      }
    >
      <header>
        <Who space={p.space} of={p.at} />
        <h2>{p.at.who}</h2>
      </header>
      <div class="numbers">
        <For each={["usual", "days", "views", "likes", "comments"]}>
          {(by) => <Stat of={[p.at]} by={by} />}
        </For>
      </div>
      <dl>
        <For each={called(p.at.factors, axes(p.all))}>
          {(x) => (
            <>
              <dt>{spoken(x.name)}</dt>
              <dd>
                <Tag tone={tone(axes(p.all), x.name)}>{spoken(x.value)}</Tag>
              </dd>
            </>
          )}
        </For>
      </dl>
      <p>{p.at.text}</p>
      <Show when={p.at.said}>
        <details class="more-of-it">
          <summary class="across">
            <Icon name="chevron" />
            What’s said
          </summary>
          <p>{p.at.said}</p>
        </details>
      </Show>
      <Alike {...p} />
    </Up>
  );
}
/** What was posted: the video, its pictures side by side, or the player of whoever has it. */
const Shown = (p: { space: Space; of: Research }) => (
  <Show
    when={film(p.of)}
    fallback={
      p.of.files?.length ? (
        <div class="slides">
          <For each={p.of.files}>{(f) => <img src={beside(p.of, f)} alt="" />}</For>
        </div>
      ) : (
        <Show
          when={player(p.of)}
          fallback={
            <Pic of={p.of}>
              <q>{p.of.text}</q>
            </Pic>
          }
        >
          {(src) => (
            <iframe
              title={`${p.of.who}’s post`}
              src={src()}
              sandbox="allow-scripts allow-same-origin allow-presentation"
              allow="fullscreen; encrypted-media"
              referrerpolicy="strict-origin-when-cross-origin"
            />
          )}
        </Show>
      )
    }
  >
    {(f) => <video src={beside(p.of, f())} poster={pic(p.of)} controls autoplay loop playsinline />}
  </Show>
);

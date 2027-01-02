// All that research found, to look through. All of it is for the space's matrix unless somebody leaves some out, and it's
// there once a person has said so.
import { uiText } from "./lang.ts";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show, onCleanup } from "solid-js";
import { FACTS, type Meaning, type Research } from "../sdk/edit/learned.ts";
import { here, type Space } from "./api.ts";
import { joined, axes, many, spoken, tone } from "./arrange.ts";
import {
  act,
  Button,
  Chip,
  Dialog,
  Icon,
  IconButton,
  menu,
  Switch,
  Tag,
  toast,
  yes,
} from "./parts.tsx";
import {
  alike,
  better,
  decide,
  everyone,
  type Found,
  found,
  isOut,
  onPost,
  Post,
  viewer,
} from "./posts.tsx";

/** What's waiting, said and opened by whatever shows it. */
export function Adds(p: {
  space: Space;
  children: (says: string, look: () => void, all: () => void) => JSX.Element;
}) {
  const known = found(p.space),
    values = () => Object.values(known().proposed.meanings).flatMap((l) => Object.keys(l)).length,
    [open, setOpen] = createSignal(false),
    { look, Viewer } = viewer(p.space, known),
    says = () =>
      joined(
        " and ",
        known().proposed.research.length && many(known().proposed.research.length, "post"),
        values() && many(values(), "new value"),
      );
  return (
    <Show when={!here().guest && says()}>
      {p.children(
        `${says()}`,
        () => setOpen(true),
        () => void act(decide(p.space, "add", ["all"]), "All added"),
      )}
      <Show when={open()}>
        <Dialog
          label={uiText("What research found")}
          class="archive"
          onClose={() => setOpen(false)}
        >
          <div class="with-keep">
            <Everything
              space={p.space}
              known={known()}
              onMenu={onPost(p.space, known)}
              onOpen={look}
            />
            <Keep space={p.space} known={known()} />
          </div>
          <Viewer />
        </Dialog>
      </Show>
    </Show>
  );
}
export type Review = {
  approved: boolean;
  /** it was put away, so nothing of it is used */
  declined: boolean;
  onApprove: () => Promise<unknown> | void;
  /** puts the report away, or takes it out again */
  onDecline: (away: boolean) => Promise<unknown>;
};
/** What comes along, beside what it was found in: every factor and its values, any of which can be left out. */
export function Keep(p: {
  space: Space;
  known: Found;
  /** the report it's beside, which adding all of it approves */
  review?: Review;
}) {
  const had = new Map<string, number>(),
    waits = () => p.known.proposed.research.length,
    every = createMemo(() => [...everyone(p.known), ...p.known.left.research]),
    is = createMemo(() => {
      const out = new Map<string, { v: string; means?: string; left: boolean; n: number }[]>(),
        put = (from: Record<string, Meaning>, left: boolean) => {
          for (const [k, l] of Object.entries(from))
            for (const [v, { means }] of Object.entries(l)) {
              // one that's off still says how many it had
              const n =
                every().filter((r) => r.factors[k] === v).length || had.get(`${k}=${v}`) || 0;
              had.set(`${k}=${v}`, n);
              out.set(k, [...(out.get(k) ?? []), { v, means, left, n }]);
            }
        };
      put(p.known.meanings, false);
      put(p.known.proposed.meanings, false);
      put(p.known.left.meanings, true);
      return [...out]
        .map(([name, l]) => ({
          name,
          off: p.known.left.factors.includes(name),
          new: !p.known.meanings[name] && !!p.known.proposed.meanings[name],
          values: l.sort((a, b) => b.n - a.n || a.v.localeCompare(b.v)),
        }))
        .sort(
          (a, b) =>
            +FACTS.includes(b.name) - +FACTS.includes(a.name) || a.name.localeCompare(b.name),
        );
    }),
    /** a right-click on a value is about all of its posts */
    whole = (e: MouseEvent, name: string, value: string) => {
      const posts = every().filter((r) => r.factors[name] === value),
        on = posts.filter((r) => !isOut(p.known, r)),
        some = on.length ? on : posts,
        go = (does: "leave" | "back") => decide(p.space, does, ids),
        ids = some.map((r) => r.id);
      if (!some.length) return;
      menu(
        e,
        [
          [
            {
              label: `${on.length ? "Leave out" : "Put back"} ${many(some.length, "post")}`,
              icon: on.length ? "minus" : "plus",
              onPick: () =>
                void act(
                  go(on.length ? "leave" : "back"),
                  on.length ? "Left out" : "Put back",
                  () => void act(go(on.length ? "back" : "leave")),
                ),
            },
          ],
        ],
        spoken(value),
      );
    },
    off = () => !!p.review?.declined,
    any = () => waits() || Object.keys(p.known.proposed.meanings).length,
    // only its posts: a value left out here would leave out next week's too
    use = async (is: boolean, posts: string[]) => {
      if (posts.length) await decide(p.space, is ? "back" : "leave", posts);
      await p.review?.onDecline(!is);
    },
    again = (posts: string[]) => void act(use(true, posts), "Put back"),
    decline = () => {
      const posts = p.known.proposed.research.map((r) => r.id);
      void act(use(false, posts), "This research isn’t used", () => again(posts));
    };
  return (
    <aside class="keep card" aria-label={uiText("Research data")}>
      <header>
        <h2>{off() ? "Not used" : any() ? "Add to research" : "In your research"}</h2>
        {!off() && <p class="line">Turn off what shouldn’t be in it.</p>}
      </header>
      <div class="stack">
        <For each={is()} keyed={(f) => f.name}>
          {(f) => (
            <section class={["stack", { off: f().off }]} data-tone={tone(axes(every()), f().name)}>
              <label class="across">
                <i />
                <b>{spoken(f().name)}</b>
                {f().new && Object.keys(p.known.meanings).length > 0 && <Tag tone="soon">New</Tag>}
                <Switch
                  value={!f().off}
                  label={`Sort by ${spoken(f().name)}`}
                  onChange={(on) => void act(decide(p.space, on ? "back" : "leave", [f().name]))}
                />
              </label>
              <span class="wraps">
                <For each={f().values} keyed={(x) => x.v}>
                  {(x) => (
                    <button
                      type="button"
                      aria-pressed={yes(!x().left)}
                      disabled={f().off}
                      onContextMenu={(e) => whole(e, f().name, x().v)}
                      data-tip={x().left ? "Not sorted by this. Tap to put it back" : x().means}
                      onClick={() =>
                        void act(
                          decide(p.space, x().left ? "back" : "leave", [`${f().name}=${x().v}`]),
                        )
                      }
                    >
                      {spoken(x().v)}
                      {!!x().n && <small>{x().n}</small>}
                    </button>
                  )}
                </For>
              </span>
            </section>
          )}
        </For>
      </div>
      <footer>
        <p class="line">
          {many(p.known.research.length + waits(), "post")}
          <Show when={p.known.left.research.length}>, {p.known.left.research.length} left out</Show>
        </p>
        <span class="across">
          <Show when={off()}>
            <Button icon="restore" onClick={() => again(p.known.left.research.map((r) => r.id))}>
              {uiText("Put back")}
            </Button>
          </Show>
          <Show
            when={!off() && (any() || (p.review && !p.review.approved))}
            fallback={
              <Show when={!off()}>
                <Tag tone="good">
                  <Icon name="check" /> Added
                </Tag>
              </Show>
            }
          >
            <Button
              kind="main"
              onClick={async () => {
                const ok = !any() || (await act(decide(p.space, "add", ["all"])));
                if (ok && p.review && !p.review.approved) await p.review.onApprove();
                if (ok) toast(uiText("Added to research"));
              }}
            >
              Add to research
            </Button>
            <IconButton
              icon="trash"
              label={uiText("Don’t use this research")}
              onClick={() => void decline()}
            />
          </Show>
        </span>
      </footer>
    </aside>
  );
}
export function Everything(p: {
  space: Space;
  known: Found;
  ref?: (e: HTMLElement) => void;
  onMenu: (e: MouseEvent) => void;
  onOpen: (of: Research[], at: Research) => void;
}) {
  const all = createMemo(() => [...everyone(p.known), ...p.known.left.research]),
    out = (r: Research) => isOut(p.known, r),
    [who, setWho] = createSignal<string>(),
    [words, setWords] = createSignal(""),
    [only, setOnly] = createSignal(false),
    of = () => (only() && all().some(out) ? all().filter(out) : all()),
    brands = () => [...new Set(all().map((r) => r.who))],
    /** every word that's typed is somewhere in it: what it says, whose it is, or what it's sorted as */
    seen = createMemo(() => {
      const l = words().toLowerCase().split(/\s+/).filter(Boolean);
      return of()
        .filter((r) => !who() || r.who === who())
        .filter((r) => {
          const has = [r.text, r.said, r.who, r.says, r.id, ...Object.values(r.factors)]
            .join(" ")
            .toLowerCase();
          return l.every((w) => has.includes(w));
        })
        .sort((a, b) => +!!b.picture - +!!a.picture || better(a, b));
    }),
    [near, setNear] = createSignal<string[] | undefined>([]),
    /** then what looks like what was typed, though no word of it is there */
    also = createMemo(() => {
      const has = new Set(seen().map((r) => r.id));
      return (near() ?? []).flatMap(
        (id) => of().find((r) => r.id === id && !has.has(id) && (!who() || r.who === who())) ?? [],
      );
    });
  let soon: ReturnType<typeof setTimeout>;
  const type = (w: string) => {
    setWords(w);
    clearTimeout(soon);
    setNear(w.trim().length > 2 ? undefined : []);
    if (w.trim().length > 2)
      soon = setTimeout(async () => {
        const ids = await alike(p.space, w.trim());
        if (words() === w) setNear(ids.slice(0, 12));
      }, 400);
  };
  onCleanup(() => clearTimeout(soon));
  const card = (r: () => Research, among: () => Research[]) => (
    <Post
      space={p.space}
      of={r()}
      all={all()}
      sorted
      onOpen={() => p.onOpen(among(), r())}
      out={out(r())}
      onKeep={
        here().guest
          ? undefined
          : (on) => void act(decide(p.space, on ? "back" : "leave", [r().id]))
      }
    />
  );
  return (
    <section class="everything stack" ref={p.ref}>
      <header>
        <h2>{uiText("Everything it found")}</h2>
      </header>
      <label class="seek across sunk">
        <Icon name="search" />
        <input
          class="raea-input"
          type="search"
          aria-label={uiText("Search the posts")}
          placeholder={uiText("Search by what’s in them, or what they say")}
          value={words()}
          onInput={(e) => type(e.currentTarget.value)}
        />
      </label>
      <div class="chips">
        <Chip value={!who()} onChange={() => setWho()}>
          Everyone <small>{of().length}</small>
        </Chip>
        <For each={brands()}>
          {(b) => (
            <Chip value={who() === b} onChange={() => setWho(b)}>
              {b} <small>{of().filter((r) => r.who === b).length}</small>
            </Chip>
          )}
        </For>
        <Show when={all().some(out)}>
          <Chip value={only()} onChange={() => setOnly(!only())}>
            {uiText("Left out")} <small>{all().filter(out).length}</small>
          </Chip>
        </Show>
      </div>
      <div class="posts" onContextMenu={p.onMenu}>
        <For
          each={seen()}
          keyed={(r) => r.id}
          fallback={!also().length && <p>{near() ? "Nothing like that was found." : "Looking"}</p>}
        >
          {(r) => card(r, seen)}
        </For>
      </div>
      <Show when={also().length}>
        <h3>Looks like “{words().trim()}”</h3>
        <div class="posts" onContextMenu={p.onMenu}>
          <For each={also()} keyed={(r) => r.id}>
            {(r) => card(r, also)}
          </For>
        </div>
      </Show>
    </section>
  );
}

// A report as it's shown: a deck, a finding to a slide, with the posts and videos it's about beside what's said of them. An
// idea, a pattern and a reference are there to be decided on, and at its end is what was picked and all that was found. The
// posts are the ones that were looked up, so their pictures and numbers are theirs and not the writer's.
import { uiText } from "./lang.ts";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, For, onCleanup, Show } from "solid-js";
import { compared, type Does, type Research } from "../sdk/edit/learned.ts";
import {
  type Block,
  finder,
  fitting,
  heardOn,
  type Inline,
  type Slide,
  slides,
  tally,
} from "../sdk/edit/report.ts";
import { Everything, Keep, type Review } from "./adds.tsx";
import { file, here, type Space } from "./api.ts";
import { joined, axes, called, many, spoken, tone } from "./arrange.ts";
import { Chart, Large } from "./evidence.tsx";
import { type Kind, KINDS, Star, stars } from "./kinds.tsx";
import { go } from "./main.tsx";
import { suggest } from "./new.tsx";
import { Bars, Button, Icon, IconButton, Tag, Words } from "./parts.tsx";
import {
  better,
  everyone,
  isOut,
  onPost,
  found,
  Pic,
  pic,
  place,
  Post,
  Said,
  Stat,
  viewer,
} from "./posts.tsx";

/** What's at the end, after what was written. */
type End = { title: string; end: "picks" | "found" };
/** As many posts as a slide has room for. The rest are a press away. */
const ROOM = 8,
  up = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

export function Report(p: {
  space: Space;
  project: string;
  text: string;
  review?: Review;
  /** the slide it's on, from none */
  at: number;
  onAt: (at: number) => void;
}) {
  let deck!: HTMLElement, track!: HTMLDivElement, strip!: HTMLElement;
  const known = found(p.space),
    all = createMemo(() => everyone(known())),
    find = createMemo(() => finder([...known().loose, ...known().left.research, ...all()])),
    { look, Viewer } = viewer(p.space, known),
    named = (l: string[]) => l.flatMap((x) => find()(x) ?? []),
    brands = (l: Research[]) => {
      const [a, b, ...more] = new Set(l.map((r) => r.who));
      return joined(
        " and ",
        more.length || !b ? a : `${a} and ${b}`,
        more.length && many(more.length + 1, "other"),
      );
    },
    // somebody outside has only been given the ones that are named
    show = (its: Research[], first = its[0]) => {
      const of = its.filter((r) => r.url);
      if (of.length) look(of, first.url ? first : of[0]);
    },
    out = (r: Research) => isOut(known(), r),
    menu = onPost(p.space, known);

  const written = createMemo(() => slides(p.text)),
    /** what a slide asks for a yes or a no to, as it's starred */
    asks = (s: Slide) => {
      const b = s.shows;
      if (b?.is === "idea" || b?.is === "pattern")
        return {
          is: b.is,
          what: [p.project, b.title],
          where: b.where,
          text: b.is === "idea" ? b.text : "",
        };
      if (b?.is === "reference") {
        const what = named(b.of).map((r) => r.id);
        return what.length ? { is: b.is, what, where: {}, text: "" } : undefined;
      }
    },
    asked = createMemo(() =>
      written().flatMap((s, at) => {
        const is = asks(s);
        return is ? [{ ...is, s, at }] : [];
      }),
    ),
    /** one about videos made here has nothing to look through that others posted */
    ours = () => /^<Videos>/m.test(p.text),
    ends = (): End[] =>
      here().guest || ours()
        ? []
        : [
            ...(asked().length ? [{ title: uiText("Your picks"), end: "picks" as const }] : []),
            ...(all().length || p.review
              ? [{ title: uiText("Everything it found"), end: "found" as const }]
              : []),
          ],
    cards = createMemo((): (Slide | End)[] => [...written(), ...ends()]),
    chose = (x: { is: "idea" | "pattern" | "reference"; what: string[] }) =>
      stars(known().liked, x.is, x.what).includes(here().person)
        ? "yes"
        : stars(known().passed, x.is, x.what).includes(here().person)
          ? "no"
          : undefined,
    /** the posts behind a slide, for its picture in the strip */
    behind = (s: Slide): Research[] => {
      const b = s.shows;
      if (!b) return [];
      if (b.is === "lines") return named(b.items.map((x) => x.of));
      if (b.is === "columns") return b.in.flat().flatMap((x) => behind({ ...s, shows: x }));
      const its = "of" in b ? named(b.of) : [];
      return its.length || !("where" in b) ? its : fitting(all(), b.where);
    },
    /** a wall for the cover, of what the deck is about */
    wall = createMemo(() =>
      [
        ...new Map(
          written()
            .flatMap(behind)
            .map((r) => [r.id, r]),
        ).values(),
      ]
        .filter(pic)
        .slice(0, 12),
    );

  /** each slide's picture in the strip: one that isn't on an earlier one, where it has any */
  const faces = createMemo(() => {
    const had = new Set<string>();
    return written().map((s, i) => {
      const its = (i ? behind(s) : wall()).filter(pic),
        r = its.find((x) => !had.has(x.id)) ?? its[0];
      if (r) had.add(r.id);
      return r;
    });
  });
  // the slides go along by hand as well, so where they come to rest is where it is
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches,
    to = (at: number) => p.onAt(Math.max(0, Math.min(cards().length - 1, at))),
    // one along goes by; further than that it's there at once
    along = (of: HTMLElement, left: number) => {
      const far = Math.abs(of.scrollLeft - left) > of.clientWidth * 1.5;
      if (Math.abs(of.scrollLeft - left) > 2)
        of.scrollTo({ left, behavior: still || far ? "instant" : "smooth" });
    };
  let rest: ReturnType<typeof setTimeout>;
  const settle = () => {
    clearTimeout(rest);
    rest = setTimeout(() => {
      const [a, b] = track.children as unknown as HTMLElement[];
      if (b) to(Math.round(track.scrollLeft / (b.offsetLeft - a.offsetLeft)));
    }, 120);
  };
  onCleanup(() => clearTimeout(rest));
  createEffect(
    () => [p.at, cards().length] as const,
    ([at, n]) => {
      if (at >= n) return void p.onAt(n - 1);
      const one = track.children[at] as HTMLElement | undefined,
        its = strip.children[at] as HTMLElement | undefined;
      if (one) along(track, one.offsetLeft);
      if (its) along(strip, its.offsetLeft - (strip.clientWidth - its.clientWidth) / 2);
    },
  );

  /** Posts as large as there's room for. */
  const Shots = (x: { of: Research[]; wall?: boolean }) => (
    <div class={["shots", { many: !!x.wall }]} data-n={Math.min(x.of.length, ROOM)}>
      <For each={x.of.slice(0, x.wall ? 40 : ROOM)} keyed={(r) => r.id}>
        {(r) => (
          <Post
            space={p.space}
            of={r()}
            all={all()}
            out={out(r())}
            onOpen={() => show(x.of, r())}
          />
        )}
      </For>
      <Show when={x.of.length > ROOM && !x.wall}>
        <Button kind="ghost" onClick={() => show(x.of)}>
          Go through all {x.of.length}
        </Button>
      </Show>
    </div>
  );
  /** What a piece shows, without what's said of it. */
  const evidence = (b: Block): JSX.Element => {
    if (b.is === "reference")
      return <Large space={p.space} of={named(b.of)} out={out} onOpen={show} />;
    if (b.is === "idea") return <Shots of={named(b.of)} />;
    if (b.is === "pattern")
      return <Shots of={b.of.length ? named(b.of) : fitting(all(), b.where)} />;
    if (b.is === "posts")
      return (
        <Shots
          wall={b.wall}
          of={b.of.length ? named(b.of) : fitting(all(), b.where).slice(0, b.most)}
        />
      );
    if (b.is === "compare") return <Compare space={p.space} all={all()} by={b.by} onOpen={show} />;
    if (b.is === "chart")
      return (
        <Chart
          by={b.by}
          title={b.title}
          of={named(b.of)}
          all={[...known().loose, ...all()]}
          onOpen={show}
        />
      );
    if (b.is === "comments") {
      const on = named(b.of);
      return (
        <div class="talked">
          <Large space={p.space} of={on} out={out} onOpen={show} />
          <Said
            of={heardOn(
              known().heard,
              on.map((r) => r.id),
              b.picked,
              b.most,
            ).flatMap((h) => h ?? [])}
            under={(h) => (
              <Show when={on.length > 1 && on.find((r) => r.id === h.on)}>
                {(r) => link(r().id, r().who)}
              </Show>
            )}
          />
        </div>
      );
    }
    // one by itself has room to be seen
    if (b.is === "lines" && b.items.length === 1) {
      const [{ of, name, says }] = b.items;
      return (
        <div class="only">
          <Shots of={named([of])} />
          <Text
            of={[
              { is: "head", level: 3, text: name },
              ...(says ? [{ is: "text" as const, text: up(says) }] : []),
            ]}
          />
        </div>
      );
    }
    if (b.is === "lines")
      return (
        <ul class="lines">
          <For each={b.items}>
            {(x) => {
              const r = find()(x.of);
              if (!r) return <li>{x.text}</li>;
              // it's the number that says how it did, whether or not it was asked for
              const marks = x.marks.length
                ? x.marks
                : [{ is: "stat" as const, of: [x.of], by: r.times ? "usual" : "days" }];
              return (
                <li class={{ out: out(r) }}>
                  <button
                    type="button"
                    data-post={r.id}
                    onClick={() =>
                      show(
                        b.items.flatMap((y) => find()(y.of) ?? []),
                        r,
                      )
                    }
                  >
                    <Pic of={r}>
                      <i />
                    </Pic>
                    <b>{/^\d+$/.test(x.name) ? r.who : x.name}</b>
                  </button>
                  <span>{marks.map(mark)}</span>
                  {x.says && <Text of={up(x.says)} />}
                </li>
              );
            }}
          </For>
        </ul>
      );
    if (b.is === "videos")
      return (
        <div class="sides">
          <For each={b.items}>
            {(x) => {
              const [project, ...to] = x.of.split("/");
              return (
                <button type="button" onClick={() => go(p.space.name, project)}>
                  <img src={`${file(p.space.name, project, ...to)}?still=1`} alt="" />
                  <Text of={x.text} />
                </button>
              );
            }}
          </For>
        </div>
      );
    if (b.is === "columns")
      return (
        <section class="side-by-side">
          <For each={b.in}>{(x) => <Text of={x} />}</For>
        </section>
      );
    if (b.is === "more") return <Text of={b.in} />;
    return <Text of={[b]} />;
  };
  /** A piece among the words of a slide, or in one of its columns. */
  const piece = (b: Block) => {
    const title = "title" in b && b.is !== "chart" ? b.title : "",
      says = b.is === "idea" ? b.text : b.is === "reference" || b.is === "pattern" ? b.in : "";
    return (
      <>
        {title && <h3>{title}</h3>}
        {says && <Text of={says} />}
        {evidence(b)}
      </>
    );
  };
  const link = (to: string, says?: string) => {
    const r = find()(to);
    return (
      r && (
        <button
          type="button"
          class={["cited", { out: out(r) }]}
          data-post={r.id}
          data-tip={joined(" · ", r.who, r.says)}
          data-pic={pic(r)}
          data-tags={JSON.stringify(
            called(r.factors, axes(all())).map((x) => [
              tone(axes(all()), x.name),
              spoken(x.name),
              spoken(x.value),
            ]),
          )}
          onClick={() => look([r], r)}
        >
          <Pic of={r} />
          {says && !/^\d+$/.test(says) ? says : r.who}
        </button>
      )
    );
  };
  const mark = (m: Inline) => {
    if (m.is === "stat")
      return <Stat of={named(m.of)} by={m.by} onOpen={() => show(named(m.of))} />;
    const its = all().filter((r) => r.factors[m.name] === m.value);
    return (
      <Tag
        class="factor"
        tone={tone(axes(all()), m.name)}
        data-tip={`${spoken(m.name)} · ${many(its.length, "post")}`}
        disabled={!its.length}
        onClick={() => show(its.sort(better))}
      >
        {spoken(m.value)}
        {known().proposed.meanings[m.name]?.[m.value] && <small>New</small>}
      </Tag>
    );
  };
  const Text = (x: { of: string | Block[] }): JSX.Element => (
    <Words of={x.of} link={link} piece={piece} mark={mark} />
  );

  const Written = (x: { of: Slide; first: boolean }) => {
    const s = x.of,
      b = s.shows,
      ask = asks(s),
      kind = b && b.is in KINDS ? KINDS[b.is as Kind] : undefined,
      its = behind(s),
      mix = b?.is === "idea" || b?.is === "pattern" ? b.where : {},
      fits = b?.is === "pattern" ? fitting(all(), b.where) : [],
      note =
        b?.is === "idea" || b?.is === "comments"
          ? its.length > 0 && `from ${brands(its)}`
          : b?.is === "reference"
            ? joined(" · ", brands(its), its.length === 1 ? tally(its).slice(2) : tally(its))
            : fits.length > 0 &&
              joined(
                " · ",
                `${many(fits.length, "post")} from ${many(new Set(fits.map((r) => r.who)).size, "brand")}`,
                tally(fits),
              );
    return (
      <div>
        <div class="tells stack">
          <Show when={kind || s.part}>
            <p class="kind-of across line">
              <Show when={kind} fallback={s.part}>
                <Icon name={kind![1]} />
                <b>{kind![0]}</b>
                <small class="cut">{note}</small>
              </Show>
            </p>
          </Show>
          <Text of={[{ is: "head", level: x.first ? 1 : 2, text: s.title }, ...s.says]} />
          <Show when={b?.is === "idea" && b.text}>{(t) => <Text of={t()} />}</Show>
          <Show when={(b?.is === "pattern" || b?.is === "reference") && b.in}>
            {(l) => <Text of={l()} />}
          </Show>
          <Show when={Object.keys(mix).length}>
            <span class="mix">
              {Object.entries(mix).map(([name, value]) => mark({ is: "factor", name, value }))}
            </span>
          </Show>
          <Show when={ask}>
            {(a) => <Star space={p.space} known={known()} is={a().is} what={a().what} decide />}
          </Show>
        </div>
        <Show
          when={b}
          fallback={
            <Show when={x.first && wall().length > 2}>
              <div class="cover" aria-hidden="true">
                <For each={wall()}>{(r) => <img src={pic(r)} alt="" />}</For>
              </div>
            </Show>
          }
        >
          {(b) => <div class="shows">{evidence(b())}</div>}
        </Show>
      </div>
    );
  };
  /** What was starred and what wasn't, and what can be done with it. */
  const Picks = () => (
    <div>
      <div class="tells stack">
        <div class="words">
          <h2>{uiText("Your picks")}</h2>
          <p>raea looks for more like what you star, and won’t suggest what isn’t for you again.</p>
        </div>
      </div>
      <ul class="chosen">
        <For each={asked()} keyed={(x) => `${x.is}/${x.what}`}>
          {(x) => (
            <li class={["across", { no: chose(x()) === "no" }]}>
              <button
                type="button"
                class="over"
                aria-label={x().s.title}
                onClick={() => to(x().at)}
              />
              <Pic of={faces()[x().at]}>
                <i />
              </Pic>
              <span>
                <small>{KINDS[x().is][0]}</small>
                <b>{x().s.title}</b>
              </span>
              <Show when={x().is === "idea" && chose(x()) === "yes"}>
                <Button
                  onClick={() => {
                    suggest(
                      Object.entries(x().where).map(([name, value]) => ({
                        name,
                        value,
                        means: `${x().s.title}. ${x().text}`,
                      })),
                    );
                    go(p.space.name, "~new", "~ideate");
                  }}
                >
                  {uiText("Ideate")}
                </Button>
              </Show>
              <Star space={p.space} known={known()} is={x().is} what={x().what} decide />
            </li>
          )}
        </For>
      </ul>
    </div>
  );
  const Card = (x: { of: Slide | End; i: number }) => {
    const s = x.of;
    if (!("end" in s)) return <Written of={s} first={x.i === 0} />;
    if (s.end === "picks") return <Picks />;
    return (
      <div class="with-keep">
        {all().length > 0 && (
          <Everything onMenu={menu} space={p.space} known={known()} onOpen={show} />
        )}
        <Keep space={p.space} known={known()} review={p.review} />
      </div>
    );
  };
  return (
    <article class="deck stack" ref={(e) => (deck = e)}>
      <div class="along" ref={(e) => (track = e)} onScroll={settle} onContextMenu={menu}>
        <For each={cards()}>
          {(s, i) => (
            <section
              class={[
                "slide card",
                { flip: !("end" in s) && s.shows?.is === "reference" && s.shows.flip },
              ]}
              data-is={"end" in s ? s.end : (s.shows?.is ?? "words")}
              aria-label={`${i() + 1} of ${cards().length}: ${s.title}`}
            >
              <Card of={s} i={i()} />
            </section>
          )}
        </For>
      </div>
      <footer>
        <IconButton
          icon="prev"
          label={uiText("Previous slide")}
          disabled={p.at < 1}
          onClick={() => to(p.at - 1)}
        />
        <IconButton
          icon="next"
          label={uiText("Next slide")}
          disabled={p.at >= cards().length - 1}
          onClick={() => to(p.at + 1)}
        />
        <small>
          {p.at + 1} of {cards().length}
        </small>
        <nav aria-label={uiText("Slides")} ref={(e) => (strip = e)}>
          <For each={cards()}>
            {(s, i) => {
              const ask = "end" in s ? undefined : asks(s);
              return (
                <button
                  type="button"
                  class="middle"
                  aria-label={`Slide ${i() + 1}: ${s.title}`}
                  aria-current={i() === p.at ? "true" : undefined}
                  data-tip={s.title.replace(/<[^>]*>|\[|\]\([^)]*\)/g, "")}
                  onClick={() => to(i())}
                >
                  <Pic of={faces()[i()]}>
                    <Icon name={"end" in s ? (s.end === "picks" ? "star" : "search") : "file"} />
                  </Pic>
                  <Show when={ask && chose(ask)}>
                    {(is) => (
                      <i class={["middle", is()]}>
                        <Icon name={is() === "yes" ? "star" : "close"} />
                      </i>
                    )}
                  </Show>
                </button>
              );
            }}
          </For>
        </nav>
        <IconButton
          icon="whole"
          label={uiText("Full screen")}
          onClick={() =>
            void (document.fullscreenElement
              ? document.exitFullscreen()
              : deck.requestFullscreen?.())
          }
        />
      </footer>
      <Viewer />
    </article>
  );
}
/** What each value of a factor does against each account's own usual, which is the line it starts from. */
function Compare(p: {
  space: Space;
  all: Research[];
  by: string;
  onOpen: (of: Research[], at: Research) => void;
}) {
  // a value with a post or two says little, so it comes last and is dimmed
  const few = (x: Does) => x.posts < 3,
    rows = () => compared(p.all, p.by).sort((a, b) => +few(a) - +few(b)),
    most = () => Math.max(...rows().map((x) => Math.min(16, x.times))),
    // one runaway would leave the rest too small to tell apart
    far = (n: number) => Math.min(1, Math.log2(1 + n) / Math.log2(1 + most())),
    best = (value: string) =>
      p.all
        .filter((r) => r.factors[p.by] === value && r.picture && place(r) !== "ads")
        .sort(better)
        .slice(0, 3);
  return (
    <Show when={rows().length}>
      <figure class="compare stack" data-tone={tone(axes(p.all), p.by)}>
        <h3>{spoken(p.by)}</h3>
        <Bars
          full={1}
          items={rows().map((x) => ({
            id: x.value,
            label: spoken(x.value),
            value: far(x.times),
            says: <>{x.times < 10 ? x.times.toFixed(1) : Math.round(x.times)}×</>,
            note: (
              <>
                {many(x.posts, "post")}, {many(x.who, "brand")}
              </>
            ),
            dim: few(x),
          }))}
        >
          {(x) => (
            <span class="few">
              <For each={best(x.id)}>
                {(r) => (
                  <button
                    type="button"
                    aria-label={r.who}
                    data-tip={r.says ?? r.who}
                    onClick={() => p.onOpen(best(x.id), r)}
                  >
                    <Pic of={r} />
                  </button>
                )}
              </For>
            </span>
          )}
        </Bars>
        <figcaption>How its middle post did, against each account’s own usual</figcaption>
      </figure>
    </Show>
  );
}

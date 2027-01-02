// What a space has learned: one matrix of its factors, at three levels. Research is what everything starts from, execution
// is what's been made from it, and performance is how that did: the further right, the higher and the surer. They're all
// the same grid, so a square is in the same place at each, and one that's empty shows what's at the level before.
import { uiText } from "./lang.ts";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  FACTS,
  goalOf,
  judge,
  judgePosts,
  type Goal,
  type Guess,
  type Research,
  type Result,
} from "../sdk/edit/learned.ts";
import type { Video } from "../sdk/edit/review.ts";
import {
  changed,
  here,
  type Loaded,
  load,
  kind,
  newest,
  of,
  type Space,
  steady,
  still,
} from "./api.ts";
import {
  joined,
  arrange,
  axes,
  called,
  type Group,
  many,
  same,
  spoken,
  tone,
  type View,
  within,
} from "./arrange.ts";
import { Comment } from "./comment.tsx";
import { go } from "./main.tsx";
import { Accounts, Goal as Aim, looking, Watched } from "./setup.tsx";
import { Whom } from "./subject.tsx";
import { Adds } from "./adds.tsx";
import { suggest } from "./new.tsx";
import {
  better,
  everyone,
  Group as Posts,
  isOut,
  onPost,
  Pic,
  pic,
  titled,
  viewer,
} from "./posts.tsx";
import { Kinds, mix, Star } from "./kinds.tsx";
import {
  AppLogo,
  Button,
  dragged,
  Edge,
  Icon,
  IconButton,
  Listed,
  MatrixFrame,
  Names,
  Popover,
  Row,
  Section,
  Tag,
  yes,
} from "./parts.tsx";
import { Head } from "./space.tsx";

/** The levels, from the one everything starts from. */
const LAYERS = { research: "Research", creative: "Execution", results: "Performance" } as const;
const ORDER = Object.keys(LAYERS) as Layer[];
/** How a call looks. */
const LOOKS = { works: "good", not: "bad", early: undefined } as const;
type Layer = keyof typeof LAYERS;
type Made = { factors: Group; layer: "creative"; video: Video; from: Loaded };
/* what's been filtered stays as it was left, for each space */
const [views, setViews] = createSignal<Record<string, View>>({}),
  [fronts, setFronts] = createSignal<Record<string, Layer>>({});

export function Learning(p: { space: Space }) {
  const all = steady(
      async () => {
        const { space } = p;
        changed(space.name);
        const [known, brief, made] = await Promise.all([
          of(space.name, "learn"),
          of(space.name, "brief"),
          load([space]),
        ]);
        // another name for a value is that value
        const also = new Map(
            Object.entries(known.meanings).flatMap(([k, values]) =>
              Object.entries(values).flatMap(([v, { also }]) =>
                (also ?? "").split(";").map((a) => [`${k}=${a.trim().toLowerCase()}`, v] as const),
              ),
            ),
          ),
          plain = (at: Group): Group =>
            Object.fromEntries(
              Object.entries(at)
                .filter(([k]) => k !== "size" && k !== "identity")
                .map(([k, v]) => [k, also.get(`${k}=${v.toLowerCase()}`) ?? v]),
            ),
          on =
            <L extends Layer>(layer: L) =>
            <T extends { factors: Group }>(x: T) => ({ ...x, layer, factors: plain(x.factors) });
        return {
          ...known,
          asked: brief.examples.map((e) => ({ ...e, factors: plain(e.for) })),
          research: known.research.map(on("research")),
          results: known.results.map(on("results")),
          creative: made.flatMap((from) =>
            from.videos
              .filter((v) => newest(v) && kind(newest(v)!.file) !== "report")
              .map(
                (video): Made => ({
                  layer: "creative",
                  video,
                  from,
                  factors: plain({
                    ...video.versions.reduce(
                      (a, v) => ({ ...a, ...known.own[`${from.project.name}/${v.file}`] }),
                      {},
                    ),
                    ...from.project.factors,
                    ...video.factors,
                  }),
                }),
              ),
          ),
        };
      },
      () => p.space.name,
    ),
    [at, open] = createSignal<Group>(),
    [liked, setLiked] = createSignal(false),
    /** one thing at a time is up close: a square, or what's starred */
    setAt = (g?: Group) => {
      setLiked(false);
      open(g);
    };
  const every = createMemo(() => [...all().creative, ...all().results, ...all().research]),
    goal = () => goalOf(all().goal, all().ads?.accounts[0]?.currency),
    aimed = () => `${goal()!.say(goal()!.at)} ${goal()!.short}`,
    guess = createMemo(() => {
      const g = goal();
      return g && judge(all().results, g);
    });
  /** how it did: by the goal where ads ran, or else as posts, against what the account usually gets */
  const free = createMemo(() => all().posts?.length && judgePosts(all().posts!)),
    did = (g: Group): { g: Guess; says: string; from: string } | undefined => {
      const paid = guess()?.(g);
      if (paid?.ads)
        return {
          g: paid,
          says: goal()!.say(paid.at),
          from: `${goal()!.short}, from ${many(paid.ads, "video")}`,
        };
      const post = free() ? (free() as (at: Group) => Guess)(g) : undefined;
      return post?.ads
        ? {
            g: post,
            says: `${post.at.toFixed(1)}×`,
            from: `its account’s usual, from ${many(post.ads, "post")}`,
          }
        : undefined;
    };
  const sure = (g: Group) => {
    const is = did(g)?.g;
    return is && is.call !== "early";
  };
  /** At first, the two factors that say the most: on most of what there is, with values that come up again. */
  const first = (): View => {
      const a = axes(every()),
        worth = (name: string, values: string[]) => {
          const n = every().filter((x) => x.factors[name] !== undefined).length;
          // one that results already tell apart says the most of all
          return (
            n *
            (1 - values.length / Math.max(n, 1)) *
            (values.length > 8 ? 0.3 : 1) *
            (values.some((v) => sure({ [name]: v })) ? 3 : 1)
          );
        },
        two = a
          .filter((x) => !FACTS.includes(x.name))
          .sort((x, y) => worth(y.name, y.values) - worth(x.name, x.values))
          .slice(0, 2);
      return { off: a.filter((x) => !two.includes(x)).map((x) => x.name), hidden: {} };
    },
    view = () => views()[p.space.name] ?? first(),
    m = createMemo(() => arrange(every(), view(), true)),
    pairs = () => m().cells,
    tried = () => pairs().filter((c) => c.items.some((v) => v.layer !== "research")).length,
    pick = (g: Group) => setAt(same(at(), g) ? undefined : g);
  const has = (l: Layer, g: Group) =>
      (all()[l] as { factors: Group }[]).filter((x) => within(x.factors, g)),
    /** what others posted that has something to see, the best first */
    posts = (g: Group) => (has("research", g) as Research[]).filter((r) => r.picture).sort(better),
    who = (g: Group) => new Set((has("research", g) as Research[]).map((r) => r.who)).size;
  /** Takes a group of factors to Ideate, with what's been said of it or what each of them means. */
  const ideate = (g: Group, said?: string) => {
    suggest(
      Object.entries(g).map(([name, value]) => ({
        name,
        value,
        means: said || all().meanings[name]?.[value]?.means,
      })),
    );
    go(p.space.name, "~new", "~ideate");
  };
  /** Starts a project that tests it: one factor differs, against what this space makes most of already. */
  const test = (g: Group) => {
    const sides = Object.entries(g).map(([name, value]) => {
        const n = new Map<string, number>();
        for (const { factors } of all().creative)
          if (factors[name] && factors[name] !== value)
            n.set(factors[name], (n.get(factors[name]) ?? 0) + 1);
        return { name, value, usual: [...n].sort((a, b) => b[1] - a[1])[0]?.[0] };
      }),
      one = sides.find((s) => s.usual) ?? sides[0],
      rest = sides.filter((s) => s !== one).map((s) => `${s.name}: ${s.value}`);
    suggest([
      {
        name: one.name,
        value: joined(", ", one.value, one.usual),
        means: joined(
          "\n",
          `Does ${one.value} do better than ${one.usual ?? "what we usually do"} as the ${one.name}? Everything but the ${one.name} stays the same.`,
          all().meanings[one.name]?.[one.value]?.means,
          rest.length && `In all of them, ${rest.join(", ")}.`,
        ),
      },
    ]);
    go(p.space.name, "~new");
  };
  /** What others do that hasn't been tried here, in a row and a column that aren't known to fail. */
  const tries = createMemo(() => {
    const g = guess(),
      fails = (w: Group) =>
        !!g &&
        Object.entries(w).some(([k, v]) => g({ [k]: v }).ads > 2 && g({ [k]: v }).sure < 0.35);
    return pairs()
      .filter(
        (c) => Object.keys(c.where).length > 1 && !c.items.some((v) => v.layer !== "research"),
      )
      .filter((c) => who(c.where) > 1 && !fails(c.where))
      .sort((a, b) => who(b.where) - who(a.where))
      .slice(0, 2);
  });
  const best = () => {
    const x = [
      ...pairs().map((c) => c.where),
      ...m().axes.flatMap((a) => a.values.map((v): Group => ({ [a.name]: v }))),
    ]
      .flatMap((where) => {
        const x = did(where);
        return x?.g.call === "works" ? [{ where, ...x }] : [];
      })
      .sort((a, b) => b.g.sure - a.g.sure)[0];
    return x && `${x.says} ${x.from.split(",")[0]} at best`;
  };
  const waiting = () => all().proposed.research.length,
    /** whether a level has something to show */
    any = (l: Layer) =>
      l === "results" ? all().results.length + (all().posts?.length ?? 0) > 0 : all()[l].length > 0,
    /** and whether what's on it can be told apart by anything yet */
    laid = () => m().column !== undefined,
    /** the highest level with something on it that's worth looking at first */
    front = (): Layer =>
      fronts()[p.space.name] ??
      (any("results") ? "results" : any("creative") && laid() ? "creative" : "research"),
    /** what a level comes to, in a line */
    comes = (l: Layer): string => {
      if (l === "research") {
        if (looking(p.space)) return "Looking now";
        const n = new Set(all().research.map((r) => r.who)).size;
        return any(l)
          ? `${many(all().research.length, "post")} from ${many(n, "brand")}`
          : waiting()
            ? `${many(waiting(), "post")} to look through`
            : "Start here";
      }
      if (l === "creative")
        return any(l)
          ? laid()
            ? `${tried()} of ${many(pairs().length, "square")} tried`
            : many(all().creative.length, "video")
          : "Opens with your first video";
      if (any(l)) return best() ?? (goal() ? "Too early to call a winner" : "Say what counts");
      return any("creative")
        ? goal()
          ? "Waiting for results"
          : "Say what counts"
        : "Opens once something runs";
    },
    shut = (l: Layer) =>
      !any(l) && (l === "creative" ? !any("research") : l === "results" && !any("creative"));
  /** The picture on a square of a level: the best post of others, or the newest video made here. */
  const shows = (l: Layer, g: Group) => {
    if (l === "research") {
      const top = posts(g)[0];
      return top && pic(top);
    }
    const x = (has("creative", g) as Made[]).at(-1);
    return x && still(x.from, x.video);
  };
  const Square = (c: { where: Group; area: string }) => {
    const l = front(),
      x = () => (l === "results" ? did(c.where) : undefined),
      n = () => (l === "research" ? who(c.where) : has(l, c.where).length),
      on = () => (l === "results" ? !!x() : n() > 0),
      /** what's on it, or else what's at the level before, faintly */
      picture = () =>
        l !== "results" && on()
          ? shows(l, c.where)
          : l === "creative"
            ? shows("research", c.where)
            : l === "results"
              ? shows("creative", c.where)
              : undefined,
      says = () =>
        x()
          ? { works: "Works", not: "Doesn’t", early: "Not sure yet" }[x()!.g.call]
          : on()
            ? many(n(), l === "research" ? "brand" : "video")
            : "",
      next = () => l === "creative" && tries().some((t) => same(t.where, c.where));
    return (
      <button
        type="button"
        class={[
          "square",
          {
            early: x()?.g.call === "early",
            ours: !x() && on(),
            through: !on() && !!picture(),
          },
        ]}
        data-tone={x() && LOOKS[x()!.g.call]}
        data-in={at() && Object.keys(at()!).length > 0 && within(c.where, at()!) ? "" : undefined}
        style={{ "grid-area": c.area }}
        aria-pressed={yes(same(at(), c.where))}
        aria-label={`${Object.values(c.where).map(spoken).join(", ")}: ${joined(" ", x()?.says, says() || "nothing yet")}`}
        onClick={() => pick(c.where)}
      >
        <Show when={picture()}>{(src) => <img src={src()} alt="" loading="lazy" />}</Show>
        <Show when={x()}>{(d) => <b>{d().says}</b>}</Show>
        {on() && <small>{says()}</small>}
        {next() && <em>{uiText("Try this")}</em>}
      </button>
    );
  };
  const sorts = createMemo(() => axes(everyone(all()))),
    { look, Viewer } = viewer(p.space, all),
    /** the posts somebody starred, whether or not they're on the matrix */
    references = () => {
      const known = [...everyone(all()), ...all().left.research, ...all().loose];
      return all().liked.flatMap(
        (x) => (x.kind === "reference" && known.find((r) => r.id === x.title)) || [],
      );
    };
  const names = () =>
    all().creative.map((c): [string, string] => [
      `${c.from.project.name}/${newest(c.video)!.file}`,
      [
        c.from.project.title,
        ...Object.entries(c.video.factors)
          .filter(([k]) => k !== "size")
          .map(([, v]) => spoken(v)),
      ].join(", "),
    ]);
  return (
    <div class="scroll" onContextMenu={onPost(p.space, all)}>
      <Head space={p.space} tab="~learning" />
      <Viewer />
      <div class={["learning", { open: !!at() || liked() }]} style={dragged("close")}>
        <div class="levels">
          <nav aria-label={uiText("Levels")}>
            <For each={ORDER}>
              {(l, n) => (
                <button
                  type="button"
                  class={{ shut: shut(l) }}
                  style={{ "--up": n() }}
                  aria-current={front() === l ? "true" : undefined}
                  onClick={() => {
                    setAt();
                    setFronts((x) => ({ ...x, [p.space.name]: l }));
                  }}
                >
                  <b class="across">
                    {LAYERS[l]}
                    {shut(l) && <Icon name="lock" />}
                  </b>
                  <small class="cut">{comes(l)}</small>
                </button>
              )}
            </For>
            <Tools of={front()} />
          </nav>
          <For each={[front()]}>
            {(l) => (
              <section aria-label={LAYERS[l]}>
                {(any(l) || l === "creative" ? laid() : false) ? (
                  <MatrixFrame
                    arranged={m()}
                    view={view()}
                    onView={(v) => {
                      setAt();
                      setViews((x) => ({ ...x, [p.space.name]: v }));
                    }}
                    value={at()}
                    onChange={setAt}
                    room={[104, 96, 72]}
                    note={(name, value) => all().meanings[name]?.[value]?.means}
                  >
                    <For each={pairs()}>{(c) => <Square where={c.where} area={c.area} />}</For>
                  </MatrixFrame>
                ) : (
                  <Begin of={l} />
                )}
              </section>
            )}
          </For>
        </div>
        {(at() || liked()) && (
          <Edge
            label={uiText("Width of what’s up close")}
            before={2}
            makes={[undefined, "close"]}
          />
        )}
        <Show when={at()}>{(g) => <Close where={g()} />}</Show>
        {liked() && <Starred />}
      </div>
    </div>
  );

  /** What a level goes by, to look at or change. While it's still asked for at the level, it isn't here too. */
  function Tools(t: { of: Layer }) {
    return (
      <span class="does">
        <Show when={!here().guest}>
          <Show when={t.of === "research" && any("research")}>
            <Adds space={p.space}>
              {(says, look) => <Button onClick={look}>{says} to add</Button>}
            </Adds>
            <Popover
              class="watching"
              button={(id) => (
                <Button
                  kind="ghost"
                  class="who"
                  popovertarget={id}
                  data-tip={uiText("Who’s watched")}
                >
                  <For each={(p.space.watching ?? []).slice(0, 4)}>
                    {(w) => <Whom space={p.space} of={w} />}
                  </For>
                  <Icon name="plus" />
                </Button>
              )}
            >
              <Watched watch={all().watch} space={p.space} />
            </Popover>
          </Show>
          <Show when={t.of === "results" && any("results")}>
            <Popover
              class="aiming"
              button={(id) => (
                <Button kind="ghost" icon="target" popovertarget={id}>
                  {goal() ? aimed() : "Say what counts"}
                </Button>
              )}
            >
              <Aim goal={all().goal} space={p.space} />
            </Popover>
            <Show when={here().apps}>
              <Popover
                class="watching"
                button={(id) => (
                  <IconButton icon="plug" label={uiText("Where they run")} popovertarget={id} />
                )}
              >
                <Accounts is={all().ads!} space={p.space} videos={names()} />
              </Popover>
            </Show>
          </Show>
          <Show when={all().liked.length}>
            <IconButton
              icon="star"
              label={`Starred, ${all().liked.length}`}
              value={liked()}
              onClick={() => {
                const was = liked();
                setAt();
                setLiked(!was);
              }}
            />
          </Show>
        </Show>
      </span>
    );
  }
  /** A level with nothing to lay out yet: what it's for, over the grid it'll be, and the one thing it needs. */
  function Begin(b: { of: Layer }) {
    const Card = (c: { title: string; says?: JSX.Element; children?: JSX.Element }) => (
      <div class="card stack">
        <h2 class="title">{c.title}</h2>
        {c.says && <p class="line">{c.says}</p>}
        <Show when={!here().guest}>{c.children}</Show>
      </div>
    );
    /** the grid as it'll be: with what's waiting to go on it, where there is any, or what's at the level before */
    const ghosts = (): (string | undefined)[] => {
      const from =
        b.of === "research"
          ? all().proposed.research.flatMap((r) => (r.picture ? [pic(r)] : []))
          : all().creative.flatMap((x) => still(x.from, x.video) ?? []);
      // a picture is there once, and the rest of the grid stays open
      return Array.from({ length: 24 }, (_, i) => from[i]);
    };
    return (
      <div class={["begin middle", { moving: b.of === "research" && looking(p.space) }]}>
        <div aria-hidden="true">
          <For each={ghosts()}>{(src) => <i>{src && <img src={src} alt="" />}</i>}</For>
        </div>
        <Show when={b.of === "research"}>
          {waiting() && !looking(p.space) ? (
            <Adds space={p.space}>
              {(says, look, every) => (
                <Card
                  title={`${many(waiting(), "post")} found`}
                  says={`Keep the ones worth learning from. They come with ${says.split(" and ")[1] ?? "what they have in common"}, which become the rows and columns here.`}
                >
                  <span class="does">
                    <Button kind="main" onClick={look}>
                      Look through
                    </Button>
                    <Button kind="ghost" onClick={every}>
                      Keep them all
                    </Button>
                  </span>
                </Card>
              )}
            </Adds>
          ) : (
            <Card
              title={looking(p.space) ? "Reading what they run" : "Who do you want to learn from?"}
              says={
                looking(p.space)
                  ? undefined
                  : "Name a competitor, or anyone whose videos you admire. raea reads what they run and sorts it by what it has in common."
              }
            >
              <Watched watch={all().watch} space={p.space} />
            </Card>
          )}
        </Show>
        <Show when={b.of === "creative"}>
          <Card
            title={any("creative") ? "Make another version" : "Make the first one"}
            says={
              any("creative")
                ? "Change one thing, like the opening or the offer. Each thing you change becomes a row or a column here."
                : "Every version you make takes a square here, by what’s different about it."
            }
          >
            <Button kind="main" onClick={() => go(p.space.name, "~new")}>
              {uiText("New project")}
            </Button>
          </Card>
        </Show>
        <Show when={b.of === "results"}>
          <Card
            title={goal() ? "Where do they run?" : "What does working mean here?"}
            says={
              goal()
                ? `Then every square is judged by ${aimed()}.`
                : "Pick the one number that matters most. Every square is judged by it."
            }
          >
            {goal() ? (
              here().apps ? (
                <Accounts is={all().ads!} space={p.space} videos={names()} />
              ) : (
                <p class="line">
                  Put what your ads did in <b>results.csv</b>, in this space’s folder.
                </p>
              )
            ) : (
              <Aim goal={all().goal} space={p.space} />
            )}
          </Card>
        </Show>
      </div>
    );
  }
  /** What people here starred, to make more like it. */
  function Starred() {
    return (
      <aside class="liked stack" aria-label={uiText("Starred")} data-size="close">
        <header>
          <h2>{uiText("Starred")}</h2>
          <IconButton icon="close" label={uiText("Close")} onClick={() => setAt()} />
        </header>
        <div class="stack">
          <For
            each={all().liked.filter((x) => x.kind !== "reference")}
            keyed={(x) => `${x.kind}/${x.project}/${x.title}`}
          >
            {(x) => (
              <Kinds
                is={x().kind}
                star={
                  <Star
                    space={p.space}
                    known={all()}
                    is={x().kind}
                    what={[x().project, x().title]}
                  />
                }
              >
                {x().project && <h3>{x().title}</h3>}
                {x().text && <p class="line">{x().text}</p>}
                <span class="mix">
                  <Names
                    of={called(x().factors, every().length ? m().axes : sorts())}
                    all={every().length ? m().axes : sorts()}
                  />
                </span>
                <footer>
                  <Button
                    onClick={() =>
                      x().project ? go(p.space.name, x().project) : setAt(x().factors)
                    }
                  >
                    {x().project ? "See the report" : "See what’s known"}
                  </Button>
                  <Button
                    kind="ghost"
                    onClick={() =>
                      ideate(x().factors, x().project && joined(". ", x().title, x().text))
                    }
                  >
                    Talk it through
                  </Button>
                </footer>
              </Kinds>
            )}
          </For>
        </div>
        <Show when={references().length}>
          <Posts
            space={p.space}
            title={uiText("References")}
            of={references()}
            all={everyone(all())}
            out={(r) => isOut(all(), r)}
            onOpen={(r) => look(references(), r)}
          />
        </Show>
      </aside>
    );
  }

  /** One square, a row, or everything, up close: the strongest first. */
  function Close(c: { where: Group }) {
    const { look, Viewer } = viewer(p.space, all, () => all().research),
      g = () => guess()?.(c.where),
      made = () => has("creative", c.where) as Made[],
      others = () => posts(c.where),
      asked = () => all().asked.filter((e) => within(e.factors, c.where)),
      /** its videos as ads, the best first; one that has sold nothing says so */
      ads = () =>
        (has("results", c.where) as Result[])
          .flatMap((r) => {
            const n = goal()!.of(r);
            if (!n) return [];
            const [got, from] = n,
              x = got ? (goal()!.low ? from / got : got / from) : undefined;
            return {
              ...r,
              by: x === undefined ? Number.NEGATIVE_INFINITY : goal()!.low ? -x : x,
              says: x === undefined ? "None yet" : goal()!.say(x),
            };
          })
          .sort((a, b) => b.by - a.by)
          .slice(0, 12),
      names = () => called(c.where, m().axes),
      posted = () =>
        (all().posts ?? [])
          .filter((x) => within(x.factors, c.where))
          .sort((a, b) => (b.times ?? 0) - (a.times ?? 0)),
      /** what can still go with it: only values that something here has together with it */
      more = () => {
        const has = every().filter((x) => within(x.factors, c.where));
        return m()
          .axes.filter((a) => !(a.name in c.where))
          .map((a) => ({
            ...a,
            values: a.values.filter((v) => has.some((x) => x.factors[a.name] === v)),
          }))
          .filter((a) => a.values.length);
      },
      means = () => {
        const [only, more] = names();
        return only && !more && all().meanings[only.name]?.[only.value]?.means;
      };
    return (
      <aside class="stack" aria-label={uiText("Up close")} data-size="close">
        <header>
          {names().length ? (
            <span class="mix">
              <Names
                of={names()}
                all={m().axes}
                onRemove={(name) => {
                  const { [name]: _, ...left } = c.where;
                  setAt(Object.keys(left).length ? left : undefined);
                }}
              />
              <Show when={more().length}>
                <Popover
                  button={(id) => (
                    <IconButton icon="plus" label={uiText("Add a factor")} popovertarget={id} />
                  )}
                >
                  <div class="more stack">
                    <For each={more()}>
                      {(a) => (
                        <section>
                          <h3>{a.name}</h3>
                          <div class="mix">
                            <For each={a.values}>
                              {(v) => (
                                <Tag
                                  tone={tone(m().axes, a.name)}
                                  onClick={(e) => {
                                    e.currentTarget
                                      .closest<HTMLElement>("[popover]")
                                      ?.hidePopover();
                                    setAt({ ...c.where, [a.name]: v });
                                  }}
                                >
                                  {spoken(v)}
                                </Tag>
                              )}
                            </For>
                          </div>
                        </section>
                      )}
                    </For>
                  </div>
                </Popover>
              </Show>
            </span>
          ) : (
            <h2>{uiText("Everything")}</h2>
          )}
          {names().length > 0 && (
            <Star space={p.space} known={all()} is="pattern" what={mix(c.where)} bare />
          )}
          <IconButton icon="close" label={uiText("Close")} onClick={() => setAt()} />
        </header>
        {means() && <p>{means()}</p>}
        <Show when={g()?.ads ? g() : undefined}>
          {(x) => (
            <Section title={`${goal()!.say(x().at)} ${goal()!.short}`}>
              <Bar goal={goal()!} guess={x()} />
              <small>
                {many(x().ads, "video")}, for a goal of {goal()!.say(goal()!.at)}
              </small>
            </Section>
          )}
        </Show>
        <Show when={goal() && has("results", c.where).length}>
          <Section title={uiText("Performance")} count={has("results", c.where).length}>
            <For each={ads()}>
              {(r) => (
                <Row
                  title={r.name}
                  note={joined(" on ", r.runs && many(r.runs, "ad"), r.factors.network)}
                >
                  <span class="did">{r.says}</span>
                </Row>
              )}
            </For>
          </Section>
        </Show>
        <Show when={posted().length}>
          <Section title={uiText("Performance as posts")} count={posted().length}>
            <Show when={!g()?.ads && did(c.where)}>
              {(x) => (
                <p>
                  {x().says} {x().from}.{" "}
                  {x().g.call === "early" ? "That’s too few to be sure." : ""}
                </p>
              )}
            </Show>
            <For each={posted().slice(0, 12)}>
              {(x) => (
                <Row
                  lead={<AppLogo of={x.on} />}
                  title={x.text || x.on}
                  note={x.says}
                  words={{ open: uiText("Open the post") }}
                  onOpen={() => window.open(x.url, "_blank", "noopener")}
                />
              )}
            </For>
          </Section>
        </Show>
        <Listed title={uiText("Execution")} of={made()} counted class="works">
          {(x) => (
            <button
              type="button"
              data-tip={x().from.project.title}
              onClick={() => go(p.space.name, x().from.project.name, x().video.id)}
            >
              <img src={still(x().from, x().video)} alt="" />
              {x().video.standing === "approved" && <Icon name="check" />}
            </button>
          )}
        </Listed>
        <Listed title={uiText("What people asked for")} of={asked()} counted class="" most={6}>
          {(e) => (
            <div class="asked">
              <Comment who={e().who} text={e().text} />
              <p>{e().did.at(-1)}</p>
            </div>
          )}
        </Listed>
        <Listed title={uiText("Research")} of={others()} counted class="works">
          {(r) => (
            <figure>
              <button
                type="button"
                aria-label={`Open ${titled(r())}`}
                onClick={() => look(others(), r())}
              >
                <Pic of={r()} />
              </button>
              <figcaption>
                <b class="cut">{r().who}</b>
                {r().says}
              </figcaption>
            </figure>
          )}
        </Listed>
        <For each={m().axes.filter((a) => !(a.name in c.where))}>
          {(a) => {
            const lines = () =>
                a.values
                  .map((v) => {
                    const where = { ...c.where, [a.name]: v };
                    return {
                      v,
                      where,
                      g: guess()?.(where),
                      made: has("creative", where).length,
                      others: who(where),
                    };
                  })
                  .filter((l) => l.g?.ads || l.made || l.others)
                  .sort(
                    (x, y) =>
                      (y.g?.ads ? y.g.sure : -1) - (x.g?.ads ? x.g.sure : -1) ||
                      y.made - x.made ||
                      y.others - x.others,
                  ),
              most = () => Math.max(1, ...lines().map((l) => Math.max(l.made, l.others))),
              wide = (n: number) => ({ width: `${(n / most()) * 100}%` });
            return (
              <Show when={lines().length > 1 && (most() > 1 || lines()[0].g?.ads)}>
                <Section title={a.name} class="split" data-tone={tone(m().axes, a.name)}>
                  <For each={lines()}>
                    {(l) => (
                      <button
                        type="button"
                        title={joined(
                          ", ",
                          l.made && `${l.made} made here`,
                          l.others &&
                            `${l.others} ${l.others === 1 ? "company runs" : "companies run"} it`,
                        )}
                        onClick={() => setAt(l.where)}
                      >
                        <span class="cut">{spoken(l.v)}</span>
                        <Show
                          when={l.g?.ads}
                          fallback={
                            <>
                              <span class="many stack">
                                {!!l.made && <i style={wide(l.made)} />}
                                {!!l.others && <i class="others" style={wide(l.others)} />}
                              </span>
                              <small>{l.made || l.others}</small>
                            </>
                          }
                        >
                          <Bar goal={goal()!} guess={l.g!} />
                          <small>{goal()!.say(l.g!.at)}</small>
                        </Show>
                      </button>
                    )}
                  </For>
                </Section>
              </Show>
            );
          }}
        </For>
        <Viewer />
        <Show when={names().length}>
          <span class="does">
            <Button kind="main" onClick={() => test(c.where)}>
              Make this
            </Button>
            <Button kind="ghost" onClick={() => ideate(c.where)}>
              Talk it through
            </Button>
          </span>
        </Show>
      </aside>
    );
  }
}
/** Against the goal, which is the line in the middle: to the right of it is better, and gray isn't certain yet. */
const Bar = (p: { goal: Goal; guess: Guess }) => {
  const far = () => {
    const x = Math.log(p.goal.low ? p.goal.at / p.guess.at : p.guess.at / p.goal.at);
    return Math.max(-1, Math.min(1, x)) * 50;
  };
  return (
    <span class="bar" data-tone={LOOKS[p.guess.call]} aria-hidden="true">
      <i style={{ left: `${50 + Math.min(0, far())}%`, width: `${Math.abs(far())}%` }} />
    </span>
  );
};

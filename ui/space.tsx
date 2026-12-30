// A space: its projects as stories along the top, then whose turn it is, then what happened, newest first.
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import {
  act as change,
  ask,
  busy,
  face,
  file,
  here,
  lately,
  leave,
  type Loaded,
  load,
  newest,
  placed,
  type Space,
  steady,
  still,
  stop,
  workOn,
  counted,
  toRead,
  unread,
} from "./api.ts";
import { day, days, flipped, many, STANDS, summary } from "./arrange.ts";
import { Look, Subject } from "./subject.tsx";
import { go, logo, newSpace } from "./main.tsx";
import { works } from "./ai.tsx";
import {
  None,
  act,
  agentOf,
  Button,
  Cat,
  Chip,
  choices,
  Face,
  Icon,
  IconButton,
  type IconName,
  Logo,
  Part,
  person,
  Row,
  Seg,
  Sheet,
  Tag,
  type Tone,
  Top,
} from "./parts.tsx";
import { archive, dueIn, pressing } from "./project.tsx";
import { says as startsWhen, Lead } from "./starts.tsx";
import { Timeline } from "./timeline.tsx";
import { Theirs } from "./screens.tsx";

const TABS = {
  "": ["Projects", "clapper"],
  "~learning": ["Learning", "grid"],
  "~assets": ["Assets", "folder"],
};
/** The top of a space, the same on each of its pages: whose it is, where you are in it, and what that page can do. */
export const Head = (p: { space?: Space; tab?: string; children?: JSX.Element }) => (
  <Top
    title={p.space?.title ?? "All projects"}
    logo={
      <Logo
        src={p.space ? logo(p.space) : here().logo && file(here().logo!)}
        name={p.space?.title ?? here().name}
      />
    }
    onTitle={p.space && (() => go(p.space!.name, "~about"))}
    about={p.space && `About ${p.space.title}`}
    tabs={
      p.space && (
        <Seg
          name={p.space.title}
          at={p.tab ?? ""}
          onPick={(t) => (t ? go(p.space!.name, t) : go(p.space!.name))}
          of={Object.entries(TABS).map(([is, [says, icon]]) => ({
            is,
            says,
            icon: icon as IconName,
          }))}
        />
      )
    }
  >
    {p.children}
  </Top>
);

/** How something stands, in a word or two on its own colour. */
type Sign = { tone: Tone; says: string };
const jobOf = (l: Loaded) => workOn(l.space.name, l.project.name);
/** How a project stands, the most pressing thing first. */
function signOf(l: Loaded): Sign | undefined {
  const n = l.project.due ? -days(day(l.project.due)) : 0,
    is = summary(l.videos),
    { step, done, asked } = placed(l);
  if (jobOf(l)?.state === "failed") return { tone: "bad", says: "Couldn’t finish" };
  if (asked) return { tone: "soon", says: "Question" };
  if (done) return { tone: "good", says: "Done" };
  if (is.standing === "approved" && !step) return { tone: "good", says: "Approved" };
  if (n > 0) return { tone: "bad", says: `${many(n, "day")} late` };
  if (busy(jobOf(l))) return;
  if (step && step.by !== "raea" && is.standing !== "changes")
    return { tone: step.by === here().person ? "you" : "calm", says: step.says };
  if (is.standing === "review") return { tone: "you", says: is.text };
  if (is.standing === "changes") return { tone: "calm", says: is.text };
}
type Need = {
  l: Loaded;
  kind: "fix" | "ask" | "read" | "review" | "change" | "start" | "on";
  says: string;
  does: string;
};
/** What the button that hands a project on says: what happens next. */
export const onward = (l: { stage: Loaded["stage"] }) => {
  const { step, next } = placed(l);
  if (l.stage.posting) return "Post";
  if (step?.by === "send") return "Mark as sent";
  if (!next) return "Finish";
  if (next.by === "client") return "Send to them";
  return ["raea", "send"].includes(next.by) ? next.title : `Hand to ${person(next.by).name}`;
};
/** How many days a report is news to whoever doesn't have to do anything with it. */
const NEWS = 14,
  made = (l: Loaded) => l.log.find((e) => e.id === toRead(l)?.id)?.when;
/** What a project needs of a person now. */
export function needs(l: Loaded): Need[] {
  const out: Need[] = [],
    add = (kind: Need["kind"], says: string, does: string) => out.push({ l, kind, says, does });
  if (l.project.archived) return out;
  const job = jobOf(l),
    { step, done, mine, asked } = placed(l),
    ready = l.videos.filter((v) => v.standing === "review"),
    open = l.notes.filter((n) => !n.answers.length).length;
  if (job?.state === "failed")
    add("fix", job.said.split("\n").filter(Boolean).at(-1) ?? "It couldn’t finish.", "Try again");
  if (asked) {
    const more = l.stage.asks.filter((a) => !a.answer).length - 1;
    add("ask", `${asked.text.replace(/[*`]/g, "")}${more ? ` And ${more} more.` : ""}`, "Answer");
  }
  // a report is for everybody, whoever's turn it is, while it's news
  const report = unread(l) && toRead(l);
  if (report && (mine || days(Date.parse(made(l) ?? "")) > -NEWS)) {
    add("read", mine && ready.length ? "It waits for your say" : "For you to read", "Read");
    return out;
  }
  // it's somebody else's turn, or nobody's any more
  if (done || (step && step.by !== "raea" && !mine)) return out;
  if (ready.length)
    add(
      "review",
      toRead(l) ? "Read, and waits for your say" : `${counted(ready)} to check`,
      toRead(l) ? "Decide" : "Review",
    );
  if (busy(job) || job?.state === "failed") return out;
  if (asked) return out;
  if (open) add("change", `${many(open, "comment")} nobody has answered`, "Make the changes");
  else if (mine && !ready.length) add("on", step!.says, onward(l));
  if (!mine && !l.videos.some((v) => v.versions.length))
    add("start", "Nothing has been made yet", "Start");
  return out;
}

export type Pick = { q: string; on: string[] };
type Chip = { id: string; name: string; who?: string; hit: (l: Loaded) => boolean };
/** Only the filters that would leave something in, and some of it out. */
function chipsFor(all: Loaded[]): Chip[][] {
  const some = (l: Chip[]) =>
      l.filter((c) => {
        const n = all.filter(c.hit).length;
        return n > 0 && n < all.length;
      }),
    people = [
      ...new Set(all.flatMap((l) => l.log.filter((e) => e.by === "person").map((e) => e.who))),
    ];
  return [
    some([
      { id: "k:read", name: "Reports", hit: (l) => !!toRead(l) },
      { id: "k:unread", name: "Unread", hit: unread },
    ]),
    some([
      ...(["review", "changes", "changing", "approved"] as const).map((s) => ({
        id: `s:${s}`,
        name: STANDS[s],
        hit: (l: Loaded) => l.videos.some((v) => v.standing === s),
      })),
      { id: "s:archived", name: "Archived", hit: (l) => l.project.archived },
    ]),
    some(
      people.map((who) => ({
        id: `w:${who}`,
        name: person(who).name,
        who,
        hit: (l) => l.log.some((e) => e.who === who && e.by === "person"),
      })),
    ),
  ].filter((g) => g.length);
}
const has = (q: string, ...said: (string | undefined)[]) => {
  const s = said.join(" ").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => s.includes(w));
};
/** One of each kind of filter that's on, and every word of the search. */
const passes = (l: Loaded, pick: Pick, chips: Chip[][]) =>
  chips.every((g) => {
    const on = g.filter((c) => pick.on.includes(c.id));
    return !on.length || on.some((c) => c.hit(l));
  }) && has(pick.q, l.project.title, l.project.text, l.space.title, ...l.notes.map((n) => n.text));

/** Two buttons, each of which opens where it stands: one into a search, the other into the filters. */
function Sift(p: { pick: Pick; chips: Chip[][]; onPick: (x: Pick) => void }) {
  const [look, setLook] = createSignal(false),
    [open, setOpen] = createSignal(false);
  let box!: HTMLInputElement;
  const shut = () => {
    setLook(false);
    p.onPick({ ...p.pick, q: "" });
  };
  return (
    <div class="sift across">
      <span class={["look", { on: look() }]}>
        <IconButton
          icon="search"
          name="Search here"
          onClick={() => {
            setLook(true);
            requestAnimationFrame(() => box.focus());
          }}
        />
        <input
          ref={box}
          aria-label="Search projects"
          autocomplete="off"
          tabindex={look() ? 0 : -1}
          value={p.pick.q}
          onInput={(e) => p.onPick({ ...p.pick, q: e.currentTarget.value })}
          onKeyDown={(e) => e.key === "Escape" && shut()}
          onBlur={() => !p.pick.q && setLook(false)}
        />
        {look() && <IconButton icon="close" name="Close search" onClick={shut} />}
      </span>
      {p.chips.length > 0 && (
        <IconButton icon="filter" name="Filter" on={open()} onClick={() => setOpen(!open())} />
      )}
      {/* what's on stays in view when the filters close, so nothing is ever hidden without saying so */}
      <For each={p.chips}>
        {(g) => (
          <span class="chips">
            <For each={g.filter((c) => open() || p.pick.on.includes(c.id))} keyed={(c) => c.id}>
              {(c) => (
                <Chip
                  on={p.pick.on.includes(c().id)}
                  onPick={() => p.onPick({ ...p.pick, on: flipped(p.pick.on, c().id) })}
                >
                  {c().who && <Face who={c().who!} />}
                  {c().name}
                </Chip>
              )}
            </For>
          </span>
        )}
      </For>
    </div>
  );
}

const RANK = { unmade: 0, review: 1, changes: 1, changing: 2, approved: 4 };
export function Projects(p: { spaces: Space[]; one?: boolean }) {
  const all = steady(
      () => load(p.spaces),
      () => p.spaces.map((s) => s.name).join("/"),
    ),
    [pick, setPick] = createSignal<Pick>({ q: "", on: [] }),
    [old, setOld] = createSignal(false),
    chips = createMemo(() => chipsFor(all())),
    narrowed = () => !!pick().q.trim() || pick().on.length > 0,
    sorted = createMemo(() =>
      [...all()].sort(
        (a, b) => RANK[summary(a.videos).standing] - RANK[summary(b.videos).standing],
      ),
    ),
    kept = () => sorted().filter((l) => l.project.archived),
    shown = () =>
      sorted().filter((l) => (narrowed() ? passes(l, pick(), chips()) : !l.project.archived)),
    mine = () => shown().flatMap(needs),
    theirs = () => shown().filter((l) => busy(jobOf(l))),
    /** whoever else has something waiting */
    others = () =>
      shown().filter((l) => {
        const { step, mine } = placed(l);
        return !l.project.archived && !!step && !mine && step.by !== "raea" && !busy(jobOf(l));
      }),
    names = () => p.spaces.map((s) => s.name),
    /** what runs that isn't a project */
    runs = () =>
      here().jobs.filter(
        (j) => busy(j) && RUNS[j.args[0]] && (!p.one || names().includes(j.space)) && !narrowed(),
      ),
    /** what starts work by itself: a day, or something that happens in an app */
    waits = () =>
      here().starts.filter((s) => (s.every || s.from) && names().includes(s.space) && !narrowed());
  return (
    <div class="scroll">
      <Head space={p.one ? p.spaces[0] : undefined} />
      {all().length > 0 && <Sift pick={pick()} chips={chips()} onPick={setPick} />}
      <Show when={!all().length}>
        {p.one || here().spaces.length ? (
          !p.one && <None>Nothing’s been made yet. Open a space to start its first project.</None>
        ) : !here().admin || works() ? (
          <None
            does={
              <Button kind="main" icon="plus" onClick={newSpace}>
                New space
              </Button>
            }
          >
            Start with a space: somewhere for one brand’s projects, its files and what works for it.
          </None>
        ) : (
          <None
            does={
              <Button kind="main" onClick={() => go("~settings", "ai")}>
                Choose an AI
              </Button>
            }
          >
            First, who does the work: the Claude, ChatGPT or Gemini you already pay for, or a free
            one.
          </None>
        )}
      </Show>
      <section class="stories" aria-label="Projects">
        <Show when={p.one && !narrowed()}>
          <button type="button" class="story new" onClick={() => go(p.spaces[0].name, "~new")}>
            {/* what was made last looks out from behind it */}
            <For each={sorted().slice(0, 2)}>
              {(l) => (
                <Show when={still(l, face(l))}>
                  <img src={still(l, face(l))} alt="" />
                </Show>
              )}
            </For>
            <span class="middle">
              <Icon name="plus" />
            </span>
            New project
          </button>
        </Show>
        <For each={shown()} keyed={(l) => l.id}>
          {(l) => <Story l={l()} whose={!p.one} />}
        </For>
        <Show when={!narrowed() && kept().length}>
          <button type="button" class="story kept" onClick={() => setOld(true)}>
            <span>
              <For each={kept().slice(0, 3)}>
                {(l, i) => (
                  <i style={{ "--i": i(), "--n": Math.min(3, kept().length) }}>
                    {still(l, face(l)) ? (
                      <img src={still(l, face(l))} alt="" />
                    ) : (
                      <Subject l={l} small />
                    )}
                  </i>
                )}
              </For>
            </span>
            <span>
              Archive <small>{kept().length}</small>
            </span>
          </button>
        </Show>
      </section>
      <Show when={p.one && !all().length}>
        <None>
          Say what you’d like made, and raea makes it. It shows up here when it’s ready to look at.
        </None>
      </Show>
      <Show when={all().length}>
        <div class="desk">
          <section class="card" aria-label="Actions">
            <h2>
              Actions
              {mine().length > 0 && <small>{mine().length}</small>}
            </h2>
            <For
              each={mine()}
              keyed={(n) => n.l.id + n.kind}
              fallback={<p>{narrowed() ? "Nothing matches." : "Nothing needs you right now."}</p>}
            >
              {(n) => <Turn n={n()} whose={!p.one} />}
            </For>
            <Show when={theirs().length + others().length + runs().length + waits().length}>
              <h2>Waiting</h2>
              <For each={theirs()} keyed={(l) => l.id}>
                {(l) => (
                  <On
                    l={l()}
                    whose={!p.one}
                    who={agentOf(l().id).name}
                    does={
                      /ing$/.test(placed(l()).step?.says ?? "")
                        ? `is ${placed(l()).step!.says.toLowerCase()}`
                        : "is working"
                    }
                    says={lately(jobOf(l()))}
                  >
                    <Cat of={l().id} live />
                  </On>
                )}
              </For>
              <For each={others()} keyed={(l) => l.id}>
                {(l) => {
                  const n = () => l().videos.filter((v) => v.standing === "review");
                  return (
                    <On
                      l={l()}
                      whose={!p.one}
                      who={person(placed(l()).step!.by).name}
                      does={n().length ? `will review ${counted(n())}` : "will decide what’s next"}
                    >
                      <Face who={placed(l()).step!.by} />
                    </On>
                  );
                }}
              </For>
              <For each={runs()} keyed={(j) => j.id}>
                {(j) => (
                  <Row
                    lead={
                      <span class="round">
                        <Cat of={`${j().space}/${j().project}`} live />
                      </span>
                    }
                    title={
                      <span>
                        raea <span class="will">is {RUNS[j().args[0]]}</span>
                      </span>
                    }
                    says={
                      here().spaces.find((s) => s.name === j().space)?.title ??
                      here().identities.find((i) => i.name === j().project)?.title ??
                      here().name
                    }
                  />
                )}
              </For>
              <For each={waits()} keyed={(s) => s.name}>
                {(s) => (
                  <Row
                    opens={`Open ${s().title} in the engine`}
                    onOpen={() => go("~engine")}
                    lead={
                      <span class="round">
                        <Lead of={s()} />
                      </span>
                    }
                    title={s().title}
                    says={
                      s().wrong ? (
                        <>
                          <Tag tone="bad">Not working</Tag>
                          <span class="cut">{s().wrong}</span>
                        </>
                      ) : s().every ? (
                        `Starts ${startsWhen(s()).replace(/^\S+ day/, (x) => x.toLowerCase())}`
                      ) : (
                        `Starts by itself: ${startsWhen(s())}`
                      )
                    }
                  />
                )}
              </For>
            </Show>
          </section>
          <Timeline of={shown()} whose={!p.one} />
        </div>
      </Show>
      {old() && kept().length > 0 && (
        <Archive all={kept()} whose={!p.one} onClose={() => setOld(false)} />
      )}
    </div>
  );
}
const open = (l: Loaded, video?: string) =>
  go(l.space.name, l.project.name, ...(video ? [video] : []));
/** Everything put away, with its own search and filters. */
function Archive(p: { all: Loaded[]; whose: boolean; onClose: () => void }) {
  const [pick, setPick] = createSignal<Pick>({ q: "", on: [] }),
    chips = () => chipsFor(p.all),
    shown = () => p.all.filter((l) => passes(l, pick(), chips()));
  return (
    <Sheet name="Archive" class="archive" onClose={p.onClose}>
      <header>
        <h2>Archive</h2>
        <Sift pick={pick()} chips={chips()} onPick={setPick} />
      </header>
      <div class="wraps">
        <For each={shown()} keyed={(l) => l.id} fallback={<None>Nothing matches.</None>}>
          {(l) => <Story l={l()} whose={p.whose} />}
        </For>
      </div>
    </Sheet>
  );
}

/** One project: its picture, its name, and where it stands. It plays while you point at it. */
/** Everything somebody at a client was sent, whichever of their spaces it's in. */
export function Sent() {
  const all = steady(() => load(here().spaces));
  return (
    <div class="scroll">
      <Top
        title={here().name}
        logo={<Logo src={here().logo && file(here().logo!)} name={here().name} />}
      >
        <Button onClick={() => void leave()}>Sign out</Button>
      </Top>
      <Show
        when={all().length || here().screens.of.length}
        fallback={<None>What’s sent to you will be here.</None>}
      >
        <div class="page">
          <Theirs />
          <For each={here().spaces} keyed={(s) => s.name}>
            {(s) => (
              <Show when={all().some((l) => l.space.name === s().name)}>
                <Part title={here().spaces.length > 1 ? s().title : ""}>
                  <div class="sent">
                    <For each={all().filter((l) => l.space.name === s().name)} keyed={(l) => l.id}>
                      {(l) => <Story l={l()} whose={false} />}
                    </For>
                  </div>
                </Part>
              </Show>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
function Story(p: { l: Loaded; whose: boolean }) {
  const [over, setOver] = createSignal(false),
    pic = () => still(p.l, face(p.l)),
    job = () => jobOf(p.l),
    sign = () => signOf(p.l),
    is = () => summary(p.l.videos),
    n = (s: string) => p.l.videos.filter((v) => v.standing === s).length;
  return (
    <button
      type="button"
      class={[
        "story",
        { starting: !pic() && busy(job()), paper: !!toRead(p.l), unread: unread(p.l) },
      ]}
      onClick={() => open(p.l)}
      onPointerEnter={(e) => e.pointerType === "mouse" && setOver(true)}
      onPointerLeave={() => setOver(false)}
      onContextMenu={(e) =>
        !here().guest &&
        choices(
          e,
          [
            [
              busy(job()) && {
                name: "Stop",
                icon: "stop",
                run: () => void act(stop(job()!.id), "Stopped"),
              },
              job()?.state === "failed" && {
                name: "Try again",
                icon: "start",
                run: () => work(p.l),
              },
            ],
            [archive(p.l.space, p.l.project)],
          ],
          p.l.project.title,
        )
      }
    >
      {pic() ? <img src={pic()} alt="" /> : <Subject l={p.l} />}
      <Show when={over() && pic()}>
        <video
          src={file(p.l.space.name, p.l.project.name, newest(face(p.l))!.file)}
          autoplay
          muted
          loop
          playsinline
        />
      </Show>
      <Show when={busy(job())}>
        <span class="on">
          <Cat of={p.l.id} live />
        </span>
      </Show>
      <span class="says stack">
        {p.whose && <Logo src={logo(p.l.space)} name={p.l.space.title} />}
        <Show when={toRead(p.l)}>
          <span class="is across">
            <Icon name="file" /> Report
            {unread(p.l) && <i class="dot" role="img" aria-label="You haven’t read it" />}
          </span>
        </Show>
        <b>{p.l.project.title}</b>
        <span class="across">
          <Tag tone={p.l.project.archived ? "calm" : sign()?.tone}>
            {p.l.project.archived
              ? "Archived"
              : (sign()?.says ?? (busy(job()) ? "Being worked on" : is().text))}
          </Tag>
        </span>
        {/* done first, so green grows from the left */}
        <Show
          when={
            !toRead(p.l) &&
            p.l.videos.some((v) => v.versions.length) &&
            is().standing !== "approved"
          }
        >
          <span class="bar">
            <For each={["approved", "changes", "review", "changing"]}>
              {(s) => (
                <Show when={n(s)}>
                  <i class={s} style={{ "flex-grow": n(s) }} />
                </Show>
              )}
            </For>
          </span>
        </Show>
      </span>
    </button>
  );
}
const work = (l: Loaded) => void act(ask(l.space.name, "work", { project: l.project.name }));
const SIGNS: Record<Need["kind"], Sign> = {
  fix: { tone: "bad", says: "Couldn’t finish" },
  read: { tone: "you", says: "New report" },
  review: { tone: "you", says: "Ready for you" },
  change: { tone: "soon", says: "To change" },
  start: { tone: "calm", says: "Not started" },
  ask: { tone: "soon", says: "Question" },
  on: { tone: "you", says: "Your turn" },
};
/** What runs without being a project's: which of the pages it's for. */
const RUNS: Record<string, string> = {
  research: "looking at what others run",
  identity: "finding out who they are",
  workflow: "changing the engine",
};
/** What's on somebody else: who has it, what they're doing or will do, and what of. */
const On = (p: {
  l: Loaded;
  whose: boolean;
  who: string;
  does: string;
  says?: string;
  children: JSX.Element;
}) => (
  <Row
    opens={`Open ${p.l.project.title}`}
    onOpen={() => open(p.l)}
    lead={<span class="round">{p.children}</span>}
    title={
      <span>
        {p.who} <span class="will">{p.does}</span>
      </span>
    }
    says={
      <>
        {p.whose && <Logo src={logo(p.l.space)} name={p.l.space.title} />}
        <span class="cut">
          {p.l.project.title}
          {p.says && `: ${p.says}`}
        </span>
      </>
    }
  >
    <Look l={p.l} />
  </Row>
);
/** Yours: the project, what it needs, and the button that does it. */
const Turn = (p: { n: Need; whose: boolean }) => {
  /** opens it, at the first that waits when that's what it needs */
  const look = () =>
    open(
      p.n.l,
      ["read", "review"].includes(p.n.kind)
        ? p.n.l.videos.find((v) => v.standing === "review")?.id
        : undefined,
    );
  return (
    <Row
      opens={`Open ${p.n.l.project.title}`}
      onOpen={look}
      lead={<Look l={p.n.l} />}
      title={
        <>
          {p.whose && <Logo src={logo(p.n.l.space)} name={p.n.l.space.title} />}
          {p.n.l.project.title}
        </>
      }
      says={
        <>
          <Tag tone={SIGNS[p.n.kind].tone}>{SIGNS[p.n.kind].says}</Tag>
          {p.n.l.project.due && (
            <Tag tone={pressing(p.n.l.project.due)}>{dueIn(p.n.l.project.due)}</Tag>
          )}
          <span class="cut">{p.n.says}</span>
        </>
      }
    >
      <Button
        onClick={() =>
          ["read", "review", "ask"].includes(p.n.kind)
            ? look()
            : p.n.kind === "on"
              ? void act(change(p.n.l.space.name, "step", { project: p.n.l.project.name }))
              : work(p.n.l)
        }
      >
        {p.n.does}
      </Button>
    </Row>
  );
};
/** Whether anything in a space waits for you. */
export function Waits(p: { space: Space }) {
  const all = steady(
    () => load([p.space]),
    () => p.space.name,
  );
  return (
    <Loading>
      {all().some((l) => needs(l).length) && (
        <i class="dot" role="img" aria-label="Has something for you" />
      )}
    </Loading>
  );
}

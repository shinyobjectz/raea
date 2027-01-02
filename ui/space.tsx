// A space: its projects as stories along the top, then whose turn it is, then what happened, newest first.
import { uiText } from "./lang.ts";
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
  act,
  agentOf,
  Button,
  Cat,
  Chip,
  Dialog,
  Dot,
  Face,
  IconButton,
  type IconName,
  Logo,
  menu,
  None,
  person,
  Photo,
  Row,
  Section,
  Search,
  Segment,
  Stories,
  Story,
  StoryButton,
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
    title={p.space?.title ?? uiText("All projects")}
    lead={
      <Logo
        src={p.space ? logo(p.space) : here().logo && file(here().logo!)}
        name={p.space?.title ?? here().name}
      />
    }
    onTitle={p.space && (() => go(p.space!.name, "~about"))}
    words={{ title: p.space && `About ${p.space.title}` }}
    tabs={
      p.space && (
        <Segment
          label={p.space.title}
          value={p.tab ?? ""}
          onChange={(t) => (t ? go(p.space!.name, t) : go(p.space!.name))}
          items={Object.entries(TABS).map(([id, [label, icon]]) => ({
            id,
            label: uiText(label),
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
  if (jobOf(l)?.state === "failed") return { tone: "bad", says: uiText("Couldn’t finish") };
  if (asked) return { tone: "soon", says: uiText("Question") };
  if (done) return { tone: "good", says: uiText("Done") };
  if (is.standing === "approved" && !step) return { tone: "good", says: uiText("Approved") };
  if (n > 0) return { tone: "bad", says: `${many(n, "day")} late` };
  if (busy(jobOf(l))) return;
  if (step && step.by !== "raea" && is.standing !== "changes")
    return { tone: step.by === here().person ? "you" : "calm", says: step.says };
  if (is.standing === "review") return { tone: "you", says: uiText(is.text) };
  if (is.standing === "changes") return { tone: "calm", says: uiText(is.text) };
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
    add(
      "fix",
      job.said.split("\n").filter(Boolean).at(-1) ?? uiText("It couldn’t finish."),
      "Try again",
    );
  if (asked) {
    const more = l.stage.asks.filter((a) => !a.answer).length - 1;
    add("ask", `${asked.text.replace(/[*`]/g, "")}${more ? ` And ${more} more.` : ""}`, "Answer");
  }
  // a report is for everybody, whoever's turn it is, while it's news
  const report = unread(l) && toRead(l);
  if (report && (mine || days(Date.parse(made(l) ?? "")) > -NEWS)) {
    add(
      "read",
      mine && ready.length ? uiText("It waits for your say") : uiText("For you to read"),
      uiText("Read"),
    );
    return out;
  }
  // it's somebody else's turn, or nobody's any more
  if (done || (step && step.by !== "raea" && !mine)) return out;
  if (ready.length)
    add(
      "review",
      toRead(l) ? uiText("Read, and waits for your say") : `${counted(ready)} to check`,
      toRead(l) ? uiText("Decide") : uiText("Review"),
    );
  if (busy(job) || job?.state === "failed") return out;
  if (asked) return out;
  if (open)
    add("change", `${many(open, "comment")} nobody has answered`, uiText("Make the changes"));
  else if (mine && !ready.length) add("on", step!.says, onward(l));
  if (!mine && !l.videos.some((v) => v.versions.length))
    add("start", uiText("Nothing has been made yet"), uiText("Start"));
  return out;
}

export type Pick = { q: string; on: string[] };
type Choice = { id: string; name: string; who?: string; hit: (l: Loaded) => boolean };
/** Only the filters that would leave something in, and some of it out. */
function chipsFor(all: Loaded[]): Choice[][] {
  const some = (l: Choice[]) =>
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
const passes = (l: Loaded, pick: Pick, chips: Choice[][]) =>
  chips.every((g) => {
    const on = g.filter((c) => pick.on.includes(c.id));
    return !on.length || on.some((c) => c.hit(l));
  }) && has(pick.q, l.project.title, l.project.text, l.space.title, ...l.notes.map((n) => n.text));

/** Two buttons, each of which opens where it stands: one into a search, the other into the filters. */
function Sift(p: { pick: Pick; chips: Choice[][]; onPick: (x: Pick) => void }) {
  const [open, setOpen] = createSignal(false);
  return (
    <div class="sift across">
      <Search
        folds
        label={uiText("Search projects")}
        value={p.pick.q}
        onChange={(q) => p.onPick({ ...p.pick, q })}
      />
      {p.chips.length > 0 && (
        <IconButton
          icon="filter"
          label={uiText("Filter")}
          value={open()}
          onClick={() => setOpen(!open())}
        />
      )}
      {/* what's on stays in view when the filters close, so nothing is ever hidden without saying so */}
      <For each={p.chips}>
        {(g) => (
          <span class="chips">
            <For each={g.filter((c) => open() || p.pick.on.includes(c.id))} keyed={(c) => c.id}>
              {(c) => (
                <Chip
                  value={p.pick.on.includes(c().id)}
                  onChange={() => p.onPick({ ...p.pick, on: flipped(p.pick.on, c().id) })}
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
          !p.one && (
            <None>
              {uiText("Nothing’s been made yet. Open a space to start its first project.")}
            </None>
          )
        ) : !here().admin || works() ? (
          <None
            action={
              <Button kind="main" icon="plus" onClick={newSpace}>
                {uiText("New space")}
              </Button>
            }
          >
            {uiText(
              "Start with a space: somewhere for one brand’s projects, its files and what works for it.",
            )}
          </None>
        ) : (
          <None
            action={
              <Button kind="main" onClick={() => go("~settings", "ai")}>
                {uiText("Choose an AI")}
              </Button>
            }
          >
            {uiText(
              "First, who does the work: the Claude, ChatGPT or Gemini you already pay for, or a free one.",
            )}
          </None>
        )}
      </Show>
      <Stories aria-label={uiText("Projects")}>
        <Show when={p.one && !narrowed()}>
          {/* what was made last looks out from behind it */}
          <StoryButton
            icon="plus"
            title={uiText("New project")}
            stills={sorted()
              .slice(0, 2)
              .flatMap((l) => still(l, face(l)) ?? [])}
            onOpen={() => go(p.spaces[0].name, "~new")}
          />
        </Show>
        <For each={shown()} keyed={(l) => l.id}>
          {(l) => <Project l={l()} whose={!p.one} />}
        </For>
        <Show when={!narrowed() && kept().length}>
          <StoryButton
            title={
              <>
                {uiText("Archive")} <small>{kept().length}</small>
              </>
            }
            stills={kept()
              .slice(0, 3)
              .map((l) => still(l, face(l)) ?? <Subject l={l} small />)}
            onOpen={() => setOld(true)}
          />
        </Show>
      </Stories>
      <Show when={p.one && !all().length}>
        <None>
          {uiText(
            "Say what you’d like made, and raea makes it. It shows up here when it’s ready to look at.",
          )}
        </None>
      </Show>
      <Show when={all().length}>
        <div class="desk">
          <section class="card" aria-label={uiText("Actions")}>
            <h2>
              {uiText("Actions")}
              {mine().length > 0 && <small>{mine().length}</small>}
            </h2>
            <For
              each={mine()}
              keyed={(n) => n.l.id + n.kind}
              fallback={
                <p>
                  {narrowed() ? uiText("Nothing matches.") : uiText("Nothing needs you right now.")}
                </p>
              }
            >
              {(n) => <Turn n={n()} whose={!p.one} />}
            </For>
            <Show when={theirs().length + others().length + runs().length + waits().length}>
              <h2>{uiText("Waiting")}</h2>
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
                      <Photo class="round">
                        <Cat of={`${j().space}/${j().project}`} live />
                      </Photo>
                    }
                    title={
                      <span>
                        raea <span class="will">is {RUNS[j().args[0]]}</span>
                      </span>
                    }
                    note={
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
                    words={{ open: `Open ${s().title} in the engine` }}
                    onOpen={() => go("~engine")}
                    lead={
                      <Photo class="round">
                        <Lead of={s()} />
                      </Photo>
                    }
                    title={s().title}
                    note={
                      s().wrong ? (
                        <>
                          <Tag tone="bad">{uiText("Not working")}</Tag>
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
    <Dialog label={uiText("Archive")} class="archive" onClose={p.onClose}>
      <header>
        <h2>{uiText("Archive")}</h2>
        <Sift pick={pick()} chips={chips()} onPick={setPick} />
      </header>
      <div class="wraps">
        <For
          each={shown()}
          keyed={(l) => l.id}
          fallback={<None>{uiText("Nothing matches.")}</None>}
        >
          {(l) => <Project l={l()} whose={p.whose} />}
        </For>
      </div>
    </Dialog>
  );
}

/** Everything somebody at a client was sent, whichever of their spaces it's in. */
export function Sent() {
  const all = steady(() => load(here().spaces));
  return (
    <div class="scroll">
      <Top
        title={here().name}
        lead={<Logo src={here().logo && file(here().logo!)} name={here().name} />}
      >
        <Button onClick={() => void leave()}>{uiText("Sign out")}</Button>
      </Top>
      <Show
        when={all().length || here().screens.of.length}
        fallback={<None>{uiText("What’s sent to you will be here.")}</None>}
      >
        <div class="page">
          <Theirs />
          <For each={here().spaces} keyed={(s) => s.name}>
            {(s) => (
              <Show when={all().some((l) => l.space.name === s().name)}>
                <Section title={here().spaces.length > 1 ? s().title : ""}>
                  <div class="sent">
                    <For each={all().filter((l) => l.space.name === s().name)} keyed={(l) => l.id}>
                      {(l) => <Project l={l()} whose={false} />}
                    </For>
                  </div>
                </Section>
              </Show>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
/** One project, as its story. */
function Project(p: { l: Loaded; whose: boolean }) {
  const pic = () => still(p.l, face(p.l)),
    job = () => jobOf(p.l),
    sign = () => signOf(p.l),
    is = () => summary(p.l.videos);
  return (
    <Story
      title={p.l.project.title}
      note={
        p.l.project.archived
          ? uiText("Archived")
          : (sign()?.says ?? (busy(job()) ? uiText("Being worked on") : uiText(is().text)))
      }
      tone={p.l.project.archived ? undefined : sign()?.tone}
      still={pic()}
      video={pic() && file(p.l.space.name, p.l.project.name, newest(face(p.l))!.file)}
      lead={p.whose && <Logo src={logo(p.l.space)} name={p.l.space.title} />}
      corner={busy(job()) && <Cat of={p.l.id} live />}
      reads={toRead(p.l) && "Report"}
      unread={unread(p.l) ? "You haven’t read it" : undefined}
      busy={busy(job())}
      progress={
        !toRead(p.l) && p.l.videos.some((v) => v.versions.length) && is().standing !== "approved"
          ? Object.fromEntries(
              Object.keys(STANDS).map((s) => [
                s,
                p.l.videos.filter((v) => v.standing === s).length,
              ]),
            )
          : undefined
      }
      onOpen={() => open(p.l)}
      onContextMenu={(e) =>
        !here().guest &&
        menu(
          e,
          [
            [
              busy(job()) && {
                label: uiText("Stop"),
                icon: "stop",
                onPick: () => void act(stop(job()!.id), "Stopped"),
              },
              job()?.state === "failed" && {
                label: uiText("Try again"),
                icon: "start",
                onPick: () => work(p.l),
              },
            ],
            [archive(p.l.space, p.l.project)],
          ],
          p.l.project.title,
        )
      }
    >
      <Subject l={p.l} />
    </Story>
  );
}
const work = (l: Loaded) => void act(ask(l.space.name, "work", { project: l.project.name }));
const SIGNS: Record<Need["kind"], Sign> = {
  fix: {
    tone: "bad",
    get says() {
      return uiText("Couldn’t finish");
    },
  },
  read: {
    tone: "you",
    get says() {
      return uiText("New report");
    },
  },
  review: {
    tone: "you",
    get says() {
      return uiText("Ready for you");
    },
  },
  change: {
    tone: "soon",
    get says() {
      return uiText("To change");
    },
  },
  start: {
    tone: "calm",
    get says() {
      return uiText("Not started");
    },
  },
  ask: {
    tone: "soon",
    get says() {
      return uiText("Question");
    },
  },
  on: {
    tone: "you",
    get says() {
      return uiText("Your turn");
    },
  },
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
    words={{ open: `Open ${p.l.project.title}` }}
    onOpen={() => open(p.l)}
    lead={<Photo class="round">{p.children}</Photo>}
    title={
      <span>
        {p.who} <span class="will">{p.does}</span>
      </span>
    }
    note={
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
      words={{ open: `Open ${p.n.l.project.title}` }}
      onOpen={look}
      lead={<Look l={p.n.l} />}
      title={
        <>
          {p.whose && <Logo src={logo(p.n.l.space)} name={p.n.l.space.title} />}
          {p.n.l.project.title}
        </>
      }
      note={
        <>
          <Tag tone={SIGNS[p.n.kind].tone}>{SIGNS[p.n.kind].says}</Tag>
          {p.n.l.project.due && (
            <Tag tone={pressing(p.n.l.project.due) ?? "calm"}>{dueIn(p.n.l.project.due)}</Tag>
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
      {all().some((l) => needs(l).length) && <Dot label={uiText("Has something for you")} />}
    </Loading>
  );
}

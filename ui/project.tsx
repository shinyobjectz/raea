// A project on one screen: its matrix, the video, and what's been said of it, with one row under all three for what's
// picked, what's decided of it, and what's said next.
import { uiText } from "./lang.ts";
import { createEffect, createMemo, createSignal, For, Show, untrack } from "solid-js";
import type { Noted } from "../sdk/edit/commands.ts";
import { type Ink, named as factorsSaid } from "../sdk/edit/cut.ts";
import { FACTS } from "../sdk/edit/learned.ts";
import type { Standing, Video } from "../sdk/edit/review.ts";
import {
  act as change,
  called as called_,
  busy,
  download,
  file,
  here,
  load,
  newest,
  kind,
  lately,
  placed,
  RATE,
  type Space,
  set,
  steady,
  still,
  stop,
  workOn,
  counted,
  toRead,
  unread,
} from "./api.ts";
import {
  joined,
  axes,
  called,
  day,
  days,
  entries,
  type Group,
  many,
  named,
  same,
  spoken,
  type View,
  within,
} from "./arrange.ts";
import type { Review } from "./adds.tsx";
import { Report } from "./report.tsx";
import { Before } from "./before.tsx";
import { Answer, Comments } from "../library/solid/comment.tsx";
import { Comment } from "./comment.tsx";
import { productOf, Whose } from "./flow.tsx";
import { logo } from "./main.tsx";
import {
  act,
  agentOf,
  AppLogo,
  away,
  Button,
  Cat,
  clock,
  Dot,
  dragged,
  Edge,
  Face,
  Icon,
  IconButton,
  Input,
  Logo,
  Marks,
  Markup,
  Matrix,
  menu,
  type MenuItem,
  Names,
  None,
  onKeys,
  person,
  Popover,
  put,
  Say,
  Segment,
  Tag,
  toast,
  Top,
  yes,
} from "./parts.tsx";
import type { Part, PlayerHandle } from "../library/solid/player.tsx";
import { Player } from "./player.tsx";
import { Questions } from "./questions.tsx";
import { Posting, Share } from "./share.tsx";
import { onward } from "./space.tsx";
import { aim, maker } from "../sdk/edit/ways.ts";

/* what's open beside the video stays as you left it, from project to project */
/** The video as it is now, among its versions. */
const NOW = 0;
const [panes, setPanes] = createSignal({ grid: true, talk: innerWidth >= 1024 });
let before = { grid: true, talk: true };

export function Project(p: {
  space: Space;
  name: string;
  video?: string;
  onVideo: (id: string) => void;
  onBack: () => void;
}) {
  const card = () => p.space.projects.find((x) => x.name === p.name)!,
    of = <T extends object>(what: T) => ({ project: p.name, ...what }),
    /** it and its space, as what keeps files wants them */
    self = () => ({ space: p.space, project: card() }),
    id = () => `${p.space.name}/${p.name}`,
    page = () => [p.space.name, p.name, "brief.md"],
    its = (f: string) => file(p.space.name, p.name, f),
    loaded = steady(
      async () => (await load([{ ...p.space, projects: [card()] }]))[0],
      () => p.space.name,
    ),
    /** where videos stand once what was just decided is written down */
    [hoped, hope] = createSignal<Record<string, Standing>>({}),
    videos = createMemo(() =>
      loaded().videos.map((v) => (hoped()[v.id] ? { ...v, standing: hoped()[v.id] } : v)),
    ),
    notes = () => loaded().notes,
    one = () => videos().length < 2,
    all = createMemo(() => axes(videos())),
    squares = createMemo(() =>
      videos().map(({ id, factors, standing }, i) => ({
        ...{ id, factors, standing, label: `Cut ${i + 1}` },
        still: still(self(), videos()[i]),
      })),
    );
  const [view, setView] = createSignal<View>({ off: [], hidden: {} }),
    /** the group that was picked, and whether what's decided is about all of it or only the video that's open */
    [group, setGroup] = createSignal<Group>(),
    [solo, setSolo] = createSignal(false),
    [now, setNow] = createSignal(0),
    /** an earlier version that's being looked at */
    [old, setOld] = createSignal<number>(),
    /** the video an agent began on last, and which was its newest version then */
    [begun, setBegun] = createSignal<string>(),
    [part, setPart] = createSignal<Part>(),
    [shown, setShown] = createSignal<number>(),
    [every, setEvery] = createSignal(false),
    /** the slide a report is on */
    [slide, setSlide] = createSignal(0),
    [clocked, setClocked] = createSignal<boolean>(),
    [naming, setNaming] = createSignal(false),
    [reply, setReply] = createSignal<{ to: number; fix?: string; back?: boolean }>();
  let player: PlayerHandle | undefined, field: HTMLInputElement | undefined;
  const grid = () => panes().grid && !one(),
    seen = () => videos().filter((v) => within(v.factors, group() ?? {})),
    video = createMemo(() => videos().find((v) => v.id === p.video) ?? seen()[0] ?? videos()[0]),
    made = () => video()?.versions.filter((r) => r.there) ?? [],
    version = () => made().find((r) => r.id === old()) ?? made().at(-1),
    which = () => `${p.name} ${video()?.id}`,
    stood = () => `${which()} ${made().at(-1)?.id}`,
    /** the video as it is now, made while it's watched: from when somebody works on it until there's a version of that,
     *  and when it's picked */
    live = () =>
      !guest() &&
      kind(version()?.file ?? ".mp4") === "video" &&
      (old() === NOW ||
        (old() === undefined &&
          (made().length
            ? begun() === stood()
            : // the first one, unless what an agent has to know first is asked on the card that's there before it
              !!loaded().stage.film && !loaded().stage.asks.some((a) => !a.answer)))),
    aged = (r?: Video["versions"][number]) =>
      r === made().at(-1) ? "Newest" : `Version ${made().indexOf(r!) + 1}`,
    number = (v?: Video) => videos().indexOf(v!) + 1,
    cut = () => `Cut ${number(video())}`,
    wide = () => !!group() && !solo(),
    /** what's approved, or sent back, by the buttons */
    picked = () => (wide() ? seen() : [video()]),
    guest = () => !!here().guest,
    me = () => (guest() && !here().signed ? `client:${called_()}` : here().person),
    /** before there's anything to look at or anything said, there's nothing to say beside it */
    quiet = () => !videos().some((v) => v.versions.length) && !notes().length,
    /** a report's are out of the way until somebody wants them, and that's its own business */
    [aside, setAside] = createSignal(false),
    hushed = () => !!productOf(loaded())?.hushed,
    talk = () => (hushed() ? aside() : panes().talk),
    setTalk = (on: boolean) => (hushed() ? setAside(on) : setPanes((x) => ({ ...x, talk: on }))),
    talks = () => talk() && !quiet(),
    ready = () => picked().filter((v) => newest(v)),
    approved = () => ready().length > 0 && ready().every((v) => v.standing === "approved"),
    sentBack = () => ready().length > 0 && ready().every((v) => v.standing === "changes"),
    whole = () =>
      Object.values(group() ?? {})
        .map(spoken)
        .join(", ") || "Everything",
    own = () => card()?.factors ?? {},
    size = () => {
      const [w, h] = video()?.factors.size?.split("x").map(Number) ?? [];
      return w && h ? w / h : 9 / 16;
    };
  /** what a comment is about, without what every video has */
  const about = (n: Noted): Group =>
      Object.fromEntries(called(n.for, all()).map((x) => [x.name, x.value])),
    when = (n: Noted) => (n.now ?? n.shown) / RATE,
    timed = (n: Noted) => n.shown > 0.3 * RATE,
    said = createMemo(() => notes().filter((n) => !n.re)),
    here1 = createMemo(() =>
      said()
        .filter((n) => within({ ...own(), ...video()?.factors }, n.for))
        .sort((a, b) => when(a) - when(b)),
    ),
    anyMade = () => videos().some((v) => v.versions.length),
    unmet = (n: Noted) => !n.answers.length,
    waiting = () => notes().filter(unmet),
    listed = () => (every() ? said() : here1()),
    /** a video, a picture, something to play, or a report */
    is = () => (live() ? "video" : kind(version()?.file ?? "")),
    /** a report has what's decided about it beside it */
    reads = () => is() === "report" && !guest() && !grid(),
    withTime = () => is() === "video" && (clocked() ?? (!wide() && now() > 0.3)),
    /** a report has slides where a video has moments */
    moment = (n: Noted) =>
      n.render?.file.endsWith(".md")
        ? `Slide ${Math.round(when(n)) + 1}`
        : `${clock(when(n))}${n.until ? `–${clock(when(n) + (n.until - n.shown) / RATE)}` : ""}`;
  const job = () => workOn(p.space.name, p.name),
    working = () => busy(job()),
    agent = () => agentOf(id());

  const open = (id: string) => {
      const to = videos().find((v) => v.id === id);
      if (group() && to && !within(to.factors, group()!)) setGroup();
      setSolo(true);
      setPart();
      setOld();
      setShown();
      p.onVideo(id);
    },
    turn = (by: number) => {
      const l = seen(),
        to = l[l.indexOf(video()) + by];
      if (to) open(to.id);
    },
    pick = (g?: Group) => {
      const first = videos().find((v) => within(v.factors, g ?? {}));
      setClocked();
      setPart();
      if (g && first && !within(video().factors, g)) p.onVideo(first.id);
      setSolo(false);
      setGroup(g);
    },
    // just the video, and back to what was open
    alone = () => {
      const is = panes();
      if (is.grid || is.talk) before = is;
      setAside(false);
      setPanes(is.grid || is.talk ? { grid: false, talk: false } : before);
    },
    show = (n: Noted) => {
      if (n.id === shown()) return setShown();
      if (!within({ ...own(), ...video().factors }, n.for)) {
        const to = videos().find((v) => within({ ...own(), ...v.factors }, n.for));
        if (to) open(to.id);
      }
      setPart();
      setTalk(true);
      setShown(n.id);
      if (timed(n)) {
        player?.pause();
        player?.seek(when(n));
        if (is() === "report") setSlide(Math.round(when(n)));
      }
    },
    speak = () => {
      setTalk(true);
      setTimeout(() => field?.focus(), 60);
    };
  // it's written down by now, or somebody else changed something
  createEffect(loaded, () => {
    hope({});
  });
  // a report that's open has been read
  createEffect(
    () => {
      const id = reads() && unread(loaded()) && toRead(loaded())?.id;
      return id && id === version()?.id ? id : 0;
    },
    (on) => {
      if (on)
        void change(p.space.name, "read", of({ args: [`r${on}`] }), {
          of: "stage",
          is: (was) => ({ ...was, read: [...(was.read ?? []), { on, who: here().person }] }),
        }).catch(() => {});
    },
  );
  /** Whether an agent has answered it, and everything said under it since. */
  const answered = (n: Noted) =>
    [n, ...notes().filter((x) => x.re === n.id)].every((x) => x.answers.length && !reopen(x));
  const undo = (id: number) =>
      change(p.space.name, "undo", of({ args: [`${id}`] }), {
        of: "note",
        is: (was) =>
          "notes" in was ? { ...was, notes: was.notes.filter((n: Noted) => n.id !== id) } : was,
      }),
    approve = async (l: Video[]) => {
      const can = l.filter((v) => newest(v));
      if (!can.length) return toast(uiText("There’s nothing made to approve yet."));
      const back = can.every((v) => v.standing === "approved"),
        go = back ? can : can.filter((v) => v.standing !== "approved"),
        after = seen(),
        i = after.indexOf(video()),
        next = [...after.slice(i + 1), ...after.slice(0, i)].find((v) => v.standing === "review");
      hope(Object.fromEntries(go.map((v) => [v.id, back ? "review" : "approved"])));
      const ok = await act(
        back
          ? Promise.all(go.map((v) => undo(v.yes!)))
          : change(p.space.name, "approve", of({ args: go.map((v) => `r${newest(v)!.id}`) })),
      );
      if (!ok) return hope({});
      // on to the next one that's waiting, when it was only this one
      if (!back && go.length === 1 && l.length === 1 && next && next.id !== go[0].id) open(next.id);
    },
    note = (
      text: string,
      more: {
        from?: number;
        until?: number;
        ink?: Ink;
        on?: number;
        re?: number;
        for?: Group;
      } = {},
    ) => {
      const { from = 0, until, ink } = more,
        now = !more.on && live(),
        whose = more.for ?? (now ? video()?.factors : undefined);
      return act(
        change(
          p.space.name,
          "note",
          of({
            args: [`${from.toFixed(2)}${until ? `-${until.toFixed(2)}` : ""}`, text],
            on: now ? "now" : `r${more.on ?? version()!.id}`,
            ...(ink?.length && {
              ink: ink.map((l) => l.map((q) => q.join(",")).join(" ")).join(";"),
            }),
            ...(more.re && { re: more.re }),
            ...(whose && {
              in: Object.entries(whose)
                .map(([k, v]) => `${k}=${v}`)
                .join(","),
            }),
          }),
        ),
      );
    },
    rename = (name: string) => {
      setNaming(false);
      if (name.trim() && name.trim() !== card().title) void put(page(), "name", name);
    },
    place = () => placed(loaded()),
    /** the steps it goes through, if it's one of the workspace's products */
    way = () => loaded().stage.path.flatMap((n) => here().steps.find((s) => s.name === n) ?? []),
    step = (to?: string) => act(change(p.space.name, "step", of({ args: to ? [to] : [] }))),
    /** where else somebody can send it from here, and when */
    others = () => {
      const { step: at } = place(),
        { path } = loaded().stage;
      if (!at || at.by === "raea") return [];
      return at.ways.flatMap(({ when, to: said }) => {
        const to = aim(here().steps, path, at, said);
        return to ? [{ when, to, title: way().find((s) => s.name === to)?.title }] : [];
      });
    },
    /** Has raea see to what was said: at a person's step, it goes back to whoever made it. */
    work = () => {
      const { step: at } = place(),
        back =
          at &&
          // what couldn't be sent is sent again, unless somebody has asked for a change
          !(at.by === "send" && !waiting().length) &&
          at.by !== "raea" &&
          maker(here().steps, loaded().stage.path, { ...at, by: "" });
      return back ? step(back.name) : act(change(p.space.name, "work", { project: p.name }));
    };

  const Send = () => (
    <Share space={p.space} project={p.name} title={card().title} is={loaded().stage.shared} />
  );
  /** What a person can do with it now: hand it on, or have raea see to what was said. */
  const Next = () => {
    const n = () => waiting().length,
      failed = () => job()?.state === "failed",
      sends = () => place().step?.by === "send",
      /** whether there's something for raea to do, or it has to be said first */
      ready = () => !!n() || failed() || !anyMade();
    return (
      <>
        {!n() && place().mine && !failed() ? (
          <Button
            kind="main"
            icon="check"
            data-tip={
              videos().some((v) => v.standing === "review")
                ? `${videos().filter((v) => v.standing === "approved").length} of ${videos().length} approved`
                : undefined
            }
            onClick={() => void step()}
          >
            {onward(loaded())}
          </Button>
        ) : n() ||
          failed() ||
          (!place().done && !place().asked && (place().step?.by ?? "raea") === "raea") ? (
          <>
            {failed() && sends() && (
              <Button icon="check" onClick={() => void step()}>
                {uiText("Mark as sent")}
              </Button>
            )}
            <Button
              kind={ready() ? "main" : "solid"}
              icon="send"
              data-tip={n() || !anyMade() ? undefined : uiText("Comment first, then send it")}
              onClick={() => (ready() ? void work() : speak())}
            >
              {failed()
                ? sends()
                  ? uiText("Send again")
                  : uiText("Try again")
                : n()
                  ? `Send ${many(n(), "comment")}`
                  : anyMade()
                    ? uiText("Send")
                    : uiText("Start")}
            </Button>
          </>
        ) : (
          !place().asked &&
          place().step && (
            <Button disabled>
              <Whose step={place().step!} />
              Waiting for {person(place().step!.by).name}
            </Button>
          )
        )}
      </>
    );
  };
  const videoMenu = (e: MouseEvent, l: Video[], g: Group) => {
      const can = l.filter((v) => newest(v)),
        yet = can.filter((v) => v.standing !== "approved").length,
        name = Object.keys(g).at(-1),
        axis = all().find((a) => a.name === name),
        hidden = view().hidden[name ?? ""] ?? [],
        n = l.length > 1 ? ` ${can.length}` : "";
      menu(
        e,
        [
          [
            can.length > 0 && {
              label: yet ? `Approve${n}` : "Undo approval",
              icon: yet ? "check" : "close",
              hint: yet ? "A" : undefined,
              onPick: () => void approve(l),
            },
            can.length > 0 && {
              label: uiText("Comment"),
              icon: "comments",
              hint: "C",
              onPick: () => {
                if (l.length > 1) pick(g);
                else open(l[0].id);
                speak();
              },
            },
          ],
          [
            l.length > 1 &&
              axis &&
              axis.values.length - hidden.length > 1 && {
                label: `Show only ${spoken(g[name!])}`,
                icon: "eye",
                onPick: () =>
                  setView({
                    ...view(),
                    hidden: {
                      ...view().hidden,
                      [name!]: axis.values.filter((x) => x !== g[name!]),
                    },
                  }),
              },
            hidden.length > 0 && {
              label: uiText("Show all"),
              icon: "eye",
              onPick: () => setView({ ...view(), hidden: { ...view().hidden, [name!]: [] } }),
            },
          ],
          [
            can.length > 0 && {
              label: `Download${n}`,
              icon: "download",
              onPick: () => download(self(), can),
            },
          ],
        ],
        l.length > 1
          ? Object.values(g).map(spoken).join(", ") || "Everything"
          : `Cut ${number(l[0])}`,
      );
    },
    noteMenu = (e: MouseEvent, n: Noted) => {
      const mine = n.who === me(),
        done = n.answers.length > 0;
      menu(e, [
        [
          !guest() && {
            label: uiText("Reply"),
            icon: "reply",
            onPick: () => setReply({ to: n.id }),
          },
          !guest() &&
            !done && { label: uiText("Mark as done"), icon: "check", onPick: () => finish(n) },
          !n.re && {
            label: uiText("Show in the video"),
            icon: "play",
            onPick: () => (setShown(), show(n)),
          },
        ],
        [
          mine &&
            !done && {
              label: uiText("Edit"),
              icon: "pencil",
              onPick: () => setReply({ to: n.id, fix: n.text }),
            },
          {
            label: uiText("Copy text"),
            icon: "copy",
            onPick: () => void act(navigator.clipboard.writeText(n.text), "Copied"),
          },
        ],
        [
          mine && {
            label: uiText("Delete"),
            icon: "trash",
            danger: true,
            onPick: () => void act(undo(n.id), "Comment deleted"),
          },
        ],
      ]);
    },
    finish = (n: Noted) => act(change(p.space.name, "answer", of({ args: [`${n.id}`, "Done"] }))),
    // a comment somebody marked as done can be opened again; what the agent did about one can't be
    reopen = (n: Noted) => n.answers.find((a) => a.op === "answer" && a.by === "person"),
    projectMenu = (e: MouseEvent) =>
      menu(e, [
        [
          { label: uiText("Rename"), icon: "pencil", onPick: () => setNaming(true) },
          {
            label: uiText("Download everything"),
            icon: "download",
            onPick: () => download(self(), videos()),
          },
        ],
        [archive(p.space, card())],
      ]);

  onKeys((e) => {
    const t = e.target as Element;
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (document.querySelector("dialog[open], .raea-menu:popover-open")) return;
    if (t.closest("input, textarea, select, [popover]")) return;
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (is() === "report" && (by || (e.key === " " && !t.closest("button"))))
      setSlide(Math.max(0, slide() + (by ?? 1)));
    else if (by) turn(by);
    else if (e.key === " " && !t.closest("button")) player?.toggle();
    else if (e.key === "a") void approve(picked());
    else if (e.key === "c") speak();
    else if (e.key === "Escape")
      part()
        ? setPart()
        : group()
          ? pick()
          : grid() || one()
            ? p.onBack()
            : setPanes((x) => ({ ...x, grid: true }));
    else return;
    e.preventDefault();
  });
  // a player that comes back begins at the beginning
  createEffect(is, () => {
    setNow(0);
  });
  // a video that was opened from somewhere else is the one the row below is about
  createEffect(
    () => working() && which(),
    (on) => {
      if (on) setBegun(untrack(stood));
    },
  );
  // it may be worked on from somewhere else too: by an agent on their computer, or in an editor
  createEffect(
    () => [p.name, loaded().stage.film] as const,
    (is, was) => {
      if (was && is[0] === was[0] && is[1] && is[1] !== was[1]) setBegun(untrack(stood));
    },
  );
  createEffect(
    () => p.name,
    () => {
      setGroup();
      setShown();
      setPart();
      setOld();
      setSlide(0);
    },
  );

  /** what the group is, each value in its factor's colour */
  const Whole = () => (
    <Show when={Object.keys(group() ?? {}).length} fallback={uiText("Everything")}>
      <Names of={called(group()!, all())} all={all()} />
    </Show>
  );
  const About = () => (
    <Show when={group()} fallback={<b>{number(video()) ? cut() : uiText("Nothing made yet")}</b>}>
      <Segment
        label={uiText("What this is about")}
        value={wide() ? "all" : "one"}
        onChange={(v) => setSolo(v === "one")}
        items={[
          { id: "all", label: <Whole />, count: seen().length },
          { id: "one", label: cut() },
        ]}
      />
      <IconButton icon="close" label={uiText("Let go of the group")} onClick={() => pick()} />
    </Show>
  );
  const Answered = (a: { n: Noted }) => {
    const told = () => {
      const words = a.n.answers.filter((x) => x.op === "answer");
      return (words.length ? words : a.n.answers).filter((x) => x.by !== "person");
    };
    return (
      <For each={told()}>
        {(x) => (
          <Answer who={agent()} lead={<Cat of={id()} />} still={a.n.after && its(a.n.after)}>
            {x.op === "answer" ? x.text : x.why || x.did}
          </Answer>
        )}
      </For>
    );
  };
  return (
    <div
      class={["project", { grid: grid(), talk: talks(), bare: !version() }]}
      style={{ "--wide": size(), ...dragged("video", "talk") }}
    >
      <Top
        onContextMenu={guest() ? undefined : (e) => projectMenu(e)}
        onBack={guest() && !here().signed ? undefined : () => p.onBack()}
        lead={<Logo src={logo(p.space)} name={p.space.title} />}
        title={
          naming() ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                rename(`${new FormData(e.currentTarget).get("name")}`);
              }}
            >
              <Input
                name="name"
                aria-label={uiText("Project name")}
                autocomplete="off"
                value={card().title}
                ref={(f) => queueMicrotask(() => f.select())}
                onKeyDown={(e) => e.key === "Escape" && setNaming(false)}
                onBlur={(e) => naming() && rename(e.currentTarget.value)}
              />
            </form>
          ) : (
            <h1 onDblClick={() => !guest() && setNaming(true)}>{card()?.title}</h1>
          )
        }
        beside={
          <>
            {guest() && <small class="from">From {here().name}</small>}
            <Show when={way().length}>
              <Popover
                class="way"
                button={(id) => (
                  <button type="button" class="versions" popovertarget={id}>
                    {place().step?.says ?? uiText("Done")}
                    <Icon name="chevron" />
                  </button>
                )}
              >
                <ol>
                  <For each={way()}>
                    {(s) => (
                      <li
                        class={{
                          now: s === place().step,
                          past: place().done || way().indexOf(s) < way().indexOf(place().step!),
                        }}
                      >
                        <button
                          type="button"
                          disabled={working()}
                          onClick={() => void step(s.name)}
                        >
                          <Whose step={s} />
                          {s.title}
                        </button>
                      </li>
                    )}
                  </For>
                </ol>
                <For each={others()}>
                  {(o) => (
                    <button type="button" disabled={working()} onClick={() => void step(o.to)}>
                      <Icon name="arrow" />
                      <span>
                        {o.when}
                        <small>{o.title}</small>
                      </span>
                    </button>
                  )}
                </For>
              </Popover>
            </Show>
            <Show when={!one()}>
              <IconButton
                icon={grid() ? "fold" : "unfold"}
                label={grid() ? uiText("Hide the matrix") : uiText("Show the matrix")}
                class="wide"
                onClick={() => setPanes((x) => ({ ...x, grid: !x.grid }))}
              />
            </Show>
          </>
        }
      >
        <Show when={ready().length}>
          <IconButton
            icon="download"
            label={ready().length > 1 ? `Download ${ready().length}` : uiText("Download")}
            onClick={() => download(self(), ready())}
          />
        </Show>
        {!guest() && anyMade() && <Send />}
        <Show when={!guest()}>
          <Due due={card()?.due} onDue={(d) => void put(page(), "due", d)} />
          <Popover
            class="rounds"
            button={(id) => (
              <IconButton label={agent().name} popovertarget={id}>
                <Cat of={loaded().id} live={working()} />
                <Show when={job()?.state === "failed"}>
                  <span class="badge middle">
                    <Icon name="alert" />
                  </span>
                </Show>
              </IconButton>
            )}
          >
            <header>
              <Cat of={id()} live={working()} />
              <b>{agent().name}</b>
            </header>
            <Show when={job()?.said || working()}>
              <p class={{ wrong: job()!.state === "failed" }} aria-live="polite">
                {lately(job()) || (job()!.state === "waiting" ? "Waiting its turn" : "Starting")}
              </p>
            </Show>
            <ol class="stack">
              <For each={entries(loaded().log)}>
                {(e) => (
                  <For each={e.acts.filter((a) => a.op === "render")}>
                    {(a) => (
                      <li class="across">
                        Made{" "}
                        {counted(
                          loaded().videos.filter((v) =>
                            a.videos.includes(JSON.stringify(v.factors)),
                          ),
                          a.videos.length,
                        )}
                        <small>{named(a.at)}</small>
                      </li>
                    )}
                  </For>
                )}
              </For>
            </ol>
          </Popover>
          {/* before anything's made, what's next is on the card in the middle */}
          <Show when={quiet() && live() && !working() && !place().mine}>
            <Button kind="main" icon="send" onClick={() => void work()}>
              {uiText("Start")}
            </Button>
          </Show>
          <Show when={!quiet() || (place().mine && !place().asked && !working())}>
            {working() ? (
              <Button icon="stop" onClick={() => void act(stop(job()!.id), "Stopped")}>
                {uiText("Stop")}
              </Button>
            ) : (
              <Show when={!waiting().length && loaded().stage.posting} fallback={<Next />}>
                {(is) => (
                  <Posting
                    space={p.space}
                    project={p.name}
                    is={is()}
                    onPost={work}
                    onDone={() => step()}
                  />
                )}
              </Show>
            )}
          </Show>
        </Show>
        <Show when={!quiet()}>
          <IconButton
            icon={talk() ? "fold" : "unfold"}
            label={talk() ? uiText("Hide comments") : uiText("Show comments")}
            class="wide turned"
            onClick={() => setTalk(!talk())}
          >
            {!talk() && here1().some(unmet) && <Dot count={here1().filter(unmet).length} />}
          </IconButton>
        </Show>
      </Top>
      <div class="columns">
        <Show when={grid()}>
          <section class="sheet" aria-label={uiText("Matrix")}>
            <Matrix
              items={squares()}
              facts={FACTS}
              view={view()}
              onView={setView}
              current={video()?.id}
              onOpen={open}
              onAlone={alone}
              value={group()}
              onChange={pick}
              people={(g) =>
                [
                  ...new Set(
                    waiting()
                      .filter((n) => same(about(n), g))
                      .map((n) => n.who),
                  ),
                ].map((id) => ({ id, photo: person(id).photo }))
              }
              onMenu={(e, g) =>
                videoMenu(
                  e,
                  videos().filter((v) => within(v.factors, g)),
                  g,
                )
              }
            />
          </section>
        </Show>
        {grid() && (
          <Edge label={uiText("Width of the matrix")} before={2} makes={[undefined, "video"]} />
        )}
        <section class="watch stack" aria-label={uiText("Video")} data-size="video">
          <Show
            when={version() || live()}
            fallback={
              !video()?.versions.length ? (
                <Before l={loaded()} guest={guest()} onStart={() => void work()} />
              ) : (
                <div class="nothing">
                  <h2>{uiText("Its file is gone")}</h2>
                  <p class="sunk">{video()!.versions.at(-1)!.file}</p>
                </div>
              )
            }
          >
            <div class="which across" hidden={reads() && made().length < 2}>
              <Show when={!one()}>
                <IconButton
                  icon="prev"
                  label={uiText("Previous")}
                  disabled={seen().indexOf(video()) < 1}
                  onClick={() => turn(-1)}
                />
              </Show>
              <h2>
                {{ video: "Cut", picture: "Picture", game: "Playable", report: "Report" }[is()]}
                {is() === "video" || !one() ? ` ${number(video())}` : ""}
              </h2>
              <Show when={!one()}>
                <IconButton
                  icon="next"
                  label={uiText("Next")}
                  disabled={seen().indexOf(video()) === seen().length - 1}
                  onClick={() => turn(1)}
                />
              </Show>
              <Show when={made().length > 1 || (is() === "video" && made().length && !guest())}>
                <button
                  type="button"
                  class="versions"
                  onClick={(e) =>
                    menu(e, [
                      (is() === "video" && !guest() ? [NOW] : []).map(
                        (): MenuItem => ({
                          label: uiText("As it is now"),
                          icon: live() ? "check" : "play",
                          onPick: () => setOld(NOW),
                        }),
                      ),
                      made()
                        .map(
                          (r, i): MenuItem => ({
                            label: aged(r),
                            icon: r === version() && !live() ? "check" : "clip",
                            onPick: () => setOld(r === made().at(-1) && !live() ? undefined : r.id),
                          }),
                        )
                        .toReversed(),
                    ])
                  }
                >
                  {live() ? uiText("As it is now") : aged(version())}
                  <Icon name="chevron" />
                </button>
              </Show>

              <span class="tags">
                <Names of={called(video()?.factors ?? {}, all())} all={all()} />
              </span>
              <For each={video()?.posted ?? []}>
                {(x) => (
                  <a
                    class={["posted across", x.went]}
                    href={x.url}
                    target="_blank"
                    rel="noopener"
                    data-tip={joined(", ", x.says, `posted ${named(x.at).toLowerCase()}`)}
                    aria-label={`Open the post, ${x.says ?? "just posted"}`}
                  >
                    <AppLogo of={x.on} />
                    {/^[\d.]+×/.exec(x.says ?? "")?.[0]}
                  </a>
                )}
              </For>
            </div>
            <div
              class="screen"
              onContextMenu={(e) =>
                videoMenu(
                  e,
                  [video()],
                  Object.fromEntries(called(video().factors, all()).map((x) => [x.name, x.value])),
                )
              }
            >
              {is() === "video" ? (
                <Player
                  words={{
                    play: uiText("Play"),
                    pause: uiText("Pause"),
                    soundOn: uiText("Sound on"),
                    soundOff: uiText("Sound off"),
                    mark: uiText("Mark up the video"),
                    stopMarking: uiText("Stop marking"),
                    gone: uiText("This video didn’t load."),
                    where: uiText("Where it is"),
                    stretch: uiText("Drag to cover a stretch"),
                    full: uiText("Full screen"),
                    comment: (time) => uiText(`Comment at ${time}`),
                  }}
                  controller={(h) => (player = h)}
                  of={which()}
                  src={version() && `${its(version()!.file)}?r=${version()!.id}`}
                  poster={version() && `${its(version()!.file)}?still=0&r=${version()!.id}`}
                  live={
                    live()
                      ? {
                          space: p.space.name,
                          project: p.name,
                          of: factorsSaid(video()?.factors ?? {}),
                        }
                      : undefined
                  }
                  before={<Before l={loaded()} guest={guest()} onStart={() => void work()} />}
                  ratio={size()}
                  marks={here1()
                    .filter((n) => unmet(n) && timed(n))
                    .map((n) => ({
                      id: n.id,
                      photo: person(n.who).photo,
                      at: when(n),
                      until: n.until && when(n) + (n.until - n.shown) / RATE,
                    }))}
                  onMark={(id) => {
                    setShown();
                    show(notes().find((n) => n.id === id)!);
                  }}
                  value={now()}
                  onChange={setNow}
                  part={part()}
                  onPart={(x) => {
                    setPart(x);
                    setShown();
                  }}
                  onAlone={alone}
                >
                  {(ratio) => (
                    <Show
                      when={part()}
                      fallback={
                        <Marks
                          ink={
                            here1().find(
                              (n) =>
                                n.ink &&
                                (n.id === shown() || (unmet(n) && Math.abs(when(n) - now()) < 0.1)),
                            )?.ink ?? []
                          }
                        />
                      }
                    >
                      {(x) => (
                        <Markup
                          lead={<Face who={me()} />}
                          ratio={ratio}
                          placeholder={`Comment at ${clock(x()[0])}${x()[1] - x()[0] > 0.3 ? `–${clock(x()[1])}` : ""}`}
                          onSend={async (text, ink) => {
                            const [from, until] = x();
                            if (
                              await note(text, { from, ink, ...(until - from > 0.3 && { until }) })
                            ) {
                              setPart();
                              setTalk(true);
                            }
                          }}
                        />
                      )}
                    </Show>
                  )}
                </Player>
              ) : (
                <Piece
                  space={loaded().space}
                  project={p.name}
                  review={
                    reads()
                      ? {
                          approved: approved(),
                          declined: !!card()?.archived,
                          onApprove: () => approve(picked()),
                          onDecline: (away) => set("archived", away ? "yes" : undefined, ...page()),
                        }
                      : undefined
                  }
                  kind={is()}
                  slide={slide()}
                  onSlide={setSlide}
                  src={`${its(version()!.file)}?r=${version()!.id}`}
                  wide={size()}
                />
              )}
            </div>
          </Show>
        </section>
        <Show when={talks()}>
          <Edge
            label={uiText("Width of the comments")}
            before={grid() ? 3 : 2}
            makes={[grid() ? "video" : undefined, "talk"]}
          />
          <section class="talk stack" aria-label={uiText("Comments")} data-size="talk">
            <Show when={!guest() && loaded().stage.asks.some((a) => !a.answer)}>
              <div class="question card stack">
                <Questions
                  of={loaded().stage.asks.filter((a) => !a.answer)}
                  id={id()}
                  space={p.space.name}
                  project={p.name}
                />
              </div>
            </Show>
            <Show when={said().length > here1().length || every()}>
              <Segment
                label={uiText("Which comments")}
                value={every() ? "all" : "one"}
                onChange={(v) => setEvery(v === "all")}
                items={[
                  { id: "one", label: cut(), count: here1().length },
                  { id: "all", label: uiText("All"), count: said().length },
                ]}
              />
            </Show>
            <Comments>
              <For
                each={listed()}
                keyed={(n) => n.id}
                fallback={
                  <li class="empty stack">
                    <None>
                      No comments yet. Say what you’d change
                      {is() === "video" ? ", or draw on the video." : "."}
                    </None>
                  </li>
                }
              >
                {(n) => (
                  <li>
                    <Comment
                      who={n().who}
                      text={n().text}
                      done={n().answers.length > 0}
                      active={n().id === shown()}
                      still={
                        n().picture && (every() || timed(n()) || n().ink)
                          ? its(n().picture!)
                          : undefined
                      }
                      tags={
                        <>
                          {timed(n()) && <time>{moment(n())}</time>}
                          {/* what it's about, if that's more than this video */}
                          <Show when={called(n().for, all()).length < all().length}>
                            {called(n().for, all()).length ? (
                              <Names of={called(n().for, all())} all={all()} most={2} />
                            ) : (
                              <Tag>{uiText("Everything")}</Tag>
                            )}
                          </Show>
                        </>
                      }
                      onOpen={() => show(n())}
                      onContextMenu={(e) => noteMenu(e, n())}
                    >
                      <Show when={!guest()}>
                        <Show when={!answered(n())}>
                          <IconButton
                            icon="reply"
                            label={uiText("Reply")}
                            onClick={() => setReply({ to: n().id })}
                          />
                        </Show>
                        {n().answers.length ? (
                          <Show when={reopen(n())}>
                            <IconButton
                              icon="undo"
                              label={uiText("Open again")}
                              onClick={() => void act(undo(reopen(n())!.id))}
                            />
                          </Show>
                        ) : (
                          <IconButton
                            icon="check"
                            label={uiText("Mark as done")}
                            onClick={() => void finish(n())}
                          />
                        )}
                      </Show>
                    </Comment>
                    {!guest() && <Answered n={n()} />}
                    <For each={notes().filter((x) => x.re === n().id)} keyed={(x) => x.id}>
                      {(x) => (
                        <div class="raea-under">
                          <Comment
                            who={x().who}
                            text={x().text}
                            done={x().answers.length > 0}
                            onContextMenu={(e) => noteMenu(e, x())}
                          />
                          <Answered n={x()} />
                        </div>
                      )}
                    </For>
                    <Show when={!guest() && answered(n()) && reply()?.to !== n().id}>
                      <Button
                        kind="ghost"
                        icon="undo"
                        class="raea-under"
                        onClick={() => setReply({ to: n().id, back: true })}
                      >
                        Send back
                      </Button>
                    </Show>
                    <Show when={reply()?.to === n().id}>
                      <Say
                        class="raea-under"
                        label={reply()!.fix ? uiText("Your comment") : uiText("Reply")}
                        placeholder={reply()!.back ? uiText("What’s still not right?") : undefined}
                        start={reply()!.fix}
                        ref={(f) => queueMicrotask(() => f.focus())}
                        onEscape={() => setReply()}
                        onSend={async (text) => {
                          const is = n(),
                            from = is.shown / RATE,
                            more = { from, on: is.on, for: is.for, re: is.re };
                          if (reply()!.fix) {
                            const until = is.until && is.until / RATE;
                            if (await act(undo(is.id)))
                              await note(text, { ...more, until, ink: is.ink });
                          } else await note(text, { ...more, re: is.id });
                          setReply();
                        }}
                      />
                    </Show>
                  </li>
                )}
              </For>
            </Comments>
          </section>
        </Show>
      </div>
      <Show when={version() && (!reads() || talk())}>
        <footer class="columns" aria-label={uiText("Review")}>
          <Show when={grid()}>
            <div class="sheet across">
              <About />
              <small>
                {seen().filter((v) => v.standing === "approved").length} of {seen().length} approved
              </small>
            </div>
          </Show>
          <div class="watch across">
            {!grid() && group() && <About />}
            <Show when={!reads() && !live()}>
              <Button icon="undo" aria-pressed={yes(sentBack())} onClick={() => speak()}>
                {uiText("Needs changes")}
              </Button>
              <Button
                icon="check"
                class="yes"
                aria-pressed={yes(approved())}
                onClick={() => void approve(picked())}
              >
                {approved()
                  ? uiText("Approved")
                  : ready().length > 1
                    ? `Approve ${ready().length}`
                    : uiText("Approve")}
              </Button>
            </Show>
          </div>
          <Show when={talk()}>
            <Say
              class="talk"
              label={`Comment on ${wide() ? whole() : cut()}`}
              placeholder={uiText("Comment")}
              ref={(f) => (field = f)}
              onText={() => withTime() && player?.pause()}
              onSend={(text) =>
                note(text, {
                  from: is() === "report" ? slide() : withTime() ? now() : 0,
                  ...(wide() && { for: group() }),
                })
              }
              lead={
                <>
                  <Show when={is() === "video"}>
                    <button
                      type="button"
                      class={["when", { on: withTime() }]}
                      aria-pressed={yes(withTime())}
                      data-tip={withTime() ? uiText("Leave the time out") : uiText("Add the time")}
                      aria-label={
                        withTime() ? uiText("Leave the time out") : uiText("Add the time")
                      }
                      onClick={() => setClocked(!withTime())}
                    >
                      <Icon name="clock" />
                      <Show when={withTime()}>{clock(now())}</Show>
                    </button>
                  </Show>
                  <span class={["whom wraps", { lots: wide() }]}>
                    {wide() ? (
                      Object.keys(group()!).length ? (
                        <Whole />
                      ) : (
                        <Tag>{uiText("Everything")}</Tag>
                      )
                    ) : (
                      <Tag>{is() === "report" ? `Slide ${slide() + 1}` : cut()}</Tag>
                    )}
                  </span>
                </>
              }
            />
          </Show>
        </footer>
      </Show>
    </div>
  );
}
/** What puts a project away, or brings it back. */
export const archive = (space: Space, x: Space["projects"][number]): MenuItem => {
  const page = [space.name, x.name, "brief.md"];
  return x.archived
    ? {
        label: uiText("Put back"),
        icon: "restore",
        onPick: () =>
          void act(
            set("archived", undefined, ...page),
            "Put back",
            () => void put(page, "archived", "yes"),
          ),
      }
    : { label: uiText("Archive"), icon: "archive", onPick: () => void away(page, "Archived") };
};
/** When it's wanted. Red once it's late, amber today and tomorrow, and quiet before that. */
export const pressing = (due?: string) => {
  const n = due ? days(day(due)) : 9;
  return n < 0 ? "bad" : n < 2 ? "soon" : undefined;
};
export const dueIn = (due: string) => {
  const n = days(day(due));
  return n < 0 ? `${many(-n, "day")} late` : `Due ${named(day(due)).replace(/^To/, "to")}`;
};
const Due = (p: { due?: string; onDue: (d: string) => void }) => (
  <Popover
    button={(id) => (
      <Button
        kind="quiet"
        icon="calendar"
        class={["due", pressing(p.due)]}
        popovertarget={id}
        aria-label={uiText("Due date")}
        data-tip={uiText("Due date")}
      >
        {p.due && <span>{dueIn(p.due)}</span>}
      </Button>
    )}
  >
    <Input
      type="date"
      aria-label={uiText("Due date")}
      value={p.due ?? ""}
      onChange={(text) => p.onDue(text)}
    />
  </Popover>
);

/** What was made, when it isn't a video. */
function Piece(p: {
  space: Space;
  project: string;
  review?: Review;
  kind: string;
  slide: number;
  onSlide: (at: number) => void;
  src: string;
  wide: number;
}) {
  const [round, setRound] = createSignal(0),
    text = createMemo(async () => {
      const { src, kind: is } = p;
      return is === "report" ? (await fetch(src)).text() : "";
    });
  return (
    <div class="piece stack">
      {p.kind === "report" ? (
        <Report
          space={p.space}
          project={p.project}
          review={p.review}
          text={text()}
          at={p.slide}
          onAt={p.onSlide}
        />
      ) : p.kind === "picture" ? (
        <img src={p.src} alt="" />
      ) : (
        <>
          <Show when={{ round: round() }} keyed>
            {/* it runs in a page of its own, which can't reach this one */}
            <iframe
              title={uiText("The playable")}
              src={p.src}
              sandbox="allow-scripts"
              style={{ "aspect-ratio": p.wide }}
            />
          </Show>
          <Button icon="undo" onClick={() => setRound(round() + 1)}>
            {uiText("Start over")}
          </Button>
        </>
      )}
    </div>
  );
}

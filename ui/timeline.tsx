// What happened in projects, newest first, by day: what was made and approved in a line, and what was said as it was said.
import { uiText } from "./lang.ts";
import { createMemo, For, Show } from "solid-js";
import { TimelineEntry, TimelineLine, Timeline as Days } from "../library/solid/timeline.tsx";
import { counted, file, type Loaded } from "./api.ts";
import { Look } from "./subject.tsx";
import { type Act, axes, called, type Entry, entries, hour, many, named } from "./arrange.ts";
import { Comment } from "./comment.tsx";
import { go, logo } from "./main.tsx";
import { agentOf, Button, Cat, Face, Logo, Names, person } from "./parts.tsx";

export function Timeline(p: { of: Loaded[]; whose: boolean }) {
  const list = createMemo(() =>
    p.of
      .flatMap((l) =>
        entries(l.log).map((e) => ({ l, e, id: `${l.id}/${e.id}`, day: named(e.at) })),
      )
      .sort((a, b) => b.e.at - a.e.at),
  );
  return (
    <Days
      words={{ empty: uiText("What’s made, said and approved shows up here.") }}
      class="card"
      label={uiText("Timeline")}
      items={list()}
    >
      {(x) => <Item l={x().l} e={x().e} whose={p.whose} />}
    </Days>
  );
}
function Item(p: { l: Loaded; e: Entry; whose: boolean }) {
  const agent = () => p.e.acts.filter((a) => a.by !== "person"),
    said = () => p.e.acts.filter((a) => a.op === "note"),
    team = () => p.e.acts.filter((a) => a.by === "person" && a.op !== "note");
  return (
    <TimelineEntry
      lead={<Look l={p.l} />}
      whose={p.whose && <Logo src={logo(p.l.space)} name={p.l.space.title} />}
      title={p.l.project.title}
      onOpen={() => go(p.l.space.name, p.l.project.name)}
    >
      <For each={agent()}>
        {(a) => (
          <>
            <TimelineLine lead={<Cat of={p.l.id} />} note={hour(a.at)}>
              {agentOf(p.l.id).name} {did(p.l, a)}
            </TimelineLine>
            <For each={a.words.slice(0, 3)}>{(w) => <TimelineLine>{w}</TimelineLine>}</For>
          </>
        )}
      </For>
      <For each={said()}>{(a) => <Newest l={p.l} a={a} />}</For>
      <For each={team()}>
        {(a) => (
          <TimelineLine lead={<Face who={a.who} />} note={hour(a.at)}>
            {person(a.who).name} {did(p.l, a)}
          </TimelineLine>
        )}
      </For>
    </TimelineEntry>
  );
}
const its = (l: Loaded, a: Act) =>
  l.videos.filter((v) => a.videos.includes(JSON.stringify(v.factors)));
const did = (l: Loaded, a: Act) =>
  a.op === "render"
    ? `made ${counted(its(l, a), a.videos.length)}`
    : a.op === "approve"
      ? `approved ${counted(its(l, a), a.ids.length)}`
      : `answered ${many(a.ids.length, "comment")}`;
/** The newest comment somebody made then, as it is everywhere, and how many more there were. */
function Newest(p: { l: Loaded; a: Act }) {
  const n = () => p.l.notes.find((x) => x.id === p.a.ids[0])!,
    all = () => axes(p.l.videos),
    open = () => {
      const v = p.l.videos.find((x) => x.versions.some((r) => r.id === n().on));
      go(p.l.space.name, p.l.project.name, ...(v ? [v.id] : []));
    };
  return (
    <Show when={n()}>
      <Comment
        who={p.a.who}
        text={n().text}
        still={n().picture && file(p.l.space.name, p.l.project.name, n().picture!)}
        tags={<Names of={called(n().for, all())} all={all()} most={2} />}
        onOpen={open}
      />
      <Show when={p.a.ids.length > 1}>
        <Button kind="ghost" class="raea-under" onClick={open}>
          {many(p.a.ids.length - 1, "more comment")}
        </Button>
      </Show>
    </Show>
  );
}

import type { JSX } from "@solidjs/web";
import { createSignal, For, omit, Show } from "solid-js";
import type { Standing } from "../core/arrange.ts";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { Dot } from "./button.tsx";
import { call } from "./call.ts";
import { Icon } from "./icon.tsx";
import { Tag, type Tone } from "./tag.tsx";
import "../css/stories.css";

/** Tall cards in a row, to go along. */
export const Stories = (p: JSX.IntrinsicElements["section"]) => (
  <section {...omit(p, "children")} class={["raea raea-stories", p.class]}>
    {p.children}
  </section>
);

/* done first, so green grows from the left */
const BAR = ["approved", "changes", "review", "changing"] as const;
type Own = {
  title: string;
  /** how it stands, in a word or two, on the colour of its `tone` */
  note?: string;
  tone?: Tone;
  /** a picture of its newest version */
  still?: string;
  /** that version, to play while it's pointed at. It isn't fetched before */
  video?: string;
  /** whose it is, over its name: a `Logo` */
  lead?: JSX.Element;
  /** in its corner: whoever works on it now */
  corner?: JSX.Element;
  /** Something to read, as a report: what it is, said over its name. It looks like a page then */
  reads?: string;
  /** nobody has read it yet: how that's said to somebody who can't see the dot */
  unread?: string;
  /** it's being made, and there's no picture yet */
  busy?: boolean;
  /** how many of its versions stand where, as a bar */
  progress?: Partial<Record<Standing, number>>;
  /** what's there while there's no picture */
  children?: JSX.Element;
  onOpen?: () => void;
};
export type StoryProps = Own & Omit<JSX.IntrinsicElements["button"], keyof Own>;
const OWN = [
  ...(["title", "note", "tone", "still", "video", "lead", "corner", "reads", "unread"] as const),
  ...(["busy", "progress", "children", "onOpen"] as const),
] as const;
/** One project: its picture, its name, and where it stands. */
export function Story(p: StoryProps) {
  const [over, setOver] = createSignal(false);
  return (
    <button
      type="button"
      onClick={() => p.onOpen?.()}
      {...omit(p, ...OWN)}
      class={["raea raea-story", p.class]}
      data-starting={p.busy && !p.still ? "" : undefined}
      data-reads={p.reads ? "" : undefined}
      data-unread={p.unread ? "" : undefined}
      onPointerEnter={(e) => {
        call(p.onPointerEnter, e);
        if (e.pointerType === "mouse") setOver(true);
      }}
      onPointerLeave={(e) => {
        call(p.onPointerLeave, e);
        setOver(false);
      }}
    >
      {p.still ? <img src={p.still} alt="" /> : p.children}
      <Show when={over() && p.still && p.video}>
        {(src) => <video src={src()} autoplay muted loop playsinline />}
      </Show>
      <Show when={p.corner}>{(corner) => <span class="corner">{corner()}</span>}</Show>
      <span class="says">
        {p.lead}
        <Show when={p.reads}>
          <span>
            <Icon name="file" /> {p.reads}
            {p.unread && <Dot label={p.unread} />}
          </span>
        </Show>
        <b>{p.title}</b>
        <Show when={p.note}>
          <span>
            <Tag tone={p.tone ?? "calm"}>{p.note}</Tag>
          </span>
        </Show>
        <Show when={p.progress}>
          <span class="bar">
            <For each={BAR}>
              {(s) => (
                <Show when={p.progress![s]}>
                  {(n) => <i data-standing={s} style={{ "flex-grow": n() }} />}
                </Show>
              )}
            </For>
          </span>
        </Show>
      </span>
    </button>
  );
}

type OwnButton = {
  title: JSX.Element;
  /** what it does. Without one, the pictures lie in a pile */
  icon?: IconName;
  /** a few pictures: the address of each, or something of your own */
  stills?: (string | JSX.Element)[];
  onOpen?: () => void;
};
export type StoryButtonProps = OwnButton & Omit<JSX.IntrinsicElements["button"], keyof OwnButton>;
/** A card in the same row that isn't a project: the one that begins a new one, from behind which the last ones look out, or
 *  a pile of those that were put away. */
export const StoryButton = (p: StoryButtonProps) => {
  const Still = (x: { of: string | JSX.Element }) =>
      typeof x.of === "string" ? <img src={x.of} alt="" /> : <>{x.of}</>,
    n = () => p.stills?.length ?? 0;
  return (
    <button
      type="button"
      onClick={() => p.onOpen?.()}
      {...omit(p, "title", "icon", "stills", "onOpen")}
      class={["raea raea-story", p.class]}
      data-kind={p.icon ? "new" : "pile"}
    >
      <Show
        when={p.icon}
        fallback={
          <>
            <span class="pile">
              <For each={p.stills ?? []}>
                {(x, i) => (
                  <i style={{ "--i": i(), "--n": n() }}>
                    <Still of={x} />
                  </i>
                )}
              </For>
            </span>
            <span>{p.title}</span>
          </>
        }
      >
        <For each={p.stills ?? []}>{(x) => <Still of={x} />}</For>
        <span class="sign">
          <Icon name={p.icon} />
        </span>
        {p.title}
      </Show>
    </button>
  );
};

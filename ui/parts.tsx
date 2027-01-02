// What every screen is made of: the library's parts, and the few that have to know raea.
import { uiText } from "./lang.ts";
import { type Block, type Line, type Inline, marked, report } from "../sdk/edit/report.ts";
import type { JSX } from "@solidjs/web";
import { createSignal, For, onCleanup, Show } from "solid-js";
import type { IconName } from "../library/core/icons.ts";
import { Ask as Asks } from "../library/solid/dialog.tsx";
import { Divider, type Sizes } from "../library/solid/divider.tsx";
import { Empty } from "../library/solid/empty.tsx";
import { Face as Photo } from "../library/solid/face.tsx";
import { Icon } from "../library/solid/icon.tsx";
import { Logo } from "../library/solid/logo.tsx";
import { Rows } from "../library/solid/row.tsx";
import { Section } from "../library/solid/section.tsx";
import { Stats } from "../library/solid/stat.tsx";
import { Tags } from "../library/solid/tag.tsx";
import { mended, toast } from "../library/solid/toast.tsx";
import { file, here, picture, set, settled } from "./api.ts";
import type { Axis } from "./arrange.ts";
import { spoken, tone } from "./arrange.ts";

export { clock } from "../library/core/clock.ts";
export type { IconName } from "../library/core/icons.ts";
export { Button, Dot, IconButton } from "../library/solid/button.tsx";
export { Bars, Meter } from "../library/solid/bars.tsx";
export { Canvas } from "../library/solid/canvas.tsx";
export { Card, Cards } from "../library/solid/card.tsx";
export { Chip } from "../library/solid/chip.tsx";
export { Dialog } from "../library/solid/dialog.tsx";
export { Dots } from "../library/solid/dots.tsx";
export { Dropzone, FileButton } from "../library/solid/dropzone.tsx";
export { Field, Input } from "../library/solid/field.tsx";
export { Face as Photo, Faces } from "../library/solid/face.tsx";
export { Icon } from "../library/solid/icon.tsx";
export { Glow, Logo } from "../library/solid/logo.tsx";
export { Menu, menu, type MenuItem } from "../library/solid/menu.tsx";
export { Marks, Markup } from "../library/solid/markup.tsx";
export { Matrix, MatrixFrame } from "../library/solid/matrix.tsx";
export { Picture } from "../library/solid/picture.tsx";
export { Popover } from "../library/solid/popover.tsx";
export { Rail } from "../library/solid/rail.tsx";
export { Row, Rows } from "../library/solid/row.tsx";
export { Say } from "../library/solid/say.tsx";
export { Search } from "../library/solid/search.tsx";
export { Section } from "../library/solid/section.tsx";
export { Segment } from "../library/solid/segment.tsx";
export { Stories, Story, StoryButton } from "../library/solid/stories.tsx";
export { Switch } from "../library/solid/switch.tsx";
export { Tag, type Tone } from "../library/solid/tag.tsx";
export { Thumb } from "../library/solid/thumb.tsx";
export { Toast, toast } from "../library/solid/toast.tsx";
export { Tooltip } from "../library/solid/tooltip.tsx";
export { Top } from "../library/solid/top.tsx";

declare module "@solidjs/web" {
  namespace JSX {
    interface IntrinsicElements {
      "pip-avatar": { state?: string; color?: string; paused?: boolean };
    }
  }
}
/** What the browser wants for something that is or isn't so. */
export const yes = (is: boolean) => (is ? "true" : "false");
/** A part of a page that's a list, and isn't there while nothing's in it. */
export const Listed = <T,>(p: {
  title: string;
  of: T[];
  /** says how many there are */
  counted?: boolean;
  /** how they stand: in rows, unless they're pictures of works or bring their own look */
  class?: "works" | "";
  most?: number;
  /** what tells one from another, where they're read anew each time */
  by?: (x: T) => unknown;
  children: (x: () => T) => JSX.Element;
}) => {
  const All = () => (
    <For each={p.of.slice(0, p.most)} keyed={p.by ?? ((x) => x)}>
      {(x) => p.children(x)}
    </For>
  );
  return (
    <Show when={p.of.length}>
      <Section title={p.title} count={p.counted ? p.of.length : undefined}>
        {p.class === "" ? (
          <All />
        ) : p.class ? (
          <div class={p.class}>
            <All />
          </div>
        ) : (
          <Rows>
            <All />
          </Rows>
        )}
      </Section>
    </Show>
  );
};
/** An address to give somebody: pressing it copies it. */
export const Address = (p: { of: string }) => (
  <button
    type="button"
    class="link across"
    onClick={() => void act(navigator.clipboard.writeText(p.of), "Copied")}
  >
    <span class="cut line">{p.of.replace(/^https?:\/\//, "")}</span>
    <Icon name="copy" />
    {uiText("Copy")}
  </button>
);
/** What raea has of its own has raea's icons. */
const OURS: Record<string, IconName> = { generate: "sparkle", phone: "phone" };
/** An app's own logo, or a plug where nobody has a picture of it. */
export const AppLogo = (p: { of: string }) => (
  <Logo
    class="app"
    src={
      p.of && !OURS[p.of]
        ? picture(here().apps?.find((a) => a.id === p.of)?.logo ?? p.of)
        : undefined
    }
  >
    <Icon name={OURS[p.of] ?? "plug"} />
  </Logo>
);

const NAMES =
    "Biscuit Mochi Waffles Pepper Ziggy Socks Olive Maple Figaro Noodle Miso Clementine Tofu Marble Juniper Boots Pumpkin Sesame Churro Whiskers Hazel Domino Truffle Gizmo Poppy Mittens Pretzel Cosmo Dumpling Luna Bagel Simba Cricket Nacho Willow Popcorn Felix Crumpet Pixel Ginger Bandit Muffin Toast Smudge Peanut Cleo Bean Tater Sprout Fudge Button Turnip Shadow Nimbus Beans Kiwi Radish".split(
      " ",
    ),
  // kept away from the red, amber, green and blue that say how things stand
  COLOURS = [
    "#8b5cf6",
    "#ec4899",
    "#f97316",
    "#06a5b8",
    "#a3a11a",
    "#c084fc",
    "#b5764c",
    "#64809c",
  ];
/** A project's agent goes by a name and a colour of its own, the same every time. */
export function agentOf(project: string) {
  let n = 0;
  for (const c of project) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return { name: NAMES[n % NAMES.length], colour: COLOURS[(n >>> 8) % COLOURS.length] };
}
/** An agent. It moves while it works, and sits still once it's done. */
export const Cat = (p: { of: string; live?: boolean }) => (
  <Photo class="cat">
    <pip-avatar
      aria-hidden="true"
      state={p.live ? "working" : "idle"}
      color={agentOf(p.of).colour}
      paused={!p.live}
    />
  </Photo>
);
/** What someone is called, and their photo if there's one. */
export const person = (who: string): { name: string; photo?: string; client?: boolean } => {
  // whoever it's made for, by the name they gave
  if (who.startsWith("client:")) return { name: who.slice(7), client: true };
  const w = here().people.find((x) => [x.name, x.title].includes(who));
  return { name: w?.title ?? who, photo: w?.photo && file(w.photo) };
};
export const Face = (p: { who: string }) => <Photo photo={person(p.who).photo} />;

/** Hears keys for as long as whatever asks is on the page. */
export const onKeys = (hear: (e: KeyboardEvent) => void) => {
  addEventListener("keydown", hear);
  onCleanup(() => removeEventListener("keydown", hear));
};

/** What's written in a page: its headings, its lists and its links. */
export const Words = (p: {
  of: string | Block[];
  /** shows a link as what it leads to, when it knows */
  link?: (to: string, says?: string) => JSX.Element | undefined;
  /** draws what isn't words */
  piece?: (b: Block) => JSX.Element;
  /** draws what stands in a sentence and isn't words */
  mark?: (m: Inline) => JSX.Element;
}): JSX.Element => {
  const line = (t: string): JSX.Element =>
    marked(t).map((x) => (typeof x === "string" ? plain(x) : p.mark?.(x)));
  const plain = (t: string) =>
    // a link to one of the project's own files is only its name here
    t
      .replace(/\[([^\]]+)\]\((?!https?:)[^)\s]+\)/g, "$1")
      .split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:[^)\s]+\)|https?:\/\/[^\s)]+)/)
      .map((x): JSX.Element => {
        const [, says, to] = /^\[(.+)\]\((.+)\)$/.exec(x) ?? [];
        if (to || /^https?:/.test(x))
          return (
            p.link?.(to ?? x, says) ?? (
              <a href={to ?? x} target="_blank" rel="noreferrer">
                {says ?? (URL.canParse(x) ? new URL(x).hostname.replace(/^www\./, "") : x)}
              </a>
            )
          );
        if (x.startsWith("`")) return <b>{x.slice(1, -1)}</b>;
        // what's bold may have a link in it
        return /^\*\*./.test(x) ? <b>{line(x.slice(2, -2))}</b> : x;
      });
  const List = (l: { of: Line[]; numbered?: boolean }): JSX.Element => {
    const each = () => (
      <For each={l.of}>
        {(x) => (
          <li>
            {line(x.text)}
            {x.items.length > 0 && <List of={x.items} numbered={x.items[0]?.numbered} />}
          </li>
        )}
      </For>
    );
    return l.numbered ? <ol>{each()}</ol> : <ul>{each()}</ul>;
  };
  const show = (b: Block) => {
    if (b.is === "head")
      return b.level === 1 ? (
        <h1>{line(b.text)}</h1>
      ) : b.level === 2 ? (
        <h2>{line(b.text)}</h2>
      ) : (
        <h3>{line(b.text)}</h3>
      );
    if (b.is === "lines" && !p.piece)
      return <List of={b.items.map(({ text }) => ({ text, items: [] }))} />;
    if (b.is === "text") {
      // numbers with no words around them are the point, so they're large
      const all = marked(b.text).filter((x) => typeof x !== "string" || x.trim());
      return all.every((x) => typeof x !== "string") ? (
        <Stats>{line(b.text)}</Stats>
      ) : (
        <p>{line(b.text)}</p>
      );
    }
    if (b.is === "quote") return <blockquote>{line(b.text)}</blockquote>;
    if (b.is === "list") return <List of={b.items} numbered={b.numbered} />;
    if (b.is === "table")
      return (
        <div class="table">
          <table>
            <For each={b.rows}>
              {(r, i) => (
                <tr>
                  <For each={r}>{(c) => (i() ? <td>{line(c)}</td> : <th>{line(c)}</th>)}</For>
                </tr>
              )}
            </For>
          </table>
        </div>
      );
    return p.piece?.(b);
  };
  return (
    <div class="words">
      <For each={typeof p.of === "string" ? report(p.of) : p.of}>{show}</For>
    </div>
  );
};

/** Nothing's here: why, and what would change that. The cat's asleep until there's something to do. */
export const None = (p: { children: JSX.Element; action?: JSX.Element }) => (
  <Empty lead={<Cat of="nobody" />} action={p.action}>
    {p.children}
  </Empty>
);

/** Factors by their values, each in its colour. */
export const Names = (p: {
  of: { name: string; value: string }[];
  all: Axis[];
  most?: number;
  /** takes one of them off */
  onRemove?: (name: string) => void;
}) => (
  <Tags
    items={p.of.map((x) => ({ id: x.name, label: spoken(x.value), tone: tone(p.all, x.name) }))}
    most={p.most}
    onRemove={p.onRemove}
  />
);
/** Something to fill in, over the page. It stays open if it couldn't be done, and says why. */
export const Ask = (p: {
  title: string;
  submit: string;
  class?: string;
  onDo: (given: Record<string, string>, files: Record<string, File>) => Promise<unknown>;
  onClose: () => void;
  children: JSX.Element;
}) => (
  <Asks
    title={p.title}
    submit={p.submit}
    class={p.class}
    onClose={p.onClose}
    onSubmit={(given) => {
      const is = (file: boolean) =>
        Object.fromEntries([...given].filter(([, v]) => v instanceof File === file)) as any;
      return act(p.onDo(is(false), is(true)));
    }}
  >
    {p.children}
  </Asks>
);

/** Does something, and says so if it couldn't be done. */
export async function act(what: Promise<unknown>, says?: string, undo?: () => void) {
  // what was pressed shows that it was, until what it changed is on the page
  const on = event?.type === "click" && (event.target as Element).closest?.("button");
  if (on) {
    on.setAttribute("data-busy", "");
    const over = () => settled().then(() => on.removeAttribute("data-busy"));
    void what.then(over, over);
  }
  try {
    await what;
    if (says) toast(says, { undo });
    else mended();
    return true;
  } catch (e) {
    toast((e as Error).message, { tone: "bad" });
    return false;
  }
}
/** Writes one of the first lines of a page, or takes it away. */
export const put = (page: string[], name: string, value?: string) => act(set(name, value, ...page));
/** Puts what a page is about away, with the way back. */
export const away = (page: string[], says: string) =>
  act(set("archived", "yes", ...page), says, () => void put(page, "archived"));
/* how wide each panel was made, kept from visit to visit */
const [sizes, setSizes] = createSignal<Record<string, number>>(
  JSON.parse(localStorage.getItem("sizes") ?? "{}"),
);
/** The widths that were dragged, for the element whose panels they are. */
export const dragged = (...names: string[]) =>
  Object.fromEntries(names.flatMap((n) => (sizes()[n] ? [[`--own-${n}`, `${sizes()[n]}px`]] : [])));
/** The edge between two panels, to drag. It sits in the gap before a panel, and `makes` says which it widens to the left
 *  and which to the right. The arrow keys move it, and two clicks put it back. */
export const Edge = (p: { label: string; before: number; makes: [string?, string?] }) => {
  let el!: HTMLDivElement;
  const keep = (is: Record<string, number>) => {
      setSizes(is);
      localStorage.setItem("sizes", JSON.stringify(is));
    },
    now = (n?: string) => n && el.parentElement!.querySelector(`[data-size="${n}"]`)!.clientWidth,
    others = () => Object.entries(sizes()).filter(([n]) => !p.makes.includes(n));
  return (
    <Divider
      ref={(d) => (el = d)}
      label={p.label}
      style={{ "grid-column": `${p.before}` }}
      sizes={p.makes.map(now) as Sizes}
      onChange={(to) =>
        keep(
          Object.fromEntries([...others(), ...p.makes.flatMap((n, i) => (n ? [[n, to[i]!]] : []))]),
        )
      }
      onReset={() => keep(Object.fromEntries(others()))}
    />
  );
};

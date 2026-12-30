// The small things every screen is made of.
import { type Block, type Line, type Inline, marked, report } from "../sdk/edit/report.ts";
import type { JSX } from "@solidjs/web";
import { createSignal, For, onCleanup, Show, untrack } from "solid-js";
import "./pip.js";
import { file, here, picture, set, settled } from "./api.ts";
import type { Axis } from "./arrange.ts";
import { spoken, tone } from "./arrange.ts";
import { ICONS } from "./icons.ts";
import { Mark } from "./mark.tsx";

declare module "@solidjs/web" {
  namespace JSX {
    interface IntrinsicElements {
      "pip-avatar": { state?: string; color?: string; paused?: boolean };
    }
  }
}
export type IconName = keyof typeof ICONS;
export const Icon = (p: { name: IconName }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[p.name]} />
  </svg>
);
/** What the browser wants for something that is or isn't so. */
export const yes = (is: boolean) => (is ? "true" : "false");
/** A button that is only an icon, with its name on hover. */
export const IconButton = (p: {
  icon: IconName;
  name: string;
  on?: boolean;
  off?: boolean;
  class?: string;
  opens?: string;
  children?: JSX.Element;
  onClick?: (e: MouseEvent) => void;
}) => (
  <button
    type="button"
    class={["quiet", p.class ?? "", { on: !!p.on }]}
    aria-label={p.name}
    aria-pressed={p.on === undefined ? undefined : yes(p.on)}
    data-tip={p.name}
    disabled={p.off}
    popovertarget={p.opens}
    onClick={(e) => p.onClick?.(e)}
  >
    <Icon name={p.icon} />
    {p.children}
  </button>
);
/** A button with words. One `main` to a page: what you came to do. `solid` is for the rest, `ghost` for the least of them. */
export const Button = (p: {
  kind?: "main" | "solid" | "ghost";
  icon?: IconName;
  class?: string;
  opens?: string;
  submit?: boolean;
  off?: boolean;
  on?: boolean;
  tip?: string;
  children?: JSX.Element;
  onClick?: (e: MouseEvent) => void;
}) => (
  <button
    type={p.submit ? "submit" : "button"}
    class={[p.kind ?? "solid", p.class ?? ""]}
    aria-pressed={p.on === undefined ? undefined : yes(p.on)}
    data-tip={p.tip}
    disabled={p.off}
    popovertarget={p.opens}
    onClick={(e) => p.onClick?.(e)}
  >
    {p.icon && <Icon name={p.icon} />}
    {p.children}
  </button>
);
/** One of a few things that can each be on or off. */
export const Chip = (p: {
  on?: boolean;
  children: JSX.Element;
  onPick?: () => void;
  /** opens a menu */
  onMenu?: (e: MouseEvent) => void;
  /** what opens under it, by its id */
  opens?: string;
}) => (
  <button
    type="button"
    popovertarget={p.opens}
    class="chip"
    aria-pressed={p.opens || p.onMenu ? undefined : yes(!!p.on)}
    onClick={(e) => (p.onMenu ? p.onMenu(e) : p.onPick?.())}
  >
    {p.children}
  </button>
);
/** Something that goes with what's being made, and can be left out. */
export const Held = (p: { icon?: IconName; name: string; says?: string; onOut: () => void }) => (
  <span class="chip">
    {p.icon && <Icon name={p.icon} />}
    <span>{p.name}</span>
    {p.says && <small>{p.says}</small>}
    <IconButton icon="close" name={`Leave out ${p.name}`} onClick={() => p.onOut()} />
  </span>
);
/** A line to say something in, with what sends it. It empties once what it said was taken. */
export const Say = (p: {
  name: string;
  placeholder?: string;
  does: string;
  icon?: IconName;
  value?: string;
  lead?: JSX.Element;
  class?: string;
  style?: JSX.CSSProperties;
  /** whether it can go with nothing in it */
  empty?: boolean;
  ref?: (f: HTMLInputElement) => void;
  onText?: (text: string) => void;
  onEscape?: () => void;
  onSay: (text: string) => unknown;
}) => (
  <form
    class={["say across", p.class ?? ""]}
    style={p.style}
    onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement,
        text = `${new FormData(form).get("text")}`.trim();
      if ((text || p.empty) && (await p.onSay(text))) form.reset();
    }}
  >
    {p.lead}
    <input
      name="text"
      autocomplete="off"
      aria-label={p.name}
      placeholder={p.placeholder ?? p.name}
      value={p.value ?? ""}
      ref={(f) => p.ref?.(f)}
      onInput={(e) => p.onText?.(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !p.onEscape) return;
        e.stopPropagation();
        p.onEscape();
      }}
    />
    <button type="submit" class="go middle" aria-label={p.does} data-tip={p.does}>
      <Icon name={p.icon ?? "send"} />
    </button>
  </form>
);
/** Something to fill in, with its name over it. */
export const Field = (p: { name: string; must?: boolean; children: JSX.Element }) => (
  <label class="field">
    <span>
      {p.name}
      {p.must && <small>Must have</small>}
    </span>
    {p.children}
  </label>
);
/** A field that's written down as soon as it's left. One that `must` have something in it isn't, while it's empty. */
export const Fill = (p: {
  name: string;
  value?: string;
  must?: boolean;
  /** how many lines it has, if it's more than one */
  rows?: number;
  type?: string;
  mode?: "decimal";
  placeholder?: string;
  fixed?: boolean;
  onPut: (text: string) => unknown;
}) => {
  const put = (e: { currentTarget: { value: string } }) => {
    const text = e.currentTarget.value;
    if (text.trim() || !p.must) p.onPut(text);
  };
  return (
    <Field name={p.name}>
      {p.rows ? (
        <textarea rows={p.rows} placeholder={p.placeholder} value={p.value ?? ""} onChange={put} />
      ) : (
        <input
          type={p.type}
          inputmode={p.mode}
          placeholder={p.placeholder}
          readonly={p.fixed}
          value={p.value ?? ""}
          onChange={put}
        />
      )}
    </Field>
  );
};
/** Something that's either so or not, with a word on what that means. */
export const Switch = (p: {
  lead?: JSX.Element;
  title: JSX.Element;
  says?: string;
  on?: boolean;
  off?: boolean;
  /** what it's called in the form it's in */
  name?: string;
  onSwitch?: (on: boolean) => void;
}) => (
  <label class="row across">
    {p.lead}
    <div>
      <b class="across">{p.title}</b>
      <small>{p.says}</small>
    </div>
    <input
      type="checkbox"
      role="switch"
      name={p.name}
      value={p.name && "yes"}
      disabled={p.off}
      checked={p.on}
      onChange={(e) => p.onSwitch?.(e.currentTarget.checked)}
    />
  </label>
);
/** A search over what's on the page. */
export const Find = (p: { name: string; placeholder?: string; onText: (text: string) => void }) => (
  <label class="search">
    <Icon name="search" />
    <input
      aria-label={p.name}
      placeholder={p.placeholder ?? p.name}
      autocomplete="off"
      onInput={(e) => p.onText(e.currentTarget.value)}
    />
  </label>
);
/** A small picture that stands for a video or a file. */
export const Thumb = (p: { src?: string; icon?: IconName; says?: string }) => (
  <span class="thumb">
    {p.src ? <img src={p.src} alt={p.says ?? ""} /> : <Icon name={p.icon ?? "clapper"} />}
  </span>
);
/** A part of a page under its own heading, and how many are in it. */
export const Part = (p: {
  title: JSX.Element;
  n?: number;
  class?: string;
  children: JSX.Element;
}) => (
  <section class={["part", p.class ?? ""]}>
    <h2>
      {p.title}
      {p.n !== undefined && <small>{p.n}</small>}
    </h2>
    {p.children}
  </section>
);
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
      <Part title={p.title} n={p.counted ? p.of.length : undefined}>
        {p.class === "" ? (
          <All />
        ) : (
          <div class={p.class ?? "rows"}>
            <All />
          </div>
        )}
      </Part>
    </Show>
  );
};
/** One thing in a list: a picture, its name, a word about it, and what can be done with it. */
export const Row = (p: {
  lead?: JSX.Element;
  title: JSX.Element;
  says?: JSX.Element;
  /** what pressing it does, and what that's called where it isn't opening it by its title */
  onOpen?: () => void;
  opens?: string;
  /** what's beside it needs so much room that it goes underneath on a phone */
  wide?: boolean;
  children?: JSX.Element;
}) => (
  <div class={["row across", { wide: !!p.wide }]}>
    {p.onOpen && (
      <button
        type="button"
        class="over"
        aria-label={p.opens ?? `Open ${p.title}`}
        onClick={() => p.onOpen!()}
      />
    )}
    {p.lead}
    <div>
      <b class="across">{p.title}</b>
      {p.says && <small>{p.says}</small>}
    </div>
    {p.children}
  </div>
);
/** An address to give somebody: pressing it copies it. */
export const Address = (p: { of: string }) => (
  <button
    type="button"
    class="link across"
    onClick={() => void act(navigator.clipboard.writeText(p.of), "Copied")}
  >
    <span class="cut line">{p.of.replace(/^https?:\/\//, "")}</span>
    <Icon name="copy" />
    Copy
  </button>
);
/** The name of whatever is under the pointer, if it's only an icon. One for the whole page. */
export function Tips() {
  let tip!: HTMLSpanElement;
  const show = (e: Event) => {
    const of = (e.target as Element).closest?.("[data-tip]");
    if (!of || e.type === "pointerdown") return tip.matches(":popover-open") && tip.hidePopover();
    const r = of.getBoundingClientRect(),
      beside = !!of.closest("nav.rail");
    const pic = of.getAttribute("data-pic");
    tip.replaceChildren(
      ...(pic ? [Object.assign(new Image(), { src: pic, alt: "" })] : []),
      Object.assign(document.createElement("b"), { textContent: of.getAttribute("data-tip") }),
      // what it is, each factor's name beside its value in that factor's colour
      ...(JSON.parse(of.getAttribute("data-tags") ?? "[]") as string[][]).map(
        ([tint, name, value]) => {
          const row = document.createElement("span");
          row.append(
            Object.assign(document.createElement("small"), { textContent: name }),
            Object.assign(document.createElement("span"), {
              className: `tone ${tint}`,
              textContent: value,
            }),
          );
          return row;
        },
      ),
    );
    tip.classList.toggle("seeing", !!pic);
    tip.showPopover();
    const w = tip.offsetWidth,
      h = tip.offsetHeight,
      below = r.bottom + 8 + h < innerHeight ? r.bottom + 8 : r.top - 8 - h;
    tip.style.left = `${beside ? r.right + 8 : Math.max(8, Math.min(innerWidth - w - 8, r.left + (r.width - w) / 2))}px`;
    tip.style.top = `${beside ? r.top + (r.height - h) / 2 : below}px`;
  };
  addEventListener("pointerover", (e) => (e as PointerEvent).pointerType === "mouse" && show(e));
  addEventListener("pointerdown", show, true);
  return <span ref={tip} class="tip" popover="manual" />;
}

/** A space's or an identity's logo, or its first letter until it has one. */
export const Logo = (p: { src?: string; name: string; class?: string }) => (
  <span class={["logo", p.class ?? ""]}>
    {p.src ? <Mark src={p.src!} /> : p.name[0]?.toUpperCase()}
  </span>
);

/** The light a picture throws on what's behind it, in its own colours. */
export const Glow = (p: { src: string }) => <img class="glow" src={p.src} alt="" />;

/** What raea has of its own has raea's icons. */
const OURS: Record<string, keyof typeof ICONS> = { generate: "sparkle", phone: "phone" };
/** An app's own logo, or a plug where nobody has a picture of it. */
export const AppLogo = (p: { of: string }) => {
  const [none, setNone] = createSignal(false);
  return (
    <span class="logo app">
      {p.of && !OURS[p.of] && !none() ? (
        <Mark
          src={picture(here().apps?.find((a) => a.id === p.of)?.logo ?? p.of)}
          onNone={() => setNone(true)}
        />
      ) : (
        <Icon name={OURS[p.of] ?? "plug"} />
      )}
    </span>
  );
};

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
  <span class="face cat">
    <pip-avatar
      aria-hidden="true"
      state={p.live ? "working" : "idle"}
      color={agentOf(p.of).colour}
      paused={!p.live}
    />
  </span>
);
/** What someone is called, and their photo if there's one. */
export const person = (who: string): { name: string; photo?: string; client?: boolean } => {
  // whoever it's made for, by the name they gave
  if (who.startsWith("client:")) return { name: who.slice(7), client: true };
  const w = here().people.find((x) => [x.name, x.title].includes(who));
  return { name: w?.title ?? who, photo: w?.photo && file(w.photo) };
};
export const Face = (p: { who: string }) => <Photo src={person(p.who).photo} />;
export const Photo = (p: { src?: string }) => (
  <span class="face">{p.src ? <img src={p.src} alt="" /> : <Icon name="user" />}</span>
);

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
        <div class="stats">{line(b.text)}</div>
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

/** Nothing's here: why, and what would change that. */
export const None = (p: { children: JSX.Element; does?: JSX.Element }) => (
  <div class="none stack">
    <Cat of="nobody" />
    <p>{p.children}</p>
    {p.does}
  </div>
);

export type Tone = "bad" | "soon" | "you" | "good" | "calm";
/** How something stands, in a word on its own colour. */
export const Tag = (p: { tone?: Tone; children: JSX.Element }) => (
  <span class={["pill", p.tone ?? "calm"]}>{p.children}</span>
);
/** Factors by their values, each in its colour. Two at most, unless there's room. */
export const Names = (p: {
  of: { name: string; value: string }[];
  all: Axis[];
  most?: number;
  /** takes one of them off */
  onOut?: (name: string) => void;
}) => (
  <>
    <For each={p.of.slice(0, p.most ?? 9)}>
      {(x) => (
        <span class={["tone", tone(p.all, x.name)]}>
          {spoken(x.value)}
          <Show when={p.onOut}>
            <button
              class="middle"
              type="button"
              aria-label={`Take off ${spoken(x.value)}`}
              onClick={() => p.onOut!(x.name)}
            >
              <Icon name="close" />
            </button>
          </Show>
        </span>
      )}
    </For>
    {p.of.length > (p.most ?? 9) && <small>+{p.of.length - p.most!}</small>}
  </>
);
/** A choice between two or three things, one of which is so. */
export const Seg = <T extends string>(p: {
  name: string;
  of: { is: T; says: JSX.Element; icon?: IconName; n?: number }[];
  at: T;
  onPick: (is: T) => void;
}) => (
  <span class="seg" role="group" aria-label={p.name}>
    <For each={p.of} keyed={(o) => o.is}>
      {(o) => (
        <button type="button" aria-pressed={yes(o().is === p.at)} onClick={() => p.onPick(o().is)}>
          {o().icon && <Icon name={o().icon!} />}
          <span>{o().says}</span>
          {o().n !== undefined && <small>{o().n}</small>}
        </button>
      )}
    </For>
  </span>
);
/** The top of every page: the way back, whose it is and what it's called, where you are in it, and what it can do. */
export const Top = (p: {
  title: JSX.Element;
  logo?: JSX.Element;
  onBack?: () => void;
  /** what its name opens */
  onTitle?: () => void;
  about?: string;
  /** beside the name */
  by?: JSX.Element;
  /** in the middle */
  tabs?: JSX.Element;
  onMenu?: (e: MouseEvent) => void;
  children?: JSX.Element;
}) => {
  const Name = () => (
    <>
      {p.logo}
      {typeof p.title === "string" ? <h1>{p.title}</h1> : p.title}
    </>
  );
  return (
    <header class={["top", { tabbed: !!p.tabs }]} onContextMenu={(e) => p.onMenu?.(e)}>
      {p.onBack && <IconButton icon="back" name="Back" onClick={() => p.onBack!()} />}
      {p.onTitle ? (
        <button type="button" class="who" title={p.about} onClick={() => p.onTitle!()}>
          <Name />
        </button>
      ) : (
        <span class="who">
          <Name />
        </span>
      )}
      {p.by}
      {p.tabs}
      <span class="does">{p.children}</span>
    </header>
  );
};

let count = 0;
/** What opens under a button. */
export function Pop(p: {
  button: (id: string) => JSX.Element;
  class?: string;
  children: JSX.Element;
}) {
  const id = `pop${++count}`;
  return (
    <>
      {p.button(id)}
      <div id={id} popover="auto" class={["pop", p.class ?? ""]}>
        {p.children}
      </div>
    </>
  );
}
/** Something shown over the page, until it's closed or pressed beside. */
export const Sheet = (p: {
  name: string;
  class?: string;
  onClose: () => void;
  children: JSX.Element;
}) => (
  <dialog
    aria-label={p.name}
    class={p.class}
    ref={(d) => queueMicrotask(() => d.showModal())}
    onClose={() => p.onClose()}
    onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
  >
    <IconButton
      icon="close"
      name="Close"
      class="shut"
      onClick={(e) => (e.currentTarget as Element).closest("dialog")!.close()}
    />
    {p.children}
  </dialog>
);
/** Something to fill in, over the page. It stays open if it couldn't be done. */
export const Ask = (p: {
  title: string;
  does: string;
  class?: string;
  onDo: (given: Record<string, string>, files: Record<string, File>) => Promise<unknown>;
  onClose: () => void;
  children: JSX.Element;
}) => (
  <Sheet name={p.title} class={p.class} onClose={p.onClose}>
    <form
      class="ask"
      onSubmit={async (e) => {
        e.preventDefault();
        const all = [...new FormData(e.currentTarget as HTMLFormElement)],
          is = (file: boolean) =>
            Object.fromEntries(all.filter(([, v]) => v instanceof File === file)) as any;
        if (await act(p.onDo(is(false), is(true)))) p.onClose();
      }}
    >
      <h2>{p.title}</h2>
      {p.children}
      <Button kind="main" submit>
        {p.does}
      </Button>
    </form>
  </Sheet>
);
/** A picture to choose, shown as it will be. */
export const Picture = (p: {
  name: string;
  src?: string;
  class?: string;
  children?: JSX.Element;
  onPick?: (f: File) => void;
}) => {
  const [mine, setMine] = createSignal<string>();
  return (
    <label class={["pick", p.class ?? ""]} data-tip={p.name}>
      <Show when={mine() ?? p.src} fallback={p.children ?? <Icon name="image" />}>
        {/* a person's is a photo, and anything else a logo */}
        {p.class !== "round" ? (
          <Mark src={(mine() ?? p.src)!} />
        ) : (
          <img src={mine() ?? p.src} alt="" />
        )}
      </Show>
      <input
        type="file"
        name="picture"
        accept="image/*"
        aria-label={p.name}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          if (!f) return;
          setMine(URL.createObjectURL(f));
          p.onPick?.(f);
        }}
      />
    </label>
  );
};
export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${`${Math.floor(seconds % 60)}`.padStart(2, "0")}`;

export type Item = {
  name: string;
  icon?: IconName;
  logo?: { src?: string; name: string };
  /** an app, by whose logo it goes */
  app?: string;
  hint?: string;
  danger?: boolean;
  run: () => void;
};
type Off = false | undefined | "" | 0;
const [menu, setMenu] = createSignal<{ x: number; y: number; name?: string; groups: Item[][] }>();
/** What can be done to whatever was pressed, by a right-click or a button. Groups have a line between them. */
export function choices(e: MouseEvent, groups: (Item | Off)[][], name?: string) {
  e.preventDefault();
  e.stopPropagation();
  const all = groups.map((g) => g.filter((i): i is Item => !!i)).filter((g) => g.length),
    r = (e.currentTarget as Element).getBoundingClientRect();
  if (all.length)
    setMenu({
      name,
      groups: all,
      ...(e.type === "contextmenu"
        ? { x: e.clientX, y: e.clientY }
        : { x: r.right - 220, y: r.bottom + 6 }),
    });
}
const [told, setTold] = createSignal<{ says: string; wrong?: boolean; undo?: () => void }>();
let later: ReturnType<typeof setTimeout>;
/** Says what was done, with the way back if there is one. */
export function tell(says: string, more: { wrong?: boolean; undo?: () => void } = {}) {
  clearTimeout(later);
  setTold({ says, ...more });
  later = setTimeout(() => setTold(), more.undo || more.wrong ? 8000 : 3000);
}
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
    if (says) tell(says, { undo });
    // what went wrong before is over with
    else if (untrack(told)?.wrong) setTold();
    return true;
  } catch (e) {
    tell((e as Error).message, { wrong: true });
    return false;
  }
}
/** Writes one of the first lines of a page, or takes it away. */
export const put = (page: string[], name: string, value?: string) => act(set(name, value, ...page));
/** Puts what a page is about away, with the way back. */
export const away = (page: string[], says: string) =>
  act(set("archived", "yes", ...page), says, () => void put(page, "archived"));
/** The menu that's open and the word that's being said, if there are any. */
export const Said = () => (
  <>
    <Show when={menu()} keyed>
      {(m) => (
        <div
          class="pop menu"
          role="menu"
          popover="auto"
          ref={(d) =>
            queueMicrotask(() => {
              d.showPopover();
              d.style.left = `${Math.max(8, Math.min(m.x, innerWidth - d.offsetWidth - 8))}px`;
              d.style.top = `${Math.max(8, Math.min(m.y, innerHeight - d.offsetHeight - 8))}px`;
              d.querySelector("button")?.focus();
            })
          }
          onToggle={(e) => (e as ToggleEvent).newState === "closed" && setMenu()}
          onKeyDown={(e) => {
            const all = [...e.currentTarget.querySelectorAll("button")],
              i = all.indexOf(document.activeElement as HTMLButtonElement),
              by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!by) return;
            e.preventDefault();
            all.at((i + by) % all.length)!.focus();
          }}
        >
          {m.name && <b class="cut">{m.name}</b>}
          <For each={m.groups}>
            {(g) => (
              <div>
                <For each={g}>
                  {(i) => (
                    <button
                      type="button"
                      role="menuitem"
                      class={["across", { danger: !!i.danger }]}
                      onClick={() => {
                        setMenu();
                        i.run();
                      }}
                    >
                      {i.logo && <Logo src={i.logo!.src} name={i.logo!.name} />}
                      {i.app && <AppLogo of={i.app!} />}
                      {i.icon && <Icon name={i.icon!} />}
                      {i.name}
                      <small>{i.hint}</small>
                    </button>
                  )}
                </For>
              </div>
            )}
          </For>
        </div>
      )}
    </Show>
    <Show when={told()} keyed>
      {(t) => (
        <div
          class={["toast across", { wrong: !!t.wrong }]}
          role={t.wrong ? "alert" : "status"}
          popover="manual"
          // over whatever is being filled in, which is over the page
          ref={(d) => queueMicrotask(() => d.isConnected && d.showPopover())}
        >
          <span>{t.says}</span>
          <Show when={t.undo}>
            <button
              type="button"
              onClick={() => {
                t.undo!();
                setTold();
              }}
            >
              Undo
            </button>
          </Show>
        </div>
      )}
    </Show>
  </>
);

/* how wide each panel was made, kept from visit to visit */
const [sizes, setSizes] = createSignal<Record<string, number>>(
  JSON.parse(localStorage.getItem("sizes") ?? "{}"),
);
/** The widths that were dragged, for the element whose panels they are. */
export const dragged = (...names: string[]) =>
  Object.fromEntries(names.flatMap((n) => (sizes()[n] ? [[`--own-${n}`, `${sizes()[n]}px`]] : [])));
/** The edge between two panels, to drag. It sits in the gap before a panel, and `makes` says which it widens to the left
 *  and which to the right. The arrow keys move it, and two clicks put it back. */
export const Edge = (p: { name: string; before: number; makes: [string?, string?] }) => {
  let el!: HTMLDivElement;
  const move = () => {
      const [left, right] = p.makes,
        now = (n: string) => el.parentElement!.querySelector(`[data-size="${n}"]`)!.clientWidth,
        was = { ...(left && { [left]: now(left) }), ...(right && { [right]: now(right) }) };
      return (by: number) =>
        setSizes((s) => ({
          ...s,
          ...(left && { [left]: Math.max(240, was[left] + by) }),
          ...(right && { [right]: Math.max(240, was[right] - by) }),
        }));
    },
    keep = () => localStorage.setItem("sizes", JSON.stringify(sizes()));
  return (
    // biome-ignore lint/a11y: a separator that moves is one to focus on
    <div
      ref={el}
      class="divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={p.name}
      tabindex="0"
      style={{ "grid-column": `${p.before}` }}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        const to = move(),
          from = e.clientX,
          drag = (e: PointerEvent) => to(e.clientX - from);
        el.setPointerCapture(e.pointerId);
        el.addEventListener("pointermove", drag);
        el.addEventListener(
          "lostpointercapture",
          () => {
            el.removeEventListener("pointermove", drag);
            keep();
          },
          { once: true },
        );
      }}
      onKeyDown={(e) => {
        const by = { ArrowLeft: -24, ArrowRight: 24 }[e.key];
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        move()(by);
        keep();
      }}
      onDblClick={() => {
        setSizes((s) =>
          Object.fromEntries(Object.entries(s).filter(([n]) => !p.makes.includes(n))),
        );
        keep();
      }}
    />
  );
};

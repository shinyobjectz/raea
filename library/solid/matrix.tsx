import type { JSX } from "@solidjs/web";
import { createMemo, For, omit, Show, untrack } from "solid-js";
import {
  type Arranged,
  arrange,
  type Axis,
  called,
  flipped,
  type Group,
  STANDINGS,
  type Standing,
  same,
  spoken,
  tone,
  type View,
  within,
} from "../core/arrange.ts";
import "../css/base.css";
import { Button, Dot, IconButton } from "./button.tsx";
import { Faces } from "./face.tsx";
import { Icon } from "./icon.tsx";
import { Popover, type PopoverProps } from "./popover.tsx";
import { Switch } from "./switch.tsx";
import { Tag } from "./tag.tsx";
import "../css/matrix.css";

export type { Group, Standing, View } from "../core/arrange.ts";

export type MatrixItem = {
  id: string;
  /** what it's called: "Version 3", by its place in the list, unless you say */
  label?: string;
  /** whatever tells it from the others, in plain words. A size is said as its shape */
  factors: Group;
  /** `review` unless you say */
  standing?: Standing;
  /** a picture of it, shown when it's pointed at where the page has a `Tooltip`, and over its column */
  still?: string;
};
type People = { id: string; photo?: string }[];
type Words = {
  /** the heading of all of them */
  all?: string;
  filter?: string;
  reset?: string;
};
type OwnFrame = {
  /** things laid out by `arrange`, from core/arrange */
  arranged: Arranged;
  /** what the filter leaves out */
  view?: View;
  /** Without it there's no filter */
  onView?: (view: View) => void;
  /** the group that's picked: a row, a column, or {} for all of them */
  value?: Group;
  /** Pressing the one that's picked lets go of it */
  onChange?: (group?: Group) => void;
  onMenu?: (e: MouseEvent, group: Group) => void;
  /** who has something waiting on exactly this group */
  people?: (group: Group) => People;
  /** how many there are, said beside the heading of all of them */
  count?: number;
  /** a picture over a column */
  still?: (name: string, value: string) => string | undefined;
  /** what a value means, on hover */
  note?: (name: string, value: string) => string | undefined;
  /** the least a heading, a column and a row may take, in pixels */
  room?: [heading: number, column: number, row: number];
  words?: Words;
  style?: JSX.CSSProperties;
};
const FRAME = [
  ...(["arranged", "view", "onView", "value", "onChange", "onMenu", "people", "count"] as const),
  ...(["still", "note", "room", "words", "style", "children"] as const),
] as const;
export type MatrixFrameProps = OwnFrame & Omit<JSX.IntrinsicElements["div"], keyof OwnFrame>;
/** What every matrix has: the filter in its corner, the first factor across the top, and the rest down the side. What's in it
 *  is yours, each at the `area` of its cell; a button of the class `square` looks like the ones in `Matrix`. */
export function MatrixFrame(p: MatrixFrameProps) {
  const room = () => p.room ?? [76, 62, 40],
    lined = (n: number, size: string) => `repeat(${Math.max(1, n)}, minmax(${size}))`;
  const Head = (h: { name?: string; value: string; where: Group; area?: string }) => (
    <Tag
      class={{ all: !h.name }}
      tone={h.name ? tone(p.arranged.axes, h.name) : undefined}
      style={{ "grid-area": h.area }}
      title={h.name && p.note?.(h.name, h.value)}
      aria-pressed={same(p.value, h.where) ? "true" : "false"}
      onClick={() => p.onChange?.(same(p.value, h.where) ? undefined : h.where)}
      onContextMenu={(e) => p.onMenu?.(e, h.where)}
    >
      <span>
        {spoken(h.value)}
        <Show when={!h.name && p.count !== undefined}>
          {" "}
          <small>{p.count}</small>
        </Show>
      </span>
      <Faces items={p.people?.(h.where) ?? []} />
    </Tag>
  );
  return (
    <div
      {...omit(p, ...FRAME)}
      class={["raea raea-matrix", p.class]}
      style={{
        "grid-template-columns": `${lined(p.arranged.deep, `${p.arranged.deep > 1 ? room()[0] : 148}px, auto`)} ${lined(p.arranged.columns.length, `${room()[1]}px, 1fr`)}`,
        "grid-template-rows": `auto ${lined(p.arranged.rows, `${room()[2]}px, 112px`)}`,
        ...p.style,
      }}
    >
      <div class="corner" style={{ "grid-area": `1 / 1 / 2 / ${p.arranged.deep + 1}` }}>
        {p.onView && p.arranged.axes.length > 0 && (
          <MatrixFilter
            axes={p.arranged.axes}
            value={p.view ?? { off: [], hidden: {} }}
            onChange={p.onView}
            words={p.words}
          />
        )}
        <Head where={{}} value={p.words?.all ?? "Everything"} />
      </div>
      <For each={p.arranged.columns}>
        {(value, i) => (
          <div class="column" style={{ "grid-area": `1 / ${p.arranged.deep + 1 + i()}` }}>
            <Show when={p.still?.(p.arranged.column.name, value)}>
              {(src) => <img src={src()} alt="" />}
            </Show>
            {value && (
              <Head
                name={p.arranged.column.name}
                value={value}
                where={{ [p.arranged.column.name]: value }}
              />
            )}
          </div>
        )}
      </For>
      <For each={p.arranged.side}>
        {(level) => (
          <For each={level}>
            {(h) => (
              <Show when={h.value}>
                <Head name={h.name} value={h.value} where={h.where} area={h.area} />
              </Show>
            )}
          </For>
        )}
      </For>
      {p.children}
    </div>
  );
}

type Own<T extends MatrixItem> = {
  items: T[];
  /** the names of factors that are plain facts, as where something was: they come last and have no colour */
  facts?: string[];
  /** the one that's being looked at */
  current?: string;
  onOpen?: (id: string) => void;
  /** it was pressed twice: to see it by itself */
  onAlone?: (id: string) => void;
  /** what's in its square, in place of its number or its mark */
  children?: (item: T) => JSX.Element;
  words?: Words & {
    /** what each way of standing is called */
    standings?: Partial<Record<Standing, string>>;
  };
};
export type MatrixProps<T extends MatrixItem = MatrixItem> = Own<T> &
  Omit<MatrixFrameProps, keyof Own<T> | "arranged" | "count" | "still">;
const MARK: Partial<Record<Standing, "check" | "undo">> = { approved: "check", changes: "undo" };
/** Every version of something in one grid. A square is one of them and says how it stands; a heading is everything under it. */
export function Matrix<T extends MatrixItem>(p: MatrixProps<T>) {
  const m = createMemo(() => arrange(p.items, p.view, { facts: p.facts }));
  return (
    <MatrixFrame
      {...omit(p, "items", "facts", "current", "onOpen", "onAlone", "children")}
      arranged={m()}
      count={m().seen.length}
      // what a value looks like: the first one that has it
      still={(name, value) => p.items.find((x) => x.factors[name] === value && x.still)?.still}
    >
      <For each={m().cells}>
        {(c) => (
          <div class="cell" style={{ "grid-area": c.area }}>
            <For each={c.items}>
              {(x) => {
                // a square is made again when any of this changes
                const its = untrack(() => called(x.factors, m().axes)),
                  where = Object.fromEntries(its.map((f) => [f.name, f.value])),
                  n = untrack(() => p.items.indexOf(x)) + 1,
                  label = x.label ?? `Version ${n}`,
                  stands = x.standing ?? "review";
                return (
                  <button
                    type="button"
                    class="square"
                    data-standing={stands}
                    data-in={p.value && within(where, p.value) ? "" : undefined}
                    aria-label={`${label}, ${p.words?.standings?.[stands] ?? STANDINGS[stands]}`}
                    data-tip={label}
                    data-tags={JSON.stringify(
                      its.map((f) => [tone(m().axes, f.name), spoken(f.name), spoken(f.value)]),
                    )}
                    data-pic={x.still}
                    aria-current={x.id === p.current ? "true" : undefined}
                    onClick={() => p.onOpen?.(x.id)}
                    onDblClick={() => p.onAlone?.(x.id)}
                    onContextMenu={(e) => p.onMenu?.(e, where)}
                  >
                    {p.children ? p.children(x) : MARK[stands] ? <Icon name={MARK[stands]} /> : n}
                    <Faces items={p.people?.(where) ?? []} />
                  </button>
                );
              }}
            </For>
          </div>
        )}
      </For>
    </MatrixFrame>
  );
}

type OwnFilter = { axes: Axis[]; value: View; onChange: (view: View) => void; words?: Words };
export type MatrixFilterProps = OwnFilter & Omit<PopoverProps, keyof OwnFilter | "button">;
/** Which factors a matrix goes by, and which of their values are on it. At least one value of each stays. */
export function MatrixFilter(p: MatrixFilterProps) {
  const less = () => p.value.off.length > 0 || Object.values(p.value.hidden).some((l) => l.length);
  return (
    <Popover
      {...omit(p, "axes", "value", "onChange", "words")}
      class={["raea-filter", p.class]}
      button={(id) => (
        <IconButton
          icon="filter"
          label={p.words?.filter ?? "Filter"}
          kind="solid"
          popovertarget={id}
        >
          {less() && <Dot />}
        </IconButton>
      )}
    >
      <For each={p.axes} keyed={(a) => a.name}>
        {(a) => {
          const hidden = () => p.value.hidden[a().name] ?? [],
            on = () => !p.value.off.includes(a().name);
          return (
            <fieldset data-tone={tone(p.axes, a().name)}>
              <label>
                {a().name}
                <Switch
                  value={on()}
                  onChange={() => p.onChange({ ...p.value, off: flipped(p.value.off, a().name) })}
                />
              </label>
              <Show when={on()}>
                <For each={a().values}>
                  {(value) => (
                    <Tag
                      aria-pressed={hidden().includes(value) ? "false" : "true"}
                      onClick={() => {
                        const now = flipped(hidden(), value);
                        if (now.length < a().values.length)
                          p.onChange({
                            ...p.value,
                            hidden: { ...p.value.hidden, [a().name]: now },
                          });
                      }}
                    >
                      {spoken(value)}
                    </Tag>
                  )}
                </For>
              </Show>
            </fieldset>
          );
        }}
      </For>
      {less() && (
        <Button onClick={() => p.onChange({ off: [], hidden: {} })}>
          {p.words?.reset ?? "Reset"}
        </Button>
      )}
    </Popover>
  );
}

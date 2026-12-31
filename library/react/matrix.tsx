"use client";
import {
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  useMemo,
} from "react";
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
import { cx } from "./cx.ts";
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
  style?: CSSProperties;
};
export type MatrixFrameProps = OwnFrame & Omit<ComponentProps<"div">, keyof OwnFrame>;
/** What every matrix has: the filter in its corner, the first factor across the top, and the rest down the side. What's in it
 *  is yours, each at the `area` of its cell; a button of the class `square` looks like the ones in `Matrix`. */
export function MatrixFrame({
  arranged: of,
  view = { off: [], hidden: {} },
  onView,
  value,
  onChange,
  onMenu,
  people,
  count,
  still,
  note,
  room = [76, 62, 40],
  words,
  style,
  className,
  children,
  ...rest
}: MatrixFrameProps) {
  const lined = (n: number, size: string) => `repeat(${Math.max(1, n)}, minmax(${size}))`,
    head = (says: string, where: Group, name?: string, area?: string) => (
      <Tag
        key={area}
        className={name ? undefined : "all"}
        tone={name ? tone(of.axes, name) : undefined}
        style={{ gridArea: area }}
        title={name && note?.(name, says)}
        aria-pressed={same(value, where)}
        onClick={() => onChange?.(same(value, where) ? undefined : where)}
        onContextMenu={(e) => onMenu?.(e, where)}
      >
        <span>
          {spoken(says)}
          {!name && count !== undefined && (
            <>
              {" "}
              <small>{count}</small>
            </>
          )}
        </span>
        <Faces items={people?.(where) ?? []} />
      </Tag>
    );
  return (
    <div
      {...rest}
      className={cx("raea raea-matrix", className)}
      style={{
        gridTemplateColumns: `${lined(of.deep, `${of.deep > 1 ? room[0] : 148}px, auto`)} ${lined(of.columns.length, `${room[1]}px, 1fr`)}`,
        gridTemplateRows: `auto ${lined(of.rows, `${room[2]}px, 112px`)}`,
        ...style,
      }}
    >
      <div className="corner" style={{ gridArea: `1 / 1 / 2 / ${of.deep + 1}` }}>
        {onView && of.axes.length > 0 && (
          <MatrixFilter axes={of.axes} value={view} onChange={onView} words={words} />
        )}
        {head(words?.all ?? "Everything", {})}
      </div>
      {of.columns.map((x, i) => {
        const { name } = of.column,
          src = still?.(name, x);
        return (
          <div key={x} className="column" style={{ gridArea: `1 / ${of.deep + 1 + i}` }}>
            {src && <img src={src} alt="" />}
            {x && head(x, { [name]: x }, name)}
          </div>
        );
      })}
      {of.side.flatMap((level) =>
        level.filter((h) => h.value).map((h) => head(h.value, h.where, h.name, h.area)),
      )}
      {children}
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
  children?: (item: T) => ReactNode;
  words?: Words & {
    /** what each way of standing is called */
    standings?: Partial<Record<Standing, string>>;
  };
};
export type MatrixProps<T extends MatrixItem = MatrixItem> = Own<T> &
  Omit<MatrixFrameProps, keyof Own<T> | "arranged" | "count" | "still">;
const MARK: Partial<Record<Standing, "check" | "undo">> = { approved: "check", changes: "undo" };
/** Every version of something in one grid. A square is one of them and says how it stands; a heading is everything under it. */
export function Matrix<T extends MatrixItem>({
  items,
  facts,
  current,
  onOpen,
  onAlone,
  children,
  ...rest
}: MatrixProps<T>) {
  const { view, value, words, people, onMenu } = rest,
    m = useMemo(() => arrange(items, view, { facts }), [items, view, facts]);
  return (
    <MatrixFrame
      {...rest}
      arranged={m}
      count={m.seen.length}
      // what a value looks like: the first one that has it
      still={(name, value) => items.find((x) => x.factors[name] === value && x.still)?.still}
    >
      {m.cells.map((c) => (
        <div key={c.area} className="cell" style={{ gridArea: c.area }}>
          {c.items.map((x) => {
            const its = called(x.factors, m.axes),
              where = Object.fromEntries(its.map((f) => [f.name, f.value])),
              n = items.indexOf(x) + 1,
              label = x.label ?? `Version ${n}`,
              stands = x.standing ?? "review",
              mark = MARK[stands];
            return (
              <button
                key={x.id}
                type="button"
                className="square"
                data-standing={stands}
                data-in={value && within(where, value) ? "" : undefined}
                aria-label={`${label}, ${words?.standings?.[stands] ?? STANDINGS[stands]}`}
                data-tip={label}
                data-tags={JSON.stringify(
                  its.map((f) => [tone(m.axes, f.name), spoken(f.name), spoken(f.value)]),
                )}
                data-pic={x.still}
                aria-current={x.id === current ? "true" : undefined}
                onClick={() => onOpen?.(x.id)}
                onDoubleClick={() => onAlone?.(x.id)}
                onContextMenu={(e) => onMenu?.(e, where)}
              >
                {children ? children(x) : mark ? <Icon name={mark} /> : n}
                <Faces items={people?.(where) ?? []} />
              </button>
            );
          })}
        </div>
      ))}
    </MatrixFrame>
  );
}

type OwnFilter = { axes: Axis[]; value: View; onChange: (view: View) => void; words?: Words };
export type MatrixFilterProps = OwnFilter &
  Omit<PopoverProps, keyof OwnFilter | "button" | "children">;
/** Which factors a matrix goes by, and which of their values are on it. At least one value of each stays. */
export function MatrixFilter({
  axes,
  value,
  onChange,
  words,
  className,
  ...rest
}: MatrixFilterProps) {
  const less = value.off.length > 0 || Object.values(value.hidden).some((l) => l.length);
  return (
    <Popover
      {...rest}
      className={cx("raea-filter", className)}
      button={(id) => (
        <IconButton icon="filter" label={words?.filter ?? "Filter"} kind="solid" popoverTarget={id}>
          {less && <Dot />}
        </IconButton>
      )}
    >
      {axes.map(({ name, values }) => {
        const hidden = value.hidden[name] ?? [],
          on = !value.off.includes(name);
        return (
          <fieldset key={name} data-tone={tone(axes, name)}>
            <label>
              {name}
              <Switch
                value={on}
                onChange={() => onChange({ ...value, off: flipped(value.off, name) })}
              />
            </label>
            {on &&
              values.map((x) => (
                <Tag
                  key={x}
                  aria-pressed={!hidden.includes(x)}
                  onClick={() => {
                    const now = flipped(hidden, x);
                    if (now.length < values.length)
                      onChange({ ...value, hidden: { ...value.hidden, [name]: now } });
                  }}
                >
                  {spoken(x)}
                </Tag>
              ))}
          </fieldset>
        );
      })}
      {less && (
        <Button onClick={() => onChange({ off: [], hidden: {} })}>{words?.reset ?? "Reset"}</Button>
      )}
    </Popover>
  );
}

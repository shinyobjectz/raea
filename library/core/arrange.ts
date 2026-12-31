// Things laid out by their factors: the first one makes the columns, and the rest nest down the side. A factor they all
// share says nothing, so it isn't one.

/** Factors by name, each with a value. A group of things is what they have in common, and {} is all of them. */
export type Group = Record<string, string>;
/** A factor that tells things apart. A plain fact, as where something was and its shape, has no colour. */
export type Axis = { name: string; values: string[]; fact?: true };
/** What a person changed about a matrix: factors that are off, and values that are hidden. */
export type View = { off: string[]; hidden: Record<string, string[]> };
/** A value beside one row or several, and what they have in common. */
type Heading = {
  name: string;
  value: string;
  where: Group;
  at: number;
  size: number;
  area: string;
};
export type Standing = "unmade" | "review" | "changes" | "changing" | "approved";
export const STANDINGS: Record<Standing, string> = {
  unmade: "Not made yet",
  review: "To review",
  changes: "Needs changes",
  changing: "Being changed",
  approved: "Approved",
};

type Has = { factors: Group };
/** Every factor that tells one thing from another, in the order they're met. `facts` come after the rest. */
export const axes = (items: Has[], facts: string[] = []): Axis[] =>
  [...new Set(items.flatMap((v) => Object.keys(v.factors)))]
    .map((name) => ({
      name,
      values: [...new Set(items.map((v) => v.factors[name]).filter((x) => x !== undefined))],
      ...(facts.includes(name) && { fact: true as const }),
    }))
    .filter((a) => a.values.length > 1)
    .sort((a, b) => +!!a.fact - +!!b.fact);

export function arrange<T extends Has>(
  items: T[],
  view: View = { off: [], hidden: {} },
  /** `whole` leaves out what has no value for something that's on, instead of giving it a place without a name */
  { facts, whole }: { facts?: string[]; whole?: boolean } = {},
) {
  const all = axes(items, facts),
    on = all.filter((a) => !view.off.includes(a.name)),
    seen = items.filter(
      (v) =>
        Object.entries(view.hidden).every(([k, l]) => !l.includes(v.factors[k])) &&
        !(whole && on.some((a) => v.factors[a.name] === undefined)),
    ),
    [column, ...down] = on.map((a) => ({
      ...a,
      values: a.values.filter((x) => !view.hidden[a.name]?.includes(x)),
    })),
    /** how many columns the headings at the side take */
    deep = Math.max(1, down.length),
    // what has none of its values comes last, with no name
    columns: string[] =
      column && seen.some((v) => v.factors[column.name] === undefined)
        ? [...column.values, ""]
        : (column?.values ?? []),
    key = (v: Has) => JSON.stringify(down.map((a) => v.factors[a.name])),
    order = (v: Has) => down.map((a) => a.values.indexOf(v.factors[a.name])),
    rows = [...new Map(seen.map((v) => [key(v), v])).values()].sort((a, b) => {
      const x = order(a),
        y = order(b),
        i = x.findIndex((n, k) => n !== y[k]);
      return i < 0 ? 0 : x[i] - y[i];
    });
  // a value beside several rows is one heading down all of them
  const side = down.map((_, level): Heading[] => {
    const out: Omit<Heading, "area">[] = [];
    rows.forEach((r, at) => {
      const where = Object.fromEntries(
          down.slice(0, level + 1).map((a) => [a.name, r.factors[a.name]]),
        ),
        last = out.at(-1);
      if (last && JSON.stringify(last.where) === JSON.stringify(where)) last.size++;
      else
        out.push({
          name: down[level].name,
          value: r.factors[down[level].name],
          where,
          at,
          size: 1,
        });
    });
    return out.map((h) => ({
      ...h,
      area: `${h.at + 2} / ${level + 1} / ${h.at + 2 + h.size} / ${level + 2}`,
    }));
  });
  const cells = rows.flatMap((r, row) =>
    (column ? columns : [undefined]).map((value, col) => ({
      row,
      col,
      /** what whatever is in it has in common */
      where: Object.fromEntries(
        [...down.map((a) => [a.name, r.factors[a.name]]), [column?.name, value]].filter(
          ([k, x]) => k && x,
        ),
      ) as Group,
      /** its place in the grid */
      area: `${row + 2} / ${deep + 1 + col}`,
      items: seen.filter(
        (v) => key(v) === key(r) && (!column || (v.factors[column.name] ?? "") === value),
      ),
    })),
  );
  return { axes: all, column, columns, side, deep, rows: rows.length, cells, seen };
}
/** What `arrange` makes of a list of things: the columns, the headings at the side, and how many rows. */
export type Arranged = Omit<ReturnType<typeof arrange>, "cells" | "seen">;

/** A value as a person says it: a size is the shape of the picture. */
export function spoken(value: string) {
  const [w, h] = /^(\d+)x(\d+)$/.exec(value)?.slice(1).map(Number) ?? [],
    common = (a: number, b: number): number => (b ? common(b, a % b) : a);
  return w && h ? `${w / common(w, h)}:${h / common(w, h)}` : value;
}
/** Whether something with these factors is part of a group. */
export const within = (factors: Group, group: Group) =>
  Object.entries(group).every(([k, v]) => factors[k] === v);
/** Whether two groups are the same one, in whatever order they're written. */
export const same = (a: Group | undefined, b: Group) =>
  !!a && Object.keys(a).length === Object.keys(b).length && within(a, b);
/** Which of the six colours a factor has: by its name's place, so it stays whatever order things are in. A plain fact has
 *  none. */
export const tone = (all: Axis[], name: string) => {
  const at = all
    .filter((a) => !a.fact)
    .map((a) => a.name)
    .sort()
    .indexOf(name);
  return at < 0 ? undefined : at % 6;
};
/** The values that tell something, or what a comment is about, from the others. */
export const called = (factors: Group, all: Axis[]) =>
  all
    .filter((a) => factors[a.name] !== undefined)
    .map((a) => ({ name: a.name, value: factors[a.name] }));
/** A few of something, with one more of it, or without it if it was one of them. */
export const flipped = <T>(l: T[], x: T) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]);

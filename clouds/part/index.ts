// What a client's part is made with, in its own convex folder:
//
//   settings.ts   export const { read, set } = settings<DataModel>({ phone: { title, says, icon, rows, set } });
//   rules.ts      export const { before } = rules<DataModel>({ send: async (ctx, going) => "why it can't go out yet" });
//   tools.ts      export const { list, use } = tools<DataModel>({ "book-phone": { says, takes, run } });
//
// The part is a component: it has tables of its own, and can't see anybody else's.
import {
  type GenericDataModel,
  type GenericMutationCtx,
  type GenericQueryCtx,
  type MutationBuilder,
  mutationGeneric,
  type QueryBuilder,
  queryGeneric,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Ask, By, Going, Had, Page, Row, Tool } from "./rows.js";

export type { Ask, By, Going, Had, Its, Page, Row, Tool } from "./rows.js";
const value = v.union(v.string(), v.boolean());
type Value = string | boolean;

type Pages<Its extends GenericDataModel> = Record<
  string,
  Omit<Page, "at" | "rows"> & {
    rows: (ctx: Pick<GenericQueryCtx<Its>, "db">) => Promise<Row[]> | Row[];
    /** somebody who runs the workspace changed one, or pressed it. It's already known to be one of `rows`, and to fit */
    set: (
      ctx: GenericMutationCtx<Its>,
      name: string,
      value: Value,
      who: string,
    ) => Promise<unknown>;
  }
>;
const fits = (r: Row, x: Value) =>
  r.kind === "switch"
    ? typeof x === "boolean"
    : r.kind === "one"
      ? r.of.includes(x as string)
      : r.kind === "words"
        ? typeof x === "string" && (!!x.trim() || !r.needed)
        : r.kind === "do";
export const settings = <Its extends GenericDataModel>(pages: Pages<Its>) => ({
  read: (queryGeneric as QueryBuilder<Its, "public">)({
    args: {},
    returns: v.any(),
    handler: (ctx): Promise<Page[]> =>
      Promise.all(
        Object.entries(pages).map(async ([at, { title, says, icon, rows }]) => ({
          ...{ at, title, says, icon },
          rows: await rows(ctx),
        })),
      ),
  }),
  set: (mutationGeneric as MutationBuilder<Its, "public">)({
    args: { at: v.string(), name: v.string(), value, who: v.string() },
    returns: v.null(),
    handler: async (ctx, { at, name, value, who }) => {
      const page = Object.hasOwn(pages, at) ? pages[at] : undefined,
        row = page && (await page.rows(ctx)).find((r) => r.name === name);
      if (!page || !row) throw new ConvexError(`there's no setting ${name}`);
      if (!fits(row, value)) throw new ConvexError(`${name} can't be that`);
      await page.set(ctx, name, value, who);
      return null;
    },
  }),
});

type Rules<Its extends GenericDataModel> = {
  /** before anything is posted, emailed or delivered: why it can't be yet, for whoever reads it, or nothing if it can */
  send?: (
    ctx: Pick<GenericQueryCtx<Its>, "db">,
    going: Going,
  ) => Promise<string | undefined> | string | undefined;
};
export const rules = <Its extends GenericDataModel>({ send }: Rules<Its>) => ({
  before: (queryGeneric as QueryBuilder<Its, "public">)({
    // words, since a field in Convex can't have every name a factor can
    args: { going: v.string() },
    returns: v.union(v.string(), v.null()),
    handler: async (ctx, { going }) => (await send?.(ctx, JSON.parse(going))) ?? null,
  }),
});

type Tools<Its extends GenericDataModel> = Record<
  string,
  Omit<Tool, "name"> & {
    /** what raea is to ask first, somewhere else. It's called again with what came back, until there's nothing more.
     *  This goes before `run`, so what would say no has to say it here */
    asks?: (
      ctx: Pick<GenericQueryCtx<Its>, "db">,
      given: Record<string, string>,
      by: By,
      had: Had[],
    ) => Promise<Ask[]> | Ask[];
    /** changes the part's own tables, all of it or none. What it gives back is what the agent reads */
    run: (
      ctx: GenericMutationCtx<Its>,
      given: Record<string, string>,
      by: By,
      had: Had[],
    ) => Promise<unknown>;
  }
>;
const used = {
  name: v.string(),
  given: v.record(v.string(), v.string()),
  by: v.string(),
  had: v.string(),
};
export const tools = <Its extends GenericDataModel>(its: Tools<Its>) => {
  const one = (name: string, given: Record<string, string>) => {
    if (!Object.hasOwn(its, name)) throw new ConvexError(`there's no tool ${name}`);
    const { takes } = its[name],
      lacks = Object.keys(takes).find((k) => !k.endsWith("?") && !given[k]?.trim()),
      odd = Object.keys(given).find((k) => !(k in takes) && !(`${k}?` in takes));
    if (odd) throw new ConvexError(`${name} takes no ${odd}`);
    if (lacks) throw new ConvexError(`${name} needs ${lacks}: ${takes[lacks]}`);
    return its[name];
  };
  return {
    list: (queryGeneric as QueryBuilder<Its, "public">)({
      args: {},
      returns: v.any(),
      handler: async (): Promise<Tool[]> =>
        Object.entries(its).map(([name, { says, takes }]) => ({ name, says, takes })),
    }),
    asks: (queryGeneric as QueryBuilder<Its, "public">)({
      args: used,
      returns: v.string(),
      handler: async (ctx, { name, given, by, had }) =>
        JSON.stringify(
          (await one(name, given).asks?.(ctx, given, JSON.parse(by), JSON.parse(had))) ?? [],
        ),
    }),
    use: (mutationGeneric as MutationBuilder<Its, "public">)({
      args: used,
      returns: v.any(),
      handler: async (ctx, { name, given, by, had }) =>
        (await one(name, given).run(ctx, given, JSON.parse(by), JSON.parse(had))) ?? null,
    }),
  };
};

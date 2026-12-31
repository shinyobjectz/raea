// The matrix, as a client's own functions. A component can't tell who's asking, so `who` does: it gives a name, or throws.
//
//   export const { projects, matrix, say, approve } = matrixFor(components.matrix, { who });
//   raea(http, components.matrix, () => env.RAEA_KEY);
import {
  type Auth,
  type GenericDataModel,
  type GenericQueryCtx,
  httpActionGeneric,
  type HttpRouter,
  type MutationBuilder,
  mutationGeneric,
  type QueryBuilder,
  queryGeneric,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import type { ComponentApi } from "./_generated/component.js";
import { factors, spot } from "./schema.js";

type Asks<Its extends GenericDataModel> = {
  who: (
    ctx: Pick<GenericQueryCtx<Its>, "db"> & { auth: Auth },
    what: "read" | "say" | "approve",
    project?: string,
  ) => Promise<string>;
};
export const matrixFor = <Its extends GenericDataModel>(its: ComponentApi, { who }: Asks<Its>) => {
  const query = queryGeneric as QueryBuilder<Its, "public">,
    mutation = mutationGeneric as MutationBuilder<Its, "public">;
  return {
    projects: query({
      args: {},
      handler: async (ctx) => {
        await who(ctx, "read");
        return ctx.runQuery(its.public.projects, {});
      },
    }),
    matrix: query({
      args: { project: v.string() },
      handler: async (ctx, args) => {
        await who(ctx, "read", args.project);
        return ctx.runQuery(its.public.matrix, args);
      },
    }),
    say: mutation({
      args: {
        project: v.string(),
        text: v.string(),
        for: factors,
        at: v.optional(v.number()),
        spot,
      },
      handler: async (ctx, args) =>
        ctx.runMutation(its.public.say, { ...args, who: await who(ctx, "say", args.project) }),
    }),
    approve: mutation({
      args: { project: v.string(), on: v.number() },
      handler: async (ctx, args) =>
        ctx.runMutation(its.public.approve, {
          ...args,
          who: await who(ctx, "approve", args.project),
        }),
    }),
  };
};

const same = (a: string, b: string) => {
  let off = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) off |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return !off;
};
/** What raea's own servers may do here: say what was made and answered, and read what people said. */
export function raea(http: HttpRouter, its: ComponentApi, key: () => string | undefined) {
  http.route({
    path: "/raea",
    method: "POST",
    handler: httpActionGeneric(async (ctx, req) => {
      const has = key();
      if (!has || !same(req.headers.get("authorization") ?? "", `Bearer ${has}`))
        return new Response("no", { status: 401 });
      const { do: what, ...args } = await req.json(),
        does = {
          plan: () => ctx.runMutation(its.public.plan, args),
          made: () => ctx.runMutation(its.public.made, args),
          answer: () => ctx.runMutation(its.public.answer, args),
          since: () => ctx.runQuery(its.public.since, args),
        };
      if (!Object.hasOwn(does, what)) return Response.json({ error: "what?" }, { status: 400 });
      try {
        return Response.json({ is: await does[what as keyof typeof does]() });
      } catch (e) {
        if (!(e instanceof ConvexError)) throw e;
        return Response.json({ error: e.data }, { status: 400 });
      }
    }),
  });
}

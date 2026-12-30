/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";

/**
 * A utility for referencing a Convex component's exposed API.
 *
 * Useful when expecting a parameter like `components.myComponent`.
 * Usage:
 * ```ts
 * async function myFunction(ctx: QueryCtx, component: ComponentApi) {
 *   return ctx.runQuery(component.someFile.someQuery, { ...args });
 * }
 * ```
 */
export type ComponentApi<Name extends string | undefined = string | undefined> = {
  public: {
    answer: FunctionReference<
      "mutation",
      "internal",
      { on: number; project: string; text: string; who: string },
      number,
      Name
    >;
    approve: FunctionReference<
      "mutation",
      "internal",
      { on: number; project: string; who: string },
      number,
      Name
    >;
    made: FunctionReference<
      "mutation",
      "internal",
      {
        file: string;
        for: Record<string, string>;
        from: string;
        project: string;
        still?: string;
        who: string;
      },
      number,
      Name
    >;
    matrix: FunctionReference<
      "query",
      "internal",
      { project: string },
      {
        notes: Array<{
          answer?: string;
          at?: number;
          for: Record<string, string>;
          n: number;
          spot?: Array<number>;
          text: string;
          when: number;
          who: string;
        }>;
        title: string;
        videos: Array<{
          factors: Record<string, string>;
          file?: string;
          id: string;
          on?: number;
          standing: "unmade" | "review" | "changes" | "changing" | "approved";
          still?: string;
          versions: number;
        }>;
      },
      Name
    >;
    plan: FunctionReference<
      "mutation",
      "internal",
      {
        project: string;
        title: string;
        videos: Array<Record<string, string>>;
      },
      null,
      Name
    >;
    projects: FunctionReference<
      "query",
      "internal",
      {},
      Array<{ name: string; title: string }>,
      Name
    >;
    say: FunctionReference<
      "mutation",
      "internal",
      {
        at?: number;
        for: Record<string, string>;
        project: string;
        spot?: Array<number>;
        text: string;
        who: string;
      },
      number,
      Name
    >;
    since: FunctionReference<
      "query",
      "internal",
      { n: number; project: string },
      Array<{
        at?: number;
        for: Record<string, string>;
        n: number;
        on?: number;
        op: string;
        text?: string;
        who: string;
      }>,
      Name
    >;
  };
};

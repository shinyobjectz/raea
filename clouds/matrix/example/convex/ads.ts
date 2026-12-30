// Projects, videos, comments and approvals: raea's matrix, and who may do what with it. In a function of your own, read it with
// ctx.runQuery(components.matrix.public.matrix, { project }).
import { matrixFor } from "@raea/clouds/matrix";
import { ConvexError } from "convex/values";
import { components } from "./_generated/api.js";
import type { DataModel } from "./_generated/dataModel.js";
import { person } from "./who.js";

export const { projects, matrix, say, approve } = matrixFor<DataModel>(components.matrix, {
  who: async (ctx, what) => {
    const is = await person(ctx);
    if (what === "approve" && !is.approves) throw new ConvexError(`${is.name} can't approve`);
    return is.name;
  },
});

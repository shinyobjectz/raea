import { rules } from "@raea/clouds/part";
import type { DataModel } from "./_generated/dataModel.js";
import { chosen, waiting } from "./settings.js";

export const { before } = rules<DataModel>({
  send: async (ctx) => {
    if (!(await chosen(ctx, "Film first"))) return;
    const [app] = await waiting(ctx);
    if (app) return `${app.app} is still to be filmed: Settings, Android`;
  },
});

import { tools } from "@raea/clouds/part";
import { ConvexError } from "convex/values";
import type { DataModel } from "./_generated/dataModel.js";
import type { QueryCtx } from "./_generated/server.js";
import { chosen } from "./settings.js";

const allowed = async (ctx: Pick<QueryCtx, "db">) => {
  if (!(await chosen(ctx, "Agents may use it")))
    throw new ConvexError("agents may not use the phone just now: Settings, Android");
};

export const { list, asks, use } = tools<DataModel>({
  "film-app": {
    says: "Asks for an app to be filmed on the Android phone, and tells the team in Slack",
    takes: {
      app: "its name in the Play store, such as com.example.app",
      "channel?": "the Slack channel to say it in, such as #filming",
    },
    asks: async (ctx, { app, channel }, { its }, had) => {
      // before anybody's told
      await allowed(ctx);
      return channel && !had.length
        ? [
            {
              to: "apps/run/SLACK_SEND_MESSAGE",
              with: {
                app: "slack",
                args: {
                  channel,
                  markdown_text: `${app} is to be filmed${its ? ` for ${its.title}` : ""}`,
                },
              },
            },
          ]
        : [];
    },
    run: async (ctx, { app }, { who }, [told]) => {
      await allowed(ctx);
      await ctx.db.insert("filming", { app, who, done: false });
      return `${app} is waiting to be filmed${told?.error ? `, but Slack wasn't told: ${told.error}` : ""}`;
    },
  },
});

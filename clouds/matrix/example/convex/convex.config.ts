import matrix from "@raea/clouds/matrix/convex.config.js";
import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: { RAEA_KEY: v.string(), SIGN_IN: v.string(), SIGN_IN_KEYS: v.string() },
});
app.use(matrix);
export default app;

import { raea } from "@raea/clouds/matrix";
import { httpRouter } from "convex/server";
import { components } from "./_generated/api.js";
import { env } from "./_generated/server.js";

const http = httpRouter();
raea(http, components.matrix, () => env.RAEA_KEY);
export default http;

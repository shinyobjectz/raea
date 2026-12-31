// Pages of your own in raea's Settings. You say what's there, and raea draws it.
import { settings } from "@raea/clouds/part";
import type { DataModel } from "./_generated/dataModel.js";

export const { read, set } = settings<DataModel>({});

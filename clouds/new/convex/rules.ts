// What has to be so before raea posts, emails or delivers anything of this client's.
import { rules } from "@raea/clouds/part";
import type { DataModel } from "./_generated/dataModel.js";

export const { before } = rules<DataModel>({});

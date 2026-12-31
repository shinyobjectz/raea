// What the engine asks of Node, where a browser has an answer. The rest is only reached by parts a player never runs.
import { here } from "./files";

export const readFileSync = (file: string, as?: string) =>
  as ? new TextDecoder().decode(here(file)) : here(file);
const none = (): never => {
  throw new Error("a player can't do this: it has no computer behind it");
};
export {
  none as once,
  none as Worker,
  none as availableParallelism,
  none as spawn,
  none as existsSync,
  none as realpathSync,
};

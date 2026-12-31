// Long pauses, brought down to a breath. What's heard in one stays: only the quiet goes.
import { automation, remove } from "raea/automation";
export default automation(({ gaps }, { longest = 0.3, leave = 0.15 }) =>
  gaps
    .flatMap((g) => g.quiet)
    .filter((q) => q.to - q.from > longest)
    .map((q) => remove(q, { leave, why: `a pause of ${(q.to - q.from).toFixed(1)} s` })),
);

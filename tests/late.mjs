// On a busy Mac, `bun test` can say that a process ended before whoever started it has begun to listen, and then they wait
// forever (oven-sh/bun#45483). So that it ended is said a moment later. Read before every test, by bunfig.toml.
import { ChildProcess } from "node:child_process";

const emit = ChildProcess.prototype.emit;
ChildProcess.prototype.emit = function (name, ...told) {
  if (name !== "exit" && name !== "close") return emit.call(this, name, ...told);
  setImmediate(() => emit.call(this, name, ...told));
  return true;
};

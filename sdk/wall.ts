// What holds a program in, on Linux: it sees the folders it's given and nothing else of the computer, since the rest isn't
// there to see. Bubblewrap does it, with no more rights than anyone has. On a Mac or Windows there's no wall, nor on a Linux
// that won't let Bubblewrap build one, as Ubuntu won't: raea there is for whoever's computer it is. A server goes without
// for nothing: RAEA_HELD, which the door says, has it stop instead.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { dirname } from "./path.ts";
import { fileURLToPath } from "node:url";

const bwrap = process.platform === "linux" ? Bun.which("bwrap") : null,
  /** raea itself */
  program = dirname(fileURLToPath(new URL(".", import.meta.url)));
let builds: boolean | undefined;
/** Whether there's a wall to be had here. */
const can = (must: boolean) =>
  !!bwrap &&
  (must || (builds ??= !spawnSync(bwrap, ["--unshare-all", "--ro-bind", "/", "/", "true"]).status));
/** Whether there's a wall to be had on this Linux. */
export const walls = () => can(!!process.env.RAEA_HELD);
/** Whether an agent's own sandbox can hold what it runs: a Mac has one, and on Linux it's Bubblewrap that does it, with
 *  socat for its way out. */
export const sandboxed = () => process.platform === "darwin" || (walls() && !!Bun.which("socat"));
export type Held = {
  /** folders it may change */
  change: string[];
  /** folders it may read */
  see?: string[];
  /** whether it can reach the internet */
  net?: boolean;
  /** NVIDIA devices for a renderer, or the workspace containing it. */
  nvidia?: boolean;
  /** whether it may not run without one */
  must?: boolean;
};
/** Only device nodes that a graphics or CUDA program needs. No display control, caps,
 * profiling devices, ordinary files or links. */
export const nvidiaDevices = (entries: readonly { name: string; isCharacterDevice(): boolean }[]) =>
  entries
    .filter((d) => /^nvidia(ctl|[0-9]+|-uvm)$/.test(d.name) && d.isCharacterDevice())
    .map((d) => "/dev/" + d.name);
/** A command, behind a wall. */
export function walled(
  line: string[],
  { change, see = [], net = false, nvidia = false, must = !!process.env.RAEA_HELD }: Held,
): string[] {
  if (must && !bwrap && process.platform === "linux")
    throw new Error("there's no Bubblewrap here to hold this in");
  if (!can(must) || !bwrap) return line;
  const only = (how: string, l: string[]) => l.filter(existsSync).flatMap((f) => [how, f, f]);
  return [
    bwrap,
    ..."--unshare-all --die-with-parent --new-session --proc /proc --dev /dev --tmpfs /tmp".split(
      " ",
    ),
    ...(net ? ["--share-net"] : []),
    ...["lib", "lib64", "bin", "sbin"].flatMap((d) =>
      lstatSync(`/${d}`, { throwIfNoEntry: false })?.isDirectory()
        ? ["--ro-bind", `/${d}`, `/${d}`]
        : ["--symlink", `usr/${d}`, `/${d}`],
    ),
    ...only("--ro-bind", [
      "/usr",
      "/sys",
      // names and settings that programs look for, and none of this computer's secrets
      ..."ld.so.cache passwd group hosts nsswitch.conf ssl ca-certificates alternatives fonts vulkan localtime"
        .split(" ")
        .map((f) => `/etc/${f}`),
      program,
      realpathSync(process.execPath),
      ...see,
    ]),
    // it's often a link to somewhere that isn't here
    ...(net && existsSync("/etc/resolv.conf")
      ? ["--ro-bind", realpathSync("/etc/resolv.conf"), "/etc/resolv.conf"]
      : []),
    // the graphics chip. NVIDIA's own driver doesn't go by DRI alone: it has a control device and one a card, and CUDA's,
    // which its video encoder and its own ray tracing need
    ...only("--dev-bind", [
      "/dev/dri",
      ...(nvidia ? nvidiaDevices(readdirSync("/dev", { withFileTypes: true })) : []),
    ]),
    ...only("--bind", change),
    "--",
    ...line,
  ];
}

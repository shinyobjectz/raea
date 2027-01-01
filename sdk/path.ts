// Paths are written with "/" on every system: in what's kept, in what a page is told, and where two are compared. Windows
// reads them so, and only writes them its own way.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";

const same = <A extends unknown[]>(f: (...a: A) => string) =>
  process.platform === "win32" ? (...a: A) => f(...a).replaceAll("\\", "/") : f;
/** What raea keeps on this computer that's no workspace's. */
export const home = () => process.env.RAEA_HOME ?? join(homedir(), ".raea");
/** Where a program is, by the PATH there is now. On Windows one from npm is a claude.cmd, which few can start: what it
 *  starts is given instead, where that's a program. */
export function found(program: string): string | undefined {
  const at = Bun.which(program, { PATH: process.env.PATH }) ?? undefined,
    exe = at?.endsWith(".cmd") && /%dp0%\\([^"]+\.exe)"/i.exec(readFileSync(at, "utf8"))?.[1];
  return exe ? path.join(path.dirname(at!), exe) : at;
}
export const { basename, delimiter, extname } = path,
  sep = "/",
  join = same(path.join),
  resolve = same(path.resolve),
  relative = same(path.relative),
  dirname = same(path.dirname),
  /** Where a path really is, by what's there of it: a link leads to what it's a link to. */
  real = same((p: string): string =>
    existsSync(p) || path.dirname(p) === p
      ? realpathSync(p)
      : path.join(real(path.dirname(p)), path.basename(p)),
  );

/** Whether a path is a file in a folder, and not out of it by a link either. */
export const inside = (folder: string, at: string) => {
  const root = real(folder),
    there = real(resolve(folder, at));
  return there !== root && there.startsWith(root + sep);
};

// Paths are written with "/" on every system: in what's kept, in what a page is told, and where two are compared. Windows
// reads them so, and only writes them its own way.
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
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

/** A project can be opened under an alias (on macOS /var and /private/var), while
 * a bundled import or validated hand-in already has the canonical root. */
export function projectKey(folder: string, name: string) {
  const root = real(folder),
    at = resolve(folder, name);
  return relative(at.startsWith(root + sep) ? root : folder, at);
}

/** A project file, or a new file in an existing directory. Walk from the real root and
 * reject links (including dangling links) at every step. Use the returned path for IO. */
export function projectFile(folder: string, name: string, snapshot = false) {
  if (typeof name !== "string" || !name || name.includes("\0")) return;
  const key = snapshot ? name : projectKey(folder, name);
  // Snapshots move between operating systems. Reject absolute paths, parent references,
  // alternate streams and names with a second meaning on Windows.
  if (/[\\:]/.test(key)) return;
  const parts = key.split("/");
  if (parts.some((p) => !p || /[. ]$/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)))
    return;
  let at = real(folder);
  for (const [i, part] of parts.entries()) {
    at = join(at, part);
    const info = lstatSync(at, { throwIfNoEntry: false });
    if (i < parts.length - 1 ? !info?.isDirectory() : info && !info.isFile()) return;
  }
  return at;
}

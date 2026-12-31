// What many tests begin and end with. A test's own folder is gone when it's done. Windows won't move or clear away what's open, and a database that was closed
// stays open there until what read it is forgotten.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const forget = () => Bun.gc(true);
export function clear(...dirs) {
  forget();
  for (const d of dirs)
    try {
      rmSync(d, { recursive: true, force: true });
    } catch (e) {
      if (process.platform !== "win32") throw e; // it's in the system's own temporary folder
    }
}

/** A new folder, and what writes a file in it. */
export function folder(name) {
  const root = mkdtempSync(join(tmpdir(), `raea-${name}-`));
  return {
    root,
    put(file, text) {
      const at = join(root, file);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, text);
      return at;
    },
  };
}

/** Sets these in the environment, where undefined is none, until what it gives is called. */
export function lend(env) {
  const was = Object.keys(env).map((k) => [k, process.env[k]]),
    set = ([k, v]) => {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    };
  Object.entries(env).forEach(set);
  return () => was.forEach(set);
}

/** Waits for what comes by itself. */
export async function until(what) {
  for (let i = 0; i < 200; i++) {
    const is = await what();
    if (is) return is;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`it never came: ${what}`);
}

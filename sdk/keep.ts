// Every workspace, kept in a bucket (Cloudflare R2, or any that speaks S3) as it changes. Each time a file is different it's
// kept as another object, `oak/cedar/clip.mp4/2027-01-09T10:00:00.000Z`, so a bucket alone is enough to have everything
// back as it was at any time in the last month, on any server.
//
// Big files nobody has used lately are only there when this disk is filling up. What's left here is as long and as old as
// the file is, and takes no room; the door has it back before anybody reads it.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  truncateSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "./path.ts";
import { DatabaseSync } from "node:sqlite";
import type { S3Client } from "bun";

const DAY = 86400e3,
  /** how long an earlier version of a file is kept */
  LONG = 30 * DAY,
  /** what's worth leaving only there, once it's this old */
  BIG = 100e6,
  OLD = 14 * DAY,
  GONE = "-gone",
  /** where applications are (screens.ts): beside the workspaces, so nothing in one can change its own */
  SCREENS = ".door/screens",
  WHEN = /^(.+)\/(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)(-gone)?$/;
/** The workspaces in a folder of them. */
export const workspacesIn = (root: string) =>
  readdirSync(root)
    .filter((d) => !d.startsWith(".") && existsSync(join(root, d, "workspace.md")))
    .sort();
/** The bucket this is told of, if it's told of one: S3_ENDPOINT, S3_BUCKET and its two keys. */
export const bucket = () => (process.env.S3_BUCKET ? new Bun.S3Client() : undefined);

export function keeper(root: string, to: S3Client, { long = LONG, big = BIG, old = OLD } = {}) {
  const own = join(root, ".door");
  mkdirSync(own, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(own, "kept.db"));
  db.exec(`CREATE TABLE IF NOT EXISTS kept (path TEXT PRIMARY KEY, stamp TEXT NOT NULL, key TEXT NOT NULL, away INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE IF NOT EXISTS past (key TEXT PRIMARY KEY, since INTEGER NOT NULL) STRICT;`);
  type Kept = { path: string; stamp: string; key: string; away: number };
  const all = () => db.prepare("SELECT * FROM kept").all() as Kept[],
    one = (path: string) =>
      db.prepare("SELECT * FROM kept WHERE path = ?").get(path) as Kept | undefined,
    stampOf = (file: string) => {
      const s = lstatSync(file);
      return `${s.size} ${Math.floor(s.mtimeMs)}`;
    };
  /** Every file there is. A link is somebody's idea of a file that's elsewhere, so it isn't one. */
  function* files(dir: string): Generator<string> {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const at = join(dir, f.name);
      if (f.name.startsWith(".")) continue;
      if (f.isDirectory()) yield* files(at);
      else if (f.isFile() && !/-(journal|wal|shm)$/.test(f.name)) yield at;
    }
  }
  const later = (key: string) =>
    db.prepare("INSERT OR IGNORE INTO past VALUES (?, ?)").run(key, Date.now());
  /** Keeps whatever is different since the last time, and says how much that was. */
  async function round() {
    const seen = new Set<string>(),
      now = Date.now();
    let kept = 0,
      wrong: Error | undefined;
    for (const ws of workspacesIn(root).flatMap((w) => [w, `${SCREENS}/${w}`]))
      for (const file of existsSync(join(root, ws)) ? files(join(root, ws)) : []) {
        const path = relative(root, file);
        seen.add(path);
        try {
          const had = one(path),
            stamp = stampOf(file);
          // what's left of one that's only there, whatever became of its date when this stopped halfway
          if (had?.away) {
            const { blocks, size } = lstatSync(file);
            if (blocks * 512 < size / 2) continue;
          }
          // one that's still being written is for the next time
          if (had?.stamp === stamp || Math.abs(now - lstatSync(file).mtimeMs) < 3000) continue;
          const key = `${path}/${new Date().toISOString()}`;
          if (/\.db$/.test(file)) {
            // as it is between two changes, whoever is writing in it
            const dir = mkdtempSync(join(tmpdir(), "raea-keep-")),
              copy = join(dir, "copy.db"),
              from = new DatabaseSync(file, { readOnly: true, timeout: 10000 });
            try {
              from.prepare("VACUUM INTO ?").run(copy);
              await to.write(key, Bun.file(copy));
            } finally {
              from.close();
              rmSync(dir, { recursive: true });
            }
          } else {
            await to.write(key, Bun.file(file));
            // it changed on the way there, so what's there is neither
            if (stampOf(file) !== stamp) {
              later(key);
              continue;
            }
          }
          if (had) later(had.key);
          db.prepare("INSERT OR REPLACE INTO kept (path, stamp, key) VALUES (?, ?, ?)").run(
            path,
            stamp,
            key,
          );
          kept++;
        } catch (e: any) {
          // it was only just taken away, or it can't be kept: no reason for the others not to be
          if (e.code !== "ENOENT") wrong ??= new Error(`${path}: ${e.message}`);
        }
      }
    for (const k of all())
      if (!seen.has(k.path)) {
        const gone = `${k.path}/${new Date().toISOString()}${GONE}`;
        await to.write(gone, "");
        for (const key of [k.key, gone]) later(key);
        db.prepare("DELETE FROM kept WHERE path = ?").run(k.path);
      }
    for (const { key } of db
      .prepare("SELECT key FROM past WHERE since < ?")
      .all(now - long) as any[]) {
      await to.delete(key);
      db.prepare("DELETE FROM past WHERE key = ?").run(key);
    }
    if (wrong) throw wrong;
    return kept;
  }
  /** Leaves big old files only in the bucket, until this much of the disk is free. */
  function clear(least = 0.2) {
    const free = () => {
      const { bavail, blocks } = statfsSync(root);
      return bavail / blocks;
    };
    // Windows would keep the room of what isn't in it
    if (process.platform === "win32" || free() >= least) return 0;
    const could = all()
      .filter((k) => !k.away && +k.stamp.split(" ")[0] > big && !k.path.endsWith(".db"))
      .map((k) => ({ ...k, when: +k.stamp.split(" ")[1], file: join(root, k.path) }))
      .filter((k) => Date.now() - Math.max(k.when, used.get(k.path) ?? 0) > old)
      .sort((a, b) => a.when - b.when);
    let n = 0;
    for (const { path, stamp, file, when } of could) {
      if (free() >= least + 0.1) break;
      if (!existsSync(file) || stampOf(file) !== stamp) continue;
      db.prepare("UPDATE kept SET away = 1 WHERE path = ?").run(path);
      truncateSync(file, 0);
      truncateSync(file, +stamp.split(" ")[0]);
      utimesSync(file, when / 1000, when / 1000);
      db.prepare("UPDATE kept SET stamp = ? WHERE path = ?").run(stampOf(file), path);
      n++;
    }
    return n;
  }
  const used = new Map<string, number>(),
    coming = new Map<string, Promise<void>>();
  /** Has a file here again, or every file under a folder. */
  async function back(path: string) {
    used.set(path, Date.now());
    const away = db
      .prepare("SELECT * FROM kept WHERE away = 1 AND (path = ? OR substr(path, 1, ?) = ?)")
      .all(path, path.length + 1, `${path}/`) as Kept[];
    await Promise.all(
      away.map((k) => {
        const on = coming.get(k.path);
        if (on) return on;
        const file = join(root, k.path),
          part = join(dirname(file), `.${process.pid}.back`),
          is = (async () => {
            await Bun.write(part, to.file(k.key));
            const when = +k.stamp.split(" ")[1] / 1000;
            utimesSync(part, when, when);
            renameSync(part, file);
            used.set(k.path, Date.now());
            db.prepare("UPDATE kept SET away = 0 WHERE path = ?").run(k.path);
          })().finally(() => coming.delete(k.path));
        coming.set(k.path, is);
        return is;
      }),
    );
  }
  /** Goes round every minute, until it's told to stop. */
  let over = false,
    timer: ReturnType<typeof setTimeout>;
  const go = async () => {
    try {
      await round();
      clear();
    } catch (e: any) {
      console.error(`not everything is kept: ${e.message}`);
    }
    if (!over) timer = setTimeout(go, 60e3);
  };
  return {
    round,
    clear,
    back,
    away: (path: string) => !!one(path)?.away,
    go,
    stop() {
      over = true;
      clearTimeout(timer);
    },
  };
}

/** Has workspaces back from the bucket, as they were at a time. Never writes over anything that's here. */
export async function restore(
  root: string,
  from: S3Client,
  { only = "", at = new Date() }: { only?: string; at?: Date } = {},
) {
  const newest = new Map<string, { key: string; when: string; gone: boolean }>();
  // one workspace's applications come back with it
  for (const prefix of only ? [`${only}/`, `${SCREENS}/${only}/`] : [""]) {
    let next: string | undefined;
    do {
      const page = await from.list({
        ...(prefix && { prefix }),
        ...(next && { continuationToken: next }),
      });
      for (const { key } of page.contents ?? []) {
        const [, path, when, gone] = WHEN.exec(key) ?? [];
        if (path && when <= at.toISOString() && !(newest.get(path)?.when! > when))
          newest.set(path, { key, when, gone: !!gone });
      }
      next = page.isTruncated ? page.nextContinuationToken : undefined;
    } while (next);
  }
  let n = 0;
  const left = [...newest].filter(([path, { gone }]) => !gone && !existsSync(join(root, path)));
  // most of them are small, so it's the asking that takes long
  await Promise.all(
    Array.from({ length: 32 }, async () => {
      for (let next = left.pop(); next; next = left.pop()) {
        const [path, { key }] = next,
          file = join(root, path);
        mkdirSync(dirname(file), { recursive: true });
        // never half of one under its own name: stopped and started again, this goes on with what isn't here
        await Bun.write(`${file}.back`, from.file(key));
        renameSync(`${file}.back`, file);
        n++;
      }
    }),
  );
  return n;
}

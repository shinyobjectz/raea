// Heavy work waits its turn, over the whole computer: whoever starts it, only so many read or render at once. A turn is
// held by a lock on a file, which the system lets go of when whoever holds it ends, however it ends.
import { mkdirSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { home, join } from "./path.ts";
import { DatabaseSync } from "node:sqlite";

/** How much fits: reading a long 4K clip has taken 4.7 GB, and drawing keeps several cores busy. */
export const atOnce = () =>
  +(process.env.RAEA_AT_ONCE ?? 0) ||
  Math.max(1, Math.min(Math.floor(totalmem() / 8e9), Math.floor(cpus().length / 4)));

/** Where the turns are, for all who take one. */
export const turnsAt = () => process.env.RAEA_TURNS ?? home();
/** Comes back when it's this process's turn, which it then has until it ends. */
export async function turn(waiting: () => void = () => {}) {
  const dir = turnsAt();
  mkdirSync(dir, { recursive: true });
  for (let told = false; ; ) {
    for (let n = 1; n <= atOnce(); n++) {
      const db = new DatabaseSync(join(dir, `turn-${n}.db`), { timeout: 0 });
      try {
        db.exec("BEGIN EXCLUSIVE");
        held.push(db);
        return;
      } catch {
        db.close();
      }
    }
    if (!told) waiting();
    told = true;
    await new Promise((r) => setTimeout(r, 150 + Math.random() * 200));
  }
}
/** Open for as long as this process is. */
const held: DatabaseSync[] = [];

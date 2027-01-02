// A film's timeline, while it's being made: its pictures, its words and its sounds, each where it comes in and as long as
// it's there. What's new comes in, and what has moved moves there. Any of them is where the video goes when it's pressed.
import { uiText } from "./lang.ts";
import { createMemo, For } from "solid-js";
import type { Bar } from "../sdk/live.ts";
import { clock, Icon, type IconName } from "./parts.tsx";

const KINDS: [Bar["lane"], IconName][] = [
  ["picture", "clip"],
  ["words", "words"],
  ["sound", "loud"],
];
type Placed = Bar & { id: string; row: number };

/** Each kind in as few rows as it takes for none to be over another. */
export function placed(bars: Bar[]) {
  const all: Placed[] = [],
    heads: { icon: IconName; row: number; rows: number }[] = [];
  let first = 0;
  for (const [lane, icon] of KINDS) {
    const ends: number[] = [],
      times = new Map<string, number>();
    for (const b of bars.filter((x) => x.lane === lane).sort((x, y) => x.from - y.from)) {
      const free = ends.findIndex((end) => end <= b.from),
        row = free < 0 ? ends.length : free,
        // the same words again are another bar
        n = (times.get(b.name) ?? 0) + 1;
      times.set(b.name, n);
      ends[row] = b.to;
      all.push({ ...b, id: `${lane} ${b.name} ${n}`, row: first + row });
    }
    if (ends.length) heads.push({ icon, row: first, rows: ends.length });
    first += ends.length;
  }
  return { all, heads, rows: first };
}

export function Lanes(p: { of: Bar[]; length: number; now: number; onSeek: (s: number) => void }) {
  const is = createMemo(() => placed(p.of)),
    share = (s: number) => `${Math.min(1, s / (p.length || 1)) * 100}%`;
  return (
    <section class="lanes" aria-label={uiText("What it’s made of")} style={{ "--rows": is().rows }}>
      <div class="kinds">
        <For each={is().heads} keyed={(h) => h.icon}>
          {(h) => (
            <span class="middle" style={{ "--row": h().row, "--tall": h().rows }}>
              <Icon name={h().icon} />
            </span>
          )}
        </For>
      </div>
      <div class="bars">
        <For each={is().all} keyed={(b) => b.id}>
          {(b) => (
            <button
              type="button"
              class={[b().lane, { on: p.now >= b().from && p.now < b().to }]}
              aria-label={`${b().name}, ${clock(b().from)} to ${clock(b().to)}`}
              data-tip={b().name}
              style={{
                left: share(b().from),
                width: `calc(${share(b().to - b().from)} - 2px)`,
                "--row": b().row,
              }}
              onClick={() => p.onSeek(b().from)}
            >
              {b().name}
            </button>
          )}
        </For>
        <i class="head" style={{ left: share(p.now) }} />
      </div>
    </section>
  );
}

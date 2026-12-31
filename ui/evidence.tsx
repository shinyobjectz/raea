// What a report shows large: one post on its own, and two charts, where posts stand against what's usual and how long ads
// have been up. Everything in them is a post that opens.
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { type Research, SOURCES } from "../sdk/edit/learned.ts";
import { days, fared } from "../sdk/edit/report.ts";
import type { Space } from "./api.ts";
import { many } from "./arrange.ts";
import { Bars, Dots } from "./parts.tsx";
import { beside, film, Pic, pic, place, titled, Who } from "./posts.tsx";

/** One post, or two or three as a stack of them, its video playing while it's in view. */
export function Large(p: {
  space: Space;
  of: Research[];
  /** the ones somebody left out */
  out: (r: Research) => boolean;
  onOpen: (of: Research[], at: Research) => void;
}) {
  const [seen, setSeen] = createSignal(false),
    eye = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.4 }),
    still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  onCleanup(() => eye.disconnect());
  return (
    <div class="large" ref={(e) => eye.observe(e)}>
      <For each={p.of.slice(0, 3)}>
        {(r) => (
          <button
            type="button"
            data-post={r.id}
            class={{ out: p.out(r) }}
            aria-label={`Open ${titled(r)}`}
            onClick={() => p.onOpen(p.of, r)}
          >
            <Pic of={r}>
              <q>{r.text}</q>
            </Pic>
            <Show when={seen() && !still && film(r)}>
              {(f) => <video src={beside(r, f())} muted autoplay loop playsinline />}
            </Show>
            <span class="across">
              <Who space={p.space} of={r} />
              {r.who}
            </span>
          </button>
        )}
      </For>
    </div>
  );
}

export function Chart(p: {
  by: string;
  title: string;
  of: Research[];
  /** everything that's known, for what the named ones are among */
  all: Research[];
  onOpen: (of: Research[], at: Research) => void;
}) {
  return (
    <figure class="chart stack">
      {p.title && <h3>{p.title}</h3>}
      {p.by === "days" ? <Days of={p.of} onOpen={p.onOpen} /> : <Usual {...p} />}
      <figcaption>
        {p.by === "days"
          ? "Days each ad has been up"
          : "Each dot is a post, by how many times its account’s usual it got"}
      </figcaption>
    </figure>
  );
}
function Usual(p: {
  of: Research[];
  all: Research[];
  onOpen: (of: Research[], at: Research) => void;
}) {
  const key = (r: Research) => `${r.who}/${place(r)}`,
    rows = createMemo(() =>
      [...new Set(p.of.map(key))].map((id) => {
        const all = p.all.filter((r) => key(r) === id && r.times);
        return {
          id,
          title: all[0]?.who,
          note: SOURCES[id.split("/").at(-1)!],
          items: all.map((r) => ({
            of: r,
            id: r.id,
            value: r.times!,
            label: r.text.slice(0, 60),
            tip: r.text.slice(0, 80),
            still: pic(r),
            named: p.of.some((x) => x.id === r.id),
            tone: fared([r]),
          })),
        };
      }),
    );
  return (
    <Dots
      rows={rows()}
      onOpen={(id, row) => {
        const all = rows().find((r) => r.id === row)!.items,
          x = all.find((y) => y.id === id)!;
        p.onOpen(
          x.named ? p.of.filter((r) => all.some((y) => y.id === r.id)) : all.map((y) => y.of),
          x.of,
        );
      }}
    />
  );
}
function Days(p: { of: Research[]; onOpen: (of: Research[], at: Research) => void }) {
  const all = () => p.of.toSorted((a, b) => days(b)! - days(a)!);
  return (
    <Bars
      items={all().map((r) => ({
        id: r.id,
        label: r.who,
        value: days(r)!,
        says: many(days(r)!, "day"),
        lead: (
          <Pic of={r}>
            <span class="none" />
          </Pic>
        ),
        tip: r.text.slice(0, 80),
        dim: !!r.until,
      }))}
      onOpen={(id) => p.onOpen(all(), all().find((r) => r.id === id)!)}
    />
  );
}

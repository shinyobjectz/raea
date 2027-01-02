// What raea needs to know before it goes on, a question at a time: answers to tap, and room for another. They're sent
// together, so it starts once.
import { uiText } from "./lang.ts";
import { createSignal, For, Show } from "solid-js";
import type { Stage } from "../sdk/edit/steps.ts";
import { act as change } from "./api.ts";
import { joined } from "./arrange.ts";
import { act, agentOf, Button, Cat, Chip, Icon, Input, Words } from "./parts.tsx";
import { Site } from "./subject.tsx";

type Ask = Stage["asks"][number];
export function Questions(p: { of: Ask[]; id: string; space: string; project: string }) {
  const [at, setAt] = createSignal(0),
    [picked, setPicked] = createSignal<Record<number, string[]>>({}),
    [typed, setTyped] = createSignal<Record<number, string>>({}),
    now = () => p.of[Math.min(at(), p.of.length - 1)],
    last = () => at() >= p.of.length - 1,
    mine = (a: Ask) => picked()[a.id] ?? [],
    pick = (a: Ask, x: string) =>
      setPicked((all) => {
        const had = all[a.id] ?? [];
        // several can be looked at, and of anything else one is meant
        return {
          ...all,
          [a.id]: had.includes(x) ? had.filter((y) => y !== x) : a.accounts ? [...had, x] : [x],
        };
      }),
    write = (a: Ask, text: string) => setTyped((all) => ({ ...all, [a.id]: text })),
    answer = (a: Ask) => joined(a.accounts ? ", " : ". ", ...mine(a), typed()[a.id]?.trim()),
    send = async () => {
      for (const a of p.of)
        await change(p.space, "answer", { project: p.project, args: [`${a.id}`, answer(a)] });
    };
  return (
    <form
      class="questions stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!answer(now())) return;
        if (last()) void act(send(), `${agentOf(p.id).name} goes on with it`);
        else setAt(at() + 1);
      }}
    >
      <header>
        <Cat of={p.id} />
        <b>{agentOf(p.id).name} needs to know</b>
        <Show when={p.of.length > 1}>
          <small>
            {Math.min(at(), p.of.length - 1) + 1} of {p.of.length}
          </small>
        </Show>
      </header>
      <Show when={now()} keyed>
        {(a: Ask) => (
          <fieldset class="stack">
            <legend>
              <Words of={a.text} />
            </legend>
            {a.why && <p class="line">{a.why}</p>}
            <Show when={a.picks}>
              <div class="chips">
                <For each={a.picks}>
                  {(x) => (
                    <Chip value={mine(a).includes(x)} onChange={() => pick(a, x)}>
                      {a.accounts && <Site of={x} />}
                      {x.replace(/^https?:\/\/(www\.)?|\/$/g, "")}
                    </Chip>
                  )}
                </For>
                {/* what's offered does for most, so a line to write on comes when it's asked for */}
                <Show when={typed()[a.id] === undefined}>
                  <Chip value={false} onChange={() => write(a, "")}>
                    <Icon name="plus" />
                    {a.accounts ? "Others" : uiText("Something else")}
                  </Chip>
                </Show>
              </div>
            </Show>
            <Show when={!a.picks || typed()[a.id] !== undefined}>
              <Input
                aria-label={`Your answer: ${a.text}`}
                autocomplete="off"
                placeholder={a.accounts ? "Their site or channel" : "Your answer"}
                value={typed()[a.id] ?? ""}
                ref={(f) => a.picks && queueMicrotask(() => f.focus())}
                onInput={(e) => write(a, e.currentTarget.value)}
              />
            </Show>
          </fieldset>
        )}
      </Show>
      <footer>
        {at() > 0 && <Button onClick={() => setAt(at() - 1)}>{uiText("Back")}</Button>}
        <Button kind="main" type="submit" disabled={!answer(now())}>
          {last() ? uiText("Answer") : uiText("Next")}
        </Button>
      </footer>
    </form>
  );
}

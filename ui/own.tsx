// A page in Settings that only this workspace has: what's on it comes from the workspace's own part (clouds/), and it's drawn
// here with what every other page has.
import { createSignal, For, Show } from "solid-js";
import type { Page, Row as Is } from "../clouds/part/rows.ts";
import { choose, own, steady } from "./api.ts";
import { ICONS } from "./icons.ts";
import { go } from "./main.tsx";
import { act, Button, Fill, type IconName, None, Row, Seg, Switch, Tag, Top } from "./parts.tsx";

const [turn, setTurn] = createSignal(0);
/** The pages there are, read again once something on them has changed. */
export const pages = () =>
  steady<Page[]>(async () => {
    turn();
    return (await own()).settings;
  });
export const icon = (p: Page) => (Object.hasOwn(ICONS, p.icon) ? p.icon : "settings") as IconName;

export function Own(p: { at?: string }) {
  const all = pages(),
    page = () => all().find((x) => x.at === p.at);
  return (
    <div class="scroll">
      <Top title={page()?.title ?? "Settings"} onBack={() => go("~settings")} />
      <div class="page settings">
        <Show when={page()} fallback={<None>There's no such page any more.</None>}>
          {(is) => (
            <div class="rows">
              <For each={is().rows} keyed={(r) => r.name}>
                {(r) => (
                  <Line
                    is={r()}
                    onSet={(value) =>
                      void act(choose({ at: is().at, name: r().name, value })).then(() =>
                        setTurn((n) => n + 1),
                      )
                    }
                  />
                )}
              </For>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}
const Line = (p: { is: Is; onSet: (value: string | boolean) => unknown }) => {
  const r = () => p.is,
    as = <K extends Is["kind"]>(kind: K) =>
      r().kind === kind ? (r() as Extract<Is, { kind: K }>) : undefined;
  return (
    <>
      <Show when={as("switch")}>
        {(s) => (
          <Switch title={s().name} says={s().says} on={s().is} onSwitch={(on) => p.onSet(on)} />
        )}
      </Show>
      <Show when={as("one")}>
        {(o) => (
          <Row title={o().name} says={o().says} wide={o().of.join("").length > 12}>
            <Seg
              name={o().name}
              of={o().of.map((x) => ({ is: x, says: x }))}
              at={o().is}
              onPick={(x) => p.onSet(x)}
            />
          </Row>
        )}
      </Show>
      <Show when={as("words")}>
        {(w) => <Fill name={w().name} value={w().is} must={w().needed} onPut={(x) => p.onSet(x)} />}
      </Show>
      <Show when={as("state")}>
        {(s) => (
          <Row title={s().name} says={s().says}>
            <Tag tone={s().tone}>{s().is}</Tag>
          </Row>
        )}
      </Show>
      <Show when={as("do")}>
        {(d) => (
          <Row title={d().name} says={d().says}>
            <Button onClick={() => p.onSet(true)}>{d().name.split(" ")[0]}</Button>
          </Row>
        )}
      </Show>
    </>
  );
};

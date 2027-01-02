// A page in Settings that only this workspace has: what's on it comes from the workspace's own part (clouds/), and it's drawn
// here with what every other page has.
import { uiText } from "./lang.ts";
import { createSignal, For, Show } from "solid-js";
import type { Page, Row as Is } from "../clouds/part/rows.ts";
import { choose, own, steady } from "./api.ts";
import { ICONS } from "../library/core/icons.ts";
import { go } from "./main.tsx";
import {
  act,
  Button,
  Field,
  type IconName,
  Input,
  None,
  Row,
  Rows,
  Segment,
  Switch,
  Tag,
  Top,
} from "./parts.tsx";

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
      <Top title={page()?.title ?? uiText("Settings")} onBack={() => go("~settings")} />
      <div class="page settings">
        <Show when={page()} fallback={<None>{uiText("There's no such page any more.")}</None>}>
          {(is) => (
            <Rows>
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
            </Rows>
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
          <Row control title={s().name} note={s().says}>
            <Switch value={s().is} onChange={(on) => p.onSet(on)} />
          </Row>
        )}
      </Show>
      <Show when={as("one")}>
        {(o) => (
          <Row title={o().name} note={o().says} class={{ wide: o().of.join("").length > 12 }}>
            <Segment
              label={o().name}
              items={o().of.map((x) => ({ id: x, label: x }))}
              value={o().is}
              onChange={(x) => p.onSet(x)}
            />
          </Row>
        )}
      </Show>
      <Show when={as("words")}>
        {(w) => (
          <Field label={w().name} required={w().needed}>
            <Input value={w().is} required={w().needed} onChange={(x) => p.onSet(x)} />
          </Field>
        )}
      </Show>
      <Show when={as("state")}>
        {(s) => (
          <Row title={s().name} note={s().says}>
            <Tag tone={s().tone}>{s().is}</Tag>
          </Row>
        )}
      </Show>
      <Show when={as("do")}>
        {(d) => (
          <Row title={d().name} note={d().says}>
            <Button onClick={() => p.onSet(true)}>{d().name.split(" ")[0]}</Button>
          </Row>
        )}
      </Show>
    </>
  );
};

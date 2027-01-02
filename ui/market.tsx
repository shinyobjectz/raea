// Every app raea can be connected to, as somewhere to look around: what's connected first, then what's used most. An app is
// connected once, by whoever runs the workspace, and then any step or start here can use it.
import { uiText } from "./lang.ts";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import type { App } from "../sdk/market.ts";
import { apps, here } from "./api.ts";
import { many } from "./arrange.ts";
import { go } from "./main.tsx";
import { act, AppLogo, Button, Chip, Icon, menu, None, Search, Section, Top } from "./parts.tsx";

/** The menu of what's connected, for a step or a start to use, and the way to connect more. */
export const appsFor = (
  e: MouseEvent,
  offered: { id: string; name: string }[],
  pick: (id: string) => void,
) =>
  menu(e, [
    offered.map((a) => ({
      label: a.name,
      lead: () => <AppLogo of={a.id} />,
      onPick: () => pick(a.id),
    })),
    here().apps
      ? [
          {
            label: uiText("Connect another app"),
            icon: "plus",
            onPick: () => go("~settings", "apps"),
          },
        ]
      : [],
  ]);

/** Connects an app, which is done on that app's own page. */
export const connect = (app: string, open = (link: string) => void (location.href = link)) =>
  void act(apps<{ link: string }>("connect", { app }).then((r) => open(r.link)));

/** An app: what it's for here, and whether it's connected. */
const Card = (p: { of: App }) => {
  const on = () => here().apps!.find((x) => x.id === p.of.id);
  return (
    <article class={["card", { soon: !!p.of.soon }]}>
      <AppLogo of={p.of.logo} />
      {on() ? (
        <button
          type="button"
          class="versions"
          disabled={!here().admin}
          onClick={(e) =>
            menu(
              e,
              [
                [
                  {
                    label: uiText("Disconnect"),
                    icon: "close",
                    danger: true,
                    onPick: () =>
                      void act(apps("forget", { app: p.of.id }), `${p.of.name} is disconnected`),
                  },
                ],
              ],
              on()!.who,
            )
          }
        >
          <Icon name="check" />
          Connected
        </button>
      ) : !p.of.soon ? (
        <Show when={here().admin}>
          <Button onClick={() => connect(p.of.id)}>{uiText("Connect")}</Button>
        </Show>
      ) : (
        <small>{uiText("Soon")}</small>
      )}
      <b>{p.of.name}</b>
      <p class="line">{p.of.says}</p>
    </article>
  );
};
/** The kinds there are, with what a studio reaches for first. */
const ORDER = ["Files", "Messages", "Ads", "Social", "Planning", "Media", "AI", "Shops"],
  FIRST = 60,
  FEW = 8;
let all: Promise<App[]> | undefined;
export function Market() {
  const [q, setQ] = createSignal(""),
    [group, setGroup] = createSignal<string>(),
    [most, setMost] = createSignal(FIRST),
    listed = createMemo(() => {
      all ??= apps<App[]>("all");
      all.catch(() => (all = undefined));
      return all;
    }),
    on = (a: App) => here().apps!.some((x) => x.id === a.id),
    // the ones with the most in them first, and what fits nowhere last
    groups = createMemo(() => {
      const place = (g: string) => (g === "More" ? 99 : (ORDER.indexOf(g) + 1 || 50) - 1);
      return [...Map.groupBy(listed(), (a) => a.group)]
        .map(([name, of]) => ({ name, count: of.length }))
        .sort((a, b) => place(a.name) - place(b.name));
    }),
    /** what's connected, and then the best known of each kind */
    shelves = () => [
      { name: "Connected", count: 0, has: listed().filter(on) },
      ...groups().map((g) => ({
        ...g,
        has: listed()
          .filter((a) => a.group === g.name && !a.soon)
          .slice(0, FEW),
      })),
    ],
    shown = createMemo(() => {
      const want = q().trim().toLowerCase(),
        has = (s: string) => s.toLowerCase().includes(want),
        rank = (a: App) =>
          (on(a) ? 0 : 4) +
          (a.soon ? 2 : 0) +
          (want && !a.name.toLowerCase().startsWith(want) ? 1 : 0);
      return listed()
        .filter((a) => (!group() || a.group === group()) && (has(a.name) || has(a.says)))
        .map((a, i) => ({ a, by: rank(a) * 1e5 + i }))
        .sort((x, y) => x.by - y.by)
        .map((x) => x.a);
    }),
    from = (name?: string) => {
      setGroup(name);
      setMost(FIRST);
    },
    more = new IntersectionObserver(([e]) => e.isIntersecting && setMost((n) => n + FIRST), {
      rootMargin: "600px",
    });
  return (
    <div class="scroll">
      <Top title={uiText("Apps")} onBack={() => go("~settings")} />
      <div class="page market">
        <Loading fallback={<p class="line">{uiText("Getting the list")}</p>}>
          <div class="bar across">
            <Search
              value={q()}
              label={uiText("Search apps")}
              placeholder={`Search ${listed().length.toLocaleString()} apps`}
              onChange={(t) => {
                setQ(t);
                setMost(FIRST);
              }}
            />
          </div>
          <div class="chips">
            <Chip value={!group()} onChange={() => from()}>
              {uiText("All")}
            </Chip>
            <For each={groups()}>
              {(g) => (
                <Chip
                  value={group() === g.name}
                  onChange={() => from(group() === g.name ? undefined : g.name)}
                >
                  {g.name}
                </Chip>
              )}
            </For>
          </div>
          <Show
            when={group() || q().trim()}
            fallback={
              <For each={shelves().filter((x) => x.has.length)}>
                {(x) => (
                  <Section title={x.name}>
                    <div class="apps">
                      <For each={x.has}>{(a) => <Card of={a} />}</For>
                    </div>
                    <Show when={x.count > x.has.length}>
                      <Button kind="ghost" onClick={() => from(x.name)}>
                        {uiText("All")} {x.count.toLocaleString()}
                      </Button>
                    </Show>
                  </Section>
                )}
              </For>
            }
          >
            <div class="apps">
              <For
                each={shown().slice(0, most())}
                keyed={(a) => a.id}
                fallback={<None>No app called “{q().trim()}” yet.</None>}
              >
                {(a) => <Card of={a()} />}
              </For>
            </div>
            <Show when={shown().length > most()}>
              <small ref={(d) => more.observe(d)}>
                {many(shown().length - most(), "more app")}
              </small>
            </Show>
          </Show>
        </Loading>
      </div>
    </div>
  );
}

// What each layer of a space's matrix needs before it can say anything: who's watched, what counts as working, and where
// its videos run. Each is asked at the level it's for while there's nothing there, and under a button from then on.
import { uiText } from "./lang.ts";
import { createSignal, For, Show } from "solid-js";
import type { Ads } from "../sdk/ads.ts";
import { goalOf, goals, money } from "../sdk/edit/learned.ts";
import { NETWORKS } from "../sdk/market.ts";
import { act as change, ask, busy, here, listed, type Space, set } from "./api.ts";
import { many, seenAt } from "./arrange.ts";
import { go } from "./main.tsx";
import {
  act,
  AppLogo,
  Button,
  Chip,
  Field,
  IconButton,
  Input,
  Row,
  Say,
  Section,
} from "./parts.tsx";
import { Whom } from "./subject.tsx";

const lookUp = (space: Space) =>
  here().jobs.find((j) => j.space === space.name && j.args[0] === "research");
/** Whether what others run is being looked up now. */
export const looking = (space: Space) => busy(lookUp(space));

/** Whose posts and ads are the research. */
export const Watched = (p: { watch: string[]; space: Space }) => {
  const put = (l: string[]) => set("watch", listed(l), p.space.name, "space.md"),
    start = () => ask(p.space.name, "research"),
    named = (link: string) => p.space.watching?.find((w) => w.link === link);
  return (
    <>
      <For each={p.watch}>
        {(w) => (
          <Row
            lead={<Show when={named(w)}>{(is) => <Whom space={p.space} of={is()} />}</Show>}
            title={named(w)?.title ?? w.replace(/^https?:\/\/(www\.)?/, "")}
          >
            <IconButton
              icon="close"
              label={`Stop watching ${w}`}
              onClick={() => void act(put(p.watch.filter((x) => x !== w)))}
            />
          </Row>
        )}
      </For>
      <Say
        label={uiText("A competitor’s site or channel")}
        words={{ send: uiText("Watch") }}
        icon="plus"
        onSend={async (link) => act(put([...new Set([...p.watch, link])]).then(start))}
      />
      {(looking(p.space) || lookUp(p.space)?.state === "failed") && (
        <p role="status">{lookUp(p.space)!.said.split("\n\n").at(-1) || uiText("Starting")}</p>
      )}
      <Show when={p.watch.length && !looking(p.space)}>
        <Button kind="ghost" onClick={() => void act(start())}>
          {uiText("Look again")}
        </Button>
      </Show>
    </>
  );
};

/** What counts as working here, which every result is judged by: one thing that's counted, and how good is good. */
export const Goal = (p: { goal?: string; space: Space; onSet?: () => void }) => {
  const is = () => goalOf(p.goal),
    [picked, setPicked] = createSignal<string>(),
    name = () => picked() ?? is()?.name,
    // for a cost, less is better
    about = (g: string) => goalOf(`${g} 1`)!;
  return (
    <form
      class="goal stack"
      onSubmit={(e) => {
        e.preventDefault();
        const at = `${new FormData(e.currentTarget as HTMLFormElement).get("at")}`,
          goal = `${name()} ${at}`;
        void act(set("goal", goalOf(goal) ? goal : undefined, p.space.name, "space.md"));
        p.onSet?.();
      }}
    >
      <div class="chips">
        <For each={goals}>
          {(g) => (
            <Chip value={g === name()} onChange={() => setPicked(g)}>
              {g[0].toUpperCase() + g.slice(1)}
            </Chip>
          )}
        </For>
      </div>
      <Show when={name()}>
        {(g) => (
          <label class="across">
            {about(g()).low ? "It works under" : "It works over"}
            <Input
              name="at"
              autocomplete="off"
              inputmode="decimal"
              size={6}
              aria-label={uiText("How good is good")}
              placeholder={about(g()).low ? "$28" : g() === "return on spend" ? "2" : "1.2%"}
              value={g() === is()?.name ? (/[\d.]+%?$/.exec(p.goal ?? "")?.[0] ?? "") : ""}
            />
            <Button kind="main" type="submit">
              Set
            </Button>
          </label>
        )}
      </Show>
    </form>
  );
};

/** The accounts this space's videos run on and are posted from, and which video each ad or post is, where nothing says. */
export const Accounts = (p: { is: Ads; space: Space; videos: [file: string, says: string][] }) => {
  const [choices, setChoices] = createSignal<Ads["accounts"]>(),
    networks = () => here().apps!.filter((a) => Object.hasOwn(NETWORKS, a.id)),
    picked = () => p.space.lists.ads ?? [],
    known = (id: string) => [...p.is.accounts, ...(choices() ?? [])].find((a) => a.id === id),
    left = () => (choices() ?? []).filter((a) => !picked().includes(a.id)),
    again = () => change(p.space.name, "ads", { args: ["read"] }),
    put = (l: string[]) => act(set("ads", listed(l), p.space.name, "space.md").then(again)),
    on = (id: string) => <AppLogo of={id.split("/")[0]} />;
  return (
    <>
      {p.is.error && <p role="alert">{p.is.error}</p>}
      <For each={picked()}>
        {(a) => (
          <Row
            lead={on(a)}
            title={known(a)?.name ?? a}
            note={p.is.read ? `Read ${seenAt(p.is.read)}` : "Not read yet"}
          >
            <IconButton
              icon="close"
              label={`Stop using ${known(a)?.name ?? a}`}
              onClick={() => void put(picked().filter((x) => x !== a))}
            />
          </Row>
        )}
      </For>
      <For each={left()}>
        {(a) => (
          <Row
            lead={on(a.id)}
            title={a.name}
            words={{ open: `Use ${a.name}` }}
            onOpen={() => {
              void put([...picked(), a.id]);
              setChoices();
            }}
          />
        )}
      </For>
      {choices() && !left().length && <p>{uiText("There are no others to choose.")}</p>}
      <span class="does">
        <Show
          when={networks().length}
          fallback={
            <Button icon="plug" onClick={() => go("~settings", "apps")}>
              Connect where they run
            </Button>
          }
        >
          <Show when={!choices()}>
            <Button
              kind={picked().length ? "ghost" : "solid"}
              icon="plus"
              onClick={() =>
                void act(ask(p.space.name, "ads").then((r) => void setChoices(r.choices)))
              }
            >
              {picked().length ? "Add another" : "Choose the accounts"}
            </Button>
          </Show>
          <Show when={picked().length}>
            <Button kind="ghost" onClick={() => void act(again())}>
              Read again
            </Button>
          </Show>
        </Show>
      </span>
      <Show when={p.is.others.length}>
        <Section title={uiText("Which video is it?")} count={p.is.others.length}>
          <For each={p.is.others.slice(0, 5)}>
            {(o) => (
              <Field
                label={`${o.name || o.id}, ${
                  o.spend === undefined
                    ? `${many(o.views ?? 0, "view")} on ${here().apps!.find((a) => a.id === o.on)?.name ?? o.on}`
                    : `${money(o.spend, p.is.accounts[0]?.currency)} spent`
                }`}
              >
                <select
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    if (v)
                      void act(
                        change(p.space.name, "ads", {
                          args: ["is", o.id, ...(v === "none" ? [] : [v])],
                        }),
                      );
                  }}
                >
                  <option value="">{uiText("Choose")}</option>
                  <option value="none">{uiText("None of these")}</option>
                  <For each={p.videos}>
                    {([file, says]) => <option value={file}>{says}</option>}
                  </For>
                </select>
              </Field>
            )}
          </For>
        </Section>
      </Show>
    </>
  );
};

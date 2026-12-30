// The workspace as a whole: what it's called, and a tile for each thing it runs on, which shows how that stands and opens
// where it's changed.
import type { JSX } from "@solidjs/web";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { Ai, agent, signedIn, works } from "./ai.tsx";
import { file, here, picture, setPicture, there, whose } from "./api.ts";
import { many } from "./arrange.ts";
import { Generating } from "./generating.tsx";
import { mark } from "./library.tsx";
import { go, logo } from "./main.tsx";
import { Market } from "./market.tsx";
import {
  act,
  AppLogo,
  Face,
  Glow,
  Icon,
  Logo,
  None,
  Part,
  person,
  Picture,
  put,
  Row,
  Top,
} from "./parts.tsx";
import { icon, Own, pages } from "./own.tsx";
import { everyone, People, Person, you } from "./people.tsx";
import { Screen } from "./phone.tsx";

export function Settings(p: { at?: string; of?: string }) {
  return (
    <Switch fallback={<Home />}>
      <Match when={p.at === "ai"}>
        <Ai />
      </Match>
      <Match when={p.at === "apps" && here().apps}>
        <Market />
      </Match>
      <Match when={p.at === "people" && p.of} keyed>
        {(name) => <Person name={name} />}
      </Match>
      <Match when={p.at === "people"}>
        <People />
      </Match>
      <Match when={p.at === "own"}>
        <Own at={p.of} />
      </Match>
      <Match when={p.at === "generating" && here().admin}>
        <Generating />
      </Match>
      <Match when={p.at === "spending"}>
        <Spending />
      </Match>
    </Switch>
  );
}

/** What's behind it, shown as it stands, over its name and a word on it. */
const Tile = (p: {
  name: string;
  says: string;
  wide?: boolean;
  art?: string;
  onOpen: () => void;
  children: JSX.Element;
}) => (
  <button type="button" class={["tile card", { wide: !!p.wide }]} onClick={() => p.onOpen()}>
    <span class={["art across", p.art ?? ""]} aria-hidden="true">
      {p.children}
    </span>
    <b>
      {p.name}
      <Icon name="next" />
    </b>
    <small class="cut">{p.says}</small>
  </button>
);
/** The best known of the apps there are, for as long as nothing is connected. */
const KNOWN =
  "googledrive slack metaads notion gmail clickup dropbox airtable tiktok shopify youtube asana discord figma hubspot googlesheets".split(
    " ",
  );
function Home() {
  const [phone, setPhone] = createSignal(false),
    names = () => everyone().map((x) => x.title),
    logos = () => [...new Set([...here().apps!.map((a) => a.id), ...KNOWN])].slice(0, 16);
  return (
    <div class="scroll">
      <Top title="Settings" />
      <div class="page tiled">
        <header class="whole">
          <Picture
            name="Change the logo"
            src={here().logo && file(here().logo!)}
            onPick={(f) => void act(setPicture("logo", f, "logo", "workspace.md"))}
          />
          <div>
            <input
              class="name"
              aria-label="Workspace name"
              value={here().name}
              readonly={!here().admin}
              onChange={(e) =>
                e.currentTarget.value.trim() &&
                void put(["workspace.md"], "name", e.currentTarget.value)
              }
            />
            <small>
              {many(there(here().spaces).length, "space")}
              {names().length === 1 ? ", one person" : `, ${names().length} people`}
            </small>
          </div>
        </header>
        <div class="tiles">
          <Tile
            wide
            name="AI"
            says={
              works()
                ? `${agent(works()!).name} does the work`
                : here().agents.length
                  ? "Not signed in, so nothing can start"
                  : "Choose who does the work"
            }
            onOpen={() => go("~settings", "ai")}
          >
            <For each={[...here().agents, ...here().fetched].slice(0, 3)}>
              {(a) => (
                <span class={["plate middle card", { off: !signedIn(a) }]}>
                  <Glow src={picture(agent(a).logo)} />
                  <AppLogo of={agent(a).logo} />
                </span>
              )}
            </For>
          </Tile>
          <Tile
            name="People"
            says={names().join(", ")}
            art="crowd"
            onOpen={() => go("~settings", "people")}
          >
            <For each={everyone().slice(0, 5)}>{(x) => <Face who={x.name} />}</For>
          </Tile>
          <Show when={here().apps}>
            {(on) => (
              <Tile
                wide
                name="Apps"
                says={
                  on()
                    .map((a) => a.name)
                    .join(", ") || "Drive, Slack, Meta Ads and everything else you use"
                }
                art="logos"
                onOpen={() => go("~settings", "apps")}
              >
                <For each={logos()}>{(a) => <AppLogo of={a} />}</For>
              </Tile>
            )}
          </Show>
          <Show when={here().admin && here().own.some((x) => x.id === "phone")}>
            <Tile
              name="Phone"
              says="An Android phone, for filming apps"
              art="handset"
              onOpen={() => setPhone(true)}
            >
              <span>
                <For each={["youtube", "gmail", "googledrive", "googlephotos"]}>
                  {(a) => <AppLogo of={a} />}
                </For>
              </span>
            </Tile>
          </Show>
          <Show when={here().admin}>
            <Tile
              name="Generating"
              says="Whose models make things"
              art="mine"
              onOpen={() => go("~settings", "generating")}
            >
              <span class="plate middle card">
                <Icon name="sparkle" />
              </span>
            </Tile>
            <Mine />
          </Show>
          <Tile
            wide
            name="Spending"
            says={here().limit ? `Stops at ${dollars(here().limit!)} a month` : "This month"}
            art="sum"
            onOpen={() => go("~settings", "spending")}
          >
            <span>{dollars(total())}</span>
            <Meter />
          </Tile>
          <Tile
            name="You"
            says={person(here().person).name}
            onOpen={() => go("~settings", "people", you().name)}
          >
            <Show when={person(here().person).photo}>{(src) => <Glow src={src()} />}</Show>
            <Face who={here().person} />
          </Tile>
        </div>
      </div>
      {phone() && <Screen onClose={() => setPhone(false)} />}
    </div>
  );
}

/** The pages only this workspace has. */
function Mine() {
  const all = pages();
  return (
    <For each={all()} keyed={(x) => x.at}>
      {(x) => (
        <Tile
          name={x().title}
          says={x().says}
          art="mine"
          onOpen={() => go("~settings", "own", x().at)}
        >
          <span class="plate middle card">
            <Icon name={icon(x())} />
          </span>
        </Tile>
      )}
    </For>
  );
}

const dollars = (n: number) => `$${n.toFixed(n % 1 && n < 100 ? 2 : 0)}`;
/** What was made, whoever's account it was on. */
const makes = () => here().generated + here().yours;
const total = () => Object.values(here().spent).reduce((a, b) => a + b, 0);
/** And the rest, which adding up in another order can't make less than nothing. */
const others = () => Math.max(0, +(total() - makes()).toFixed(6));
/** How much of the month's money is gone: what was made, and what was looked up. Whole when there's no limit. */
const Meter = () => {
  const of = () => here().limit || total() || 1,
    wide = (n: number) => ({ width: `${Math.min(100, (n / of()) * 100)}%` });
  return (
    <span class="meter">
      {!!makes() && <i style={wide(makes())} />}
      {!!others() && <i class="looked" style={wide(others())} />}
    </span>
  );
};
const Limit = (p: { name: string; says: string; is?: number; key: string }) => (
  <label class="row across">
    <div>
      <b class="across">{p.name}</b>
      <small>{p.says}</small>
    </div>
    <span class="money across">
      $
      <input
        inputmode="numeric"
        placeholder="No limit"
        readonly={!here().admin}
        value={p.is ?? ""}
        onChange={(e) =>
          void put(["workspace.md"], p.key, e.currentTarget.value.replace(/[^\d.]/g, ""))
        }
      />
    </span>
  </label>
);
function Spending() {
  const most = (of: Record<string, number>) => Object.entries(of).sort((a, b) => b[1] - a[1]),
    /** What each came to. A space and the brand it's for are one, and it's the space that opens. */
    went = () => {
      const sum: Record<string, number> = {};
      for (const [who, usd] of Object.entries(here().spent)) {
        const its = here().spaces.find((s) => whose(s)[0] === who)?.name ?? who;
        sum[its] = (sum[its] ?? 0) + usd;
      }
      return sum;
    },
    /** a list of who or what it went on, each beside the most of them */
    List = (l: {
      of: Record<string, number>;
      is: (at: string) => { title: string; logo?: string; onOpen?: () => void };
    }) => (
      <div class="rows">
        <For each={most(l.of)} fallback={<None>Nothing yet this month.</None>}>
          {([at, usd]) => {
            const is = l.is(at);
            return (
              <Row
                lead={<Logo src={is.logo} name={is.title} />}
                title={is.title}
                onOpen={is.onOpen}
              >
                <span class="meter">
                  <i style={{ width: `${(usd / most(l.of)[0][1]) * 100}%` }} />
                </span>
                <small>{dollars(usd)}</small>
              </Row>
            );
          }}
        </For>
      </div>
    );
  return (
    <div class="scroll">
      <Top title="Spending" onBack={() => go("~settings")} />
      <div class="page settings">
        <header class="banner sum card">
          <span>{dollars(total())}</span>
          <Meter />
          <ul class="wraps">
            {here().own.some((x) => x.id === "generate") && (
              <li>Generated {dollars(here().generated)}</li>
            )}
            {!!here().yours && <li>Generated on your own accounts {dollars(here().yours)}</li>}
            <li>Lookups and Ideate {dollars(others())}</li>
          </ul>
        </header>
        <div class="rows">
          <Limit
            name="Stop spending at"
            says="Each month, for generating, lookups and Ideate"
            is={here().limit}
            key="limit"
          />
          <Limit
            name="Stop agents at"
            says="Each month, at what the work would cost without your subscription"
            is={here().used.most}
            key="agents"
          />
        </div>
        <Part title="What it went on">
          <List
            of={went()}
            is={(who) => {
              const space = here().spaces.find((s) => s.name === who),
                brand = here().identities.find((i) => i.name === who),
                is = brand ?? space;
              return {
                title: is?.title ?? (who === "~api" ? "Your own programs" : who),
                logo: brand ? mark(brand) : space && logo(space),
                onOpen: space && (() => go(space.name)),
              };
            }}
          />
        </Part>
        <Part title={`Agents, ${dollars(here().used.month)} of your subscription`}>
          <List
            of={here().used.by}
            is={(at) => {
              const [name, project] = at.split("/"),
                space = here().spaces.find((s) => s.name === name),
                is = space?.projects.find((x) => x.name === project);
              return {
                title: is?.title ?? (at === "workflow" ? "Engine" : at),
                logo: space && logo(space),
                onOpen: is && (() => go(name, project)),
              };
            }}
          />
        </Part>
        <Show when={here().own.some((x) => x.id === "generate")}>
          <p class="line">
            Pictures, film, voices and music that models make are paid for by raea and added up
            here, for the invoice, unless they’re made on an account of your own. One can’t cost
            more than $5, and raea asks before a project goes past $15.
          </p>
        </Show>
      </div>
    </div>
  );
}

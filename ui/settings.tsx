// The workspace as a whole: what it's called, and a tile for each thing it runs on, which shows how that stands and opens
// where it's changed.
import { uiText } from "./lang.ts";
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
  Card,
  Face,
  Glow,
  Input,
  Logo,
  Meter,
  None,
  person,
  Picture,
  put,
  Icon,
  Row,
  Rows,
  Section,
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
      <Top title={uiText("Settings")} />
      <div class="page tiled">
        <header class="whole">
          <Picture
            label={uiText("Change the logo")}
            src={here().logo && file(here().logo!)}
            onChange={(f) => void act(setPicture("logo", f, "logo", "workspace.md"))}
          />
          <div>
            <Input
              class="name"
              aria-label={uiText("Workspace name")}
              value={here().name}
              readonly={!here().admin}
              onChange={(text) => text.trim() && void put(["workspace.md"], "name", text)}
            />
            <small>
              {many(there(here().spaces).length, "space")}
              {names().length === 1 ? ", one person" : `, ${names().length} people`}
            </small>
          </div>
        </header>
        <div class="tiles">
          <Card
            kind="raised"
            class="wide"
            title={uiText("AI")}
            note={
              works()
                ? `${agent(works()!).name} does the work`
                : here().agents.length
                  ? uiText("Not signed in, so nothing can start")
                  : uiText("Choose who does the work")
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
          </Card>
          <Card
            kind="raised"
            class="crowd"
            title={uiText("People")}
            note={names().join(", ")}
            onOpen={() => go("~settings", "people")}
          >
            <For each={everyone().slice(0, 5)}>{(x) => <Face who={x.name} />}</For>
          </Card>
          <Show when={here().apps}>
            {(on) => (
              <Card
                kind="raised"
                class="wide logos"
                title={uiText("Apps")}
                note={
                  on()
                    .map((a) => a.name)
                    .join(", ") || uiText("Drive, Slack, Meta Ads and everything else you use")
                }
                onOpen={() => go("~settings", "apps")}
              >
                <For each={logos()}>{(a) => <AppLogo of={a} />}</For>
              </Card>
            )}
          </Show>
          <Show when={here().admin && here().own.some((x) => x.id === "phone")}>
            <Card
              kind="raised"
              class="handset"
              title={uiText("Phone")}
              note={uiText("An Android phone, for filming apps")}
              onOpen={() => setPhone(true)}
            >
              <span>
                <For each={["youtube", "gmail", "googledrive", "googlephotos"]}>
                  {(a) => <AppLogo of={a} />}
                </For>
              </span>
            </Card>
          </Show>
          <Show when={here().admin}>
            <Card
              kind="raised"
              class="mine"
              title={uiText("Generating")}
              note={uiText("Whose models make things")}
              onOpen={() => go("~settings", "generating")}
            >
              <span class="plate middle card">
                <Icon name="sparkle" />
              </span>
            </Card>
            <Mine />
          </Show>
          <Card
            kind="raised"
            class="wide sum"
            title={uiText("Spending")}
            note={
              here().limit ? `Stops at ${dollars(here().limit!)} a month` : uiText("This month")
            }
            onOpen={() => go("~settings", "spending")}
          >
            <span>{dollars(total())}</span>
            <Spent />
          </Card>
          <Card
            kind="raised"
            title={uiText("You")}
            note={person(here().person).name}
            onOpen={() => go("~settings", "people", you().name)}
          >
            <Show when={person(here().person).photo}>{(src) => <Glow src={src()} />}</Show>
            <Face who={here().person} />
          </Card>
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
        <Card
          kind="raised"
          class="mine"
          title={x().title}
          note={x().says}
          onOpen={() => go("~settings", "own", x().at)}
        >
          <span class="plate middle card">
            <Icon name={icon(x())} />
          </span>
        </Card>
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
const Spent = () => (
  <Meter
    parts={[{ value: makes() }, { value: others(), tone: "calm" }]}
    full={here().limit || total()}
  />
);
const Limit = (p: { name: string; says: string; is?: number; key: string }) => (
  <Row control title={p.name} note={p.says}>
    <span class="money across">
      $
      <input
        class="raea-input"
        inputmode="numeric"
        placeholder={uiText("No limit")}
        readonly={!here().admin}
        value={p.is ?? ""}
        onChange={(e) =>
          void put(["workspace.md"], p.key, e.currentTarget.value.replace(/[^\d.]/g, ""))
        }
      />
    </span>
  </Row>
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
      <Rows>
        <For each={most(l.of)} fallback={<None>{uiText("Nothing yet this month.")}</None>}>
          {([at, usd]) => {
            const is = l.is(at);
            return (
              <Row
                lead={<Logo src={is.logo} name={is.title} />}
                title={is.title}
                onOpen={is.onOpen}
              >
                <Meter parts={[{ value: usd }]} full={most(l.of)[0][1]} />
                <small>{dollars(usd)}</small>
              </Row>
            );
          }}
        </For>
      </Rows>
    );
  return (
    <div class="scroll">
      <Top title={uiText("Spending")} onBack={() => go("~settings")} />
      <div class="page settings">
        <header class="banner sum card">
          <span>{dollars(total())}</span>
          <Spent />
          <ul class="wraps">
            {here().own.some((x) => x.id === "generate") && (
              <li>Generated {dollars(here().generated)}</li>
            )}
            {!!here().yours && <li>Generated on your own accounts {dollars(here().yours)}</li>}
            <li>Lookups and Ideate {dollars(others())}</li>
          </ul>
        </header>
        <Rows>
          <Limit
            name={uiText("Stop spending at")}
            says={uiText("Each month, for generating, lookups and Ideate")}
            is={here().limit}
            key="limit"
          />
          <Limit
            name={uiText("Stop agents at")}
            says={uiText("Each month, at what the work would cost without your subscription")}
            is={here().used.most}
            key="agents"
          />
        </Rows>
        <Section title={uiText("What it went on")}>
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
        </Section>
        <Section title={`Agents, ${dollars(here().used.month)} of your subscription`}>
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
        </Section>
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

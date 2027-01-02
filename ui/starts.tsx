// How work comes in: somebody here asks, or a day does, or another app, or somebody outside with the link to a form. Each
// is a page in workflow/starts, read and changed right here.
import { uiText } from "./lang.ts";
import { For, Show } from "solid-js";
import type { Product } from "../sdk/edit/steps.ts";
import type { Start } from "../sdk/starts.ts";
import { address, ask, busy, free, here, lately, listed, say, set, there, write } from "./api.ts";
import { go } from "./main.tsx";
import {
  act,
  Address,
  AppLogo,
  away,
  Button,
  Field,
  Icon,
  IconButton,
  type IconName,
  Input,
  menu,
  Row,
  Rows,
  Section,
  put as putIn,
} from "./parts.tsx";

const DAYS: Record<string, string> = {
  day: "Every day",
  weekday: "Every weekday",
  monday: "Mondays",
  tuesday: "Tuesdays",
  wednesday: "Wednesdays",
  thursday: "Thursdays",
  friday: "Fridays",
  saturday: "Saturdays",
  sunday: "Sundays",
  month: "The 1st of each month",
};
type Kind = "every" | "clickup" | "slack" | "app" | "link";
const KINDS: Record<Kind, [name: string, icon: IconName]> = {
  every: ["On a day", "calendar"],
  clickup: ["From ClickUp", "check"],
  slack: ["From Slack", "comments"],
  app: ["From another app", "plug"],
  link: ["A form to send people", "share"],
};
const kindOf = (s: Start): Kind => {
  const app = s.from?.[0].split(" ")[0];
  return s.every ? "every" : !app ? "link" : app === "clickup" || app === "slack" ? app : "app";
};
const nameOf = (app = "") => here().apps?.find((a) => a.id === app)?.name ?? app;
const when = (s: Start) => (s.every ?? "monday 09:00").toLowerCase().split(" ");
export const says = (s: Start) =>
  ({
    every: () => `${DAYS[when(s)[0]] ?? s.every} at ${when(s)[1]}`,
    clickup: () => `When a task is ${s.from?.[1] || "at a status"} in ClickUp`,
    slack: () => `Every message in ${s.from?.[1] || "a channel"}`,
    app: () => `${s.look || "Something"} in ${nameOf(s.from?.[0])}`,
    link: () => "Whoever has the link",
  })[kindOf(s)]();
const space = (s: Start) => here().spaces.find((x) => x.name === s.space)?.title ?? "No space yet",
  token = () =>
    [...crypto.getRandomValues(new Uint8Array(18))].map((b) => (b % 36).toString(36)).join("");

/** What starts it, as a picture. */
export const Lead = (p: { of: Start }) => (
  <Show when={p.of.from} fallback={<Icon name={KINDS[kindOf(p.of)][1]} />}>
    <AppLogo of={p.of.from![0].split(" ")[0]} />
  </Show>
);
/** Writes down something that starts work by itself: its name there. */
export async function begins(title: string, how: Record<string, string | undefined>, text = "") {
  const name = free(title, here().starts),
    head = {
      name: title,
      ...how,
      zone: how.every && Intl.DateTimeFormat().resolvedOptions().timeZone,
      by: here().person,
    };
  await write(
    `---\n${Object.entries(head)
      .flatMap(([k, v]) => (v ? [`${k}: ${v}`] : []))
      .join("\n")}\n---\n${text && `${text.trim()}\n`}`,
    "workflow",
    "starts",
    `${name}.md`,
  );
  return name;
}
/** What starts a product by itself, and the way to add more. */
export function Starts(p: { of: Product; onAt: (name: string) => void }) {
  const add = (kind: Kind, app = "") => {
    const how: Record<Kind, Record<string, string>> = {
      every: { every: "monday 09:00" },
      clickup: { from: "[clickup, Ready]" },
      slack: { from: "[slack, #briefs]" },
      app: { from: `[${app}]` },
      link: { link: token() },
    };
    void act(
      begins(app ? `From ${nameOf(app)}` : KINDS[kind][0], {
        ...how[kind],
        product: p.of.name,
        space: there(here().spaces)[0]?.name,
      }).then(p.onAt),
    );
  };
  return (
    <Section title={uiText("Starts by itself")}>
      <Rows>
        <For
          each={there(here().starts).filter((s) => s.product === p.of.name)}
          keyed={(s) => s.name}
          fallback={
            <Row
              title={uiText("Only when asked")}
              note={uiText("A day, another app or a form can start it too")}
            />
          }
        >
          {(s) => (
            <Row
              lead={<Lead of={s()} />}
              title={s().title}
              note={
                s().wrong ? (
                  <span class="wrong">{s().wrong}</span>
                ) : (
                  `${says(s())}, for ${space(s())}`
                )
              }
              onOpen={() => p.onAt(s().name)}
            />
          )}
        </For>
      </Rows>
      <Button
        icon="plus"
        onClick={(e) =>
          menu(e, [
            (["every", "link"] as Kind[]).map((k) => ({
              label: KINDS[k][0],
              icon: KINDS[k][1],
              onPick: () => add(k),
            })),
            // the ones from apps are of those that are connected
            ...(here().apps
              ? [
                  here().apps!.map((a) => ({
                    label: `From ${a.name}`,
                    lead: () => <AppLogo of={a.id} />,
                    onPick: () =>
                      a.id === "clickup" || a.id === "slack" ? add(a.id) : add("app", a.id),
                  })),
                  [
                    {
                      label: uiText("Connect another app"),
                      icon: "plug" as const,
                      onPick: () => go("~settings", "apps"),
                    },
                  ],
                ]
              : []),
          ])
        }
      >
        Add a way
      </Button>
    </Section>
  );
}
/** One way in, to change. Every field is written as soon as it's left. */
export function One(p: { of: Start & { wrong?: string }; onBack: () => void }) {
  const at = () => ["workflow", "starts", `${p.of.name}.md`],
    put = (name: string, value?: string) => void putIn(at(), name, value),
    kind = () => kindOf(p.of),
    // an agent tries it in the app once, and writes down how: from then on raea looks by itself
    learnt = async (look: string) => {
      await set("look", look, ...at());
      await ask("workflow", "workflow", {
        args: [`Write starts/${p.of.name}.json, for what this start now looks for: ${look}`],
      });
    },
    finding = () => here().jobs.find((j) => j.args[0] === "workflow" && busy(j)),
    pick = (
      name: string,
      value: string | undefined,
      of: { name: string; title: string }[],
      none?: string,
    ) => (
      <select
        class="raea-input"
        value={value ?? ""}
        onChange={(e) => put(name, e.currentTarget.value)}
      >
        {none && <option value="">{none}</option>}
        <For each={of}>{(x) => <option value={x.name}>{x.title}</option>}</For>
      </select>
    );
  return (
    <>
      <h2 class="named across">
        <IconButton icon="back" label={uiText("Back")} onClick={p.onBack} />
        {p.of.title}
      </h2>
      <p class={{ wrong: !!p.of.wrong }}>{p.of.wrong || says(p.of)}</p>
      <Show when={kind() === "link"}>
        <Address of={address(p.of.link!)} />
        <small>
          They fill the form in and see nothing else. Zapier or any other app can send to it as
          well.
        </small>
      </Show>
      <Field label={uiText("Name")}>
        <Input value={p.of.title} required onChange={(t) => put("name", t)} />
      </Field>
      <Show when={kind() === "every"}>
        <div class="two">
          <Field label={uiText("Day")}>
            <select
              value={when(p.of)[0]}
              onChange={(e) => put("every", `${e.currentTarget.value} ${when(p.of)[1]}`)}
            >
              <For each={Object.entries(DAYS)}>{([d, t]) => <option value={d}>{t}</option>}</For>
            </select>
          </Field>
          <Field label={uiText("Time")}>
            <Input
              type="time"
              value={when(p.of)[1]}
              required
              onChange={(t) => put("every", `${when(p.of)[0]} ${t}`)}
            />
          </Field>
        </div>
      </Show>
      <Show when={kind() === "clickup"}>
        <Field label={uiText("ClickUp list")}>
          <Input
            placeholder={uiText("The list’s link")}
            value={p.of.from?.[0].slice(8)}
            onChange={(t) =>
              put("from", listed([`clickup ${t.trim()}`, p.of.from?.[1] ?? "Ready"]))
            }
          />
        </Field>
        <Field label={uiText("When a task is")}>
          <Input
            value={p.of.from?.[1]}
            onChange={(t) => put("from", listed([p.of.from?.[0] ?? "clickup", t.trim()]))}
          />
        </Field>
      </Show>
      {kind() === "slack" && (
        <Field label={uiText("Slack channel")}>
          <Input
            placeholder="#briefs"
            value={p.of.from?.[1]}
            onChange={(t) => put("from", listed(["slack", t.trim()]))}
          />
        </Field>
      )}
      <Show when={kind() === "app"}>
        <Field label={`What to look for in ${nameOf(p.of.from?.[0])}`}>
          <Input
            rows={2}
            placeholder="Rows in the Briefs table marked Ready"
            value={p.of.look}
            required
            onChange={(t) => void act(learnt(t.trim()), "raea is working out how to look for it")}
          />
        </Field>
        <Show when={finding()}>
          <p class="line" aria-live="polite">
            {lately(finding()) || "Working out how to look for it"}
          </p>
        </Show>
      </Show>
      <div class="two">
        <Field label={uiText("It starts")}>
          {pick("product", p.of.product, there(here().products), "Anything")}
        </Field>
        <Field label={uiText("For")}>
          {pick("space", p.of.space, there(here().spaces), p.of.space ? undefined : "Choose")}
        </Field>
      </div>
      <Field label={uiText("Who raea asks")}>
        {pick("by", p.of.by, there(here().people), "Nobody")}
      </Field>
      <Field label={kind() === "every" ? "What to make each time" : "What raea’s told each time"}>
        <Input rows={5} value={p.of.text} onChange={(t) => void act(say(t, ...at()))} />
      </Field>
      <Button
        kind="ghost"
        icon="archive"
        onClick={() => {
          p.onBack();
          void away(at(), "Stopped");
        }}
      >
        Stop it
      </Button>
    </>
  );
}

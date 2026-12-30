// Everybody who works here: a card each, and a page behind it with what they're called, what they may do, and what waits
// for their say. Your own page is one of them, with what only you decide: how it all looks, and signing out.
import { createSignal, For, Show } from "solid-js";
import {
  file,
  folder,
  free,
  here,
  leave,
  set,
  setPicture,
  there,
  write,
  type Written,
} from "./api.ts";
import { go } from "./main.tsx";
import {
  act,
  Address,
  away,
  Button,
  Face,
  Fill,
  Glow,
  Icon,
  type IconName,
  Listed,
  None,
  person,
  Picture,
  put as putIn,
  Row,
  Say,
  Seg,
  Switch,
  tell,
  Top,
} from "./parts.tsx";

/* what the page looks like is kept in the browser: as the computer has it, until it's chosen here */
type Look = "" | "light" | "dark";
const [look, setLook] = createSignal((localStorage.getItem("look") ?? "") as Look);
const wear = (is: Look) => {
  document.documentElement.style.colorScheme = `only ${is || "light dark"}`;
};
wear(look());

/** Whoever is using this, who has a page or is only a name so far. */
export const you = (): Written =>
  here().people.find((x) => [x.name, x.title].includes(here().person)) ?? {
    name: folder(here().person),
    title: here().person,
    text: "",
  };
/** Everyone there is, whoever is looking first. */
export const everyone = () => [you(), ...there(here().people).filter((x) => x.name !== you().name)];
/** Whether anybody signs in here at all: on a computer of one's own, nobody does. */
const door = () => !!here().email;
const may = (x: Written) =>
  !door()
    ? ""
    : x.role === "admin" || (x.name === you().name && here().admin)
      ? "Runs the workspace"
      : x.role === "client"
        ? "Sees what they’re sent"
        : x.email
          ? "Works here"
          : "Can’t sign in yet";
/** The steps that wait for somebody's say. */
const decides = (x: Written) => here().steps.filter((s) => [x.name, x.title].includes(s.by));

export function People() {
  const gone = () => (here().admin ? here().people.filter((x) => x.archived) : []);
  return (
    <div class="scroll">
      <Top title="People" onBack={() => go("~settings")}>
        {door() && <Address of={location.origin} />}
      </Top>
      <div class="page tiled">
        <div class="people">
          <For each={everyone()} keyed={(x) => x.name}>
            {(x) => (
              <button type="button" onClick={() => go("~settings", "people", x().name)}>
                <Show when={person(x().name).photo}>{(src) => <Glow src={src()} />}</Show>
                <Face who={x().name} />
                <b>{x().title}</b>
                <small>{x().name === you().name ? "You" : (x().email ?? "No email yet")}</small>
                <p class="line">
                  {decides(x())
                    .map((s) => s.title)
                    .join(", ") || may(x())}
                </p>
              </button>
            )}
          </For>
          <Show when={here().admin}>
            <div class="add">
              <span class="face">
                <Icon name="plus" />
              </span>
              <b>Add someone</b>
              <Say
                name="Add someone by their email"
                placeholder="name@company.com"
                does="Add"
                icon="plus"
                onSay={(said) => {
                  const email = said.trim().toLowerCase(),
                    name = email
                      .replace(/@.*/, "")
                      .replace(/[._-]+/g, " ")
                      .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
                  if (!/^\S+@\S+\.\S+$/.test(email))
                    return tell("That isn’t an email.", { wrong: true });
                  const had = here().people.find((x) => x.email === email);
                  if (had) {
                    go("~settings", "people", had.name);
                    return;
                  }
                  const page = `${free(name, here().people)}.md`;
                  return act(
                    write(`---\nname: ${name}\nemail: ${email}\n---\n`, "people", page),
                    `${name} can sign in with that email now. Send them the link.`,
                  );
                }}
              />
            </div>
          </Show>
        </div>
        <Listed title="Taken out" of={gone()} by={(x) => x.name}>
          {(x) => (
            <Row lead={<Face who={x().name} />} title={x().title} says={x().email}>
              <Button
                onClick={() =>
                  void act(
                    set("archived", undefined, "people", `${x().name}.md`),
                    `${x().title} is back`,
                  )
                }
              >
                Let back in
              </Button>
            </Row>
          )}
        </Listed>
      </div>
    </div>
  );
}

const LOOKS: { is: Look; says: string; icon: IconName }[] = [
  { is: "", says: "As the computer", icon: "contrast" },
  { is: "light", says: "Light", icon: "sun" },
  { is: "dark", says: "Dark", icon: "moon" },
];
/** Somebody's own page. */
export function Person(p: { name: string }) {
  const x = () => everyone().find((w) => w.name === p.name),
    mine = () => p.name === you().name,
    page = () => ["people", `${p.name}.md`],
    put = (name: string, value?: string) => void putIn(page(), name, value);
  return (
    <div class="scroll">
      <Top
        title={mine() ? "You" : (x()?.title ?? "People")}
        onBack={() => go("~settings", ...(mine() ? [] : ["people"]))}
      >
        {mine() && door() && <Button onClick={() => void leave()}>Sign out</Button>}
      </Top>
      <Show when={x()} fallback={<None>Nobody here goes by that.</None>}>
        {(is) => (
          <div class="page settings">
            <header class="banner card">
              <Show when={person(p.name).photo}>{(src) => <Glow src={src()} />}</Show>
              <Picture
                name="Change photo"
                class="round"
                src={is().photo && file(is().photo!)}
                onPick={(f) => void act(setPicture("photo", f, p.name, ...page()))}
              >
                <Icon name="user" />
              </Picture>
              <small>{may(is())}</small>
            </header>
            <Fill
              name="Name"
              value={is().title}
              must
              fixed={!here().admin && !mine()}
              onPut={(t) => put("name", t)}
            />
            {(door() || is().email) && (
              <Fill
                name="Signs in with"
                type="email"
                placeholder="name@company.com"
                value={is().email}
                fixed={!here().admin || mine()}
                onPut={(t) => put("email", t.toLowerCase())}
              />
            )}
            <Show when={mine()}>
              <div class="field">
                <span>Look</span>
                <Seg
                  name="Look"
                  of={LOOKS}
                  at={look()}
                  onPick={(to) => {
                    localStorage.setItem("look", to);
                    setLook(to);
                    wear(to);
                  }}
                />
              </div>
            </Show>
            <Show when={!mine() && here().admin}>
              <div class="field">
                <span>What they may do</span>
                <Seg
                  name="What they may do"
                  of={[
                    { is: "", says: "Work here" },
                    { is: "admin", says: "Run the workspace" },
                    { is: "client", says: "See what they’re sent" },
                  ]}
                  at={["admin", "client"].includes(is().role ?? "") ? is().role! : ""}
                  onPick={(to) =>
                    void act(
                      // nobody's let in further before what they were held to is gone, or held to nothing
                      set("role", to, ...page()).then(() =>
                        to === "client" ? undefined : set("spaces", undefined, ...page()),
                      ),
                    )
                  }
                />
              </div>
            </Show>
            <Show when={is().role === "client" && here().admin}>
              <Listed title="In these spaces" of={there(here().spaces)} by={(s) => s.name}>
                {(s) => (
                  <Switch
                    title={s().title}
                    on={!!is().spaces?.includes(s().name)}
                    onSwitch={(on) => {
                      const all = (is().spaces ?? []).filter((n) => n !== s().name);
                      put("spaces", `[${[...all, ...(on ? [s().name] : [])].join(", ")}]`);
                    }}
                  />
                )}
              </Listed>
            </Show>
            <Show when={is().email && (mine() || here().admin)}>
              <div class="rows">
                <Switch
                  title={mine() ? "Email me" : "Email them"}
                  says="When something has waited for a few minutes"
                  on={is().mail}
                  onSwitch={(on) => put("mail", on ? undefined : "no")}
                />
              </div>
            </Show>
            <Listed
              title={mine() ? "Waits for you" : "Waits for them"}
              of={decides(is())}
              by={(s) => s.name}
            >
              {(s) => (
                <Row
                  lead={
                    <span class="round">
                      <Icon name="eye" />
                    </span>
                  }
                  title={s().title}
                  says={
                    here()
                      .products.filter((x) => x.path.includes(s().name))
                      .map((x) => x.title)
                      .join(", ") || undefined
                  }
                  opens="Open the engine"
                  onOpen={() => go("~engine")}
                >
                  <Icon name="next" />
                </Row>
              )}
            </Listed>
            <Show when={!mine() && here().admin}>
              <Button
                kind="ghost"
                onClick={async () => {
                  if (await away(page(), `${is().title} was taken out`)) go("~settings", "people");
                }}
              >
                Take {is().title} out
              </Button>
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}

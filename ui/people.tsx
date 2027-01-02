// Everybody who works here: a card each, and a page behind it with what they're called, what they may do, and what waits
// for their say. Your own page is one of them, with what only you decide: how it all looks, and signing out.
import { createSignal, For, onCleanup, Show } from "solid-js";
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
import { uiText, LOCALES, langPref, onLang, setLang, type LangPref } from "./lang.ts";
import { go } from "./main.tsx";
import {
  act,
  Address,
  away,
  Button,
  Face,
  Field,
  Glow,
  Icon,
  type IconName,
  Input,
  Listed,
  None,
  person,
  Photo,
  Picture,
  Row,
  Rows,
  Say,
  Segment,
  Switch,
  toast,
  Top,
  put as putIn,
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
      <Top title={uiText("People")} onBack={() => go("~settings")}>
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
                <small>
                  {x().name === you().name ? uiText("You") : (x().email ?? "No email yet")}
                </small>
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
              <Photo>
                <Icon name="plus" />
              </Photo>
              <b>{uiText("Add someone")}</b>
              <Say
                label={uiText("Add someone by their email")}
                placeholder="name@company.com"
                words={{ send: uiText("Add") }}
                icon="plus"
                onSend={(said) => {
                  const email = said.trim().toLowerCase(),
                    name = email
                      .replace(/@.*/, "")
                      .replace(/[._-]+/g, " ")
                      .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
                  if (!/^\S+@\S+\.\S+$/.test(email))
                    return toast(uiText("That isn’t an email."), { tone: "bad" });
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
        <Listed title={uiText("Taken out")} of={gone()} by={(x) => x.name}>
          {(x) => (
            <Row lead={<Face who={x().name} />} title={x().title} note={x().email}>
              <Button
                onClick={() =>
                  void act(
                    set("archived", undefined, "people", `${x().name}.md`),
                    `${x().title} is back`,
                  )
                }
              >
                {uiText("Let back in")}
              </Button>
            </Row>
          )}
        </Listed>
      </div>
    </div>
  );
}

const LOOKS: { id: Look; label: string; icon: IconName }[] = [
  {
    id: "",
    get label() {
      return uiText("As the computer");
    },
    icon: "contrast",
  },
  {
    id: "light",
    get label() {
      return uiText("Light");
    },
    icon: "sun",
  },
  {
    id: "dark",
    get label() {
      return uiText("Dark");
    },
    icon: "moon",
  },
];
/** Somebody's own page. */
export function Person(p: { name: string }) {
  const [pickedLang, setPickedLang] = createSignal<LangPref>(langPref());
  onCleanup(onLang((_, pref) => setPickedLang(pref)));
  const x = () => everyone().find((w) => w.name === p.name),
    mine = () => p.name === you().name,
    page = () => ["people", `${p.name}.md`],
    put = (name: string, value?: string) => void putIn(page(), name, value);
  return (
    <div class="scroll">
      <Top
        title={mine() ? uiText("You") : (x()?.title ?? "People")}
        onBack={() => go("~settings", ...(mine() ? [] : ["people"]))}
      >
        {mine() && door() && <Button onClick={() => void leave()}>{uiText("Sign out")}</Button>}
      </Top>
      <Show when={x()} fallback={<None>{uiText("Nobody here goes by that.")}</None>}>
        {(is) => (
          <div class="page settings">
            <header class="banner card">
              <Show when={person(p.name).photo}>{(src) => <Glow src={src()} />}</Show>
              <Picture
                label={uiText("Change photo")}
                round
                src={is().photo && file(is().photo!)}
                onChange={(f) => void act(setPicture("photo", f, p.name, ...page()))}
              >
                <Icon name="user" />
              </Picture>
              <small>{may(is())}</small>
            </header>
            <Field label={uiText("Name")}>
              <Input
                value={is().title}
                required
                readonly={!here().admin && !mine()}
                onChange={(t) => put("name", t)}
              />
            </Field>
            {(door() || is().email) && (
              <Field label={uiText("Signs in with")}>
                <Input
                  type="email"
                  placeholder="name@company.com"
                  value={is().email}
                  readonly={!here().admin || mine()}
                  onChange={(t) => put("email", t.toLowerCase())}
                />
              </Field>
            )}
            <Show when={mine()}>
              <div class="raea raea-field">
                <span>{uiText("Look")}</span>
                <Segment
                  label={uiText("Look")}
                  items={LOOKS}
                  value={look()}
                  onChange={(to) => {
                    localStorage.setItem("look", to);
                    setLook(to);
                    wear(to);
                  }}
                />
              </div>
              <div class="raea raea-field">
                <span>{uiText("Language")}</span>
                <Segment
                  label={uiText("Language")}
                  items={LOCALES.map(({ id, label }) => ({
                    id,
                    label: id === "system" ? uiText("System") : label,
                  }))}
                  value={pickedLang()}
                  onChange={(to) => {
                    setLang(to);
                  }}
                />
              </div>
            </Show>
            <Show when={!mine() && here().admin}>
              <div class="raea raea-field">
                <span>{uiText("What they may do")}</span>
                <Segment
                  label={uiText("What they may do")}
                  items={[
                    { id: "", label: uiText("Work here") },
                    { id: "admin", label: uiText("Run the workspace") },
                    { id: "client", label: uiText("See what they’re sent") },
                  ]}
                  value={["admin", "client"].includes(is().role ?? "") ? is().role! : ""}
                  onChange={(to) =>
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
              <Listed
                title={uiText("In these spaces")}
                of={there(here().spaces)}
                by={(s) => s.name}
              >
                {(s) => (
                  <Row control title={s().title}>
                    <Switch
                      value={!!is().spaces?.includes(s().name)}
                      onChange={(on) => {
                        const all = (is().spaces ?? []).filter((n) => n !== s().name);
                        put("spaces", `[${[...all, ...(on ? [s().name] : [])].join(", ")}]`);
                      }}
                    />
                  </Row>
                )}
              </Listed>
            </Show>
            <Show when={is().email && (mine() || here().admin)}>
              <Rows>
                <Row
                  control
                  title={mine() ? uiText("Email me") : uiText("Email them")}
                  note={uiText("When something has waited for a few minutes")}
                >
                  <Switch value={is().mail} onChange={(on) => put("mail", on ? undefined : "no")} />
                </Row>
              </Rows>
            </Show>
            <Listed
              title={mine() ? uiText("Waits for you") : uiText("Waits for them")}
              of={decides(is())}
              by={(s) => s.name}
            >
              {(s) => (
                <Row
                  lead={
                    <Photo size={24}>
                      <Icon name="eye" />
                    </Photo>
                  }
                  title={s().title}
                  note={
                    here()
                      .products.filter((x) => x.path.includes(s().name))
                      .map((x) => x.title)
                      .join(", ") || undefined
                  }
                  words={{ open: uiText("Open the engine") }}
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

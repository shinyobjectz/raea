// Whose models a workspace makes things with, and the programs of its own that may ask for them. The keys go to the door and
// are never shown again, on this page or anywhere.
import { uiText } from "./lang.ts";
import { createSignal, For, Show } from "solid-js";
import type { Known, Program } from "../sdk/keys.ts";
import { HOME, answer, here, steady } from "./api.ts";
import { go } from "./main.tsx";
import {
  act,
  Address,
  Ask,
  Button,
  Dialog,
  Field,
  Icon,
  IconButton,
  Input,
  menu,
  None,
  Row,
  Rows,
  Section,
  Top,
} from "./parts.tsx";

const [turn, setTurn] = createSignal(0),
  asked = (what: string, body?: object) =>
    fetch(`${HOME}api/${what}`, {
      ...(body && { method: "POST", body: JSON.stringify(body) }),
      headers: { "content-type": "application/json" },
    }).then(answer),
  all = <T,>(what: string) =>
    steady<T[]>(async () => {
      turn();
      return await asked(what);
    }),
  change = async (what: string, body: object) => {
    const is = await asked(what, body);
    setTurn((n) => n + 1);
    return is;
  };
const NAMES: Record<Known["id"], string> = {
    made: "made.app",
    fal: "fal.ai",
    openrouter: "OpenRouter",
    mine: "An address of your own",
  },
  /** Behind a sign-in, an address is only raea's to add: its server is what asks it. */
  far = () => !here().email || here().screens.runs;

export function Generating() {
  const makers = all<Known>("makers"),
    programs = all<Program>("programs"),
    [adding, setAdding] = createSignal<Known["id"]>(),
    [naming, setNaming] = createSignal(false),
    [made, setMade] = createSignal<Program & { key: string }>();
  return (
    <div class="scroll">
      <Top title={uiText("Generating")} onBack={() => go("~settings")} />
      <div class="page settings">
        <Section title={uiText("Whose models")}>
          <Rows>
            <For
              each={makers()}
              keyed={(m) => m.id}
              fallback={
                <None>
                  {uiText("Nobody yet. Add an account and raea can make things with it.")}
                </None>
              }
            >
              {(m) => (
                <Row
                  title={m().name}
                  note={m().yours ? (m().at ?? "Your own account") : "On raea’s account"}
                >
                  <Show when={m().yours}>
                    <IconButton
                      icon="more"
                      label={uiText("More")}
                      onClick={(e) =>
                        menu(e, [
                          [
                            makers()[0].id !== m().id && {
                              label: uiText("Ask it first"),
                              icon: "send",
                              onPick: () => void act(change("makers", { do: "first", id: m().id })),
                            },
                            {
                              label: uiText("Change"),
                              icon: "pen",
                              onPick: () => setAdding(m().id),
                            },
                            {
                              label: uiText("Remove"),
                              icon: "trash",
                              danger: true,
                              onPick: () => void act(change("makers", { do: "away", id: m().id })),
                            },
                          ],
                        ])
                      }
                    />
                  </Show>
                </Row>
              )}
            </For>
          </Rows>
          <Show when={makers().length > 1}>
            <p class="line">
              They’re asked from the top. A model that two of them have is made by the first.
            </p>
          </Show>
          <Button
            icon="plus"
            onClick={(e) =>
              menu(e, [
                (Object.keys(NAMES) as Known["id"][])
                  .filter((id) => !makers().some((m) => m.id === id && m.yours))
                  .map(
                    (id) =>
                      (id !== "mine" || far()) && {
                        label: NAMES[id],
                        onPick: () => setAdding(id),
                      },
                  ),
              ])
            }
          >
            Add an account
          </Button>
        </Section>
        <Show when={here().email}>
          <Section title={uiText("Your own programs")}>
            <Rows>
              <For
                each={programs()}
                keyed={(p) => p.name}
                fallback={
                  <Row
                    title={uiText("None yet")}
                    note={uiText(
                      "A program with a key can make things here, with these models and identities",
                    )}
                  />
                }
              >
                {(p) => (
                  <Row
                    lead={<Icon name="plug" />}
                    title={p().name}
                    note={`Up to $${p().most} a month. Its key ends in ${p().ends}`}
                  >
                    <IconButton
                      icon="trash"
                      label={`Stop ${p().name}`}
                      onClick={() => void act(change("programs", { do: "away", name: p().name }))}
                    />
                  </Row>
                )}
              </For>
            </Rows>
            <div class="wraps">
              <Button icon="plus" onClick={() => setNaming(true)}>
                Add a program
              </Button>
              <Address of={`${location.origin}/api.md`} />
            </div>
            <p class="line">
              {uiText("That page says how to ask. Give it to whoever writes the program.")}
            </p>
          </Section>
        </Show>
      </div>
      <Show when={adding()} keyed>
        {(id) => (
          <Ask
            title={NAMES[id]}
            submit={uiText("Save")}
            onClose={() => setAdding()}
            onDo={(given) => change("makers", { do: "put", id, ...given })}
          >
            <p>
              {id === "mine"
                ? "Anything that answers as OpenAI’s does. It can make pictures and voices."
                : "What’s made is paid for on your account there."}
            </p>
            <Show when={id === "mine"}>
              <Field label={uiText("Address")} required>
                <Input name="at" type="url" required placeholder="https://" autocomplete="off" />
              </Field>
            </Show>
            <Field label={uiText("Key")} required={id !== "mine"}>
              <Input
                name="key"
                type="password"
                required={id !== "mine"}
                autocomplete="off"
                spellcheck={false}
              />
            </Field>
            <Show when={id === "mine"}>
              <Field label={uiText("Dollars for each")}>
                <Input name="price" inputmode="decimal" placeholder="0" autocomplete="off" />
              </Field>
            </Show>
          </Ask>
        )}
      </Show>
      {naming() && (
        <Ask
          title={uiText("A program of your own")}
          submit={uiText("Make its key")}
          onClose={() => setNaming(false)}
          onDo={async (given) => setMade(await change("programs", { do: "add", ...given }))}
        >
          <Field label={uiText("Name")} required>
            <Input name="name" required placeholder="Our shop" autocomplete="off" />
          </Field>
          <Field label={uiText("Dollars it may spend a month")} required>
            <Input name="most" required inputmode="numeric" placeholder="50" autocomplete="off" />
          </Field>
        </Ask>
      )}
      <Show when={made()}>
        {(p) => (
          <Dialog label={uiText("Its key")} onClose={() => setMade()}>
            <div class="ask">
              <h2>{`The key for ${p().name}`}</h2>
              <p>Copy it now: it isn’t shown again. Whoever has it can spend up to its limit.</p>
              <Address of={p().key} />
            </div>
          </Dialog>
        )}
      </Show>
    </div>
  );
}

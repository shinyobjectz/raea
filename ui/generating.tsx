// Whose models a workspace makes things with, and the programs of its own that may ask for them. The keys go to the door and
// are never shown again, on this page or anywhere.
import { createSignal, For, Show } from "solid-js";
import type { Known, Program } from "../sdk/keys.ts";
import { HOME, answer, here, steady } from "./api.ts";
import { go } from "./main.tsx";
import {
  act,
  Address,
  Ask,
  Button,
  choices,
  Field,
  Icon,
  IconButton,
  None,
  Part,
  Row,
  Sheet,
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
      <Top title="Generating" onBack={() => go("~settings")} />
      <div class="page settings">
        <Part title="Whose models">
          <div class="rows">
            <For
              each={makers()}
              keyed={(m) => m.id}
              fallback={<None>Nobody yet. Add an account and raea can make things with it.</None>}
            >
              {(m) => (
                <Row
                  title={m().name}
                  says={m().yours ? (m().at ?? "Your own account") : "On raea’s account"}
                >
                  <Show when={m().yours}>
                    <IconButton
                      icon="more"
                      name="More"
                      onClick={(e) =>
                        choices(e, [
                          [
                            makers()[0].id !== m().id && {
                              name: "Ask it first",
                              icon: "send",
                              run: () => void act(change("makers", { do: "first", id: m().id })),
                            },
                            { name: "Change", icon: "pen", run: () => setAdding(m().id) },
                            {
                              name: "Remove",
                              icon: "trash",
                              danger: true,
                              run: () => void act(change("makers", { do: "away", id: m().id })),
                            },
                          ],
                        ])
                      }
                    />
                  </Show>
                </Row>
              )}
            </For>
          </div>
          <Show when={makers().length > 1}>
            <p class="line">
              They’re asked from the top. A model that two of them have is made by the first.
            </p>
          </Show>
          <Button
            icon="plus"
            onClick={(e) =>
              choices(e, [
                (Object.keys(NAMES) as Known["id"][])
                  .filter((id) => !makers().some((m) => m.id === id && m.yours))
                  .map(
                    (id) =>
                      (id !== "mine" || far()) && {
                        name: NAMES[id],
                        run: () => setAdding(id),
                      },
                  ),
              ])
            }
          >
            Add an account
          </Button>
        </Part>
        <Show when={here().email}>
          <Part title="Your own programs">
            <div class="rows">
              <For
                each={programs()}
                keyed={(p) => p.name}
                fallback={
                  <Row
                    title="None yet"
                    says="A program with a key can make things here, with these models and identities"
                  />
                }
              >
                {(p) => (
                  <Row
                    lead={<Icon name="plug" />}
                    title={p().name}
                    says={`Up to $${p().most} a month. Its key ends in ${p().ends}`}
                  >
                    <IconButton
                      icon="trash"
                      name={`Stop ${p().name}`}
                      onClick={() => void act(change("programs", { do: "away", name: p().name }))}
                    />
                  </Row>
                )}
              </For>
            </div>
            <div class="wraps">
              <Button icon="plus" onClick={() => setNaming(true)}>
                Add a program
              </Button>
              <Address of={`${location.origin}/api.md`} />
            </div>
            <p class="line">That page says how to ask. Give it to whoever writes the program.</p>
          </Part>
        </Show>
      </div>
      <Show when={adding()} keyed>
        {(id) => (
          <Ask
            title={NAMES[id]}
            does="Save"
            onClose={() => setAdding()}
            onDo={(given) => change("makers", { do: "put", id, ...given })}
          >
            <p>
              {id === "mine"
                ? "Anything that answers as OpenAI’s does. It can make pictures and voices."
                : "What’s made is paid for on your account there."}
            </p>
            <Show when={id === "mine"}>
              <Field name="Address" must>
                <input name="at" type="url" required placeholder="https://" autocomplete="off" />
              </Field>
            </Show>
            <Field name="Key" must={id !== "mine"}>
              <input
                name="key"
                type="password"
                required={id !== "mine"}
                autocomplete="off"
                spellcheck={false}
              />
            </Field>
            <Show when={id === "mine"}>
              <Field name="Dollars for each">
                <input name="price" inputmode="decimal" placeholder="0" autocomplete="off" />
              </Field>
            </Show>
          </Ask>
        )}
      </Show>
      {naming() && (
        <Ask
          title="A program of your own"
          does="Make its key"
          onClose={() => setNaming(false)}
          onDo={async (given) => setMade(await change("programs", { do: "add", ...given }))}
        >
          <Field name="Name" must>
            <input name="name" required placeholder="Our shop" autocomplete="off" />
          </Field>
          <Field name="Dollars it may spend a month" must>
            <input name="most" required inputmode="numeric" placeholder="50" autocomplete="off" />
          </Field>
        </Ask>
      )}
      <Show when={made()}>
        {(p) => (
          <Sheet name="Its key" onClose={() => setMade()}>
            <div class="ask">
              <h2>{`The key for ${p().name}`}</h2>
              <p>Copy it now: it isn’t shown again. Whoever has it can spend up to its limit.</p>
              <Address of={p().key} />
            </div>
          </Sheet>
        )}
      </Show>
    </div>
  );
}

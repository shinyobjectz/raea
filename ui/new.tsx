// A new project: which of the things that are made here, and that one's own form. What to make is the big question, and
// everything that can be left out says what happens then.
import { uiText } from "./lang.ts";
import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import type { Product } from "../sdk/edit/steps.ts";
import { ANYTHING, chosen, lacks, type Picked, type Question } from "../sdk/edit/form.ts";
import { begin, here, type Space, typed } from "./api.ts";
import { add, Answer, asksWho, type Given, offered, Who } from "./form.tsx";
import { cover, hue } from "./flow.tsx";
import { Ideate } from "./ideate.tsx";
import { go, logo } from "./main.tsx";
import { act, Button, Field, Icon, IconButton, Logo, toast, Top } from "./parts.tsx";

/** What was picked among a space's files on the way here. */
let carried: Picked[] = [];
export const carry = (l: Picked[]) => {
  carried = l;
};
/** What the next project would be, from what a space has learned: a value of each factor, and what it means. */
let suggested: { name: string; value: string; means?: string }[] = [];
export const suggest = (l: typeof suggested) => {
  suggested = l;
};
/** Both, for the first to ask. They never wait for a later project, which could be another client's. */
const brought = () => {
  const is = { files: carried, finds: suggested };
  carried = [];
  suggested = [];
  return is;
};
export type Brought = typeof brought;
/** What's asked where a workspace hasn't said what it makes. */
const ANY: Omit<Product, "name"> = {
  title: "New project",
  text: "",
  group: "",
  makes: "",
  path: [],
  differs: ["opening"],
  form: ANYTHING,
};

export function New(p: { space: Space; product?: string }) {
  const product = () => offered().find((x) => x.name === p.product);
  onCleanup(brought);
  return (
    <Switch fallback={<Choose space={p.space} />}>
      <Match when={p.product === "~ideate"}>
        <Ideate space={p.space} brought={brought} />
      </Match>
      <Match when={product()}>
        <Fill space={p.space} product={product()} />
      </Match>
    </Switch>
  );
}
function Choose(p: { space: Space }) {
  const n = () => offered().length;
  return (
    <div class="scroll choosing">
      <Top
        title={uiText("New project")}
        lead={<Logo src={logo(p.space)} name={p.space.title} />}
        onBack={() => go(p.space.name)}
      />
      <div class="page">
        <h2>{uiText("What should raea make?")}</h2>
        {/* rows that come out even: two and two, not three and one */}
        <div
          class={["made stack", { lots: n() > 4 }]}
          style={{ "--across": n() === 4 ? 2 : n() < 7 || n() === 9 ? 3 : 4 }}
        >
          <Show when={n()}>
            <div class="offers">
              <For each={offered()} keyed={(x) => x.name}>
                {(x) => <Offer of={x()} onPick={() => go(p.space.name, "~new", x().name)} />}
              </For>
            </div>
          </Show>
          <div class="ways">
            <button type="button" onClick={() => go(p.space.name, "~new", "~ideate")}>
              <Show
                when={here().ideates}
                fallback={
                  <span>
                    <b>{uiText("Something else")}</b>
                    Write down what you want, and raea makes it.
                  </span>
                }
              >
                <span class="orb" />
                <span>
                  <b>{uiText("Ideate")}</b>
                  {here().speaks ? "Talk it through, or type." : "Say what’s on your mind."} It
                  writes the brief with you, then makes it.
                </span>
              </Show>
            </button>
            <button type="button" onClick={() => go("~engine", "~new")}>
              <span>
                <b>{uiText("New workflow")}</b>
                {n()
                  ? "None of these fit? Design one that does."
                  : "For what you make again and again."}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
/** What a question wants, as the end of "Needs". */
const wants = (q: Question) =>
  q.name.endsWith("?")
    ? q.kind === "accounts"
      ? "pages to look at"
      : "a few details"
    : q.name.replace(/^\p{Lu}(?=\p{Ll}*\b)/u, (c) => c.toLowerCase());
/** One of the things made here. Pointed at, it opens up: what it needs from you, and the way it goes. */
const Offer = (p: { of: Product; onPick: () => void }) => {
  const path = () => p.of.path.flatMap((n) => here().steps.find((s) => s.name === n)?.title ?? []),
    needs = () => [...new Set(p.of.form.slice(1).flatMap((q) => (q.needed ? wants(q) : [])))];
  return (
    <div style={{ "--hue": hue(p.of) }}>
      <button type="button" class="stack card" onClick={() => p.onPick()}>
        <span class="picture">
          <Show when={cover(p.of)} fallback={<Icon name="clapper" />}>
            {(src) => <img src={src()} alt="" />}
          </Show>
        </span>
        <b>{p.of.title}</b>
        <small>{p.of.makes}</small>
        <span class="opened">
          <span class="stack">
            <small>Needs {needs().join(" and ") || "only a brief"}</small>
            {path().length > 0 && <small>{path().join(", ")}</small>}
          </span>
        </span>
      </button>
    </div>
  );
};
/** A product's form. Somebody outside has it by a link: they give links to files, and see nothing that's here. */
export function Fill(p: { space: Space; product?: Product; title?: string; onDone?: () => void }) {
  const is = p.product ?? ANY,
    [main, ...rest] = is.form.length ? is.form : ANYTHING,
    { files, finds } = brought(),
    [given, setGiven] = createSignal<Given>({
      said: Object.fromEntries(is.form.flatMap((q) => (q.usual ? [[q.name, q.usual]] : []))),
      files,
      links: [],
    }),
    put = (x: Partial<Given>) => setGiven((g) => ({ ...g, ...x })),
    [differs, setDiffers] = createSignal<{ name: string; values: string }[]>(
      finds.length
        ? finds.map(({ name, value }) => ({ name, values: value }))
        : is.differs.map((name) => ({ name, values: "" })),
    ),
    means = finds.flatMap((s) => s.means ?? []).join("\n"),
    [making, setMaking] = createSignal(false);
  const all = () =>
      differs().flatMap((d) => {
        const values = typed(d.values),
          name = d.name.trim();
        return name && values.length ? [{ name, values }] : [];
      }),
    count = () => all().reduce((n, d) => n * d.values.length, 1);
  const start = async (e: SubmitEvent) => {
    e.preventDefault();
    const { "~name": name, ...written } = Object.fromEntries(
        [...new FormData(e.currentTarget as HTMLFormElement)].map(([k, v]) => [k, `${v}`.trim()]),
      ) as Record<string, string>,
      wants = {
        product: p.product?.name,
        name,
        identity: given().identity,
        said: { ...given().said, ...written },
        differs: Object.fromEntries(all().map((d) => [d.name, d.values])),
        ...chosen(given().files),
        links: given().links.map((l) => l.link),
      },
      missing = lacks([main, ...rest], wants);
    if (missing) return toast(`It needs an answer first: ${missing.name}`, { tone: "bad" });
    setMaking(true);
    const made = begin(p.space.name, wants);
    if (await act(made)) p.onDone ? p.onDone() : go(p.space.name, await made);
    else setMaking(false);
  };
  return (
    <form
      class="scroll making"
      onSubmit={start}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const l = [...(e.dataTransfer?.files ?? [])];
        if (l.length && !p.onDone) void add(l, { of: given(), space: p.space, onPut: put });
      }}
    >
      <Top
        title={p.title ?? is.title}
        lead={<Logo src={logo(p.space)} name={p.space.title} />}
        onBack={
          p.onDone
            ? undefined
            : () => (offered().length ? go(p.space.name, "~new") : go(p.space.name))
        }
      >
        <Button kind="main" type="submit" disabled={making()}>
          {p.onDone
            ? uiText("Send")
            : count() > 1
              ? uiText(`Make ${count()} videos`)
              : uiText("Start")}
        </Button>
      </Top>
      <div class="page">
        <Field label={main.name} required>
          <textarea
            name={main.name}
            required
            rows="7"
            value={means}
            ref={(f) => queueMicrotask(() => f.focus())}
            placeholder={main.says}
          />
        </Field>
        <For each={rest}>
          {(q) => (
            <Answer q={q} form={rest} of={given()} space={p.space} onPut={put} guest={!!p.onDone} />
          )}
        </For>
        <Field label={uiText("Name")}>
          <input
            name="~name"
            autocomplete="off"
            placeholder={p.onDone ? "What to call it" : "From the first words, if left empty"}
          />
        </Field>
        {asksWho(p.space) && !p.onDone && <Who of={given()} space={p.space} onPut={put} />}
        <Show when={is.differs.length || differs().length}>
          <fieldset>
            <legend>{uiText("To test more than one, say what differs")}</legend>
            <For each={differs()} keyed={false}>
              {(d, i) => {
                const put = (x: object) =>
                  setDiffers((l) => l.map((y, k) => (k === i ? { ...y, ...x } : y)));
                return (
                  <div class={["differs", `t${i % 6}`]}>
                    <input
                      class="raea-input"
                      aria-label={uiText("What differs")}
                      placeholder={uiText("Opening")}
                      autocomplete="off"
                      value={d().name}
                      onInput={(e) => put({ name: e.currentTarget.value.replace(/[^\w -]/g, "") })}
                    />
                    <input
                      class="raea-input"
                      aria-label={uiText("Its values, with commas between")}
                      placeholder="the price, a vet, a question"
                      autocomplete="off"
                      value={d().values}
                      onInput={(e) => put({ values: e.currentTarget.value })}
                    />
                    <IconButton
                      icon="close"
                      label={uiText("Take it out")}
                      onClick={() => setDiffers((l) => l.filter((_, k) => k !== i))}
                    />
                  </div>
                );
              }}
            </For>
            <Button
              kind="ghost"
              icon="plus"
              onClick={() => setDiffers((l) => [...l, { name: "", values: "" }])}
            >
              {uiText("Add")}
            </Button>
          </fieldset>
        </Show>
      </div>
    </form>
  );
}

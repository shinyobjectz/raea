// Ideate: say what you have in mind, or type it, and the brief is written while you talk. The brief is the page, and yours
// to change. The voice is never needed: without a microphone, or a voice here at all, it's the same thing by typing.
import { uiText } from "./lang.ts";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { ANYTHING, type Draft, filled, lacks, rewritten, wordsOf } from "../sdk/edit/form.ts";
import type { Need, Told, Turn } from "../sdk/ideate.ts";
import { apps, ask, begin, ears, here, type Space, talk } from "./api.ts";
import { joined, spoken } from "./arrange.ts";
import { AddFiles, Answer, asksWho, Footage, offered, together, Who } from "./form.tsx";
import { known } from "./library.tsx";
import { go, logo } from "./main.tsx";
import { connect } from "./market.tsx";
import type { Brought } from "./new.tsx";
import {
  act,
  Button,
  Chip,
  Icon,
  IconButton,
  Input,
  Logo,
  menu,
  Popover,
  Row,
  Rows,
  Say,
  toast,
  Top,
} from "./parts.tsx";
import { type Voice, voice } from "./voice.ts";

const NEW = {
  title: "",
  parts: [] as Draft["parts"],
  product: undefined as string | undefined,
  identity: undefined as string | undefined,
  said: {} as Draft["said"],
  files: [] as Draft["files"],
  links: [] as Draft["links"],
  turns: [] as Turn[],
  /** what was said last, by them and by it */
  you: "",
  it: "",
  offer: [] as string[],
  needs: [] as Need[],
  ready: false,
  /** the page is there to write on */
  begun: false,
};
type Kept = typeof NEW;

export function Ideate(p: { space: Space; brought: Brought }) {
  const space = p.space.name,
    key = `ideate ${location.pathname}${space} ${here().person}`;
  let is: Kept = { ...NEW, ...JSON.parse(localStorage.getItem(key) ?? "{}") },
    now: AbortController | undefined,
    aloud: Voice | undefined,
    /** the last time they asked for the microphone, unless they've thought better of it */
    wanted: object | undefined,
    /** they talked over this answer, so the rest of it is only written */
    cut = false,
    orb!: HTMLButtonElement,
    page: HTMLElement | undefined;
  const asked: Record<string, string> = {};
  const [d, show] = createSignal(is),
    [state, setState] = createSignal<"off" | "opening" | "listening" | "speaking">("off"),
    [thinking, setThinking] = createSignal(false),
    [hearing, setHearing] = createSignal(""),
    [why, setWhy] = createSignal(
      !here().ideates
        ? "Nobody can talk it through here yet. Write it down, and make it."
        : here().speaks
          ? ""
          : "The voice isn’t set up here, so type.",
    ),
    [making, setMaking] = createSignal(false);
  /** Kept by their own browser until it's made: one to a person in each space. */
  const put = (x: Partial<Kept>) => {
      is = { ...is, ...x };
      show(is);
      localStorage.setItem(key, JSON.stringify(is));
    },
    begun = () => d().begun || !here().ideates,
    product = () => offered().find((x) => x.name === d().product),
    form = () => (product()?.form.length ? product()!.form : ANYTHING),
    answer = (q: { name: string; usual?: string }) => d().said[q.name] ?? q.usual,
    /** what its form can't do without, and whatever has an answer. Files are beside it once there are any. */
    questions = () =>
      form()
        .slice(1)
        .filter((q) =>
          /^(files|briefs)$/.test(q.kind)
            ? q.needed && lacks([q], filled(form(), d()))
            : q.needed || answer(q) !== undefined,
        );
  const { files, finds } = p.brought();
  if (files.length || finds.length)
    put({
      ...rewritten(is, {
        parts: finds.length
          ? [
              {
                name: "What to go by",
                text: finds
                  .map((f) => joined(". ", `${f.name}: ${spoken(f.value)}`, f.means))
                  .join("\n"),
              },
            ]
          : [],
      }),
      files: together(is.files, files),
      begun: true,
    });
  // the same talk may be open in another tab: this one follows it, unless something's under way here
  const follow = (e: StorageEvent) => {
    if (e.key !== key || now || making()) return;
    is = { ...NEW, ...JSON.parse(e.newValue ?? "{}") };
    show(is);
  };
  addEventListener("storage", follow);

  async function say(said: string, aside = false) {
    if (now) {
      now.abort();
      // they only stopped for breath, or it was cut off in the middle of an answer
      if (!is.it) said = aside ? `${is.you} ${said}` : said;
      else
        put({
          turns: [
            ...is.turns,
            { role: "user", content: is.you },
            { role: "assistant", content: `${is.it}…` },
          ],
        });
    }
    aloud?.hush();
    cut = false;
    setWhy("");
    const mine = (now = new AbortController()),
      { turns, title, parts, product, identity, said: answers, files, links } = is,
      brief = { title, parts, product, identity, said: answers, files, links };
    put({ you: said, it: "", offer: [], begun: true });
    setThinking(true);
    try {
      const body = { said, turns, brief, aloud: !!aloud, heard: aloud?.heard() };
      for await (const t of talk(space, body, mine.signal)) if (now === mine) take(t, brief);
    } catch (e) {
      if (now !== mine) return;
      put({ offer: [said] });
      // it can't answer, so it doesn't go on listening either
      quiet((e as Error).message);
    }
    if (now !== mine) return;
    aloud?.end();
    now = undefined;
    setThinking(false);
  }
  /** Lets go of an answer that's on its way. */
  const drop = () => {
    now?.abort();
    now = undefined;
    setThinking(false);
  };
  function take(t: Told, was: Draft) {
    if (t.say) {
      if (!cut) aloud?.say(t.say);
      put({ it: is.it + t.say });
    }
    if (t.write) {
      // what they changed by hand meanwhile stays as they left it
      const at = (l: Draft["parts"], name: string) => l.find((x) => x.name === name)?.text,
        before = is.parts;
      put(
        rewritten(is, {
          title: is.title === was.title ? t.write.title : "",
          parts: t.write.parts?.filter((x) => at(is.parts, x.name) === at(was.parts, x.name)),
        }),
      );
      const i = is.parts.findIndex((x) => at(before, x.name) !== x.text);
      if (i >= 0) requestAnimationFrame(() => seen(i));
    }
    if (t.offer) put({ offer: t.offer });
    if (t.pick)
      put({
        ...t.pick,
        said: {
          ...t.pick.said,
          ...Object.fromEntries(Object.entries(is.said).filter(([q, a]) => was.said[q] !== a)),
        },
      });
    if (t.suggest)
      put({
        needs: [
          ...is.needs.filter((n) => n.what !== t.suggest!.what || n.app?.id !== t.suggest!.app?.id),
          t.suggest,
        ],
      });
    if (t.ready !== undefined) put({ ready: t.ready });
    if (t.turns) put({ turns: [...is.turns, ...t.turns] });
    if (t.wrong) {
      put({ offer: [is.you] });
      toast(t.wrong, { tone: "bad" });
    }
  }

  /** Brings a part that was just written into view, as a new one comes, unless they're writing themselves. */
  const seen = (i: number) => {
    const el = page?.querySelectorAll("section")[i];
    if (!el || page!.contains(document.activeElement)) return;
    el.style.animation = "none";
    el.scrollIntoView({ block: "center" });
    el.style.animation = "";
  };

  const quiet = (because = "") => {
    wanted = undefined;
    aloud?.close();
    aloud = undefined;
    setState("off");
    setHearing("");
    setWhy(because);
  };
  async function listen() {
    if (wanted) return quiet();
    const mine = (wanted = {});
    setWhy("");
    setState("opening");
    try {
      const v = await voice((is) => ears(space, is), {
        level: (n) => orb.style.setProperty("--level", n.toFixed(2)),
        speaks: (on) => setState(on ? "speaking" : "listening"),
        hears: setHearing,
        said: (text) => void say(text, true),
        over: () => (cut = true),
        off: quiet,
      });
      // they left, or thought better of it, while it was asked for
      if (wanted !== mine) return v.close();
      aloud = v;
      setState("listening");
    } catch (e) {
      if (wanted !== mine) return;
      quiet(
        {
          NotAllowedError:
            "The microphone isn’t allowed here, so type. Your browser’s settings can change that.",
          NotFoundError: "There’s no microphone here, so type.",
        }[(e as Error).name] ?? (e as Error).message,
      );
    }
  }
  // it was on its way to an answer when the page was closed
  if (is.you && !is.it) queueMicrotask(() => put({ offer: [is.you] }));
  // somebody who comes back from signing in to an app has it now
  const back = () => is.needs.some((n) => n.app) && void apps("found");
  addEventListener("focus", back);
  onCleanup(() => {
    removeEventListener("focus", back);
    removeEventListener("storage", follow);
    drop();
    wanted = undefined;
    aloud?.close();
  });

  async function make() {
    const wants = filled(form(), is),
      missing = lacks(form(), wants);
    if (missing) {
      const pop = document.getElementById(asked[missing.name])!;
      document.querySelector<HTMLElement>(`[popovertarget="${pop.id}"]`)!.click();
      return pop.querySelector<HTMLElement>("input, textarea, button")?.focus();
    }
    setMaking(true);
    drop();
    quiet();
    const made = begin(space, wants);
    if (!(await act(made))) return setMaking(false);
    localStorage.removeItem(key);
    go(space, await made);
  }
  const over = () => {
      const was = is;
      drop();
      aloud?.hush();
      put(NEW);
      toast(uiText("Started over"), { undo: () => put(was) });
    },
    without = (n: Need) => put({ needs: is.needs.filter((x) => x !== n) }),
    needs = () =>
      d().needs.filter((n) =>
        n.app
          ? !here().apps?.some((a) => a.id === n.app!.id)
          : n.what !== "files" || !(d().files.length + d().links.length),
      ),
    /** what's being said, or was, and until there's something whose turn it is */
    line = () =>
      hearing() ||
      (state() === "opening" && "One moment") ||
      d().you ||
      (state() === "listening" && "Listening"),
    part = (i: number, x: object) =>
      put({ parts: is.parts.map((y, k) => (k === i ? { ...y, ...x } : y)) });
  return (
    <div class={["scroll", "ideate", { begun: begun() }]}>
      <Top
        title={here().ideates ? uiText("Ideate") : uiText("Something else")}
        lead={<Logo src={logo(p.space)} name={p.space.title} />}
        onBack={() => go(space, "~new")}
      >
        <Show when={begun()}>
          <IconButton icon="undo" label={uiText("Start over")} onClick={over} />
          <Button
            kind={d().ready ? "main" : "solid"}
            disabled={making() || !d().parts.some((x) => x.text.trim())}
            onClick={() => void make()}
          >
            {uiText("Make it")}
          </Button>
        </Show>
      </Top>
      {begun() ? (
        <article class="page" ref={(el) => (page = el)}>
          <Input
            class="title"
            aria-label={uiText("What it’s called")}
            placeholder={uiText("Untitled")}
            autocomplete="off"
            value={d().title}
            onInput={(e) => put({ title: e.currentTarget.value })}
          />
          <div class="chips">
            <Button
              kind="ghost"
              onClick={(e) =>
                menu(e, [
                  offered().map((x) => ({
                    label: x.title,
                    hint: x.name === is.product ? "✓" : undefined,
                    onPick: () => put({ product: x.name }),
                  })),
                  [
                    {
                      label: uiText("Something of its own"),
                      hint: is.product ? undefined : "✓",
                      onPick: () => put({ product: undefined }),
                    },
                  ],
                ])
              }
            >
              {product()?.title ?? uiText("Something of its own")}
              <Icon name="chevron" />
            </Button>
            <Show when={asksWho(p.space)}>
              <Popover
                button={(id) => (
                  <Chip popovertarget={id}>
                    <Show
                      when={known().find((i) => i.name === d().identity)}
                      fallback={uiText("Who it’s for")}
                    >
                      {(i) => (
                        <>
                          <small>{uiText("For")}</small>
                          <span>{i().title}</span>
                        </>
                      )}
                    </Show>
                  </Chip>
                )}
              >
                <Who of={d()} space={p.space} onPut={put} />
              </Popover>
            </Show>
            <For each={questions()} keyed={(q) => q.name}>
              {(q) => (
                <Popover
                  button={(id) => {
                    asked[q().name] = id;
                    return (
                      <Chip popovertarget={id}>
                        <Show when={answer(q())} fallback={q().name}>
                          <small>{q().name}</small>
                          <span>{answer(q())}</span>
                        </Show>
                      </Chip>
                    );
                  }}
                >
                  <Answer q={q()} form={form()} of={d()} space={p.space} onPut={put} />
                </Popover>
              )}
            </For>
            {/* one way to add files at a time: a question that needs them, or a row that asks for them, has its own */}
            <Footage
              form={form()}
              of={d()}
              space={p.space}
              onPut={put}
              only={
                questions().some((q) => q.kind === "files") ||
                needs().some((n) => n.what === "files")
              }
            />
          </div>
          <For
            each={d().parts}
            keyed={false}
            fallback={
              <textarea
                class="raea-input"
                aria-label={uiText("The brief")}
                placeholder={
                  here().ideates
                    ? "The brief is written here as you talk. You can write in it too."
                    : "Write the brief here."
                }
                onChange={(e) =>
                  put({ parts: [{ name: "The idea", text: e.currentTarget.value }] })
                }
              />
            }
          >
            {(x, i) => (
              <section>
                <input
                  class="raea-input"
                  aria-label={uiText("What this part is")}
                  autocomplete="off"
                  value={x().name}
                  onInput={(e) => part(i, { name: e.currentTarget.value })}
                />
                <textarea
                  class="raea-input"
                  aria-label={x().name}
                  value={x().text}
                  onInput={(e) => part(i, { text: e.currentTarget.value })}
                  onChange={() => put(rewritten(is, {}))}
                />
              </section>
            )}
          </For>
        </article>
      ) : (
        <header>
          <h2>{uiText("What do you have in mind?")}</h2>
          <p>
            {uiText(
              "Half an idea is enough. Talk it through, and the brief gets written as you go.",
            )}
          </p>
        </header>
      )}
      <div class="bar stack">
        <Show when={needs().length}>
          <Rows>
            <For each={needs()}>
              {(n) => (
                <Row
                  title={n.app?.name ?? (n.what === "files" ? "Your files" : "A workflow for this")}
                  note={n.why}
                >
                  {n.what === "files" && <AddFiles of={d()} space={p.space} onPut={put} />}
                  <Show when={n.what === "workflow"}>
                    <Button
                      onClick={async () => {
                        const wish = `${n.why}\n\nThe first of them, ${is.title}:\n${wordsOf(is)}`,
                          sent = ask("workflow", "workflow", { args: [wish] });
                        if (await act(sent, "It’s being added to the engine")) without(n);
                      }}
                    >
                      Set it up
                    </Button>
                  </Show>
                  <Show when={n.app}>
                    {here().admin ? (
                      <Button
                        onClick={() =>
                          // in a tab of its own, so the talk goes on
                          connect(n.app!.id, (link) => {
                            if (!window.open(link)) location.href = link;
                          })
                        }
                      >
                        {uiText("Connect")}
                      </Button>
                    ) : (
                      <small>{uiText("Ask whoever runs the workspace")}</small>
                    )}
                  </Show>
                  <IconButton icon="close" label={uiText("Not now")} onClick={() => without(n)} />
                </Row>
              )}
            </For>
          </Rows>
        </Show>
        <div class="last stack" aria-live="polite">
          {line() && <small class="cut">{line()}</small>}
          {d().it && !hearing() && <p>{d().it}</p>}
        </div>
        <Show when={d().offer.length}>
          <div class="chips">
            <For each={d().offer}>
              {(o) => (
                <Chip value={false} onChange={() => void say(o)}>
                  {o}
                </Chip>
              )}
            </For>
          </div>
        </Show>
        <Show when={here().ideates}>
          <div class="talks across">
            <button
              type="button"
              ref={orb}
              class={["orb", state(), { thinking: thinking() }]}
              disabled={!here().speaks}
              aria-label={state() === "off" ? "Talk" : "Stop listening"}
              data-tip={state() === "off" ? "Talk" : "Stop listening"}
              onClick={() => void listen()}
            >
              <Icon name="mic" />
            </button>
            <Say
              label={uiText("Say what you have in mind")}
              placeholder={
                state() === "off" ? uiText("Say what you have in mind") : "Talk, or type"
              }
              onSend={(text) => {
                void say(text);
                return true;
              }}
            />
          </div>
        </Show>
        {why() && <small role="status">{why()}</small>}
      </div>
    </div>
  );
}

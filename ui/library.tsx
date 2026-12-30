// What a workspace keeps: who it works for, every space's files, and what every agent here is told. And a page about one of
// them: an identity, or a space.
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { Identity } from "../sdk/edit/project.ts";
import {
  face,
  file,
  folder,
  here,
  listed,
  load,
  of,
  say,
  setPicture,
  type Space,
  still,
  there,
  whose,
  type Written,
  write,
} from "./api.ts";
import { joined } from "./arrange.ts";
import { Findings, forWhom, Kit, Looking, Looks, More, NewIdentity } from "./identity.tsx";
import { go, logo } from "./main.tsx";
import {
  None,
  act,
  Button,
  choices,
  Find,
  Icon,
  IconButton,
  Logo,
  Part,
  Picture,
  put,
  Say,
  Seg,
  Sheet,
  tell,
  Top,
  Row,
} from "./parts.tsx";

const KINDS = { identities: "Identities", files: "Files", skills: "Skills" } as const;
type Kind = keyof typeof KINDS;
/** The identities there are, less those put away. */
export const known = () => there(here().identities);
/** What one is, in words. A brand is who work is for, and the others are who and what is in it. */
export const WHAT = {
  brand: "Brand",
  person: "Person",
  product: "Product",
  place: "Place",
} as const;
export const what = (i: Identity) =>
  (Object.keys(WHAT) as (keyof typeof WHAT)[]).find((k) => k === i.kind) ?? "brand";
/** Those a space can be for. */
export const buyers = () => known().filter((i) => ["brand", "product"].includes(what(i)));
export const mark = (i: Identity) => {
  const is = i.logo ?? i.pictures?.[0];
  return typeof is === "string" ? file(is) : undefined;
};
/** One of what's kept: what it looks like, over what it's called. */
const Card = (p: {
  art: JSX.Element;
  look?: string;
  onOpen: () => void;
  children: JSX.Element;
}) => (
  <button type="button" onClick={() => p.onOpen()}>
    <span class={["art across", p.look ?? ""]}>{p.art}</span>
    <b class="across">{p.children}</b>
  </button>
);
const Page = (p: { text: string }) => <span class="sheet">{p.text}</span>;

export function Library(p: { kind?: Kind }) {
  const [making, setMaking] = createSignal<"identity" | "skill">(),
    [skill, setSkill] = createSignal<Written>(),
    [q, setQ] = createSignal(""),
    [only, setOnly] = createSignal<keyof typeof WHAT | "all">("all"),
    has = (s: string) => s.toLowerCase().includes(q().trim().toLowerCase()),
    pics = createMemo(async () =>
      (await load(here().spaces)).flatMap((l) => still(l, face(l)) ?? []),
    );
  const Empty = (e: { what?: string; children: JSX.Element }) => (
    <None>{q().trim() ? `${e.what ?? "Nothing"} found for “${q().trim()}”.` : e.children}</None>
  );
  const Identities = () => (
    <For
      each={known().filter(
        (i) => has(i.title) && (!p.kind || only() === "all" || what(i) === only()),
      )}
      keyed={(i) => i.name}
      fallback={
        <Empty what="Nobody">
          Nobody yet. An identity is who the work is for, or who and what is in it: a brand, a
          person, a product, a place.
        </Empty>
      }
    >
      {(i) => (
        <Card
          art={<Logo src={mark(i())} name={i().title} />}
          onOpen={() => go("~library", "identities", i().name)}
        >
          {i().title}
        </Card>
      )}
    </For>
  );
  const Skills = () => (
    <For
      each={here().skills.filter((s) => has(`${s.title} ${s.text}`))}
      keyed={(s) => s.name}
      fallback={
        <Empty>
          Nothing yet. A skill is something every agent here should know, in your words.
        </Empty>
      }
    >
      {(s) => (
        <Card art={<Page text={s().text} />} onOpen={() => setSkill(s())}>
          {s().title}
        </Card>
      )}
    </For>
  );
  const Spaces = () => (
    <For
      each={here().spaces.filter((s) => has(s.title))}
      keyed={(s) => s.name}
      fallback={
        <Show when={p.kind}>
          <Empty>Nothing yet. Each space keeps its own files, and they’re all here.</Empty>
        </Show>
      }
    >
      {(s) => <Kept space={s()} />}
    </For>
  );
  return (
    <div class="scroll">
      <Top
        title={p.kind ? KINDS[p.kind] : "Library"}
        onBack={p.kind ? () => go("~library") : undefined}
      >
        <Show when={p.kind !== "files"}>
          <Show when={p.kind !== "skills"}>
            <Button
              kind={p.kind ? "main" : "solid"}
              icon="plus"
              onClick={() => setMaking("identity")}
            >
              New identity
            </Button>
          </Show>
          <Show when={p.kind !== "identities"}>
            <Button
              kind={p.kind ? "main" : "solid"}
              icon="plus"
              onClick={() => setSkill({ name: "", title: "", text: "" })}
            >
              New skill
            </Button>
          </Show>
        </Show>
      </Top>
      <div class="page">
        <Find
          name="Search the library"
          placeholder={p.kind && `Search ${KINDS[p.kind].toLowerCase()}`}
          onText={setQ}
        />
        <Show when={p.kind === "identities" && new Set(known().map(what)).size > 1}>
          <div>
            <Seg
              name="What to show"
              at={only()}
              onPick={setOnly}
              of={[
                { is: "all" as const, says: "All" },
                { is: "brand", says: "Brands" },
                { is: "person", says: "People" },
                { is: "product", says: "Products" },
                { is: "place", says: "Places" },
              ]}
            />
          </div>
        </Show>
        {p.kind || q().trim() ? (
          <div class="cards">
            <Show when={!p.kind || p.kind === "identities"}>
              {(p.kind || known().some((i) => has(i.title))) && <Identities />}
            </Show>
            <Show when={!p.kind || p.kind === "skills"}>
              {(p.kind || here().skills.some((s) => has(`${s.title} ${s.text}`))) && <Skills />}
            </Show>
            {(!p.kind || p.kind === "files") && <Spaces />}
          </div>
        ) : (
          <div class="cards kinds">
            <Card
              look="logos"
              art={
                <For each={known().slice(0, 8)} fallback={<Icon name="user" />}>
                  {(i) => <Logo src={mark(i)} name={i.title} />}
                </For>
              }
              onOpen={() => go("~library", "identities")}
            >
              Identities <small>{known().length}</small>
            </Card>
            <Card
              look="strip"
              art={
                <For each={pics().slice(0, 4)} fallback={<Icon name="file" />}>
                  {(s) => <img src={s} alt="" />}
                </For>
              }
              onOpen={() => go("~library", "files")}
            >
              Files
            </Card>
            <Card
              art={here().skills[0] ? <Page text={here().skills[0].text} /> : <Icon name="file" />}
              onOpen={() => go("~library", "skills")}
            >
              Skills <small>{here().skills.length}</small>
            </Card>
          </div>
        )}
      </div>
      {making() === "identity" && <NewIdentity onClose={() => setMaking()} />}
      <Show when={skill()} keyed>
        {(s) => (
          <Sheet name={s.title || "New skill"} class="wide" onClose={() => setSkill()}>
            <form
              class="ask skill"
              onSubmit={async (e) => {
                e.preventDefault();
                const { title, text } = Object.fromEntries(
                    new FormData(e.currentTarget as HTMLFormElement),
                  ) as Record<string, string>,
                  name = s.name || folder(title);
                if (!s.name && here().skills.some((x) => x.name === name))
                  return tell("There’s a skill by that name already.", { wrong: true });
                if (
                  await act(
                    write(
                      `---\nname: ${title.trim()}\n---\n${text.trim()}\n`,
                      "skills",
                      `${name}.md`,
                    ),
                    "Saved",
                  )
                )
                  setSkill();
              }}
            >
              <input name="title" required aria-label="Name" placeholder="Name" value={s.title} />
              <textarea
                name="text"
                required
                rows="12"
                aria-label="What raea should know"
                placeholder="What raea should know, in your words"
              >
                {s.text}
              </textarea>
              <Button kind="main" submit>
                Save
              </Button>
            </form>
          </Sheet>
        )}
      </Show>
    </div>
  );
}
/** A space's files, by what's in them. */
function Kept(p: { space: Space }) {
  const clips = createMemo(async () => (await of(p.space.name, "find")).sources);
  return (
    <Card
      look="strip"
      art={
        <For
          each={clips()
            .filter((c) => c.file)
            .slice(0, 4)}
          fallback={<Icon name="folder" />}
        >
          {(c) => <img src={`${file(p.space.name, c.file!)}?still=1`} alt="" />}
        </For>
      }
      onOpen={() => go(p.space.name, "~assets")}
    >
      <Logo src={logo(p.space)} name={p.space.title} />
      {p.space.title} <small>{clips().length}</small>
    </Card>
  );
}
/** The identities a space is for, to add to and take from. */
function Whom(p: { space: Space }) {
  const [making, setMaking] = createSignal(false),
    is = () => whose(p.space),
    give = (l: string[]) => put([p.space.name, "space.md"], "identity", forWhom(l));
  return (
    <Part title="Who it’s for">
      <div class="rows">
        <For
          each={known().filter((i) => is().includes(i.name))}
          keyed={(i) => i.name}
          fallback={
            <Row title="Nobody yet" says="An identity gives raea their logo, colours and voice" />
          }
        >
          {(i) => (
            <Row
              lead={<Logo src={mark(i())} name={i().title} />}
              title={i().title}
              onOpen={() => go("~library", "identities", i().name)}
            >
              <IconButton
                icon="close"
                name={`Take ${i().title} out`}
                onClick={() => void give(is().filter((x) => x !== i().name))}
              />
            </Row>
          )}
        </For>
      </div>
      <Button
        icon="plus"
        onClick={(e) =>
          choices(e, [
            buyers()
              .filter((i) => !is().includes(i.name))
              .map((i) => ({
                name: i.title,
                logo: { src: mark(i), name: i.title },
                run: () => void give([...is(), i.name]),
              })),
            [{ name: "Somebody new", icon: "plus", run: () => setMaking(true) }],
          ])
        }
      >
        Add an identity
      </Button>
      {making() && (
        <NewIdentity onClose={() => setMaking(false)} onMade={(n) => give([...is(), n])} />
      )}
    </Part>
  );
}
/** Who an identity or a space is: its logo, its colours, what raea should know of it, and its work. */
export function About(p: { space?: Space; identity?: Identity }) {
  const at = () =>
      p.space ? [p.space.name, "space.md"] : ["identities", p.identity!.name, "identity.md"],
    is = () =>
      p.space
        ? { title: p.space.title, text: p.space.text, logo: logo(p.space) }
        : { title: p.identity!.title, text: p.identity!.about, logo: mark(p.identity!) },
    // what's told of it is a list under what it is, in the same page that agents read
    lines = () => is().text.split("\n"),
    facts = () => lines().flatMap((l) => (l.startsWith("- ") ? l.slice(2) : [])),
    rest = () =>
      lines()
        .filter((l) => !l.startsWith("- "))
        .join("\n")
        .trim(),
    keep = (text: string, l: string[]) =>
      act(say(joined("\n\n", text, l.map((f) => `- ${f}`).join("\n")), ...at())),
    colours = () => {
      const c = p.identity?.colors ?? p.identity?.colours ?? [];
      return [c].flat();
    },
    paint = (l: string[]) => put(at(), "colors", listed(l)),
    work = createMemo(async () => {
      // read before anything's waited for: after that, it's as it was on the page before
      const { space, identity } = p;
      return (await load(space ? [space] : here().spaces)).filter(
        (l) =>
          still(l, face(l)) &&
          (space ||
            (l.project.factors.identity ? [l.project.factors.identity] : whose(l.space)).includes(
              identity!.name,
            )),
      );
    });
  return (
    <div class="scroll">
      <Top
        title={p.space ? "Space" : WHAT[what(p.identity!)]}
        onBack={() => (p.space ? go(p.space.name) : go("~library", "identities"))}
      >
        <Show when={p.identity}>{(i) => <More identity={i()} />}</Show>
      </Top>
      <div class="page about">
        <header>
          <Picture
            name="Change the logo"
            src={is().logo}
            onPick={(f) => void act(setPicture("logo", f, "logo", ...at()))}
          >
            {is().title[0]?.toUpperCase()}
          </Picture>
          <div>
            <input
              class="title"
              aria-label="Name"
              value={is().title}
              onChange={(e) =>
                e.currentTarget.value.trim() && void put(at(), "name", e.currentTarget.value)
              }
            />
            <textarea
              aria-label="What it’s about"
              placeholder={
                p.identity && what(p.identity) !== "brand"
                  ? "What a picture can’t show: how tall, how they move, what it’s like there"
                  : "What they do, in a sentence"
              }
              rows="2"
              value={rest()}
              onChange={(e) => void keep(e.currentTarget.value.trim(), facts())}
            />
            <Show when={p.identity && what(p.identity) === "brand"}>
              <fieldset class="colours" aria-label="Colours">
                <For each={colours()}>
                  {(c, i) => (
                    <label style={{ background: c }} data-tip={c}>
                      <input
                        type="color"
                        aria-label={`Colour ${c}`}
                        value={c}
                        onChange={(e) => {
                          const to = e.currentTarget.value;
                          void paint(colours().map((x, k) => (k === i() ? to : x)));
                        }}
                      />
                    </label>
                  )}
                </For>
                <button
                  type="button"
                  aria-label="Add a colour"
                  data-tip="Add a colour"
                  onClick={() => void paint([...colours(), "#888888"])}
                >
                  <Icon name="plus" />
                </button>
              </fieldset>
            </Show>
          </div>
        </header>
        <Show when={p.identity}>{(i) => <Looking identity={i()} />}</Show>
        <Show when={p.space}>{(s) => <Whom space={s()} />}</Show>
        <Show when={p.identity && what(p.identity) !== "brand" && p.identity}>
          {(i) => <Looks identity={i()} />}
        </Show>
        <Part title={`What raea should know about ${is().title}`}>
          <Say
            name="Tell it something"
            does="Add"
            icon="plus"
            onSay={(text) => keep(rest(), [text, ...facts()])}
          />
          <Show when={facts().length}>
            <div class="rows">
              <For each={facts()}>
                {(f) => (
                  <Row title={f}>
                    <IconButton
                      icon="close"
                      name="Forget this"
                      onClick={() =>
                        void keep(
                          rest(),
                          facts().filter((x) => x !== f),
                        )
                      }
                    />
                  </Row>
                )}
              </For>
            </div>
          </Show>
        </Part>
        <Show when={work().length}>
          <Part title="Work">
            <div class="works">
              <For each={work()} keyed={(l) => l.id}>
                {(l) => (
                  <button type="button" onClick={() => go(l().space.name, l().project.name)}>
                    <img src={still(l(), face(l()))} alt="" />
                    <b class="cut">{l().project.title}</b>
                  </button>
                )}
              </For>
            </div>
          </Part>
        </Show>
        <Show when={p.identity}>
          {(i) => (
            <>
              <Show when={what(i()) === "brand"}>
                <Findings identity={i()} />
                <Kit identity={i()} />
              </Show>
            </>
          )}
        </Show>
      </div>
    </div>
  );
}

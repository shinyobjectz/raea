// Who an identity is: a link says it all to begin with, and what was found from it is shown as it's found. What a person
// writes here goes over that, for whoever works on something of theirs.
import { createMemo, createSignal, For, Show } from "solid-js";
import type { Found, Post } from "../sdk/identity.ts";
import type { Identity } from "../sdk/edit/project.ts";
import { ask, busy, changed, file, folder, here, listed, set, stop, there, write } from "./api.ts";
import { joined, flipped } from "./arrange.ts";
import { go } from "./main.tsx";
import { buyers, mark, WHAT, what } from "./library.tsx";
import { begins } from "./starts.tsx";
import {
  act,
  Ask,
  away,
  Button,
  Cat,
  choices,
  Field,
  Icon,
  IconButton,
  Logo,
  Part,
  put,
  Row,
  Seg,
  Switch,
  yes,
} from "./parts.tsx";

const one = (v?: string | string[]) => (typeof v === "string" ? v : undefined);
/** Its files are listed for the page as they are in the workspace. */
const beside = (i: Identity, name?: string) => name && file("identities", i.name, name);

/** Makes an identity from where they are online, or from only a name if they aren't yet, and says which it is. */
async function identify(where: string): Promise<string> {
  const it = where.trim();
  if (!/\s/.test(it) && it.includes("."))
    return (await ask("identities", "identity", { link: it })).project!;
  const at = folder(it);
  if (here().identities.some((i) => i.name === at))
    throw new Error("There’s an identity by that name already.");
  await write(`---\nname: ${it}\n---\n`, "identities", at, "identity.md");
  return at;
}
/** Somebody or something with only a name so far. */
async function called(name: string, kind: string) {
  const at = folder(name);
  if (!at) throw new Error("It needs a name.");
  if (here().identities.some((i) => i.name === at))
    throw new Error("There’s an identity by that name already.");
  await write(`---\nname: ${name.trim()}\nkind: ${kind}\n---\n`, "identities", at, "identity.md");
  return at;
}
export const NewIdentity = (p: { onClose: () => void; onMade?: (name: string) => unknown }) => {
  // whoever a space is for is a brand. In the library it can be anybody or anything
  const [is, setIs] = createSignal<keyof typeof WHAT>("brand"),
    brand = () => is() === "brand";
  return (
    <Ask
      title="New identity"
      does="Continue"
      onClose={p.onClose}
      onDo={async ({ where, name }) => {
        const at = brand() ? await identify(where) : await called(name, is());
        await (p.onMade ? p.onMade(at) : go("~library", "identities", at));
      }}
    >
      {!p.onMade && (
        <Seg
          name="What it is"
          at={is()}
          onPick={setIs}
          of={(Object.keys(WHAT) as (keyof typeof WHAT)[]).map((k) => ({ is: k, says: WHAT[k] }))}
        />
      )}
      <p>
        {brand()
          ? "Their website, app store page, TikTok, Instagram or YouTube. raea finds the rest."
          : "Somebody or something that’s to look the same in every picture and film raea makes."}
      </p>
      {brand() ? (
        <input
          name="where"
          autofocus
          required
          aria-label="Their link"
          placeholder="acme.com"
          autocomplete="off"
        />
      ) : (
        <input
          name="name"
          autofocus
          required
          aria-label="Name"
          placeholder={
            { person: "Mara", product: "The blue cup", place: "The kitchen" }[is() as "person"]
          }
          autocomplete="off"
        />
      )}
    </Ask>
  );
};
/** What a picture of each can be of. The file is called that, and the model is told it. */
const SHOWS = {
  person: ["Face", "Front", "Back", "Side", "Expressions", "Sheet"],
  product: ["Front", "Back", "Side", "Detail", "In use"],
  place: ["Wide", "From the other side", "Detail", "Map"],
} as const;
/** What a person, a product or a place looks and sounds like, and whether somebody real has agreed to it. */
export function Looks(p: { identity: Identity }) {
  const page = () => ["identities", p.identity.name, "identity.md"],
    pictures = () => [p.identity.pictures ?? []].flat(),
    named = (f: string) => f.split("/").at(-1)!,
    kind = () => what(p.identity) as keyof typeof SHOWS,
    put_ = (l: string[]) => put(page(), "pictures", listed(l.map(named)));
  const add = (says: string, accept: string, then: (f: File, name: string) => Promise<unknown>) => {
    const i = Object.assign(document.createElement("input"), { type: "file", accept });
    i.onchange = () => {
      const f = i.files?.[0];
      if (!f) return;
      const first = folder(says),
        end = /\.\w+$/.exec(f.name)?.[0].toLowerCase() ?? "",
        // a new file has a name of its own, so what was made by the old one still says what it was made by
        taken = [...pictures(), one(p.identity.voice) ?? ""].map((x) =>
          named(x).replace(/\.\w+$/, ""),
        );
      let name = first;
      for (let n = 2; taken.includes(name); n++) name = `${first}-${n}`;
      void act(then(f, `${name}${end}`));
    };
    i.click();
  };
  const shows = (e: MouseEvent) =>
    choices(e, [
      SHOWS[kind()].map((says) => ({
        name: says,
        run: () =>
          add(says, "image/png,image/jpeg,image/webp", async (f, name) => {
            await write(f, "identities", p.identity.name, name);
            await set("pictures", listed([...pictures().map(named), name]), ...page());
          }),
      })),
    ]);
  return (
    <>
      <Part title="Pictures">
        <div class="works looks">
          <For each={pictures()}>
            {(f, i) => (
              <figure>
                <img src={file(f)} alt="" />
                <figcaption class="across">
                  {named(f)
                    .replace(/\.\w+$/, "")
                    .replaceAll("-", " ")}
                  <IconButton
                    icon="more"
                    name="More"
                    onClick={(e) =>
                      choices(e, [
                        [
                          i() > 0 && {
                            name: "Put first",
                            icon: "send",
                            run: () => void put_([f, ...pictures().filter((x) => x !== f)]),
                          },
                          {
                            name: "Take out",
                            icon: "trash",
                            danger: true,
                            run: () => void put_(pictures().filter((x) => x !== f)),
                          },
                        ],
                      ])
                    }
                  />
                </figcaption>
              </figure>
            )}
          </For>
        </div>
        <Button icon="plus" onClick={shows}>
          Add a picture
        </Button>
        <p class="line">
          The first one matters most. Plain light and a plain background stay truest, since the
          light in a picture follows it everywhere.
        </p>
      </Part>
      <Show when={kind() === "person"}>
        <Part title="Voice">
          <Show when={one(p.identity.voice)}>
            {(v) => <audio controls preload="none" src={file(v())} aria-label="Their voice" />}
          </Show>
          <Button
            icon="mic"
            onClick={() =>
              add("voice", "audio/mpeg,audio/wav", async (f, name) => {
                await write(f, "identities", p.identity.name, name);
                await set("voice", name, ...page());
              })
            }
          >
            {p.identity.voice ? "Change it" : "Add a recording"}
          </Button>
        </Part>
        <Part title="Who they are">
          <Seg
            name="Who they are"
            at={p.identity.made === "yes" ? "made" : "real"}
            onPick={(x) => void put(page(), "made", x === "made" ? "yes" : undefined)}
            of={[
              { is: "real", says: "Somebody real" },
              { is: "made", says: "Made up" },
            ]}
          />
          <Show when={p.identity.made !== "yes"}>
            <Field name="How they agreed to it, and when">
              <input
                value={one(p.identity.agreed) ?? ""}
                placeholder="Signed our form, 2 May"
                autocomplete="off"
                onChange={(e) =>
                  void put(page(), "agreed", e.currentTarget.value.trim() || undefined)
                }
              />
            </Field>
            <Show when={!p.identity.agreed}>
              <p class="line">Nothing is made with them until this is filled in.</p>
            </Show>
          </Show>
        </Part>
      </Show>
    </>
  );
}
/** The line of a space's page that says who it's for. */
export const forWhom = (l: string[]) => (l.length > 1 ? listed(l) : (l[0] as string | undefined));
/** A new space: who it's for, of the identities there are or somebody new, and what to call it. */
export const NewSpace = (p: { onClose: () => void }) => {
  const [who, setWho] = createSignal<string[]>([]),
    [fresh, setFresh] = createSignal(!buyers().length),
    [where, setWhere] = createSignal(""),
    weekly = () => there(here().products).filter((x) => x.weekly),
    // it's called what they are, until somebody says otherwise
    called = () =>
      buyers().find((i) => i.name === who()[0])?.title ??
      where()
        .trim()
        .replace(/^https?:\/\/|^www\./g, "")
        .replace(/^(\w[\w-]*)\.\S*$/, "$1")
        .replace(/^\p{L}/u, (c) => c.toUpperCase());
  return (
    <Ask
      title="New space"
      does="Make it"
      class="space"
      onClose={p.onClose}
      onDo={async ({ name, about, ...on }) => {
        const title = name.trim() || called(),
          to = folder(title);
        if (!to) throw new Error("It needs a name, or somebody it’s for.");
        if (here().spaces.some((s) => s.name === to))
          throw new Error("There’s a space by that name already.");
        const all = fresh() && where().trim() ? [...who(), await identify(where())] : who(),
          is = forWhom(all);
        await write(
          `---\nname: ${title}\n${is ? `identity: ${is}\n` : ""}---\n${about.trim()}\n`,
          to,
          "space.md",
        );
        for (const x of weekly().filter((x) => on[x.name]))
          await begins(
            `${x.title} for ${title}`,
            { every: "monday 09:00", product: x.name, space: to },
            x.weekly,
          );
        go(to);
      }}
    >
      <fieldset>
        <legend>Who is it for?</legend>
        <div class="whom">
          <For each={buyers()}>
            {(i) => (
              <button
                type="button"
                aria-pressed={yes(who().includes(i.name))}
                onClick={() => setWho((l) => flipped(l, i.name))}
              >
                <Logo src={mark(i)} name={i.title} />
                <b class="cut">{i.title}</b>
              </button>
            )}
          </For>
          <button type="button" aria-pressed={yes(fresh())} onClick={() => setFresh((x) => !x)}>
            <span class="logo">
              <Icon name="plus" />
            </span>
            <b class="cut">Somebody new</b>
          </button>
        </div>
        <Show when={fresh()}>
          <input
            aria-label="Where they are online, or their name"
            placeholder="acme.com, a social account, or just their name"
            autocomplete="off"
            value={where()}
            ref={(f) => queueMicrotask(() => f.focus())}
            onInput={(e) => setWhere(e.currentTarget.value)}
          />
          <small>With a link, raea finds their logo, colours and what they do.</small>
        </Show>
      </fieldset>
      <Field name="Name">
        <input name="name" placeholder={called() || "What to call it"} autocomplete="off" />
      </Field>
      <Field name="What it’s for">
        <textarea name="about" rows="2" placeholder="Can be left empty" />
      </Field>
      <Show when={weekly().length}>
        <div class="rows">
          <For each={weekly()}>
            {(x) => <Switch title={`${x.title} every Monday`} says={x.makes} name={x.name} on />}
          </For>
        </div>
      </Show>
    </Ask>
  );
};

/** The newest look at who it is. */
const looking = (i: Identity) =>
  here().jobs.find((j) => j.space === "identities" && j.project === i.name);
const again = (i: Identity) => act(ask("identities", "identity", { project: i.name }));

/** What raea is doing to find out who this is, or why it couldn't. */
export const Looking = (p: { identity: Identity }) => (
  <Show when={looking(p.identity)}>
    {(j) => (
      <Show
        when={busy(j())}
        fallback={
          <Show when={j().state === "failed"}>
            <div class="rows" role="status">
              <Row lead={<Icon name="alert" />} title={j().said.split("\n\n").at(-1)}>
                <Button onClick={() => void again(p.identity)}>Try again</Button>
              </Row>
            </div>
          </Show>
        }
      >
        <div class="rows" role="status">
          <Row
            lead={<Cat of={p.identity.name} live={j().state === "running"} />}
            title={j().said.split("\n\n").at(-1) || (here().paused ? "Work is paused" : "Starting")}
          >
            <IconButton icon="stop" name="Stop" onClick={() => void act(stop(j().id))} />
          </Row>
        </div>
      </Show>
    )}
  </Show>
);
/** What else can be done with it. */
export const More = (p: { identity: Identity }) => (
  <IconButton
    icon="more"
    name="More"
    onClick={(e) => {
      const i = p.identity;
      choices(e, [
        [
          one(i.link) && {
            name: "Look again",
            icon: "restore",
            run: () => void again(i),
          },
          {
            name: "Remove",
            icon: "trash",
            danger: true,
            run: () => {
              go("~library", "identities");
              void away(["identities", i.name, "identity.md"], `${i.title} was removed`);
            },
          },
        ],
      ]);
    }}
  />
);

const FIELDS = [
  ["link", "Link"],
  ["slogan", "Slogan"],
  ["email", "Email"],
  ["tiktok", "TikTok"],
  ["instagram", "Instagram"],
  ["youtube", "YouTube"],
  ["heading", "Headings"],
  ["font", "Text"],
] as const;
/** What it says of itself in a line each, which anyone can put right. */
export const Kit = (p: { identity: Identity }) => (
  <Part title="Details">
    <div class="kit">
      <For each={FIELDS}>
        {([k, name]) => (
          <label>
            <span>{name}</span>
            <input
              value={one(p.identity[k]) ?? ""}
              placeholder="Not known"
              autocomplete="off"
              onChange={(e) =>
                void put(["identities", p.identity.name, "identity.md"], k, e.currentTarget.value)
              }
            />
          </label>
        )}
      </For>
    </div>
  </Part>
);

const CITED = /\[((?:tiktok|instagram|youtube|ads)-[\w-]+)\]/g;
const ran = (p: Post) => (p.until ?? Date.now()) - p.at;
const PLACES = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", ads: "Meta ads" };
/** What its agent wrote, a part at a time, with the posts it says it of. And what did best. */
export function Findings(p: { identity: Identity }) {
  const read = createMemo(async () => {
    changed("identities");
    const { identity: i } = p,
      get = (f: string) => fetch(beside(i, f)!, { cache: "no-cache" }),
      [said, found] = await Promise.all([get("found.md"), get("found.json")]);
    return {
      parts: (said.ok ? await said.text() : "")
        .split(/^## /m)
        .slice(1)
        .map((t) => {
          const [name, ...lines] = t.trim().split("\n");
          return { name, lines: lines.map((l) => l.replace(/^- /, "").trim()).filter(Boolean) };
        }),
      posts: found.ok ? ((await found.json()) as Found).posts : [],
    };
  });
  const [ads, setAds] = createSignal(false),
    shown = (of: boolean) =>
      read()
        .posts.filter((x) => x.picture && (x.on === "ads") === of)
        // ads by how long they ran, since few say how else they did
        .sort((a, b) => (of ? ran(b) - ran(a) : (b.score ?? -1) - (a.score ?? -1)));
  const Shot = (q: { post: Post }) => (
    <a
      href={q.post.url}
      target="_blank"
      rel="noreferrer"
      data-tip={joined(" · ", PLACES[q.post.on], q.post.says)}
    >
      <img src={beside(p.identity, q.post.picture)} alt={q.post.text.slice(0, 120)} />
    </a>
  );
  return (
    <>
      <Show when={shown(false).length + shown(true).length}>
        <Part title="What did best">
          <Show when={shown(false).length && shown(true).length}>
            <Seg
              name="What to look at"
              at={ads() ? "ads" : "posts"}
              onPick={(x) => setAds(x === "ads")}
              of={[
                { is: "posts", says: "Posts", n: shown(false).length },
                { is: "ads", says: "Ads", n: shown(true).length },
              ]}
            />
          </Show>
          <div class="works">
            <For each={shown(shown(false).length ? ads() : true)} keyed={(x) => x.id}>
              {(x) => (
                <figure>
                  <Shot post={x()} />
                  <figcaption>{x().says ?? PLACES[x().on]}</figcaption>
                </figure>
              )}
            </For>
          </div>
        </Part>
      </Show>
      <div class="found">
        <For each={read().parts} keyed={(x) => x.name}>
          {(part) => (
            <Part title={part().name}>
              <ul>
                <For each={part().lines}>
                  {(l) => (
                    <li>
                      {l
                        .replace(CITED, "")
                        .replace(/\*\*/g, "")
                        .replace(/\s+([.,;:])/g, "$1")}
                      <span class="cited">
                        <For
                          each={[...l.matchAll(CITED)].flatMap(
                            ([, id]) => read().posts.find((x) => x.id === id && x.picture) ?? [],
                          )}
                        >
                          {(x) => <Shot post={x} />}
                        </For>
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </Part>
          )}
        </For>
      </div>
    </>
  );
}

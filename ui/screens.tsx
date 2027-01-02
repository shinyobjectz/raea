// Applications: screens made for one workspace, shown here walled off from the rest of the page. And the Admin page, where raea's own
// people say which version of each is live, and hand their agent what it needs to make one.
import { uiText } from "./lang.ts";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
  untrack,
} from "solid-js";
import { answer, file, free, here, HOME, set, steady, type Workspace, write } from "./api.ts";
import { agent } from "./ai.tsx";
import { many } from "./arrange.ts";
import { ICONS } from "../library/core/icons.ts";
import { go } from "./main.tsx";
import {
  act,
  AppLogo,
  Button,
  Card,
  Glow,
  Icon,
  IconButton,
  type IconName,
  Logo,
  menu,
  None,
  Photo,
  Row,
  Rows,
  Say,
  Section,
  Segment,
  Tag,
  toast,
  Top,
} from "./parts.tsx";
import type { Ask, Screen as Is } from "../sdk/screens.ts";

export const screenIcon = (name: string) =>
  (Object.hasOwn(ICONS, name) ? name : "layers") as IconName;
const says = new Intl.RelativeTimeFormat("en", { numeric: "auto" }),
  ago = (at: number) => {
    const m = Math.round((at - Date.now()) / 60e3);
    return m > -1
      ? "just now"
      : m > -60
        ? says.format(m, "minute")
        : m > -1440
          ? says.format(Math.round(m / 60), "hour")
          : says.format(Math.round(m / 1440), "day");
  };
const night = matchMedia("(prefers-color-scheme: dark)");

/** What an application is told. */
type Told = Pick<Workspace, "name" | "person" | "spaces">;
/** An application, walled off. A small one is only to look at. */
function Frame(p: { src: string; title: string; told?: Told; small?: boolean }) {
  let frame!: HTMLIFrameElement;
  const [ready, setReady] = createSignal(false),
    say = (is?: Told) =>
      is &&
      // it's nobody's page, so there's no address to say it's for: only this frame is told
      frame?.contentWindow?.postMessage(
        {
          raea: {
            workspace: is.name,
            person: is.person,
            dark: getComputedStyle(document.documentElement).colorScheme.includes("light dark")
              ? night.matches
              : getComputedStyle(document.documentElement).colorScheme.includes("dark"),
            spaces: is.spaces
              .filter((s) => !s.archived)
              .map(({ name, title, projects }) => ({
                name,
                title,
                projects: projects
                  .filter((x) => !x.archived)
                  .map(({ name, title }) => ({ name, title })),
              })),
          },
        },
        "*",
      ),
    said = (e: MessageEvent) => {
      if (!frame || e.source !== frame.contentWindow) return;
      if (e.data?.raea === "ready") {
        setReady(true);
        say(p.told);
      }
      // only to somewhere there is
      if (e.data?.raea === "open" && !p.small) {
        const space = here().spaces.find((s) => s.name === e.data.space),
          project = space?.projects.find((x) => x.name === e.data.project);
        if (space) go(space.name, ...(project ? [project.name] : []));
      }
    },
    again = () => say(p.told);
  addEventListener("message", said);
  night.addEventListener("change", again);
  onCleanup(() => {
    removeEventListener("message", said);
    night.removeEventListener("change", again);
  });
  createEffect(
    () => [ready(), p.told] as const,
    ([is, told]) => {
      if (is) say(told);
    },
  );
  return (
    <iframe
      ref={frame}
      class={{ small: !!p.small }}
      title={p.title}
      inert={p.small}
      tabindex={p.small ? -1 : undefined}
      loading={p.small ? "lazy" : undefined}
      sandbox="allow-scripts allow-forms allow-popups allow-downloads"
      src={p.src}
    />
  );
}
/** What's pasted to an agent: how to begin, and what it's for. */
const words = (what: string) =>
  `Read ${here().screens.from}/agents.md and do what it says, to connect this computer to Render Anything. ${what}`;
const copy = (what: string) =>
  void act(navigator.clipboard.writeText(words(what)), "Copied. Paste it into Claude or Codex");
const change = (of: string, id: string, title: string) =>
  copy(`Then ask me what to change in the application ${title} (${of}/screens/${id}).`);

/** One of them, at the version that's live, or at one that's only being looked at. */
export function Screen(p: { id: string; n?: string; onBack?: () => void }) {
  const is = () => here().screens.of.find((s) => s.id === p.id),
    of = () => decodeURIComponent(HOME.replace(/^\/@|\/$/g, ""));
  return (
    <div class="scroll screen">
      <Top
        title={is()?.title ?? p.id}
        lead={
          <Logo>
            <Icon name={screenIcon(is()?.icon ?? "")} />
          </Logo>
        }
        onBack={p.onBack ?? (p.n ? () => history.back() : undefined)}
        beside={p.n ? <Tag tone="soon">Version {p.n}, not live</Tag> : undefined}
      >
        <Show when={is()?.edits}>
          <Button
            icon="copy"
            data-tip={uiText("Copies what your agent needs")}
            onClick={() => change(of(), p.id, is()!.title)}
          >
            <span class="long">{uiText("Edit with your agent")}</span>
            <span class="short">{uiText("Edit")}</span>
          </Button>
        </Show>
      </Top>
      <Show
        when={p.n || is()}
        fallback={<None>{uiText("This isn't here any more, or isn't open to you.")}</None>}
      >
        <Frame
          title={is()?.title ?? p.id}
          told={here()}
          src={`${HOME}screens/${p.id}${p.n ? `/${p.n}` : `?${is()?.live}`}`}
        />
      </Show>
    </div>
  );
}
/** The ones somebody at a client may open, over what they were sent. */
export const Theirs = () => (
  <Show when={here().screens.of.length}>
    <div class="wraps">
      <For each={here().screens.of} keyed={(s) => s.id}>
        {(s) => (
          <Button icon={screenIcon(s().icon)} onClick={() => go("~screen", s().id)}>
            {s().title}
          </Button>
        )}
      </For>
    </div>
  </Show>
);

type Who = {
  name: string;
  title: string;
  email?: string;
  role?: string;
  photo?: string;
  spaces: string[];
};
type Place = { of: string; title: string; logo?: string; screens: Is[]; people: Who[] };
const admin = (ask?: Ask) =>
    fetch("/admin/api", ask && { method: "POST", body: JSON.stringify(ask) }).then(answer),
  home = (of: string) => `/@${encodeURIComponent(of)}/`,
  live = (s: Is) => s.versions.find((v) => v.n === s.live);
const [turn, setTurn] = createSignal(0);
/** Does something, and reads it all again. */
const does = (it: Promise<unknown>, says?: string) =>
  act(
    it.then(() => setTurn((n) => n + 1)),
    says,
  );
const last = <T,>(is: () => T | undefined) => createMemo<T | undefined>((was) => is() ?? was);

/** Every workspace, one of them, or one of its applications. */
export function Admin(p: { of?: string; id?: string }) {
  const all = steady<Place[]>(() => {
      turn();
      return admin();
    }),
    at = () => all().find((w) => w.of === p.of),
    place = last(at),
    is = () =>
      all()
        .find((w) => w.of === p.of)
        ?.screens.find((s) => s.id === p.id);
  return (
    <Switch fallback={<Every of={all()} />}>
      <Match when={is()}>{(s) => <One at={place()!} is={s()} />}</Match>
      <Match when={at()}>{(w) => <Space at={w()} />}</Match>
    </Switch>
  );
}
/** People, close together. */
const Crowd = (p: { of: Who[] }) => (
  <span class="crowded">
    <For each={p.of.slice(0, 5)} keyed={(x) => x.name}>
      {(x) => <Photo photo={x().photo} />}
    </For>
    {p.of.length > 5 && <small>+{p.of.length - 5}</small>}
  </span>
);
function Every(p: { of: Place[] }) {
  return (
    <div class="scroll">
      <Top title={uiText("Admin")} />
      <div class="page tiled admin">
        <section class="card hand">
          <span class="wraps">
            <AppLogo of={agent("claude").logo} />
            <AppLogo of={agent("codex").logo} />
          </span>
          <div>
            <b>{uiText("Make something with your agent")}</b>
            <p>
              Paste this into Claude or Codex on your computer. It signs in as you, asks what you
              want, and shows you before anything is live.
            </p>
          </div>
          <Button
            kind="main"
            icon="copy"
            onClick={() =>
              copy("Then ask me which workspace I want an application for, and what it should do.")
            }
          >
            {uiText("Copy")}
          </Button>
        </section>
        <div class="tiles">
          <For each={p.of} keyed={(w) => w.of}>
            {(w) => (
              <Card
                kind="raised"
                class="place"
                title={w().title}
                note={`${w().screens.length ? many(w().screens.length, "application") : "No applications"}, ${w().people.length === 1 ? "one person" : `${w().people.length} people`}`}
                onOpen={() => go("~admin", w().of)}
              >
                <Show when={w().logo}>{(src) => <Glow src={src()} />}</Show>
                <Logo src={w().logo} name={w().title} />
                <Crowd of={w().people} />
              </Card>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
/** What another workspace's applications are told, so a small one looks as it does there. */
const toldOf = (of: () => string) => {
  const [is, setIs] = createSignal<Told>();
  createEffect(of, (name) => {
    void fetch(`${home(name)}api`)
      .then((r) => (r.ok ? r.json() : undefined))
      .then(setIs, () => {});
  });
  return is;
};
const Stands = (p: { is: Is }) => (
  <Tag tone={live(p.is) ? "good" : "calm"}>{live(p.is) ? uiText("Live") : "Not live"}</Tag>
);
function Space(p: { at: Place }) {
  const told = toldOf(() => p.at.of);
  return (
    <div class="scroll">
      <Top
        title={p.at.title}
        lead={<Logo src={p.at.logo} name={p.at.title} />}
        onBack={() => go("~admin")}
      >
        <Button
          onClick={() => {
            location.href = home(p.at.of);
          }}
        >
          Open workspace
        </Button>
      </Top>
      <div class="page tiled admin">
        <Section title={uiText("Applications")}>
          <div class="tiles">
            <For each={p.at.screens} keyed={(s) => s.id}>
              {(s) => (
                <Card
                  kind="raised"
                  class="seen"
                  title={
                    <>
                      <Icon name={screenIcon(s().icon)} />
                      {s().title}
                      <Stands is={s()} />
                    </>
                  }
                  note={
                    s().some
                      ? `Open to ${many(Object.keys(s().people ?? {}).length, "person").replace("persons", "people")}`
                      : "Open to everyone who works here"
                  }
                  onOpen={() => go("~admin", p.at.of, s().id)}
                >
                  <Frame
                    small
                    title={s().title}
                    told={told()}
                    src={`${home(p.at.of)}screens/${s().id}/${s().live ?? s().versions[0].n}`}
                  />
                </Card>
              )}
            </For>
            <Card
              kind="raised"
              class="new"
              title={uiText("New application")}
              note={uiText("Copies what your agent needs to make one")}
              onOpen={() =>
                copy(
                  `Then ask me what application I want for the workspace ${p.at.title} (${p.at.of}), and what it should do.`,
                )
              }
            >
              <Photo>
                <Icon name="plus" />
              </Photo>
            </Card>
          </div>
        </Section>
        <Section title={uiText("People")} count={p.at.people.length}>
          <Rows>
            <For each={p.at.people} keyed={(x) => x.name}>
              {(x) => (
                <Row lead={<Photo photo={x().photo} />} title={x().title} note={x().email}>
                  <Pick
                    name={`What ${x().title} may do`}
                    of={ROLES}
                    at={ROLES.some((r) => r.is === x().role) ? x().role! : ""}
                    onPick={(role) =>
                      void does(
                        roled(p.at, x(), role),
                        role === "client" ? `Now choose what ${x().title} sees` : undefined,
                      )
                    }
                  />
                  <IconButton
                    icon="next"
                    label={`${x().title}’s page`}
                    onClick={() => {
                      location.href = `${home(p.at.of)}#/~settings/people/${encodeURIComponent(x().name)}`;
                    }}
                  />
                </Row>
              )}
            </For>
            <Invite at={p.at} roles={ROLES} />
          </Rows>
        </Section>
      </div>
    </div>
  );
}

type Option = { is: string; says: string; icon: IconName };
const ROLES: Option[] = [
    {
      is: "",
      get says() {
        return uiText("Works here");
      },
      icon: "user",
    },
    {
      is: "admin",
      get says() {
        return uiText("Runs it");
      },
      icon: "star",
    },
    {
      is: "client",
      get says() {
        return uiText("Client");
      },
      icon: "eye",
    },
  ],
  NONE: Option = {
    is: "",
    get says() {
      return uiText("No access");
    },
    icon: "lock",
  },
  OPEN: Option = {
    is: "open",
    get says() {
      return uiText("Can open");
    },
    icon: "eye",
  },
  EDIT: Option = {
    is: "edit",
    get says() {
      return uiText("Can edit");
    },
    icon: "pen",
  };
/** One of a few things somebody may do. */
const Pick = (p: { name: string; of: Option[]; at: string; onPick: (is: string) => void }) => {
  const is = () => p.of.find((o) => o.is === p.at) ?? p.of[0];
  return (
    <Button
      class="may"
      icon={is().icon}
      aria-label={`${p.name}: ${is().says}`}
      onClick={(e) =>
        menu(e, [
          p.of.map((o) => ({
            label: o.says,
            icon: o.icon,
            hint: o.is === is().is ? "✓" : undefined,
            onPick: () => {
              if (o.is !== is().is) p.onPick(o.is);
            },
          })),
        ])
      }
    >
      {is().says}
      <Icon name="chevron" />
    </Button>
  );
};
const roled = async (at: Place, x: Who, role: string) => {
  const page = [home(at.of), "people", `${x.name}.md`];
  await set("role", role || undefined, ...page);
  // nobody's let in further before what they were held to is gone, or held to nothing
  if (role !== "client") await set("spaces", undefined, ...page);
};
/** Somebody new, by their email: what they may do is said before they're let in. */
function Invite(p: { at: Place; roles: Option[]; onIn?: (name: string) => Promise<unknown> }) {
  const [role, setRole] = createSignal(untrack(() => p.roles[0].is));
  return (
    <div class="across invite">
      <Photo>
        <Icon name="plus" />
      </Photo>
      <Say
        label={uiText("Invite somebody by their email")}
        placeholder="name@company.com"
        words={{ send: uiText("Invite") }}
        icon="send"
        onSend={async (said) => {
          const email = said.trim().toLowerCase();
          if (!/^\S+@\S+\.\S+$/.test(email))
            return toast(uiText("That isn’t an email."), { tone: "bad" });
          const had = p.at.people.find((x) => x.email?.toLowerCase() === email);
          if (had && !p.onIn) return toast(`${had.title} is here already.`, { tone: "bad" });
          const title = email
              .replace(/@.*/, "")
              .replace(/[._-]+/g, " ")
              .replace(/\b\p{L}/gu, (c) => c.toUpperCase()),
            link = `${here().screens.from}${home(p.at.of)}`;
          return does(
            (async () => {
              let name = had?.name;
              if (!name) {
                // whoever was taken out still has their name
                const all = (await (await fetch(file(home(p.at.of), "people"))).json()) as string[];
                name = free(
                  title,
                  (Array.isArray(all) ? all : []).map((f) => ({ name: f.replace(/\.\w+$/, "") })),
                );
                await write(
                  `---\nname: ${title}\nemail: ${email}\n${role() ? `role: ${role()}\n` : ""}---\n`,
                  home(p.at.of),
                  "people",
                  `${name}.md`,
                );
              }
              await p.onIn?.(name);
              await navigator.clipboard.writeText(link).catch(() => {});
            })(),
            `${had?.title ?? title} can sign in with that email. Their link is copied, to send to them.`,
          );
        }}
      />
      <Show when={p.roles.length > 1}>
        <Pick name={uiText("What they may do")} of={p.roles} at={role()} onPick={setRole} />
      </Show>
    </div>
  );
}

/** One application: how it looks, who it's for, and every version of it. */
function One(p: { at: Place; is: Is }) {
  const told = toldOf(() => p.at.of),
    newest = () => p.is.versions[0],
    shown = () => p.is.live ?? newest().n,
    look = (n: number) => {
      location.href = `${home(p.at.of)}#/~screen/${p.is.id}${n === p.is.live ? "" : `/${n}`}`;
    },
    put = (n: number) =>
      void does(
        admin({ do: "live", of: p.at.of, id: p.is.id, n }),
        n ? `Version ${n} is live` : `${p.is.title} is down`,
      ),
    allow = (some: boolean, people: Record<string, string>) =>
      admin({ do: "allow", of: p.at.of, id: p.is.id, some, people }),
    has = (x: Who) => p.is.people?.[x.name] ?? "",
    /** what each may be given: everybody who works there can open it already, unless it's only for some */
    given = (x: Who) => [
      ...(p.is.some || x.role === "client" ? [NONE] : []),
      { ...OPEN, is: p.is.some || x.role === "client" ? "open" : "" },
      ...(x.role === "client" ? [] : [EDIT]),
    ],
    give = (x: Who, may: string) => {
      const { [x.name]: _, ...rest } = p.is.people ?? {};
      void does(allow(!!p.is.some, may ? { ...rest, [x.name]: may } : rest));
    };
  return (
    <div class="scroll">
      <Top
        title={p.is.title}
        lead={
          <Logo>
            <Icon name={screenIcon(p.is.icon)} />
          </Logo>
        }
        beside={<Stands is={p.is} />}
        onBack={() => go("~admin", p.at.of)}
      >
        <Button
          icon="copy"
          data-tip={uiText("Copies what your agent needs")}
          onClick={() => change(p.at.of, p.is.id, p.is.title)}
        >
          <span class="long">{uiText("Edit with your agent")}</span>
          <span class="short">{uiText("Edit")}</span>
        </Button>
        <Show when={p.is.live !== newest().n}>
          <Button kind="main" onClick={() => put(newest().n)}>
            Put version {newest().n} live
          </Button>
        </Show>
        <IconButton
          icon="more"
          label={`More for ${p.is.title}`}
          onClick={(e) =>
            menu(e, [
              [
                p.is.live
                  ? { label: uiText("Take it down"), icon: "mute" as const, onPick: () => put(0) }
                  : {
                      label: uiText("Delete"),
                      icon: "trash" as const,
                      onPick: () =>
                        void does(
                          admin({ do: "remove", of: p.at.of, id: p.is.id }),
                          `${p.is.title} is deleted`,
                        ).then(() => go("~admin", p.at.of)),
                    },
              ],
            ])
          }
        />
      </Top>
      <div class="page settings admin">
        <button type="button" class="card preview" onClick={() => look(shown())}>
          <Frame
            small
            title={p.is.title}
            told={told()}
            src={`${home(p.at.of)}screens/${p.is.id}/${shown()}`}
          />
          <Tag tone="calm">
            <Icon name="wide" /> Open version {shown()}
          </Tag>
        </button>
        <Section title={uiText("Who it’s for")}>
          <Segment
            label={uiText("Who it’s for")}
            items={[
              { id: "all", label: uiText("Everyone who works here"), icon: "user" },
              { id: "some", label: uiText("Only who I choose"), icon: "lock" },
            ]}
            value={p.is.some ? "some" : "all"}
            onChange={(to) => void does(allow(to === "some", p.is.people ?? {}))}
          />
          <Rows>
            <For each={p.at.people} keyed={(x) => x.name}>
              {(x) => (
                <Row
                  lead={<Photo photo={x().photo} />}
                  title={x().title}
                  note={x().role === "client" ? uiText("Client") : x().email}
                >
                  <Pick
                    name={`What ${x().title} may do with it`}
                    of={given(x())}
                    at={has(x())}
                    onPick={(may) => give(x(), may)}
                  />
                </Row>
              )}
            </For>
            <Invite
              at={p.at}
              // somebody new has this and nothing else of the workspace
              roles={[{ ...OPEN, is: "client" }]}
              onIn={(name) =>
                allow(!!p.is.some, { ...p.is.people, [name]: p.is.people?.[name] ?? "open" })
              }
            />
          </Rows>
          <small>
            Somebody invited here sees this application, and nothing else in {p.at.title}.
          </small>
        </Section>
        <Section title={uiText("Versions")} count={p.is.versions.length}>
          <Rows>
            <For each={p.is.versions} keyed={(v) => v.n}>
              {(v) => (
                <Row
                  lead={
                    <Photo
                      photo={p.at.people.find((x) => [x.name, x.title].includes(v().by))?.photo}
                    />
                  }
                  title={v().says || `Version ${v().n}`}
                  note={`Version ${v().n}, ${v().by}, ${ago(v().at)}`}
                  words={{ open: `Look at version ${v().n}` }}
                  onOpen={() => look(v().n)}
                >
                  <Show
                    when={v().n === p.is.live}
                    fallback={<Button onClick={() => put(v().n)}>{uiText("Put live")}</Button>}
                  >
                    <Tag tone="good">{uiText("Live")}</Tag>
                  </Show>
                </Row>
              )}
            </For>
          </Rows>
        </Section>
      </div>
    </div>
  );
}

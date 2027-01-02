// raea's page. Its address says where you are: #/space/project/video, or a page of the space's or the workspace's own, whose
// name begins with ~. The rail is always there.
import { render } from "@solidjs/web";
import { createMemo, createSignal, For, Loading, Match, Show, Switch } from "solid-js";
import {
  anything,
  apps,
  call,
  called,
  file,
  steady,
  here,
  hold,
  newWorkspace,
  type Space,
  there,
  whose,
  workspace,
} from "./api.ts";
import { Engine } from "./flow.tsx";
import { Files } from "./files.tsx";
import { uiText, installLang } from "./lang.ts";
import { Learning } from "./learning.tsx";
import { NewSpace } from "./identity.tsx";
import { About, Library, mark } from "./library.tsx";
import { Fill, New } from "./new.tsx";
import {
  Ask,
  Button,
  Icon,
  IconButton,
  type IconName,
  Input,
  Logo,
  menu,
  Menu,
  None,
  onKeys,
  Toast,
  Tooltip,
} from "./parts.tsx";
import { Project } from "./project.tsx";
import { Admin, Screen, screenIcon } from "./screens.tsx";
import { Search } from "./search.tsx";
import { Settings } from "./settings.tsx";
import { Projects, Sent, Waits } from "./space.tsx";

const read = () =>
  location.hash
    .replace(/^#\/?/, "")
    .replace(/^~workflow/, "~engine") // what it was called, in links people kept
    .split("/")
    .map(decodeURIComponent);
const [at, setAt] = createSignal(read());
addEventListener("hashchange", () => setAt(read()));
// back from signing in to an app: it's there to be used now
if (new URLSearchParams(location.search).has("connected")) {
  history.replaceState(null, "", `${location.pathname}#/~settings/apps`);
  setAt(read());
  void apps("found");
}
export const go = (...to: string[]) => {
  location.hash = `/${to.map(encodeURIComponent).join("/")}`;
};
/** What's open over the page. */
const [making, setMaking] = createSignal<"space" | "search" | "workspace">();
export const newSpace = () => setMaking("space");
/** A space's own logo, or the one of who it's for. */
export const logo = (s: Space) => {
  if (s.factors.logo) return file(s.name, s.factors.logo);
  const is = here().identities.find((i) => i.name === whose(s)[0]);
  return is && mark(is);
};

function Rail() {
  const inside = () => !!at()[1] && !at()[1].startsWith("~") && !at()[0].startsWith("~"),
    [wide, setWide] = createSignal<boolean>(),
    // folded inside a project, which wants the room, until it's opened there
    open = () => wide() ?? !inside(),
    Line = (l: { name: string; icon?: IconName; space?: Space; on?: boolean; go: () => void }) => (
      <button
        type="button"
        aria-label={l.name}
        aria-current={l.on ? "page" : undefined}
        data-tip={open() ? undefined : l.name}
        onClick={() => l.go()}
      >
        <span class="middle">
          {l.space ? <Logo src={logo(l.space)} name={l.name} /> : <Icon name={l.icon!} />}
        </span>
        <b class="cut">{l.name}</b>
        {l.space && <Waits space={l.space} />}
      </button>
    );
  return (
    <nav class={["rail", { open: open() }]} data-tip-side="right" aria-label={uiText("Workspace")}>
      <header>
        <button
          type="button"
          class="workspace"
          aria-label={uiText(`Workspace: ${here().name}`)}
          onClick={(e) =>
            menu(e, [
              here().workspaces.map((w) => ({
                label: w.name,
                lead: () => <Logo src={w.logo} name={w.name} />,
                hint: w.here ? "✓" : undefined,
                onPick: () => {
                  if (!w.here) location.href = w.at;
                },
              })),
              [
                !!here().screens.runs && {
                  label: uiText("Admin"),
                  icon: "lock",
                  onPick: () => go("~admin"),
                },
                here().workspaces.length > 0 && {
                  label: uiText("New workspace"),
                  icon: "plus",
                  onPick: () => setMaking("workspace"),
                },
              ],
            ])
          }
        >
          <Logo src={here().logo && file(here().logo!)} name={here().name} />
          <b class="cut">{here().name}</b>
          <Icon name="chevron" />
        </button>
        <IconButton
          icon={open() ? "fold" : "unfold"}
          label={open() ? uiText("Close the sidebar") : uiText("Open the sidebar")}
          onClick={() => setWide(!open())}
        />
      </header>
      <Line name={uiText("Search")} icon="search" go={() => setMaking("search")} />
      <Line name={uiText("All projects")} icon="layers" on={!at()[0]} go={() => go("")} />
      <div class="stack">
        <For each={there(here().spaces)} keyed={(s) => s.name}>
          {(s) => (
            <Line name={s().title} space={s()} on={s().name === at()[0]} go={() => go(s().name)} />
          )}
        </For>
        <Line name={uiText("New space")} icon="plus" go={newSpace} />
      </div>
      <For each={here().screens.of} keyed={(s) => s.id}>
        {(s) => (
          <Line
            name={s().title}
            icon={screenIcon(s().icon)}
            on={at()[0] === "~screen" && at()[1] === s().id}
            go={() => go("~screen", s().id)}
          />
        )}
      </For>
      <Line
        name={uiText("Engine")}
        icon="engine"
        on={at()[0] === "~engine"}
        go={() => go("~engine")}
      />
      <Line
        name={uiText("Library")}
        icon="library"
        on={at()[0] === "~library"}
        go={() => go("~library")}
      />
      <Line
        name={uiText("Settings")}
        icon="settings"
        on={at()[0] === "~settings"}
        go={() => go("~settings")}
      />
    </nav>
  );
}
/** What's on its way out still asks what it was about, once more, after the address has changed. */
const last = <T,>(is: () => T | undefined) => createMemo<T | undefined>((was) => is() ?? was);
function App() {
  const work = steady(() => {
    anything();
    return workspace();
  });
  hold(work);
  return (
    <>
      <Switch fallback={<Inside />}>
        <Match when={here().form}>{(f) => <Asked title={f().title} />}</Match>
        <Match when={here().signed}>
          <main class="guest">
            <Loading>
              <Theirs />
            </Loading>
          </main>
        </Match>
        <Match when={here().guest}>
          <Guest />
        </Match>
      </Switch>
      <Menu />
      <Toast />
      <Tooltip />
    </>
  );
}
/** A form, for somebody who has the link to it. */
function Asked(p: { title: string }) {
  const [sent, setSent] = createSignal(false);
  document.title = p.title;
  return (
    <main class="guest">
      {sent() ? (
        <None action={<Button onClick={() => setSent(false)}>{uiText("Send another")}</Button>}>
          Sent. {here().name} has it, and will be in touch if anything’s missing.
        </None>
      ) : (
        <Fill
          space={here().spaces[0]}
          product={here().products[0]}
          title={p.title}
          onDone={() => setSent(true)}
        />
      )}
    </main>
  );
}
/** Somebody at a client, signed in: everything they were sent, and one of them once it's opened. */
function Theirs() {
  const space = () => here().spaces.find((s) => s.name === at()[0]),
    project = () => space()?.projects.find((x) => x.name === at()[1])?.name,
    was = last(space);
  return (
    <Show
      when={project()}
      keyed
      fallback={at()[0] === "~screen" ? <Screen id={at()[1]} onBack={() => go("")} /> : <Sent />}
    >
      {(name) => (
        <Project
          space={was()!}
          name={name}
          video={at()[2]}
          onVideo={(id) => go(at()[0], name, id)}
          onBack={() => go("")}
        />
      )}
    </Show>
  );
}
/** One project, for whoever it was made for. */
function Guest() {
  const space = () => here().spaces[0],
    [video, setVideo] = createSignal<string>();
  document.title = space().projects[0].title;
  return (
    <>
      <main class="guest">
        <Loading>
          <Project
            space={space()}
            name={space().projects[0].name}
            video={video()}
            onVideo={setVideo}
            onBack={() => {}}
          />
        </Loading>
      </main>
      <Show when={!called()}>
        <Ask
          title={uiText("What’s your name?")}
          submit={uiText("Continue")}
          onClose={() => called() || call("Guest")}
          onDo={async ({ name }) => {
            localStorage.setItem("called", name.trim());
            call(name.trim());
          }}
        >
          <p>So {here().name} knows who’s talking.</p>
          <Input
            name="name"
            autofocus
            required
            maxlength="40"
            aria-label={uiText("Name")}
            placeholder={uiText("Name")}
            autocomplete="name"
          />
        </Ask>
      </Show>
    </>
  );
}
function Inside() {
  const space = () => here().spaces.find((s) => s.name === at()[0]),
    project = () => space()?.projects.find((x) => x.name === at()[1])?.name,
    identity = () =>
      at()[1] === "identities" ? here().identities.find((i) => i.name === at()[2]) : undefined,
    lastSpace = last(space),
    lastIdentity = last(identity);
  onKeys((e) => {
    if (e.key !== "k" || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    setMaking("search");
  });
  return (
    <>
      <Rail />
      <main>
        <Loading>
          <Switch fallback={<Projects spaces={here().spaces} />}>
            <Match when={at()[0] === "~settings"}>
              <Settings at={at()[1]} of={at()[2]} />
            </Match>
            <Match when={at()[0] === "~admin" && here().screens.runs}>
              <Admin of={at()[1]} id={at()[2]} />
            </Match>
            <Match when={at()[0] === "~screen" && `${at()[1]}/${at()[2] ?? ""}`} keyed>
              {(which) => <Screen id={which.split("/")[0]} n={which.split("/")[1] || undefined} />}
            </Match>
            <Match when={at()[0] === "~engine"}>
              <Engine fresh={at()[1] === "~new"} />
            </Match>
            <Match when={identity()}>
              <About identity={lastIdentity()} />
            </Match>
            <Match when={at()[0] === "~library"}>
              <Library kind={(at()[1] || undefined) as "files" | undefined} />
            </Match>
            <Match when={space() && at()[1] === "~about"}>
              <About space={lastSpace()} />
            </Match>
            <Match when={space() && at()[1] === "~new"}>
              <New space={lastSpace()!} product={at()[2]} />
            </Match>
            <Match when={space() && at()[1] === "~assets"}>
              <Files space={lastSpace()!} />
            </Match>
            <Match when={space() && at()[1] === "~learning"}>
              <Learning space={lastSpace()!} />
            </Match>
            <Match when={project()} keyed>
              {(name) => (
                <Project
                  space={lastSpace()!}
                  name={name}
                  video={at()[2]}
                  onVideo={(id) => go(at()[0], name, id)}
                  onBack={() => go(at()[0])}
                />
              )}
            </Match>
            <Match when={space()}>
              <Projects spaces={[lastSpace()!]} one />
            </Match>
          </Switch>
        </Loading>
      </main>
      {making() === "search" && <Search onClose={() => setMaking()} />}
      <Show when={making() === "workspace"}>
        <Ask
          title={uiText("New workspace")}
          submit={uiText("Create")}
          onClose={() => setMaking()}
          onDo={({ name }) => newWorkspace(name)}
        >
          <Input
            name="name"
            autofocus
            required
            aria-label={uiText("Name")}
            placeholder={uiText("Name")}
            autocomplete="off"
          />
        </Ask>
      </Show>
      {making() === "space" && <NewSpace onClose={() => setMaking()} />}
    </>
  );
}
render(
  () => (
    <Loading>
      <App />
    </Loading>
  ),
  document.body,
);
installLang();

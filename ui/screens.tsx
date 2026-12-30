// Applications: screens made for one workspace, shown here walled off from the rest of the page. And the Admin page, where raea's own
// people say which version of each is live, and hand their agent what it needs to make one.
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { answer, here, HOME, steady } from "./api.ts";
import { ICONS } from "./icons.ts";
import { go } from "./main.tsx";
import {
  act,
  Button,
  choices,
  Icon,
  IconButton,
  type IconName,
  Logo,
  None,
  Part,
  Row,
  Tag,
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

/** One of them, at the version that's live, or at one that's only being looked at. */
export function Screen(p: { id: string; n?: string }) {
  let frame!: HTMLIFrameElement;
  const is = () => here().screens.of.find((s) => s.id === p.id),
    tell = () =>
      // it's nobody's page, so there's no address to say it's for: only this frame is told
      frame?.contentWindow?.postMessage(
        {
          raea: {
            workspace: here().name,
            person: here().person,
            dark: night.matches,
            spaces: here()
              .spaces.filter((s) => !s.archived)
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
      if (e.data?.raea === "ready") tell();
      // only to somewhere there is
      if (e.data?.raea === "open") {
        const space = here().spaces.find((s) => s.name === e.data.space),
          project = space?.projects.find((x) => x.name === e.data.project);
        if (space) go(space.name, ...(project ? [project.name] : []));
      }
    };
  addEventListener("message", said);
  night.addEventListener("change", tell);
  onCleanup(() => {
    removeEventListener("message", said);
    night.removeEventListener("change", tell);
  });
  createEffect(() => here().spaces, tell);
  return (
    <div class="scroll screen">
      <Top
        title={is()?.title ?? p.id}
        onBack={p.n ? () => go("~admin") : undefined}
        by={p.n ? <Tag>Version {p.n}, only for you to look at</Tag> : undefined}
      />
      <Show
        when={p.n || is()}
        fallback={<None>This isn't here any more. Whoever looks after raea can put it back.</None>}
      >
        <iframe
          ref={frame}
          title={is()?.title ?? p.id}
          sandbox="allow-scripts allow-forms allow-popups allow-downloads"
          src={`${HOME}screens/${p.id}${p.n ? `/${p.n}` : `?${is()?.live}`}`}
        />
      </Show>
    </div>
  );
}

type Place = { of: string; title: string; logo?: string; screens: Is[] };
const admin = (ask?: Ask) =>
  fetch("/admin/api", ask && { method: "POST", body: JSON.stringify(ask) }).then(answer);

export function Admin() {
  const [turn, setTurn] = createSignal(0),
    all = steady<Place[]>(() => {
      turn();
      return admin();
    }),
    tell = (ask: Ask, says: string) =>
      void act(
        admin(ask).then(() => setTurn((n) => n + 1)),
        says,
      ),
    words = () =>
      `Read ${here().screens.from}/agents.md and do what it says, to connect this computer to Render Anything as an admin. Then ask me which workspace I want an application for, and what it should do.`;
  return (
    <div class="scroll">
      <Top title="Admin" />
      <div class="page settings admin">
        <section class="card hand">
          <div>
            <b>Give this to your agent</b>
            <p>{words()}</p>
            <small>
              Paste it into Claude or Codex on your computer. It signs in as you, in your browser,
              then builds, shows you, and puts live what you say yes to.
            </small>
          </div>
          <Button
            kind="main"
            icon="copy"
            onClick={() => void act(navigator.clipboard.writeText(words()), "Copied")}
          >
            Copy
          </Button>
        </section>
        <For each={all()} keyed={(w) => w.of}>
          {(w) => (
            <Part
              title={
                <>
                  <Logo src={w().logo} name={w().title} /> {w().title}
                </>
              }
            >
              <div class="rows">
                <For
                  each={w().screens}
                  keyed={(s) => s.id}
                  fallback={<p class="nothing">No applications</p>}
                >
                  {(s) => <One of={w().of} is={s()} tell={tell} />}
                </For>
              </div>
            </Part>
          )}
        </For>
      </div>
    </div>
  );
}
function One(p: { of: string; is: Is; tell: (ask: Ask, says: string) => void }) {
  const newest = () => p.is.versions[0],
    shown = () => p.is.versions.find((v) => v.n === p.is.live),
    look = (n: number) => {
      location.href = `/@${encodeURIComponent(p.of)}/#/~screen/${p.is.id}/${n}`;
    },
    live = (n: number) =>
      p.tell(
        { do: "live", of: p.of, id: p.is.id, n },
        n ? `Version ${n} is live` : `${p.is.title} is down`,
      );
  return (
    <Row
      wide
      lead={
        <span class="middle">
          <Icon name={screenIcon(p.is.icon)} />
        </span>
      }
      title={p.is.title}
      says={`Version ${newest().n}, ${ago(newest().at)}, ${newest().by}${newest().says ? `: ${newest().says}` : ""}`}
      onOpen={() => look(newest().n)}
      opens={`Look at ${p.is.title}, version ${newest().n}`}
    >
      <Tag tone={shown() ? "good" : "calm"}>
        {shown() ? (shown() === newest() ? "Live" : `${shown()!.n} is live`) : "Not live"}
      </Tag>
      <Show when={shown() !== newest()}>
        <Button onClick={() => live(newest().n)}>Put live</Button>
      </Show>
      <IconButton
        icon="more"
        name={`More for ${p.is.title}`}
        onClick={(e) =>
          choices(e, [
            p.is.versions
              .filter((v) => v.n !== p.is.live)
              .slice(0, 8)
              .map((v) => ({
                name: `Put version ${v.n} live`,
                hint: ago(v.at),
                run: () => live(v.n),
              })),
            [
              shown() && { name: "Take it down", icon: "mute" as const, run: () => live(0) },
              !shown() && {
                name: "Delete",
                icon: "trash" as const,
                run: () =>
                  p.tell({ do: "remove", of: p.of, id: p.is.id }, `${p.is.title} is deleted`),
              },
            ],
          ])
        }
      />
    </Row>
  );
}

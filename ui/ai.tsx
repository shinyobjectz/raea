// The agents that do the work, each on a subscription everyone here shares: signing one in, choosing which works, and
// whether it has been working.
import { uiText } from "./lang.ts";
import { createSignal, For, Show } from "solid-js";
import { here, picture, setUnsigned, signIn, unsigned } from "./api.ts";
import { go } from "./main.tsx";
import {
  act,
  AppLogo,
  Button,
  Cat,
  Chip,
  Glow,
  Icon,
  IconButton,
  Listed,
  menu,
  None,
  Photo,
  put,
  Row,
  Rows,
  Say,
  Switch,
  Top,
} from "./parts.tsx";

/** Whose plan each is on, and the logo it goes by. */
const OF: Record<string, { name: string; by: string; logo: string; free?: boolean }> = {
  claude: { name: "Claude", by: "Claude", logo: "claude" },
  codex: { name: "Codex", by: "ChatGPT", logo: "openai" },
  opencode: { name: "OpenCode", by: "OpenCode", logo: "opencode", free: true },
  gemini: { name: "Gemini", by: "Google AI", logo: "gemini" },
  kimi: { name: "Kimi", by: "Kimi", logo: "kimi" },
  qwen: { name: "Qwen", by: "Qwen", logo: "qwen", free: true },
};
export const agent = (a: string): (typeof OF)[string] => OF[a] ?? { name: a, by: "", logo: a };
export const signedIn = (a: string) => a in here().accounts;
/** Who does the work: the one that was chosen, or else the one that's signed in. */
export const works = () =>
  signedIn(here().agent) ? here().agent : Object.keys(here().accounts)[0];

type Open = { link: string; code?: string };
/** One of them. One that isn't on this computer `could` be. */
function Card(p: { of: string; could?: boolean }) {
  const [open, setOpen] = createSignal<Open>(),
    is = () => agent(p.of),
    wrong = () => unsigned()?.signin === p.of && !signedIn(p.of) && unsigned()!.wrong,
    begin = () =>
      act(
        (async () => {
          setUnsigned();
          setOpen(await signIn(p.of));
        })(),
      );
  return (
    <article class={["stack card", { on: signedIn(p.of) }]}>
      <header class="middle sunk">
        {!p.could && <Glow src={picture(is().logo)} />}
        <AppLogo of={is().logo} />
      </header>
      <div class="says across">
        <div>
          <b>{is().name}</b>
          <small>
            {is().free
              ? uiText("Free models, no sign-in")
              : signedIn(p.of)
                ? here().accounts[p.of] || uiText("Signed in")
                : `Your ${is().by} subscription`}
          </small>
        </div>
        <Show when={signedIn(p.of)}>
          <Chip value={p.of === works()} onChange={() => void put(["workspace.md"], "agent", p.of)}>
            {p.of === works() ? uiText("In use") : uiText("Use")}
          </Chip>
          <Show when={here().admin && !is().free}>
            <IconButton
              icon="more"
              label={uiText("More")}
              onClick={(e) =>
                menu(e, [
                  [
                    {
                      label: uiText("Sign out"),
                      icon: "close",
                      danger: true,
                      onPick: () => {
                        setOpen();
                        void act(signIn(p.of, { out: true }), `${is().name} is signed out`);
                      },
                    },
                  ],
                ])
              }
            />
          </Show>
        </Show>
      </div>
      <Show when={p.could}>
        <Button
          icon="download"
          onClick={() => act(signIn(p.of, { fetch: true }), `${is().name} is here`)}
        >
          Get {is().name}
        </Button>
      </Show>
      <Show when={!p.could && !signedIn(p.of)}>
        <Show
          when={open()}
          fallback={
            here().admin ? (
              <Button kind="main" onClick={() => void begin()}>
                Sign in to {is().name}
              </Button>
            ) : (
              <p>{uiText("Somebody who runs the workspace signs it in.")}</p>
            )
          }
        >
          {(o) => (
            <ol>
              <li class="across">
                <Button href={o().link} target="_blank">
                  Open {is().name}’s page
                  <Icon name="arrow" />
                </Button>
              </li>
              <li class="across">
                {o().code ? (
                  <p>
                    Type <code>{o().code}</code> there
                  </p>
                ) : (
                  <Say
                    label={uiText("The code it shows")}
                    placeholder={uiText("Paste the code it shows")}
                    words={{ send: uiText("Sign in") }}
                    icon="check"
                    onSend={(code) => void act(signIn(p.of, { code }), "Signing in")}
                  />
                )}
              </li>
            </ol>
          )}
        </Show>
        {wrong() && <p role="alert">{wrong()}</p>}
      </Show>
    </article>
  );
}
const STATE: Record<string, string> = {
  waiting: "Waiting to start",
  running: "Working",
  done: "Done",
  stopped: "Stopped",
};
export function Ai() {
  // what they were asked lately, in a project that's still there
  const did = () =>
    here()
      .jobs.filter((j) => j.args[0] === "work")
      .flatMap((j) => {
        const space = here().spaces.find((s) => s.name === j.space),
          project = space?.projects.find((x) => x.name === j.project);
        return project ? [{ j, id: j.id, space: space!, project }] : [];
      })
      .slice(0, 6);
  return (
    <div class="scroll">
      <Top title={uiText("AI")} onBack={() => go("~settings")} />
      <div class="page tiled">
        <div class="agents">
          <For
            each={here().agents}
            fallback={
              <Show when={!here().fetched.length}>
                <None>
                  There’s no agent on this computer: install Claude Code, Codex or OpenCode.
                </None>
              </Show>
            }
          >
            {(a) => <Card of={a} />}
          </For>
          <For each={here().fetched}>{(a) => <Card of={a} could />}</For>
        </div>
        <Rows>
          <Row
            control
            lead={
              <Photo size={24}>
                <Icon name={here().paused ? "pause" : "play"} />
              </Photo>
            }
            title={uiText("Start new work")}
            note={
              here().paused
                ? uiText("Paused. What’s asked for waits.")
                : uiText("Everyone here works on the same sign-in")
            }
          >
            <Switch
              disabled={!here().admin}
              value={!here().paused}
              onChange={(on) => void put(["workspace.md"], "paused", on ? undefined : "yes")}
            />
          </Row>
        </Rows>
        <Listed title={uiText("Lately")} of={did()} by={(x) => x.id}>
          {(x) => (
            <Row
              lead={<Cat of={x().project.name} live={x().j.state === "running"} />}
              title={x().project.title}
              note={x().j.state === "failed" ? x().j.said : uiText(STATE[x().j.state])}
              onOpen={() => go(x().space.name, x().project.name)}
            >
              <AppLogo of={agent(x().j.args[1]).logo} />
            </Row>
          )}
        </Listed>
      </div>
    </div>
  );
}

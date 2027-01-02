// Work going out of a workspace, and footage coming in: the link a client has to a project and who it's sent to, and what's
// behind a link to an app.
import { uiText } from "./lang.ts";
import { createSignal, For, Show } from "solid-js";
import { act as change, apps, type Behind, file, here, listed, type Space, write } from "./api.ts";
import { many, named } from "./arrange.ts";
import { go } from "./main.tsx";
import {
  act,
  Address,
  AppLogo,
  Button,
  Chip,
  Dot,
  Field,
  Icon,
  IconButton,
  Popover,
  put,
  Row,
  Say,
  toast,
} from "./parts.tsx";
import type { Stage } from "../sdk/edit/steps.ts";

export const bytes = (n: number) =>
  n < 1e9 ? `${Math.max(1, Math.round(n / 1e6))} MB` : `${(n / 1e9).toFixed(1)} GB`;

export function Share(p: { space: Space; project: string; title: string; is?: Stage["shared"] }) {
  const does = (off = false) =>
      change(p.space.name, "share", { project: p.project, args: off ? ["off"] : [] }),
    who = () => p.space.lists.clients ?? [],
    write = (l: string[]) => put([p.space.name, "space.md"], "clients", listed(l)),
    /** what a step of this workspace needs to be told of a space */
    sends = (how: string) =>
      here().steps.some((s) => s.to.some((t) => t === how || t.startsWith(`${how} `)));
  return (
    <Popover
      class="share"
      button={(id) => (
        <IconButton icon="share" label={uiText("Share")} popovertarget={id}>
          {p.is?.newer && <Dot />}
        </IconButton>
      )}
    >
      <header>
        <b>{uiText("Share")}</b>
        <Show when={p.is}>
          <IconButton
            icon="close"
            label={uiText("End the link")}
            onClick={() => void act(does(true), "The link has ended", () => void act(does()))}
          />
        </Show>
      </header>
      <Show
        when={p.is}
        fallback={
          <>
            <p>
              {uiText(
                "Whoever has the link can watch, comment and approve. They see nothing else.",
              )}
            </p>
            <Button kind="main" icon="share" onClick={() => void act(does())}>
              Make a link
            </Button>
          </>
        }
      >
        {(is) => (
          <>
            <Address of={is().link} />
            <Show
              when={is().newer}
              fallback={
                <small>
                  It shows everything made up to {named(Date.parse(is().when!)).toLowerCase()}.
                </small>
              }
            >
              <p>Something newer has been made. They don’t see it yet.</p>
              <Button onClick={() => void act(does(), "They see the newest now")}>
                Show them the newest
              </Button>
            </Show>
          </>
        )}
      </Show>
      <Show when={here().mails}>
        <fieldset class="chips">
          <legend>{p.space.title} gets it by email at</legend>
          <For each={who()}>
            {(e) => (
              <Chip
                words={{ remove: `Take ${e} out` }}
                onRemove={() => void write(who().filter((x) => x !== e))}
              >
                {e}
              </Chip>
            )}
          </For>
          <Say
            label={`Add an email for ${p.space.title}`}
            placeholder="name@company.com"
            words={{ send: uiText("Add") }}
            icon="plus"
            onSend={(said) => {
              const e = said.toLowerCase();
              if (!/^[^\s@,[\]]+@[^\s@,[\]]+\.[^\s@,[\]]+$/.test(e))
                return toast(uiText("That isn’t an email."), { tone: "bad" });
              return write([...new Set([...who(), e])]);
            }}
          />
        </fieldset>
      </Show>
      {sends("slack") && (
        <Put space={p.space} name="slack" says={uiText("Their Slack channel")} like="#channel" />
      )}
      {["drive", "dropbox", "frame"].some(sends) && (
        <Put
          space={p.space}
          name="folder"
          says={uiText("Finished files go in")}
          like="A link to a folder"
        />
      )}
    </Popover>
  );
}
/** What's about to be posted, for a person to say so: which videos, from which account, and what's written under them. */
export function Posting(p: {
  space: Space;
  project: string;
  is: NonNullable<Stage["posting"]>;
  onPost: () => unknown;
  onDone: () => unknown;
}) {
  // what's still being written is there before it's posted
  let saved: Promise<unknown> = Promise.resolve();
  const wrong = () => p.is.places.find((x) => x.wrong)?.wrong,
    app = (id: string) => here().apps?.find((a) => a.id === id)?.name ?? id;
  return (
    <Popover
      class="share posting"
      button={(id) => (
        <Button kind="main" icon="send" popovertarget={id}>
          {uiText("Post")}
        </Button>
      )}
    >
      <header>
        <b>{many(p.is.files.length, "video")} to post</b>
      </header>
      {p.is.files.length ? (
        <ul class="strip">
          <For each={p.is.files}>
            {(f) => (
              <li>
                <img src={`${file(p.space.name, p.project, f)}?still=1`} alt="" />
              </li>
            )}
          </For>
        </ul>
      ) : (
        <p>Approve a video first. Anybody can see it once it’s posted.</p>
      )}
      <For each={p.is.places}>
        {(x) => (
          <Row
            lead={<AppLogo of={x.app} />}
            title={x.to || app(x.app)}
            note={x.wrong ?? (x.to ? app(x.app) : undefined)}
          />
        )}
      </For>
      <Show when={wrong()}>
        <Button icon="plug" onClick={() => go(p.space.name, "~learning")}>
          Pick an account
        </Button>
      </Show>
      <label class="raea raea-field">
        Written under {p.is.files.length === 1 ? "it" : "each"}
        <textarea
          rows="4"
          value={p.is.text}
          onChange={(e) =>
            (saved = act(
              write(`${e.currentTarget.value.trim()}\n`, p.space.name, p.project, "caption.txt"),
            ))
          }
        />
      </label>
      <Button
        kind="main"
        icon="send"
        disabled={!!wrong() || !p.is.files.length}
        onClick={() => void saved.then(p.onPost)}
      >
        {uiText("Post")} {p.is.files.length > 1 ? "them" : "it"} now
      </Button>
      <Button onClick={() => void p.onDone()}>
        {p.is.files.length > 1 ? "They’re" : "It’s"} posted already
      </Button>
    </Popover>
  );
}
/** One thing a space is told, once, about where its work goes. */
const Put = (p: { space: Space; name: string; says: string; like: string }) => (
  <Field label={p.says}>
    <input
      autocomplete="off"
      placeholder={p.like}
      value={p.space.factors[p.name] ?? ""}
      onChange={(e) => void put([p.space.name, "space.md"], p.name, e.currentTarget.value)}
    />
  </Field>
);

/** Files that are in an app already, by the link to them. What's behind it is looked at before anything's brought. */
export function ByLink(p: { onLink: (l: Behind & { link: string }) => unknown }) {
  const [looking, setLooking] = createSignal(false);
  return (
    <Popover
      class="share"
      button={(id) => (
        <Chip popovertarget={id}>
          <Icon name="share" />
          Add a link
        </Chip>
      )}
    >
      <Say
        label={uiText("A link to a folder or a file")}
        placeholder="Google Drive, Dropbox or Frame.io"
        words={{ send: uiText("Add") }}
        icon="plus"
        onSend={async (link) => {
          setLooking(true);
          const ok = await act(
            (async () => {
              const is = await apps<Behind>("look", { link });
              if (!is.files.length) throw new Error("There’s no footage or pictures in there.");
              await p.onLink({ ...is, link });
              toast(`${many(is.files.length, "file")} in ${is.name}`);
            })(),
          );
          setLooking(false);
          return ok;
        }}
      />
      <small aria-live="polite">
        {looking()
          ? "Looking at what’s there"
          : here().apps?.length
            ? "Copy it from the address bar, or with Copy link."
            : "Somebody who runs the workspace connects the app first, in Settings."}
      </small>
    </Popover>
  );
}

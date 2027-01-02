// A space's files: folders first, then what's in them. Footage can be searched by what's said in it, and what's picked goes
// into a new project.
import { uiText } from "./lang.ts";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import type { Folder } from "../sdk/apps.ts";
import {
  apps,
  ask,
  busy,
  changed,
  file,
  here,
  lately,
  list,
  listed,
  load,
  newest,
  of,
  RATE,
  set,
  type Space,
  still,
  synced,
  whose,
  write,
} from "./api.ts";
import { axes, called, flipped, many, seenAt, spoken } from "./arrange.ts";
import { go } from "./main.tsx";
import { carry } from "./new.tsx";
import type { Picked } from "../sdk/edit/form.ts";
import {
  act,
  AppLogo,
  Button,
  Card,
  Cards,
  clock,
  Dialog,
  Dropzone,
  FileButton,
  Icon,
  IconButton,
  None,
  Row,
  Rows,
  Search,
} from "./parts.tsx";
import { ByLink } from "./share.tsx";
import { Head } from "./space.tsx";

type Item = Picked & {
  id: string;
  pic?: string;
  src?: string;
  text?: string;
  /** how long it is, in seconds */
  length?: number;
  /** a clip's words */
  clip?: Said;
};
const PIC = /\.(png|jpe?g|webp|gif|svg|avif)$/i,
  FILM = /\.(mp4|mov|webm|mkv|m4v)$/i;

/** Only what a project needs to know of it. */
const picked = ({ name, folder, use, brief }: Item): Picked => ({ name, folder, use, brief });
/** Puts files in a space, and has raea read the ones with something to see or hear. */
export async function bring(space: string, files: File[], left: (n: number) => void = () => {}) {
  const clips: string[] = [];
  try {
    for (const [i, f] of files.entries()) {
      left(files.length - i);
      const film = /^(video|audio)/.test(f.type),
        to = film ? "clips" : "files";
      if ((await list(space, to)).includes(f.name))
        throw new Error(`There’s a file called ${f.name} already.`);
      await write(f, space, to, f.name);
      if (film) clips.push(`clips/${f.name}`);
    }
  } finally {
    if (clips.length) await ask(space, "add", { args: clips });
  }
}
/** Everything there is in a space to use, and the folders it keeps up with. */
const kept = (is: () => Space) =>
  createMemo(async (): Promise<{ items: Item[]; linked: (Folder & { link: string })[] }> => {
    changed(is().name);
    // read before anything's waited for: after that, it's as it was on the page before
    const space = is(),
      s = space.name,
      brands = [...new Set([space, ...space.projects].flatMap(whose))],
      [found, all, loose, was, ...marks] = await Promise.all([
        of(s, "find"),
        load([space]),
        list(s, "files"),
        synced(space),
        ...brands.map((b) => list("identities", b)),
      ]),
      linked = (space.lists.folders ?? []).map((link) => ({
        ...(was[link] ?? { app: "", name: "A linked folder", files: [], when: 0 }),
        link,
      })),
      home = (path: string, or: string) => linked.find((l) => l.files.includes(path))?.name ?? or;
    const other = (path: string[], name: string, use: string, folder: string): Item => {
      const src = file(...path, name);
      return {
        id: src,
        name,
        use,
        folder,
        src,
        pic: PIC.test(name) ? src : FILM.test(name) ? `${src}?still=1` : undefined,
      };
    };
    return {
      linked,
      items: [
        ...found.sources.map((c): Item => {
          const src = c.file && file(s, c.file);
          return {
            id: `clip${c.id}`,
            name: c.name,
            use: c.name,
            folder: home(c.file ?? "", "Footage"),
            src,
            pic: src && FILM.test(c.file!) ? `${src}?still=1` : undefined,
            length: c.length / RATE,
            clip: c,
          };
        }),
        ...all.flatMap((l) =>
          l.videos
            .filter((v) => v.standing === "approved" && newest(v))
            .map((v): Item => {
              const r = newest(v)!;
              return {
                id: `made${l.id}${r.id}`,
                name: [
                  l.project.title,
                  ...called(v.factors, axes(l.videos)).map((x) => spoken(x.value)),
                ].join(", "),
                use: `../${l.project.name}/${r.file}`,
                folder: "Finished",
                src: file(s, l.project.name, r.file),
                pic: still(l, v),
                length: r.length / RATE,
              };
            }),
        ),
        ...marks.flatMap((names, i) =>
          names
            .filter((n) => PIC.test(n))
            .map((n) =>
              other(["identities", brands[i]], n, `../../identities/${brands[i]}/${n}`, "Brand"),
            ),
        ),
        ...loose.map((n) => other([s, "files"], n, `../files/${n}`, home(`files/${n}`, "Files"))),
        ...space.projects.map(
          (x): Item => ({
            id: `brief${x.name}`,
            name: x.title,
            use: "",
            brief: x.name,
            folder: "Briefs",
            text: x.text,
          }),
        ),
      ],
    };
  });
/** A space's files in their folders, to look for and pick from. What's done with them is up to whoever shows it. */
function Shelf(p: {
  is: { items: Item[]; linked: (Folder & { link: string })[] };
  picks: string[];
  onPicks: (ids: string[]) => void;
  /** what pressing one does, when it isn't picking it */
  onOpen?: (id: string) => void;
  /** where it starts */
  at?: string;
  /** what can be done with a folder that's kept up with */
  linked?: (l: Folder & { link: string }) => JSX.Element;
  children?: JSX.Element;
}) {
  const [q, setQ] = createSignal(""),
    [at, setAt] = createSignal(p.at),
    folders = () => [
      ...new Set([...p.is.linked.map((l) => l.name), ...p.is.items.map((i) => i.folder)]),
    ],
    from = (f?: string) => p.is.linked.find((l) => l.name === f),
    shown = () => {
      const want = q().trim().toLowerCase();
      return p.is.items.filter(
        (i) =>
          (!at() || i.folder === at()) &&
          [i.name, i.text, i.clip?.words.map((w) => w.text).join(" "), i.clip?.seen.join(" ")]
            .join(" ")
            .toLowerCase()
            .includes(want),
      );
    },
    all = () => shown().every((i) => p.picks.includes(i.id)),
    flip = (id: string) => p.onPicks(flipped(p.picks, id));
  return (
    <>
      <div class="bar across">
        <Show when={at() && at() !== p.at}>
          <IconButton icon="back" label={uiText("All of them")} onClick={() => setAt(p.at)} />
          <h2>{at()}</h2>
        </Show>
        <Search
          label={uiText("Search files")}
          placeholder={uiText("By name, or by what’s said and seen")}
          value={q()}
          onChange={setQ}
        />
        <Show when={(at() || q().trim()) && shown().length > 1}>
          <Button
            kind="ghost"
            onClick={() => {
              const ids = shown().map((i) => i.id);
              p.onPicks(
                all()
                  ? p.picks.filter((x) => !ids.includes(x))
                  : [...new Set([...p.picks, ...ids])],
              );
            }}
          >
            {all() ? "None of them" : `All ${shown().length}`}
          </Button>
        </Show>
        {p.children}
      </div>
      <Show when={p.linked && from(at())} keyed>
        {(l) => p.linked!(l)}
      </Show>
      <Show when={!at() && !q().trim()}>
        <div class="folders">
          <For each={folders()}>
            {(f) => (
              <Row
                lead={from(f)?.app ? <AppLogo of={from(f)!.app} /> : <Icon name="folder" />}
                title={f}
                note={
                  from(f)?.wrong ? (
                    <span class="wrong">Couldn’t be looked at</span>
                  ) : (
                    many(
                      p.is.items.filter((i) => i.folder === f).length,
                      f === "Briefs" ? "brief" : "file",
                    )
                  )
                }
                onOpen={() => setAt(f)}
              />
            )}
          </For>
        </div>
      </Show>
      <Cards class="files">
        <For
          each={shown()}
          keyed={(i) => i.id}
          fallback={
            <None>
              {q().trim()
                ? `Nothing found for “${q().trim()}”.`
                : from(at())
                  ? "Nothing in there yet. What’s added to it shows up here by itself."
                  : p.onOpen
                    ? "Nothing here yet. Drop files in, or link a folder that’s kept somewhere else."
                    : "There’s nothing in this space to choose from yet."}
            </None>
          }
        >
          {(i) => (
            <Card
              kind="tall"
              title={i().name}
              value={p.picks.includes(i().id)}
              onChange={() => flip(i().id)}
              onOpen={p.onOpen && (() => (p.picks.length ? flip(i().id) : p.onOpen!(i().id)))}
            >
              {i().pic ? (
                <img
                  src={i().pic}
                  alt=""
                  class={{ whole: i().folder === "Brand" || /\.svg$/i.test(i().name) }}
                />
              ) : (
                (i().text ?? <Icon name="file" />)
              )}
              {!!i().length && <small>{clock(i().length!)}</small>}
            </Card>
          )}
        </For>
      </Cards>
    </>
  );
}
/** Choosing from what a space has already: clips, finished videos, a linked folder's files, or earlier briefs. */
export const Picker = (p: Choosing & { onClose: () => void }) => {
  const name = p.briefs ? "Earlier briefs" : "Choose from this space";
  return (
    <Dialog label={name} wide onClose={p.onClose}>
      <div class="choose stack">
        <h2>{name}</h2>
        <Loading fallback={<p class="line">Getting what’s here</p>}>
          <Choices {...p} />
        </Loading>
      </div>
    </Dialog>
  );
};
type Choosing = {
  space: Space;
  briefs?: boolean;
  had: Picked[];
  onPick: (l: Picked[]) => void;
};
function Choices(p: Choosing & { onClose: () => void }) {
  const is = kept(() => p.space),
    same = (a: Picked) => (b: Picked) => a.brief === b.brief && a.use === b.use,
    [picks, setPicks] = createSignal<string[]>(),
    now = () => picks() ?? is().items.flatMap((i) => (p.had.some(same(i)) ? [i.id] : [])),
    chosen = () => is().items.filter((i) => now().includes(i.id) && (!!i.brief || !p.briefs)),
    n = () => chosen().length;
  return (
    <>
      <Shelf is={is()} at={p.briefs ? "Briefs" : undefined} picks={now()} onPicks={setPicks} />
      <footer>
        <Button
          kind="main"
          disabled={!n() && !p.had.length}
          onClick={() => {
            const all = is().items;
            p.onPick([
              // what was only just added isn't here yet, and stays
              ...p.had.filter((h) => !all.some(same(h))),
              ...all.filter((i) => now().includes(i.id)).map(picked),
            ]);
            p.onClose();
          }}
        >
          {n()
            ? `Use ${many(n(), chosen().every((i) => i.brief) ? "brief" : "file")}`
            : p.had.length
              ? "Use none"
              : uiText("Use")}
        </Button>
      </footer>
    </>
  );
}
export function Files(p: { space: Space }) {
  const [picks, setPicks] = createSignal<string[]>([]),
    [open, setOpen] = createSignal<string>(),
    [sending, setSending] = createSignal(0),
    is = kept(() => p.space),
    use = (ids: string[]) => {
      carry(
        is()
          .items.filter((i) => ids.includes(i.id))
          .map(picked),
      );
      go(p.space.name, "~new");
    };
  const reading = () => here().jobs.find((j) => j.space === p.space.name && j.args[0] === "add");
  const add = async (files: File[]) => {
    await act(bring(p.space.name, files, setSending));
    setSending(0);
  };
  const links = (l: string[]) => set("folders", listed(l), p.space.name, "space.md"),
    look = (link: string) => apps("sync", { space: p.space.name, link });
  return (
    <Dropzone class="scroll" onFiles={(l) => void add(l)}>
      <Head space={p.space} tab="~assets">
        <Show
          when={picks().length}
          fallback={
            <FileButton
              kind="main"
              icon="plus"
              label={uiText("Add files")}
              multiple
              onFiles={(l) => void add(l)}
            >
              {uiText("Add")}
            </FileButton>
          }
        >
          <Button kind="ghost" onClick={() => setPicks([])}>
            Clear
          </Button>
          <Button kind="main" onClick={() => use(picks())}>
            New project with {picks().length}
          </Button>
        </Show>
      </Head>
      <div class="page">
        <Show when={sending() || busy(reading())}>
          <p class="line" aria-live="polite">
            {sending()
              ? `Sending ${sending()} more`
              : lately(reading()) || "Reading what’s said and seen"}
          </p>
        </Show>
        <Show when={reading()?.state === "failed"}>
          <p class="wrong" role="alert">
            {reading()!.said}
          </p>
        </Show>
        <Shelf
          is={is()}
          picks={picks()}
          onPicks={setPicks}
          onOpen={setOpen}
          linked={(l) => (
            <Rows>
              <Row
                lead={<AppLogo of={l.app} />}
                title={l.wrong ? <span class="wrong">{l.wrong}</span> : "Kept up with by itself"}
                note={
                  l.when
                    ? `Looked at ${seenAt(l.when)}. raea looks every 15 minutes, and what’s taken out there stays here.`
                    : "Looking for the first time"
                }
              >
                <Button onClick={() => void act(look(l.link), "Looked again")}>
                  {uiText("Look now")}
                </Button>
                <IconButton
                  icon="close"
                  label={uiText("Stop keeping up with it")}
                  onClick={() => {
                    const was = p.space.lists.folders ?? [];
                    void act(
                      links(was.filter((x) => x !== l.link)),
                      "Stopped. What came from it is still here",
                      () => void act(links(was)),
                    );
                  }}
                />
              </Row>
            </Rows>
          )}
        >
          <Show when={here().apps}>
            <ByLink
              onLink={async ({ link, files, name }) => {
                // one file is brought once, and a folder is kept up with
                if (files.length === 1 && files[0] === name)
                  return ask(p.space.name, "add", { args: [link] });
                await links([...new Set([...(p.space.lists.folders ?? []), link])]);
                return look(link);
              }}
            />
          </Show>
        </Shelf>
      </div>
      <Show when={is().items.find((i) => i.id === open())}>
        {(i) => (
          <Show
            when={i().clip}
            fallback={
              <Dialog label={i().name} onClose={() => setOpen()}>
                <div class="seen">
                  <h2>{i().name}</h2>
                  {i().src ? (
                    PIC.test(i().src!) ? (
                      <img src={i().src} alt="" />
                    ) : FILM.test(i().src!) ? (
                      <video src={i().src} poster={i().pic} controls playsinline />
                    ) : (
                      <Button href={i().src} download={i().name}>
                        <Icon name="download" />
                        {uiText("Download")}
                      </Button>
                    )
                  ) : (
                    <p>{i().text}</p>
                  )}
                </div>
              </Dialog>
            }
          >
            <Clip space={p.space.name} clip={i().clip!} onClose={() => setOpen()} />
          </Show>
        )}
      </Show>
    </Dropzone>
  );
}

export type Said = {
  name: string;
  seen: string[];
  file?: string;
  words: { id: number; text: string; from: number; to: number; voice?: string }[];
};
/** A clip and its words: press one to hear it. */
export function Clip(p: { space: string; clip: Said; from?: number; onClose: () => void }) {
  let video!: HTMLVideoElement;
  const [now, setNow] = createSignal((p.from ?? 0) / RATE);
  return (
    <Dialog label={p.clip.name} wide onClose={p.onClose}>
      <div class="clip wraps">
        {p.clip.file ? (
          <video
            ref={video}
            src={`${file(p.space, p.clip.file!)}#t=${now()}`}
            controls
            onTimeUpdate={() => setNow(video.currentTime)}
          />
        ) : (
          <p>{uiText("This clip is somewhere the page can't reach.")}</p>
        )}
        <p>
          <For each={p.clip.words} fallback={uiText("Nothing is said in it.")}>
            {(w, i) => (
              <>
                {i() > 0 && w.voice !== p.clip.words[i() - 1].voice && <br />}
                <button
                  type="button"
                  class={{ on: now() * RATE >= w.from && now() * RATE < w.to }}
                  onClick={() => {
                    video.currentTime = w.from / RATE;
                    void video.play();
                  }}
                >
                  {w.text}
                </button>{" "}
              </>
            )}
          </For>
        </p>
      </div>
    </Dialog>
  );
}

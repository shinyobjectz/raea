// Search: spaces and projects by name, and footage by what's said in it.
import { uiText } from "./lang.ts";
import { createMemo, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { ask, file, here, of, RATE, type Space } from "./api.ts";
import { Clip, type Said } from "./files.tsx";
import { go, logo } from "./main.tsx";
import { clock, Dialog, Input, Logo, Row, Thumb } from "./parts.tsx";

/** Something that was found: a place to go, or a moment of a clip to play. */
type Hit = {
  /** its space, by whose logo it goes where it has no picture */
  space?: Space;
  src?: string;
  title: string;
  says: string;
  to?: string[];
  clip?: { space: string; of: Said; from: number };
};
export function Search(p: { onClose: () => void }) {
  const [want, setWant] = createSignal(""),
    [clip, setClip] = createSignal<Hit["clip"]>(),
    has = (s: string) => s.toLowerCase().includes(want().trim().toLowerCase());
  const places = (): Hit[] =>
    here().spaces.flatMap((space) =>
      [
        { space, to: [space.name], title: space.title, says: "" },
        ...space.projects.map((x) => ({
          space,
          to: [space.name, x.name],
          title: x.title,
          says: space.title,
        })),
      ].filter((x) => has(x.title)),
    );
  const said = createMemo(async (): Promise<Hit[]> => {
    const text = want().trim();
    if (text.length < 3) return [];
    const all = await Promise.all(
      here().spaces.map(async (s) => {
        const { said } = await ask(s.name, "find", { args: [text] });
        if (!said.length) return [];
        const { sources } = await of(s.name, "find");
        return said.map((hit) => {
          const of = sources.find((c) => c.id === hit.source)!,
            at = of.words.findIndex((w) => w.id === hit.first);
          return {
            clip: { space: s.name, of, from: hit.from },
            src: of.file && `${file(s.name, of.file)}?still=${(hit.from / RATE).toFixed(1)}`,
            title: of.words
              .slice(Math.max(0, at - 4), at + 8)
              .map((w) => w.text)
              .join(" "),
            says: `${s.title} ${clock(hit.from / RATE)}`,
          };
        });
      }),
    );
    return all.flat().slice(0, 30);
  });
  // what's like it but doesn't say those words. It takes longer, so it waits for the typing to stop
  const [still, setStill] = createSignal("");
  let soon: ReturnType<typeof setTimeout>;
  const type = (w: string) => {
    setWant(w);
    clearTimeout(soon);
    soon = setTimeout(() => setStill(w.trim()), 400);
  };
  onCleanup(() => clearTimeout(soon));
  const near = createMemo(async (): Promise<Hit[]> => {
    const text = still();
    if (text.length < 3) return [];
    const all = await Promise.all(
      here().spaces.map(async (s) => {
        const like = (on: string) =>
            ask(s.name, "alike", { args: [text], on })
              .then((x) => x.posts)
              .catch(() => []),
          [made, moments] = await Promise.all([like("made"), like("footage")]),
          { sources } = moments.length ? await of(s.name, "find") : { sources: [] };
        return [
          ...made.slice(0, 4).map((id) => {
            const [project, ...rest] = id.split("/");
            return {
              to: [s.name, project],
              src: `${file(s.name, project, ...rest)}?still=0.3`,
              title: s.projects.find((x) => x.name === project)?.title ?? project,
              says: `Video, ${s.title}`,
            };
          }),
          ...moments.slice(0, 6).flatMap((id) => {
            const [, n, at] = /^s(\d+)@(\d+)$/.exec(id) ?? [],
              clip = sources.find((c) => c.id === +n);
            if (!clip?.file) return [];
            const said = clip.words
              .filter((w) => w.from >= +at * RATE && w.from < (+at + 10) * RATE)
              .slice(0, 10)
              .map((w) => w.text)
              .join(" ");
            return {
              clip: { space: s.name, of: clip, from: +at * RATE },
              src: `${file(s.name, clip.file)}?still=${+at + 5}`,
              title: said || clip.name,
              says: `${s.title} ${clock(+at)}`,
            };
          }),
        ];
      }),
    );
    return all.flat();
  });
  const Hits = (h: { of: Hit[]; said?: boolean }) => (
    <For each={h.of}>
      {(x) => (
        <Row
          lead={
            x.space ? (
              <Logo src={logo(x.space)} name={x.space.title} />
            ) : (
              <Thumb icon="play" src={x.src} />
            )
          }
          title={x.title}
          note={x.says}
          words={{ open: h.said ? `Play “${x.title}”` : `Open ${x.title}` }}
          onOpen={() => {
            if (x.clip) return setClip(x.clip);
            go(...x.to!);
            p.onClose();
          }}
        />
      )}
    </For>
  );
  return (
    <Show
      when={!clip()}
      fallback={
        <Clip
          space={clip()!.space}
          clip={clip()!.of}
          from={clip()!.from}
          onClose={() => setClip()}
        />
      }
    >
      <Dialog label={uiText("Search")} class="find" onClose={p.onClose}>
        <div>
          <Input
            autofocus
            aria-label={uiText("Search")}
            placeholder={uiText("A space, a project, or what’s said or seen in a video")}
            onInput={(e) => type(e.currentTarget.value)}
          />
          <Show when={want().trim()}>
            <Hits of={places()} />
            <Loading>
              <Hits of={said()} said />
            </Loading>
            <Loading>
              {near().length > 0 && <h3>{uiText("Looks like it")}</h3>}
              <Hits of={near()} />
              {!places().length && !said().length && !near().length && (
                <p>{uiText("Nothing by that name, and nothing like it.")}</p>
              )}
            </Loading>
          </Show>
        </div>
      </Dialog>
    </Show>
  );
}

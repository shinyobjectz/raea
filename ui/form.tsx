// What answers a form's questions: the same on a product's own form and beside the brief in Ideate.
import { uiText } from "./lang.ts";
import { createSignal, For, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import { type Draft, type Picked, type Question, SIZES } from "../sdk/edit/form.ts";
import { here, type Space, there, whose } from "./api.ts";
import { many } from "./arrange.ts";
import { bring, Picker } from "./files.tsx";
import { buyers } from "./library.tsx";
import { act, Chip, Field, FileButton, Icon } from "./parts.tsx";
import { ByLink, bytes } from "./share.tsx";
import { inOrder } from "./tree.ts";

/** The things made here, in the order they're shown everywhere. */
export const offered = () => inOrder(there(here().products));

/** What's been answered so far, and what changes it. */
export type Given = Pick<Draft, "said" | "files" | "links" | "identity">;
type Of = { of: Given; space: Space; onPut: (x: Partial<Given>) => void };

/** These and more, each once. */
export const together = (had: Picked[], more: Picked[]) => [
  ...had.filter((h) => !more.some((m) => m.use === h.use)),
  ...more,
];
/** Puts new files in the space, and in what's being asked for. */
export const add = async (l: File[], p: Of) => {
  if (!(await act(bring(p.space.name, l)))) return;
  const files = l.map((f) => ({
    name: f.name,
    folder: "New",
    use: /^(video|audio)/.test(f.type) ? f.name : `../files/${f.name}`,
  }));
  p.onPut({ files: together(p.of.files, files) });
};
export const AddFiles = (p: Of) => (
  <FileButton kind="chip" icon="plus" multiple onFiles={(l) => void add(l, p)}>
    {uiText("Add files")}
  </FileButton>
);
/** Files or briefs that are here already. The window is the page's own, since what this is in may close under it. */
const Choose = (p: Of & { briefs?: boolean }) => {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Chip value={false} onChange={() => setOpen(true)}>
        <Icon name={p.briefs ? "plus" : "folder"} />
        {p.briefs ? "Choose briefs" : "Choose from this space"}
      </Chip>
      <Show when={open()}>
        <Portal>
          <Picker
            space={p.space}
            briefs={p.briefs}
            had={p.of.files}
            onPick={(files) => p.onPut({ files })}
            onClose={() => setOpen(false)}
          />
        </Portal>
      </Show>
    </>
  );
};
/** What was chosen, where many out of one folder are said as that folder. */
const Chosen = (p: Of & { which: (c: Picked) => boolean }) => (
  <For
    each={[...Map.groupBy(p.of.files.filter(p.which), (c) => c.folder)].flatMap(([name, of]) =>
      of.length > 3 && !of[0].brief ? [{ name, of }] : of.map((c) => ({ name: c.name, of: [c] })),
    )}
  >
    {({ name, of }) => (
      <Chip
        icon={of[1] ? "folder" : of[0].brief ? "file" : "clip"}
        note={of[1] && many(of.length, "file")}
        words={{ remove: `Leave out ${name}` }}
        onRemove={() => p.onPut({ files: p.of.files.filter((x) => !of.includes(x)) })}
      >
        <span>{name}</span>
      </Chip>
    )}
  </For>
);
export const Briefs = (p: Of) => (
  <>
    <Chosen {...p} which={(c) => !!c.brief} />
    <Choose {...p} briefs />
  </>
);
/** The files and links that go with it, and the ways to add more unless they're somewhere else already. Briefs are among
 *  them where nothing else asks for those. */
export const Footage = (p: Of & { form: Question[]; only?: boolean }) => (
  <>
    <Chosen {...p} which={(c) => !c.brief || !p.form.some((q) => q.kind === "briefs")} />
    <For each={p.of.links}>
      {(l) => (
        <Chip
          icon="folder"
          note={l.says}
          words={{ remove: `Leave out ${l.name}` }}
          onRemove={() => p.onPut({ links: p.of.links.filter((x) => x !== l) })}
        >
          <span>{l.name}</span>
        </Chip>
      )}
    </For>
    <Show when={!p.only}>
      <Choose {...p} />
      <AddFiles {...p} />
      <Show when={here().apps}>
        <ByLink
          onLink={({ name, link, files, size }) =>
            p.onPut({
              links: [
                ...p.of.links.filter((x) => x.link !== link),
                { name, link, says: `${many(files.length, "file")}, ${bytes(size)}` },
              ],
            })
          }
        />
      </Show>
    </Show>
  </>
);
/** Who it could be for: the space's own identities, or anybody's while it has none. */
const who = (space: Space) => {
  const own = whose(space);
  return own.length ? buyers().filter((i) => own.includes(i.name)) : buyers();
};
export const asksWho = (space: Space) => who(space).length > 1;
export const Who = (p: Of) => (
  <fieldset class="chips">
    <legend>Who it’s for</legend>
    <For each={who(p.space)}>
      {(i) => (
        <Chip value={p.of.identity === i.name} onChange={() => p.onPut({ identity: i.name })}>
          {i.title}
        </Chip>
      )}
    </For>
  </fieldset>
);
/** What answers one question, by its kind. Somebody outside gives a link to their files, since they've no space here. */
export function Answer(p: Of & { q: Question; form: Question[]; guest?: boolean }) {
  const { q } = p,
    is = () => p.of.said[q.name] ?? q.usual ?? "",
    put = (v: string) => p.onPut({ said: { ...p.of.said, [q.name]: v } }),
    lines = {
      autocomplete: "off",
      required: q.needed,
      onInput: (e: { currentTarget: { value: string } }) => put(e.currentTarget.value),
    } as const;
  // they've no space here to choose a brief from
  if (q.kind === "briefs" && p.guest) return null;
  if (q.kind === "one" || q.kind === "briefs" || (q.kind === "files" && !p.guest))
    return (
      <fieldset class="chips">
        <legend>
          {q.name}
          {q.needed && <small>{uiText("Must have")}</small>}
        </legend>
        {q.kind === "one" ? (
          <For each={q.of}>
            {(v) => (
              <Chip value={is() === v} onChange={() => put(is() === v ? (q.usual ?? "") : v)}>
                {SIZES[v] && <i style={{ "aspect-ratio": v.replace(":", " / ") }} />}
                {v}
              </Chip>
            )}
          </For>
        ) : q.kind === "briefs" ? (
          <Briefs {...p} />
        ) : (
          <Footage {...p} />
        )}
        {q.says && <small>{q.says}</small>}
      </fieldset>
    );
  return (
    <Field label={q.name} required={q.needed}>
      {q.kind === "date" ? (
        <input {...lines} type="date" value={is()} />
      ) : q.kind === "short" || q.kind === "files" ? (
        <input
          {...lines}
          placeholder={q.kind === "files" ? "A link to the folder" : q.says}
          value={is()}
        />
      ) : (
        <textarea {...lines} rows="3" placeholder={q.says} value={is()} />
      )}
    </Field>
  );
}

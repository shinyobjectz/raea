// What's shown of each part, with the props that can be tried beside it. The pictures and the campaign are made up.
import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import type { Standing } from "../core/arrange.ts";
import { clock } from "../core/clock.ts";
import { ICONS } from "../core/icons.ts";
import { Bars, Meter } from "../solid/bars.tsx";
import { Button, type ButtonProps, Dot, IconButton } from "../solid/button.tsx";
import { Canvas } from "../solid/canvas.tsx";
import { Card, type CardProps, Cards } from "../solid/card.tsx";
import { Chip, type ChipProps } from "../solid/chip.tsx";
import { Answer, Comment, Comments } from "../solid/comment.tsx";
import { Compare } from "../solid/compare.tsx";
import { Ask, Dialog } from "../solid/dialog.tsx";
import { Divider } from "../solid/divider.tsx";
import { Dots } from "../solid/dots.tsx";
import { Dropzone, FileButton } from "../solid/dropzone.tsx";
import { Empty } from "../solid/empty.tsx";
import { Face, Faces } from "../solid/face.tsx";
import { Field, Input } from "../solid/field.tsx";
import { Icon, type IconProps } from "../solid/icon.tsx";
import { Logo } from "../solid/logo.tsx";
import { type Ink, Marks, Markup } from "../solid/markup.tsx";
import { Matrix, type View } from "../solid/matrix.tsx";
import { menu } from "../solid/menu.tsx";
import { Picture } from "../solid/picture.tsx";
import { type Part, Player } from "../solid/player.tsx";
import { Popover } from "../solid/popover.tsx";
import { Rail } from "../solid/rail.tsx";
import { Row, Rows } from "../solid/row.tsx";
import { Say, type SayProps } from "../solid/say.tsx";
import { Search } from "../solid/search.tsx";
import { Section } from "../solid/section.tsx";
import { Segment } from "../solid/segment.tsx";
import { Stat, type StatProps, Stats } from "../solid/stat.tsx";
import { Stories, Story, StoryButton, type StoryProps } from "../solid/stories.tsx";
import { Switch } from "../solid/switch.tsx";
import { Tag, type TagProps, Tags } from "../solid/tag.tsx";
import { Thumb, type ThumbProps } from "../solid/thumb.tsx";
import { Timeline, TimelineEntry, TimelineLine } from "../solid/timeline.tsx";
import { toast } from "../solid/toast.tsx";
import { Top } from "../solid/top.tsx";
import { Viewer } from "../solid/viewer.tsx";

/** What a prop is while nobody has tried another. */
type Tries = Record<string, string | number | boolean | undefined>;
export type Demo = { tries: Tries; is: (p: () => Tries) => JSX.Element };
const demo = <T extends object>(tries: T, is: (p: () => T) => JSX.Element) =>
    ({ tries, is }) as unknown as Demo,
  plain = (is: () => JSX.Element) => demo({}, is);

const still = (name: string) => `/images/${name}.webp`,
  FILES: Record<string, string> = { Fizz: "fizz", Pool: "pool", Sip: "sip", Ice: "ice" },
  SOLA =
    'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="%23ef3e0a"/><circle cx="32" cy="32" r="15" fill="%23fdf3d0"/></svg>',
  WORD =
    'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="160" height="60" viewBox="0 0 160 60"><path d="M10 50V10l30 40V10M60 10h30M75 10v40M110 50l20-40 20 40" fill="none" stroke="%231d5fd1" stroke-width="8"/></svg>',
  STANDS: Standing[] = ["approved", "review", "changes", "review", "approved", "changing"],
  items = ["6 sec", "15 sec"].flatMap((length) =>
    ["432x768", "576x576", "768x432"].flatMap((size) =>
      Object.keys(FILES).map((opening, i) => ({
        id: `${FILES[opening]}-${length.split(" ")[0]}-${size}`,
        factors: { opening, length, size },
        still: still(FILES[opening]),
        standing: STANDS[(i + size.length + (length === "6 sec" ? 0 : 3) + +size[0]) % 6],
      })),
    ),
  ),
  nothing = { off: [], hidden: {} };

function Versions(p: { alone?: boolean }) {
  const [group, setGroup] = createSignal<Record<string, string> | undefined>({ opening: "Pool" }),
    [open, setOpen] = createSignal("pool-15-432x768"),
    [view, setView] = createSignal<View>(nothing),
    Grid = () => (
      <Matrix
        items={items}
        value={group()}
        onChange={setGroup}
        view={view()}
        onView={setView}
        current={open()}
        onOpen={setOpen}
      />
    );
  return (
    <Show when={!p.alone} fallback={<Grid />}>
      <div class="beside">
        <Grid />
        <div class="shown">
          <video
            src={`/images/cuts/${open()}.mp4`}
            autoplay
            muted
            loop
            playsinline
            aria-label="The version that's open"
          />
        </div>
      </div>
    </Show>
  );
}
type Note = { id: number; who: string; at: number; text: string; ink?: Ink; answer?: string };
function Said() {
  const [now, setNow] = createSignal(0),
    [part, setPart] = createSignal<Part | undefined>(),
    [notes, setNotes] = createSignal<Note[]>([
      { id: 1, who: "Maya", at: 1.2, text: "Keep her sunglasses in the crop." },
      {
        id: 2,
        who: "Jon",
        at: 4,
        text: "Can the logo stay up a second longer?",
        answer: "kept it up for 2 seconds.",
      },
    ]),
    show = (id: number) => setNow(notes().find((n) => n.id === id)!.at),
    here = () => notes().find((n) => Math.abs(n.at - now()) < 0.2);
  return (
    <div class="narrow">
      <Player
        src="/images/cuts/sip-15-768x432.mp4"
        ratio={16 / 9}
        value={now()}
        onChange={setNow}
        marks={notes()}
        onMark={show}
        part={part()}
        onPart={setPart}
      >
        {(ratio) => (
          <>
            <Show when={!part() && here()?.ink}>{(ink) => <Marks ink={ink()} />}</Show>
            <Show when={part()}>
              {(of) => (
                <Markup
                  ratio={ratio}
                  placeholder={`Comment at ${clock(of()[0])}`}
                  onSend={(text, ink) => {
                    const at = of()[0];
                    setNotes((l) =>
                      [...l, { id: Date.now(), who: "You", at, text, ink }].sort(
                        (a, b) => a.at - b.at,
                      ),
                    );
                    setPart();
                  }}
                />
              )}
            </Show>
          </>
        )}
      </Player>
      <Comments>
        <For each={notes()}>
          {(n) => (
            <li>
              <Comment
                who={{ name: n.who }}
                text={n.text}
                tags={<small>{clock(n.at)}</small>}
                done={!!n.answer}
                active={here()?.id === n.id}
                onOpen={() => show(n.id)}
              />
              {n.answer && <Answer who={{ name: "Ana" }}>{n.answer}</Answer>}
            </li>
          )}
        </For>
      </Comments>
    </div>
  );
}
function Drawn() {
  const [ink, setInk] = createSignal<Ink>(),
    [text, setText] = createSignal("");
  return (
    <div class="narrow" data-small>
      <div class="framed">
        <img src={still("sip")} alt="Somebody drinking from a can" />
        <Show
          when={ink()}
          fallback={
            <Markup
              ratio={1}
              placeholder="Draw on it, and say what should change"
              onSend={(text, ink) => {
                setText(text);
                setInk(ink);
                return true;
              }}
            />
          }
        >
          {(ink) => <Marks ink={ink()} />}
        </Show>
      </div>
      <Show when={ink()}>
        <Row title={text()} note="What you drew stays where you put it">
          <Button onClick={() => setInk()}>Draw again</Button>
        </Row>
      </Show>
    </div>
  );
}
const CUTS = ["sip", "pool", "fizz", "ice", "crackli"].map((id, i) => ({
  id,
  title: ["First sip", "By the pool", "Crack it open", "On ice", "No more boring eggs"][i],
}));
function Seen() {
  const [value, setValue] = createSignal<(typeof CUTS)[number]>();
  return (
    <>
      <Cards style={{ "--least": "96px" }}>
        <For each={CUTS}>
          {(x) => (
            <Card title={x.title} kind="tall" onOpen={() => setValue(x)}>
              <img src={still(x.id)} alt="" />
            </Card>
          )}
        </For>
      </Cards>
      <Show when={value()}>
        {(x) => (
          <Viewer
            label={x().title}
            items={CUTS}
            value={x()}
            onChange={setValue}
            onClose={() => setValue()}
            media={(x) => <img src={still(x.id)} alt="" />}
            foot={<Button kind="main">Approve</Button>}
          >
            <Section title={x().title}>
              <p>What's known of it goes here: where it ran, how it did, who said what.</p>
              <p>
                <Tags
                  items={[
                    { id: "a", label: "15 sec", tone: 1 },
                    { id: "b", label: "9:16", tone: 3 },
                  ]}
                />
              </p>
            </Section>
          </Viewer>
        )}
      </Show>
    </>
  );
}
const ACTS = [
  { id: "1", day: "Today", what: "approved 10 versions", at: "10:24", still: "sip" },
  { id: "2", day: "Today", what: "asked for a shorter opening", at: "9:12", still: "pool" },
  { id: "3", day: "Yesterday", what: "added 24 versions", at: "16:40", still: "fizz" },
];
const STEPS = ["The hook", "The can", "First sip", "The offer"];
function Steps(p: { picking?: boolean }) {
  const [on, setOn] = createSignal("The hook");
  return (
    <div class="held">
      <Canvas
        width={760}
        height={240}
        picking={p.picking}
        onPick={setOn}
        onBox={(b) => toast(`A box, ${Math.round(b.width)} by ${Math.round(b.height)}`)}
      >
        <For each={STEPS}>
          {(s, i) => (
            <div
              data-part={s}
              class="step"
              aria-current={on() === s ? "true" : undefined}
              style={{ left: `${40 + i() * 180}px`, top: `${i() % 2 ? 120 : 48}px` }}
            >
              {s}
            </div>
          )}
        </For>
      </Canvas>
    </div>
  );
}
function Panels(p: { least?: number }) {
  const [width, setWidth] = createSignal(180);
  return (
    <div class="panels" style={{ "--width": `${width()}px` }}>
      <p>The video</p>
      <div>
        <Divider
          label="Width of the comments"
          sizes={[undefined, width()]}
          least={p.least}
          onChange={([, w]) => setWidth(Math.min(w!, 400))}
          onReset={() => setWidth(180)}
        />
        <p>The comments: {width()} px</p>
      </div>
    </div>
  );
}
function Asked(p: { wide?: boolean }) {
  const [open, setOpen] = createSignal<"ask" | "plain">();
  return (
    <div class="inline">
      <Button onClick={() => setOpen("ask")}>New project</Button>
      <Button onClick={() => setOpen("plain")}>Something to read</Button>
      <Show when={open() === "ask"}>
        <Ask
          title="New project"
          submit="Create"
          wide={p.wide}
          onClose={() => setOpen()}
          onSubmit={(given) => {
            toast(`Made “${given.get("name")}”`);
            return true;
          }}
        >
          <Field label="Name">
            <Input name="name" required />
          </Field>
        </Ask>
      </Show>
      <Show when={open() === "plain"}>
        <Dialog label="About this" wide={p.wide} onClose={() => setOpen()}>
          <Section title="About this">
            <p>Escape, the cross and a press beside it all close it.</p>
          </Section>
        </Dialog>
      </Show>
    </div>
  );
}
const more = (e: MouseEvent) =>
  menu(e, [
    [
      { label: "Rename", icon: "pencil", onPick: () => toast("Renamed") },
      { label: "Copy the link", icon: "copy", hint: "⌘C", onPick: () => toast("Link copied") },
    ],
    [
      {
        label: "Delete",
        icon: "trash",
        danger: true,
        onPick: () => toast("Deleted “Summer cut”", { undo: () => toast("It’s back") }),
      },
    ],
  ]);
/** A value that's kept here, for a part that keeps none. */
const kept = <T,>(is: T, draw: (value: () => T, set: (to: T) => void) => JSX.Element) => {
  const Kept = () => {
    const [value, set] = createSignal<{ is: T }>({ is });
    return draw(
      () => value().is,
      (to) => set({ is: to }),
    );
  };
  return <Kept />;
};

export const demos: Record<string, Demo> = {
  matrix: plain(() => <Versions />),
  player: plain(() => <Said />),
  markup: plain(() => <Drawn />),
  comment: demo({ done: false, active: false, still: true }, (p) => (
    <div class="narrow">
      <Comments>
        <li>
          <Comment
            who={{ name: "Maya", photo: still("sip") }}
            text="Keep her sunglasses in the crop."
            tags={<small>0:01</small>}
            still={p().still ? still("sip") : undefined}
            done={p().done}
            active={p().active}
          >
            <IconButton icon="more" label="More" onClick={more} />
          </Comment>
        </li>
        <li>
          <Comment
            who={{ name: "Jon" }}
            text="Can the logo stay up a second longer?"
            tags={<small>All 9:16</small>}
            done
          />
          <Answer who={{ name: "Ana" }}>kept it up for 2 seconds.</Answer>
        </li>
      </Comments>
    </div>
  )),
  stories: demo<Pick<StoryProps, "note" | "tone" | "busy" | "reads" | "unread">>(
    { note: "8 to review", tone: "you", reads: "", unread: "", busy: false },
    (p) => (
      <Stories aria-label="Projects">
        <Story
          title="Sola summer"
          {...p()}
          still={p().busy ? undefined : still("sip")}
          video="/images/cuts/sip-6-432x768.mp4"
          lead={<Logo src={SOLA} />}
          progress={{ approved: 8, review: 8, changes: 4, changing: 4 }}
        />
        <Story
          title="Crackli launch"
          still={still("crackli")}
          note="Needs changes"
          tone="soon"
          progress={{ approved: 2, changes: 1 }}
        />
        <Story
          title="By the pool"
          still={still("pool")}
          video="/images/cuts/pool-6-432x768.mp4"
          note="Approved"
          tone="good"
        />
        <Story title="On ice" note="Being made" busy />
        <StoryButton title="New project" icon="plus" stills={["fizz", "ice"].map(still)} />
      </Stories>
    ),
  ),
  timeline: demo({ most: 3 }, (p) => (
    <div class="narrow" data-small>
      <Timeline label="Activity" items={ACTS} most={p().most}>
        {(x) => (
          <TimelineEntry
            title="Sola summer"
            lead={<Thumb src={still(x().still)} />}
            onOpen={() => {}}
          >
            <TimelineLine lead={<Face />} note={x().at}>
              Maya {x().what}
            </TimelineLine>
          </TimelineEntry>
        )}
      </Timeline>
    </div>
  )),
  viewer: plain(() => <Seen />),
  compare: demo({ value: 50 }, (p) => {
    const [at, setAt] = createSignal(() => p().value);
    return (
      <div class="narrow">
        <Compare
          before="/components/before.jpg"
          after="/components/after.jpg"
          value={at()}
          onChange={setAt}
        />
      </div>
    );
  }),

  stat: demo<Pick<StatProps, "says" | "label" | "icon" | "tone">>(
    { says: "2.4M", label: "views", icon: "eye", tone: "good" },
    (p) => (
      <div class="narrow">
        <Stats>
          <Stat {...p()} onOpen={() => toast("Opened")} />
          <Stat says="118" label="comments" icon="comments" />
          <Stat says="3.2%" label="kept watching" icon="fall" tone="bad" />
        </Stats>
        <p>
          It reached <Stat {...p()} /> in a week.
        </p>
      </div>
    ),
  ),
  bars: demo({ full: 5, dim: true }, (p) => (
    <div class="narrow">
      <Bars
        full={p().full}
        items={[
          { id: "a", label: "First sip", value: 4.1, says: "4.1%" },
          { id: "b", label: "Crack it open", value: 3.3, says: "3.3%" },
          { id: "c", label: "On ice", value: 1.2, says: "1.2%", dim: p().dim },
        ]}
        onOpen={() => toast("Opened")}
      />
      <Meter
        parts={[{ value: 8, tone: "good" }, { value: 4, tone: "soon" }, { value: 4 }]}
        full={24}
        label="8 of 24 approved"
      />
    </div>
  )),
  dots: plain(() => (
    <Dots
      style={{ "padding-right": "48px" }}
      rows={[
        {
          id: "a",
          title: "Shorts",
          note: "14 posts",
          items: [
            ...[0.3, 0.5, 0.7, 0.8, 0.9, 1, 1.1, 1.3, 1.6, 2.2, 3.1].map((value, i) => ({
              id: `a${i}`,
              value,
              label: `Post ${i + 1}`,
            })),
            { id: "x", value: 4.5, label: "Pool", still: still("pool"), named: true },
            {
              id: "y",
              value: 22,
              label: "First sip",
              still: still("sip"),
              named: true,
              tone: "good" as const,
            },
          ],
        },
        {
          id: "b",
          title: "Reels",
          note: "8 posts",
          items: [0.4, 0.8, 1, 1.2, 1.9, 2.6, 4].map((value, i) => ({
            id: `b${i}`,
            value,
            label: `Post ${i + 1}`,
          })),
        },
      ]}
      onOpen={() => toast("Opened")}
    />
  )),

  button: demo<Pick<ButtonProps, "children" | "kind" | "icon" | "busy" | "disabled">>(
    { children: "Send for review", kind: "main", icon: "send", busy: false, disabled: false },
    (p) => (
      <div class="inline">
        <Button {...p()} onClick={() => toast("Sent")} />
        <Button icon="download">Download</Button>
        <Button kind="ghost">Not now</Button>
        <IconButton icon="comments" label="Comments">
          <Dot count={3} />
        </IconButton>
      </div>
    ),
  ),
  chip: demo<Pick<ChipProps, "icon" | "note">>({ icon: undefined, note: "8" }, (p) =>
    kept(["9:16"], (on, set) => (
      <div class="inline">
        <For each={["9:16", "1:1", "16:9"]}>
          {(x) => (
            <Chip
              {...p()}
              value={on().includes(x)}
              onChange={(is) => set(is ? [...on(), x] : on().filter((y) => y !== x))}
            >
              {x}
            </Chip>
          )}
        </For>
        <Chip icon="user" onRemove={() => toast("Took Maya off")}>
          Maya
        </Chip>
      </div>
    )),
  ),
  segment: plain(() =>
    kept("open", (value, set) => (
      <Segment
        label="What to show"
        items={[
          { id: "open", label: "To review", count: 8 },
          { id: "done", label: "Approved", icon: "check" },
        ]}
        value={value()}
        onChange={set}
      />
    )),
  ),
  switch: demo({ disabled: false }, (p) =>
    kept(true, (value, set) => (
      <div class="narrow" data-small>
        <Rows>
          <Row title="Tell me by email" note="When somebody comments" control>
            <Switch value={value()} onChange={set} disabled={p().disabled} />
          </Row>
        </Rows>
      </div>
    )),
  ),
  field: demo({ label: "Name of the campaign", required: true, error: "" }, (p) =>
    kept("Sola summer", (value, set) => (
      <div class="narrow stack" data-small>
        <Field {...p()}>
          <Input value={value()} onChange={set} />
        </Field>
        <Field label="Where it runs">
          <select>
            <option>TikTok</option>
            <option>Instagram</option>
          </select>
        </Field>
        <Field label="What should change">
          <Input rows={3} placeholder="Open on the can, and hold the logo longer" />
        </Field>
      </div>
    )),
  ),
  search: demo({ label: "Search the projects", folds: false }, (p) =>
    kept("", (text, set) => {
      const found = () => CUTS.filter((x) => x.title.toLowerCase().includes(text().toLowerCase()));
      return (
        <div class="narrow stack" data-small>
          <Search {...p()} value={text()} onChange={set} />
          <Rows>
            <For each={found()}>
              {(x) => <Row title={x.title} lead={<Thumb src={still(x.id)} size={32} />} />}
            </For>
          </Rows>
          <Show when={!found().length}>
            <Empty action={<Button onClick={() => set("")}>Show all of them</Button>}>
              Nothing is called that.
            </Empty>
          </Show>
        </div>
      );
    }),
  ),
  say: demo<Pick<SayProps, "placeholder" | "icon" | "allowEmpty">>(
    { placeholder: "Reply to Maya", icon: "send", allowEmpty: false },
    (p) => (
      <div class="narrow" data-small>
        <Say
          {...p()}
          label="Reply"
          lead={<Face />}
          onSend={(text) => {
            toast(text ? `You said “${text}”` : "You said nothing");
            return true;
          }}
        />
      </div>
    ),
  ),
  picture: demo({ round: false, size: 96 }, (p) => (
    <div class="inline">
      <Picture {...p()} label="Choose a picture" />
      <Picture {...p()} label="Choose another" src={p().round ? still("sip") : SOLA} />
    </div>
  )),
  dropzone: plain(() =>
    kept([] as string[], (names, set) => {
      const add = (files: File[]) => set([...names(), ...files.map((f) => f.name)]);
      return (
        <div class="narrow" data-small>
          <Dropzone onFiles={add}>
            <Empty
              lead={<Icon name="image" />}
              action={
                <FileButton icon="plus" multiple onFiles={add}>
                  Add files
                </FileButton>
              }
            >
              {names().join(", ") || "Drop pictures and videos here. They stay on this page."}
            </Empty>
          </Dropzone>
        </div>
      );
    }),
  ),

  icon: demo<Pick<IconProps, "name">>({ name: "clapper" }, (p) => (
    <div class="icons">
      <Icon name={p().name} style={{ width: "64px", height: "64px", "grid-column": "1 / -1" }} />
      <For each={Object.keys(ICONS) as (keyof typeof ICONS)[]}>
        {(name) => (
          <span data-tip={name}>
            <Icon name={name} />
          </span>
        )}
      </For>
    </div>
  )),
  tag: demo<Pick<TagProps, "tone" | "children">>({ children: "To review", tone: "you" }, (p) => (
    <div class="stack">
      <div class="inline">
        <Tag {...p()} />
        <Tag tone="good">Approved</Tag>
        <Tag tone="soon">Needs changes</Tag>
        <Tag tone="calm">Being made</Tag>
      </div>
      <div class="inline">
        <For each={["Opening", "Length", "Size", "Offer", "Voice", "Music"]}>
          {(x, i) => <Tag tone={i()}>{x}</Tag>}
        </For>
      </div>
    </div>
  )),
  face: demo({ size: 48 }, (p) => (
    <div class="inline">
      <Face photo={still("sip")} size={p().size} label="Maya" />
      <Face size={p().size} />
      <Faces items={["sip", "retriever", ""].map((id) => ({ id, photo: id && still(id) }))} />
    </div>
  )),
  logo: demo({ size: 56, name: "Sola" }, (p) => (
    <div class="inline">
      <Logo src={SOLA} size={p().size} />
      <Logo src={WORD} size={p().size} />
      <Logo {...p()} />
    </div>
  )),
  thumb: demo<Pick<ThumbProps, "size" | "icon">>({ size: 64, icon: "clapper" }, (p) => (
    <div class="inline">
      <Thumb src={still("sip")} size={p().size} />
      <Thumb {...p()} />
    </div>
  )),

  top: demo({ title: "January campaign", tabs: true }, (p) =>
    kept("versions", (value, set) => (
      <Top
        title={p().title}
        lead={<Logo src={SOLA} />}
        onBack={() => toast("Back")}
        tabs={
          p().tabs ? (
            <Segment
              label="View"
              items={[
                { id: "versions", label: "Versions" },
                { id: "report", label: "Report" },
              ]}
              value={value()}
              onChange={set}
            />
          ) : undefined
        }
      >
        <Button icon="share">Share</Button>
        <Button kind="main">Approve all</Button>
      </Top>
    )),
  ),
  section: demo({ title: "Waiting for you", count: 2 }, (p) => (
    <div class="narrow" data-small>
      <Section {...p()}>
        <Rows>
          <Row title="Sola summer" note="8 versions" />
          <Row title="Crackli launch" note="3 versions" />
        </Rows>
      </Section>
    </div>
  )),
  row: demo({ title: "Sola summer", note: "Added today" }, (p) => (
    <div class="narrow" data-small>
      <Rows>
        <Row {...p()} lead={<Thumb src={still("sip")} />} onOpen={() => toast("Opened")}>
          <IconButton icon="more" label="More" onClick={more} />
        </Row>
        <Row title="Crackli launch" lead={<Thumb src={still("crackli")} />} note="Added Monday">
          <Tag tone="soon">Needs changes</Tag>
        </Row>
      </Rows>
    </div>
  )),
  card: demo<Pick<CardProps, "kind" | "note">>({ kind: "tall", note: "Fri" }, (p) =>
    kept(["sip"], (on, set) => (
      <Cards style={{ "--least": "144px" }}>
        <For each={CUTS.slice(0, 4)}>
          {(x) => (
            <Card
              {...p()}
              title={x.title}
              value={on().includes(x.id)}
              onChange={(is) => set(is ? [...on(), x.id] : on().filter((y) => y !== x.id))}
            >
              {p().kind === "tall" ? <img src={still(x.id)} alt="" /> : <Logo src={still(x.id)} />}
            </Card>
          )}
        </For>
      </Cards>
    )),
  ),
  rail: demo({ title: "More like this" }, (p) => (
    <Rail {...p()} count={6}>
      <For each={["sip", "pool", "fizz", "ice", "crackli", "retriever"]}>
        {(id, i) => (
          <Card title={CUTS[i()]?.title ?? "Good dog"} kind="tall">
            <img src={still(id)} alt="" />
          </Card>
        )}
      </For>
    </Rail>
  )),
  canvas: demo({ picking: false }, (p) => <Steps {...p()} />),
  divider: demo({ least: 120 }, (p) => <Panels {...p()} />),
  empty: plain(() => (
    <Empty
      lead={<Icon name="folder" />}
      action={
        <Button kind="main" icon="plus">
          New project
        </Button>
      }
    >
      A project keeps every version of a video, with what people said of it.
    </Empty>
  )),

  popover: plain(() => (
    <Popover
      button={(id) => (
        <Button icon="share" popovertarget={id}>
          Share
        </Button>
      )}
    >
      <div class="stack">
        <p>Anyone with the link can comment.</p>
        <Button kind="main" icon="copy" onClick={() => toast("Link copied")}>
          Copy the link
        </Button>
      </div>
    </Popover>
  )),
  menu: plain(() => (
    // biome-ignore lint/a11y: the button in it does the same
    <div class="inline" onContextMenu={more}>
      <Button onClick={more} icon="more">
        More
      </Button>
      <small>Or right-click here</small>
    </div>
  )),
  dialog: demo({ wide: false }, (p) => <Asked wide={p().wide} />),
  toast: demo(
    { says: "Deleted “Summer cut”", tone: undefined as "bad" | undefined, undo: true },
    (p) => (
      <Button
        onClick={() => {
          const { says, tone, undo } = p();
          toast(says, { tone, undo: undo ? () => toast("It’s back") : undefined });
        }}
      >
        Do something
      </Button>
    ),
  ),
  tooltip: plain(() => (
    <div class="inline">
      <IconButton icon="download" label="Download" kind="solid" />
      <span
        data-tip="First sip"
        data-pic={still("sip")}
        data-tags='[[0,"Length","15 sec"],[3,"Size","9:16"]]'
      >
        <Thumb src={still("sip")} />
      </span>
      <small>Point at one of them</small>
    </div>
  )),
};

/** A few parts together, for the page about brands. */
export const Together = () =>
  kept("open", (value, set) => (
    <div class="stack">
      <div class="inline">
        <Button kind="main" icon="send">
          Send
        </Button>
        <Button>Later</Button>
        <Segment
          label="What to show"
          items={[
            { id: "open", label: "Open" },
            { id: "done", label: "Done" },
          ]}
          value={value()}
          onChange={set}
        />
      </div>
      <Rows>
        <Row title="Sola summer" note="Added today" lead={<Thumb src={still("sip")} />}>
          <Tag tone="you">To review</Tag>
        </Row>
        <Row title="Tell me by email" control>
          <Switch value={value() === "open"} onChange={(on) => set(on ? "open" : "done")} />
        </Row>
      </Rows>
      <Field label="Name">
        <Input value="January campaign" />
      </Field>
      <Say label="Reply to Maya" lead={<Face />} onSend={() => true} />
    </div>
  ));

/** Smaller ones, for the front page. */
export const tiles: Record<string, () => JSX.Element> = {
  matrix: () => <Versions alone />,
};

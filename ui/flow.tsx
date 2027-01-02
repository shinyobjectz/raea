// The workspace's engine, drawn: what can be asked for, and the workflow each goes through to being done. Press a part to read it, and
// change it by hand or by saying what should be different.
import { uiText } from "./lang.ts";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { Product, Step } from "../sdk/edit/steps.ts";
import type { Question } from "../sdk/edit/form.ts";
import {
  ask,
  busy,
  file,
  free,
  here,
  lately,
  listed,
  type Loaded,
  load,
  say,
  stop,
  write,
  there,
  tools,
  typed,
  workOn,
} from "./api.ts";
import { joined, flipped } from "./arrange.ts";
import { go, logo } from "./main.tsx";
import { appsFor } from "./market.tsx";
import {
  act,
  AppLogo,
  away,
  Button,
  Canvas,
  Cat,
  Chip,
  Face,
  Field,
  Icon,
  IconButton,
  type IconName,
  Input,
  Listed,
  Logo,
  menu,
  type MenuItem,
  None,
  onKeys,
  person,
  Photo,
  Row,
  Rows,
  Say,
  Section,
  Switch,
  Top,
  Words,
  put as putIn,
} from "./parts.tsx";
import { Look } from "./subject.tsx";
import { Lead, One, says, Starts } from "./starts.tsx";
import { type Way, withWays } from "../sdk/edit/ways.ts";
import { IDEATE, named, NEW, type Row as Outcome, type Spot, tree } from "./tree.ts";

/** What a product's line can be. It says which product, and nothing else. */
const HUES: Record<string, string> = {
  orange: "#f08a2c",
  pink: "#e8487f",
  purple: "#8b5cf0",
  blue: "#4472ff",
  teal: "#1b9fb0",
  green: "#1fa971",
  red: "#de3d47",
  brown: "#b5764c",
  slate: "#64809c",
};
export const hue = (p?: Product) => HUES[p?.color ?? ""] ?? HUES.slate;
const picture = (of: "products" | "steps", f?: string) => f && file("workflow", of, f);
export const cover = (p: Product) => picture("products", p.picture);
/** What kind of thing a project is. */
export const productOf = (l: { stage: { product?: string } }) =>
  here().products.find((x) => x.name === l.stage.product);
/** Whose turn a step is, as a picture. */
export const Whose = (p: { step: Step }) => (
  <Show
    when={!["client", "send", "raea"].includes(p.step.by)}
    fallback={
      <Photo>
        <Icon name={p.step.by === "send" ? "send" : p.step.by === "client" ? "eye" : "start"} />
      </Photo>
    }
  >
    <Face who={p.step.by} />
  </Show>
);
export const whose = (s: Step) =>
  s.by === "client"
    ? "whoever it’s for"
    : s.by === "send"
      ? "sent"
      : s.by === "raea"
        ? "raea"
        : person(s.by).name;

const KINDS: Record<Question["kind"], [string, IconName]> = {
  long: ["Some words", "file"],
  short: ["A line", "pencil"],
  one: ["One of a few", "layers"],
  files: ["Files", "clip"],
  briefs: ["Earlier briefs", "file"],
  date: ["A day", "calendar"],
  accounts: ["Accounts to look at", "eye"],
};
const line = (q: Question) => {
  const about = [
    q.kind === "one" ? q.of.join(" | ") : q.kind,
    q.needed && "needed",
    q.usual && `usually ${q.usual}`,
  ].filter(Boolean);
  return `- ${q.name.replace(/[()]/g, "")} (${about.join(", ")})${q.says ? `: ${q.says}` : ""}`;
};

/** `fresh` is on the way here from a new project that nothing fits: it asks for something new to make. */
export function Engine(p: { fresh?: boolean }) {
  let field!: HTMLInputElement;
  // the page comes once everything on it has been read, so not before then
  onSettled(() => {
    if (p.fresh) field.focus();
  });
  const flow = () => ({
      products: there(here().products),
      steps: here().steps,
    }),
    starts = () => there(here().starts),
    drawn = createMemo(() => tree(flow(), starts())),
    // what's different since it was last drawn lights up for a moment
    was = new Map<string, string>(),
    fresh = createMemo(() => {
      const first = !was.size,
        l = drawn().spots.filter((s) => {
          const is = JSON.stringify([s.product, s.step, s.start, s.rows, s.on]),
            had = was.get(s.id);
          was.set(s.id, is);
          return !first && had !== is;
        });
      return l.map((s) => s.id);
    }),
    // what the next wish is about: parts that were pressed, or that a box was drawn around
    [pointing, setPointing] = createSignal(false),
    [picks, setPicks] = createSignal<string[]>([]),
    parts = () => picks().map((id) => ({ id, ...named(drawn(), id) })),
    flip = (id: string) => setPicks((l) => flipped(l, id)),
    quit = () => {
      setPicks([]);
      setPointing(false);
    },
    [open, setOpen] = createSignal<string>(),
    [edit, setEdit] = createSignal(false),
    // what's open is a card, or a row of one
    at = () => drawn().spots.find((s) => s.id === open() || s.rows.some((r) => r.id === open())),
    start = () => starts().find((s) => `start/${s.name}` === open()),
    all = createMemo(() => load(there(here().spaces))),
    // where each project is, for the ones that are still going
    on = (s: Spot) =>
      s.step
        ? all().filter((l) => !l.project.archived && l.stage.product && l.stage.at === s.id)
        : [],
    lit = (l: string[]) => !at() || at()!.on.some((p) => l.includes(p)),
    job = () => here().jobs.find((j) => j.args[0] === "workflow"),
    pick = (id: string) => {
      setEdit(false);
      setOpen(open() === id ? undefined : id);
    };
  const add = async (kind: "products" | "steps", title: string, more = "") => {
    const name = free(title, here()[kind]);
    await write(`---\nname: ${title}\n${more}---\n`, "workflow", kind, `${name}.md`);
    return name;
  };
  onKeys((e) => {
    if (e.key !== "Escape" || (e.target as Element).closest("input, textarea, [popover]")) return;
    if (pointing() || picks().length) quit();
    else setOpen();
  });
  return (
    <div class="flow">
      <Top title={uiText("Engine")}>
        <Button
          icon="plus"
          onClick={() =>
            void act(
              add("products", "New product", "color: slate\n").then((n) => {
                setOpen(`product/${n}`);
                setEdit(true);
              }),
            )
          }
        >
          New product
        </Button>
      </Top>
      {flow().products.length ? (
        <Canvas
          width={drawn().w}
          height={drawn().h}
          // the top, what's said at the bottom, and what's open beside it
          clear={{ top: 72, bottom: 104, right: at() && innerWidth >= 1024 ? 416 : 0 }}
          at={at()?.x}
          picking={pointing()}
          onPick={flip}
          onBox={({ x, y, width, height }) => {
            const l = drawn().spots.filter(
              (s) =>
                s.x + s.w / 2 > x && s.x - s.w / 2 < x + width && s.y + s.h > y && s.y < y + height,
            );
            setPicks((had) => [...new Set([...had, ...l.map((s) => s.id)])]);
          }}
        >
          <For each={drawn().groups}>
            {(g) => (
              <section
                style={{ left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px` }}
              >
                {g.name}
              </section>
            )}
          </For>
          <svg width={drawn().w} height={drawn().h} aria-hidden="true">
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 8 8"
                refX="6"
                refY="4"
                markerUnits="userSpaceOnUse"
                markerWidth="11"
                markerHeight="11"
                orient="auto"
              >
                <path d="M1 1 6 4 1 7" />
              </marker>
              <marker
                id="from"
                viewBox="0 0 8 8"
                refX="1"
                refY="4"
                markerUnits="userSpaceOnUse"
                markerWidth="8"
                markerHeight="8"
              >
                <circle cx="4" cy="4" r="3" />
              </marker>
            </defs>
            <For each={drawn().lines}>
              {(l) => (
                <>
                  <path
                    class={{ dim: !lit([l.product]), picked: picks().includes(l.id) }}
                    d={l.d}
                    pathLength="1"
                    stroke={hue(here().products.find((p) => p.name === l.product))}
                  />
                  <path class="reach" d={l.d} data-part={l.id} />
                </>
              )}
            </For>
            <For each={drawn().ways}>
              {(w) => (
                <>
                  <path
                    class={[
                      "way",
                      {
                        dim: at() ? ![w.from, w.to].includes(open()!) : false,
                        picked: picks().includes(w.id),
                      },
                    ]}
                    d={w.d}
                    marker-start="url(#from)"
                    marker-end="url(#arrow)"
                  />
                  <path class="reach" d={w.d} data-part={w.id} />
                </>
              )}
            </For>
          </svg>
          <For each={drawn().spots} keyed={(s) => s.id}>
            {(s) => (
              <button
                type="button"
                class={[
                  "spot card",
                  {
                    dim: !!s().row && !lit(s().on),
                    picked: picks().includes(s().id),
                    fresh: fresh().includes(s().id),
                  },
                ]}
                aria-pressed={open() === s().id ? "true" : "false"}
                data-part={s().id}
                style={{
                  left: `${s().x - s().w / 2}px`,
                  top: `${s().y}px`,
                  width: `${s().w}px`,
                  height: `${s().h}px`,
                  ...(s().product && { "--hue": hue(s().product) }),
                }}
                onClick={(e) => {
                  const row = e.target.closest<HTMLElement>(".outcome.in")?.dataset.part;
                  e.shiftKey ? flip(row ?? s().id) : pick(row ?? s().id);
                }}
              >
                <span class="head across">
                  <Sign of={s()} />
                  <span>
                    <b>{named(drawn(), s().id).says}</b>
                    <Show when={under(s())}>{(u) => <small class="cut">{u()}</small>}</Show>
                  </span>
                  <Show when={s().step?.apps.length && !on(s()).length}>
                    <span class="uses across">
                      <For each={s().step!.apps.slice(0, 3)}>{(a) => <AppLogo of={a} />}</For>
                    </span>
                  </Show>
                  <Show when={on(s()).length}>
                    <span class="cats across">
                      <For each={on(s()).slice(0, 2)}>
                        {(l) => <Cat of={l.id} live={busy(workOn(l.space.name, l.project.name))} />}
                      </For>
                      {on(s()).length > 2 && <small>{on(s()).length}</small>}
                    </span>
                  </Show>
                </span>
                <For each={s().rows}>
                  {(r) => (
                    <span
                      class={["outcome across", r.kind, { picked: picks().includes(r.id) }]}
                      style={{ top: `${r.y}px`, height: `${r.h}px` }}
                      data-part={r.id}
                      data-tip={r.start ? says(r.start) : r.more?.join("\n")}
                    >
                      <Show when={r.start} fallback={<Icon name={OUTCOMES[r.kind]} />}>
                        {(x) => <Lead of={x()} />}
                      </Show>
                      {r.says}
                    </span>
                  )}
                </For>
              </button>
            )}
          </For>
        </Canvas>
      ) : (
        <None>
          Nothing here yet. Say below what you make for people, and what happens on the way, and
          raea draws it.
        </None>
      )}
      <Show when={at()}>
        {(s) => (
          <aside class="panel stack" aria-label={at() && named(drawn(), open()!).says}>
            <span class="does">
              <Show when={!start() && (s().product ?? s().step)}>
                <IconButton
                  icon={edit() ? "check" : "pencil"}
                  label={edit() ? uiText("Done") : "Change it"}
                  value={edit()}
                  onClick={() => setEdit(!edit())}
                />
              </Show>
              <IconButton icon="close" label={uiText("Close")} onClick={() => setOpen()} />
            </span>
            <Show when={!start() && s().product}>
              {(p) => (
                <Show
                  when={edit()}
                  fallback={<Read of={p()} onStart={(n) => setOpen(`start/${n}`)} />}
                >
                  <Change of={p()} onAdd={add} onGone={() => setOpen()} />
                </Show>
              )}
            </Show>
            <Show when={s().step}>
              {(x) => (
                <Show when={edit()} fallback={<Does of={x()} on={on(s())} />}>
                  <Alter of={x()} />
                </Show>
              )}
            </Show>
            {(s().id === NEW || s().id === IDEATE) && <Asked ideate={s().id === IDEATE} />}
            <Show when={start()}>
              {(x) => (
                <One
                  of={x()}
                  onBack={() => setOpen(x().product ? `product/${x().product}` : undefined)}
                />
              )}
            </Show>
          </aside>
        )}
      </Show>
      <div class="bar stack">
        <Show when={job() && (busy(job()) || job()!.state === "failed")}>
          <p class={["across", { wrong: job()!.state === "failed" }]} aria-live="polite">
            <Cat of="workflow" live={busy(job())} />
            <span>{lately(job()) || "Reading it"}</span>
            {busy(job()) && (
              <IconButton
                icon="stop"
                label={uiText("Stop")}
                onClick={() => void act(stop(job()!.id))}
              />
            )}
          </p>
        </Show>
        <Show when={parts().length}>
          <div class="chips">
            <For each={parts()} keyed={(x) => x.id}>
              {(x) => (
                <Chip words={{ remove: `Leave out ${x().says}` }} onRemove={() => flip(x().id)}>
                  <span>{x().says}</span>
                </Chip>
              )}
            </For>
          </div>
        </Show>
        <Say
          label={uiText("Say what should change")}
          lead={
            <Show when={flow().products.length}>
              <IconButton
                icon="point"
                label={pointing() ? "Stop pointing" : "Point at what you mean"}
                value={pointing()}
                onClick={() => (pointing() ? quit() : setPointing(true))}
              />
            </Show>
          }
          placeholder={
            pointing() && !picks().length
              ? "Press a part, or drag around a few"
              : picks().length
                ? "Say what should change there"
                : at()
                  ? `Say what should change in “${named(drawn(), open()!).says}”`
                  : p.fresh
                    ? "What should the new workflow make?"
                    : flow().products.length
                      ? undefined
                      : "We make podcast clips, and I check each one"
          }
          ref={(f) => (field = f)}
          onEscape={quit}
          onSend={async (text) => {
            const about = picks().length ? picks() : at() ? [open()!] : [],
              wish = about.length
                ? `Pointed at:\n${about.map((id) => `- ${named(drawn(), id).is}`).join("\n")}\n\n${text}`
                : p.fresh
                  ? `A new product: ${text}`
                  : text,
              sent = await act(ask("workflow", "workflow", { args: [wish] }));
            if (sent) quit();
            return sent;
          }}
        />
      </div>
    </div>
  );
}
const OUTCOMES: Record<Outcome["kind"], IconName> = {
  back: "undo",
  past: "past",
  on: "check",
  hold: "comments",
  in: "start",
};
/** What a part looks like, at the start of its card. */
const Sign = (p: { of: Spot }) => {
  const pic = () => (p.of.product ? cover(p.of.product) : picture("steps", p.of.step?.picture));
  return (
    <Show
      when={pic()}
      fallback={
        <Show
          when={p.of.step}
          fallback={
            <Show when={p.of.start} fallback={<OneOf of={p.of} />}>
              {(s) => <Lead of={s()} />}
            </Show>
          }
        >
          {(s) => <Whose step={s()} />}
        </Show>
      }
    >
      {(src) => <img src={src()} alt="" draggable="false" />}
    </Show>
  );
};
const OneOf = (p: { of: Spot }) => (
  <Show when={p.of.id === IDEATE} fallback={<Icon name={p.of.product ? "clapper" : "pencil"} />}>
    <span class="orb" />
  </Show>
);
/** The line under a part's name: whose turn it is there, or where it goes. */
const under = ({ step, start }: Spot) => {
  if (start) return says(start);
  if (!step || step.by === "raea") return;
  return step.by === "send"
    ? step.to.map(sentTo).join(", ") || "Nowhere yet"
    : step.by === "client"
      ? "Whoever it’s for decides"
      : `${whose(step)} decides`;
};
/** "clickup In review", as somebody would say it. */
const sentTo = (to: string) => {
  const [app, ...rest] = to.split(" "),
    name =
      here().apps?.find((a) => a.id === app)?.name ??
      { clickup: "ClickUp", frame: "Frame.io", tiktok: "TikTok", youtube: "YouTube" }[app] ??
      app[0].toUpperCase() + app.slice(1);
  return rest.length ? `${name} ${rest.join(" ").replace(/^the /, "to the ")}` : name;
};
const Asks = (p: { q: Question }) => (
  <Row
    lead={
      <span data-tip={KINDS[p.q.kind][0]}>
        <Icon name={KINDS[p.q.kind][1]} />
      </span>
    }
    title={p.q.name}
    note={p.q.of.length ? p.q.of.join(", ") : p.q.says}
  >
    <small>{p.q.needed ? uiText("Must have") : p.q.usual ? `${p.q.usual}, if not said` : ""}</small>
  </Row>
);
/** Picks the space for something new, and goes there. */
const startIn = (e: MouseEvent, ...to: string[]) =>
  menu(e, [
    there(here().spaces).map((s) => ({
      label: s.title,
      lead: () => <Logo src={logo(s)} name={s.title} />,
      onPick: () => go(s.name, "~new", ...to),
    })),
  ]);
/** The two ways somebody here asks for something. */
const Asked = (p: { ideate: boolean }) => (
  <>
    <h2>{p.ideate ? uiText("Ideate") : uiText("New project")}</h2>
    <p>
      {p.ideate
        ? "Talk an idea through, or type it, and the brief is written as you go. It picks which of these it should be. If none fits, raea makes it as its own thing, without these steps."
        : "Pick what to make and fill in its form. If something’s missing, raea asks whoever sent it, and waits."}
    </p>
    <Button kind="main" icon="plus" onClick={(e) => startIn(e, ...(p.ideate ? ["~ideate"] : []))}>
      Start one
    </Button>
  </>
);
/** A product: its form, what raea is told of it, and the way to start one. */
function Read(p: { of: Product; onStart: (name: string) => void }) {
  return (
    <>
      <Show when={cover(p.of)}>{(src) => <img class="cover" src={src()} alt="" />}</Show>
      <h2>{p.of.title}</h2>
      <p>{p.of.makes}</p>
      <Button kind="main" icon="plus" onClick={(e) => startIn(e, p.of.name)}>
        Start one
      </Button>
      <Section title={uiText("Its form")}>
        <Rows>
          <For each={p.of.form} fallback={<Row title={uiText("Just what to make")} />}>
            {(q) => <Asks q={q} />}
          </For>
        </Rows>
      </Section>
      <Starts of={p.of} onAt={p.onStart} />
      {!!p.of.budget && <p>raea asks before agents use more than ${p.of.budget} on one.</p>}
      <Show when={p.of.text}>
        <Section title={uiText("What raea keeps to")}>
          <Words of={p.of.text} />
        </Section>
      </Show>
    </>
  );
}
/** A step: what's done there, whose it is, and what's there now. */
function Does(p: { of: Step; on: Loaded[] }) {
  return (
    <>
      <Show when={picture("steps", p.of.picture)}>
        {(src) => <img class="cover" src={src()} alt="" />}
      </Show>
      <h2>{p.of.title}</h2>
      <Show when={p.of.by !== "raea"}>
        <div class="named across line">
          <Whose step={p.of} />
          {p.of.by === "send"
            ? `Goes to ${p.of.to.join(", ") || "nowhere yet"}`
            : p.of.by === "client"
              ? "Whoever it’s for decides"
              : `${whose(p.of)} decides${p.of.to.length ? `, told by ${p.of.to.join(" and ")}` : ""}`}
        </div>
      </Show>
      <Words of={p.of.text} />
      <Listed title={uiText("Goes another way when")} of={p.of.ways}>
        {(w) => (
          <Row
            lead={<Icon name={OUTCOMES[w().to === "skip" ? "past" : "back"]} />}
            title={w().when}
            note={whereTo(w().to)}
          />
        )}
      </Listed>
      <Listed title={uiText("Uses")} of={p.of.apps}>
        {(a) => {
          const is = tools().find((x) => x.id === a());
          return (
            <Row
              lead={<AppLogo of={a()} />}
              title={is?.name ?? a()}
              note={is ? undefined : "Not connected yet"}
              words={{ open: uiText("Open settings") }}
              onOpen={() => (is && !("logo" in is) ? go("~settings") : go("~settings", "apps"))}
            />
          );
        }}
      </Listed>
      <Listed
        title={uiText("Works with")}
        of={here().skills.filter((s) => p.of.skills.includes(s.name))}
      >
        {(s) => (
          <Row
            lead={<Icon name="learned" />}
            title={s().title}
            onOpen={() => go("~library", "skills")}
          />
        )}
      </Listed>
      <Listed title={uiText("Here now")} of={p.on} counted by={(l) => l.id}>
        {(l) => (
          <Row
            lead={<Look l={l()} />}
            title={l().project.title}
            note={l().space.title}
            onOpen={() => go(l().space.name, l().project.name)}
          />
        )}
      </Listed>
    </>
  );
}

/** A product, to change: every field is written as soon as it's left. */
function Change(p: {
  of: Product;
  onAdd: (kind: "products" | "steps", title: string, more?: string) => Promise<string>;
  onGone: () => void;
}) {
  const at = () => ["workflow", "products", `${p.of.name}.md`],
    put = (name: string, value?: string) => void putIn(at(), name, value),
    body = (text: string, form: Question[]) =>
      act(
        say(
          joined("\n\n", text.trim(), form.length && `## Form\n${form.map(line).join("\n")}`),
          ...at(),
        ),
      ),
    form = (i: number, more: Partial<Question>) =>
      void body(
        p.of.text,
        p.of.form.map((q, k) => (k === i ? { ...q, ...more } : q)),
      ),
    path = (l: string[]) => put("path", listed(l)),
    swap = <T,>(l: T[], i: number) => l.toSpliced(i - 1, 2, l[i], l[i - 1]);
  return (
    <>
      <Field label={uiText("Name")}>
        <Input value={p.of.title} required onChange={(t) => put("name", t)} />
      </Field>
      <Field label={uiText("What it is")}>
        <Input value={p.of.makes} onChange={(t) => put("makes", t)} />
      </Field>
      <Field label={uiText("Agents may use, on each project")}>
        <Input
          inputmode="decimal"
          placeholder={uiText("No limit")}
          value={p.of.budget ? `$${p.of.budget}` : ""}
          onChange={(t) => put("budget", t.replace(/[^\d.]/g, ""))}
        />
      </Field>
      <Rows>
        <Row
          control
          title={uiText("Comments beside it")}
          note={uiText("Off, they’re out of the way until somebody opens them")}
        >
          <Switch
            value={!p.of.hushed}
            onChange={(on) => put("comments", on ? undefined : "hidden")}
          />
        </Row>
      </Rows>
      <div class="two">
        <Field label={uiText("Group")}>
          <Input value={p.of.group} onChange={(t) => put("group", t)} />
        </Field>
        <fieldset class="hues">
          <legend>{uiText("Colour")}</legend>
          <For each={Object.entries(HUES)}>
            {([name, c]) => (
              <button
                type="button"
                style={{ background: c }}
                aria-label={name}
                data-tip={name}
                aria-pressed={p.of.color === name ? "true" : "false"}
                onClick={() => put("color", name)}
              />
            )}
          </For>
        </fieldset>
      </div>
      <Section title={uiText("Its form")}>
        <For each={p.of.form} keyed={false}>
          {(q, i) => (
            <div class="asks">
              <input
                class="raea-input"
                aria-label={uiText("Question")}
                value={q().name}
                onChange={(e) =>
                  e.currentTarget.value.trim() && form(i, { name: e.currentTarget.value.trim() })
                }
              />
              <IconButton
                icon="more"
                label={uiText("More")}
                onClick={(e) =>
                  menu(e, [
                    [
                      i > 0 && {
                        label: uiText("Move up"),
                        icon: "send",
                        onPick: () => void body(p.of.text, swap(p.of.form, i)),
                      },
                      {
                        label: q().needed ? "Can be left out" : "Must have it",
                        icon: "check",
                        onPick: () => form(i, { needed: !q().needed }),
                      },
                    ],
                    Object.entries(KINDS).map(
                      ([kind, [name, icon]]): MenuItem => ({
                        label: name,
                        icon,
                        hint: q().kind === kind ? "✓" : undefined,
                        onPick: () =>
                          form(i, {
                            kind: kind as Question["kind"],
                            of: kind === "one" ? ["One", "Another"] : [],
                            usual: undefined,
                          }),
                      }),
                    ),
                    [
                      {
                        label: uiText("Take it out"),
                        icon: "trash",
                        danger: true,
                        onPick: () =>
                          void body(
                            p.of.text,
                            p.of.form.filter((_, k) => k !== i),
                          ),
                      },
                    ],
                  ])
                }
              />
              {q().kind === "one" ? (
                <input
                  class="raea-input"
                  aria-label={uiText("The choices")}
                  value={q().of.join(", ")}
                  onChange={(e) => form(i, { of: typed(e.currentTarget.value) })}
                />
              ) : (
                <input
                  class="raea-input"
                  aria-label={uiText("A word of help")}
                  placeholder={uiText("A word of help")}
                  value={q().says ?? ""}
                  onChange={(e) => form(i, { says: e.currentTarget.value.trim() })}
                />
              )}
              <small>{q().needed ? uiText("Must have") : KINDS[q().kind][0]}</small>
            </div>
          )}
        </For>
        <Button
          kind="ghost"
          icon="plus"
          onClick={() =>
            void body(p.of.text, [
              ...p.of.form,
              { name: "New question", kind: "long", of: [], needed: false },
            ])
          }
        >
          Add a question
        </Button>
      </Section>
      <Section title={uiText("The way it goes")}>
        <Rows>
          <For each={p.of.path.flatMap((n) => here().steps.find((s) => s.name === n) ?? [])}>
            {(s, i) => (
              <Row lead={<Whose step={s} />} title={s.title}>
                <Show when={i() > 0}>
                  <IconButton
                    icon="send"
                    label={uiText("Earlier")}
                    onClick={() => path(swap(p.of.path, i()))}
                  />
                </Show>
                <IconButton
                  icon="close"
                  label={uiText("Leave it out")}
                  onClick={() => path(p.of.path.filter((n) => n !== s.name))}
                />
              </Row>
            )}
          </For>
        </Rows>
        <Button
          kind="ghost"
          icon="plus"
          onClick={(e) => {
            const fresh = (title: string, by: string, icon: IconName): MenuItem => ({
              label: title,
              icon,
              onPick: () =>
                void act(
                  p.onAdd("steps", title, `by: ${by}\n`).then((n) => path([...p.of.path, n])),
                ),
            });
            menu(e, [
              here()
                .steps.filter((s) => !p.of.path.includes(s.name))
                .map((s) => ({ label: s.title, onPick: () => path([...p.of.path, s.name]) })),
              [
                fresh("Something raea does", "raea", "start"),
                fresh("Someone decides", here().person, "user"),
                fresh("Something is sent", "send", "send"),
              ],
            ]);
          }}
        >
          Add a step
        </Button>
      </Section>
      <Field label={uiText("What raea keeps to")}>
        <Input rows={6} value={p.of.text} onChange={(t) => void body(t, p.of.form)} />
      </Field>
      <Button
        kind="ghost"
        icon="archive"
        onClick={() => {
          p.onGone();
          void away(at(), "Taken out");
        }}
      >
        Stop offering it
      </Button>
    </>
  );
}
/** Where a way goes, as somebody would say it. */
const whereTo = (to: string) =>
  to === "back"
    ? "Back to whoever made it"
    : to === "skip"
      ? "On to the next, without doing this"
      : `To ${here().steps.find((s) => s.name === to)?.title ?? to}`;
/** A step, to change. */
function Alter(p: { of: Step }) {
  const at = () => ["workflow", "steps", `${p.of.name}.md`],
    put = (name: string, value?: string) => void putIn(at(), name, value),
    body = (text: string, ways: Way[]) => void act(say(withWays(text, ways), ...at())),
    way = (i: number, more: Partial<Way>) =>
      body(
        p.of.text,
        p.of.ways.map((w, k) => (k === i ? { ...w, ...more } : w)),
      );
  return (
    <>
      <Field label={uiText("Name")}>
        <Input value={p.of.title} required onChange={(t) => put("name", t)} />
      </Field>
      <Field label={uiText("Who does it")}>
        <select value={p.of.by} onChange={(e) => put("by", e.currentTarget.value)}>
          <option value="raea">raea</option>
          <For each={here().people}>{(w) => <option value={w.name}>{w.title}</option>}</For>
          <option value="client">Whoever it’s for</option>
          <option value="send">Nobody, it’s sent</option>
        </select>
      </Field>
      <Field label={uiText("What a project says while it’s here")}>
        <Input value={p.of.says} onChange={(t) => put("says", t)} />
      </Field>
      <Show when={p.of.by !== "raea"}>
        <Field label={p.of.by === "send" ? "Where it goes" : "How they’re told"}>
          <Input
            value={p.of.to.join(", ")}
            placeholder="email, slack #ads"
            onChange={(t) => put("to", listed(typed(t)))}
          />
        </Field>
      </Show>
      <Show when={p.of.by === "raea" && (here().apps || tools().length)}>
        <fieldset class="chips">
          <legend>{uiText("What raea may use here")}</legend>
          <For each={p.of.apps}>
            {(a) => (
              <Chip
                words={{ remove: uiText("Take it out") }}
                onRemove={() => put("apps", listed(p.of.apps.filter((x) => x !== a)))}
              >
                <AppLogo of={a} />
                {tools().find((x) => x.id === a)?.name ?? `${a}, not connected`}
              </Chip>
            )}
          </For>
          <Chip
            onClick={(e) =>
              appsFor(
                e,
                tools().filter((x) => !p.of.apps.includes(x.id)),
                (id) => put("apps", listed([...p.of.apps, id])),
              )
            }
          >
            <Icon name="plus" />
            Add an app
          </Chip>
        </fieldset>
      </Show>
      <Field label={uiText("What’s done here")}>
        <Input rows={14} value={p.of.text} onChange={(t) => body(t, p.of.ways)} />
      </Field>
      <Show when={p.of.by !== "send"}>
        <Section title={uiText("Goes another way when")}>
          <For each={p.of.ways} keyed={false}>
            {(w, i) => (
              <div class="asks">
                <input
                  class="raea-input"
                  aria-label={uiText("What has to be so")}
                  value={w().when}
                  onChange={(e) =>
                    e.currentTarget.value.trim() && way(i, { when: e.currentTarget.value })
                  }
                />
                <IconButton
                  icon="close"
                  label={uiText("Take it out")}
                  onClick={() =>
                    body(
                      p.of.text,
                      p.of.ways.filter((_, k) => k !== i),
                    )
                  }
                />
                <select
                  class="raea-input"
                  aria-label={uiText("Where it goes then")}
                  value={w().to}
                  onChange={(e) => way(i, { to: e.currentTarget.value })}
                >
                  <option value="back">{whereTo("back")}</option>
                  <option value="skip">{whereTo("skip")}</option>
                  <For each={here().steps.filter((s) => s.name !== p.of.name)}>
                    {(s) => <option value={s.name}>To {s.title}</option>}
                  </For>
                </select>
              </div>
            )}
          </For>
          <Button
            kind="ghost"
            icon="plus"
            onClick={() => body(p.of.text, [...p.of.ways, { when: "Something is so", to: "back" }])}
          >
            Add a way
          </Button>
        </Section>
      </Show>
    </>
  );
}

import Box from "~icons/solar/box-linear";
import Code from "~icons/solar/code-square-linear";
import Folder from "~icons/solar/widget-linear";
import Bolt from "~icons/solar/bolt-linear";
import Outlines from "~icons/solar/square-dashed-linear";
import Restart from "~icons/solar/restart-linear";
import { cn } from "@/lib/cn";
import { world } from "@/model/data";
import { authorOf } from "@/model/rules";
import type { ControlDef, Part } from "@/model/types";
import { useStore } from "@/store";
import { Knob, Slider, Toggle, XYPad } from "@/ui/controls";
import { AgentMark, Button, HeaderTabs, IconButton } from "@/ui/primitives";
import {
  changedControls,
  childrenOf,
  describeControl,
  describeEdit,
  isEdited,
  lineage,
  NO_EDIT,
  toPx,
  valueOf,
} from "./adjust";
import { Review } from "./blocks/Review";
import { useDetail, type RailTab } from "./context";
import { ResizeEdge, usePanelWidth } from "@/ui/resize";

const partsOf = (item: { parts?: Part[] }) => item.parts ?? [];

/** The tabs an item gets: Review for the work (none on a card the person answers in place: an ask); Layers when its
 *  frame has parts; Controls when the agent declared levers or there are parts to move. */
export function railTabs(
  item: {
    type: string;
    parts?: Part[];
    component: { controls?: ControlDef[] };
  },
  pickable: boolean,
): RailTab[] {
  if (item.type === "ask") return [];
  const tabs: RailTab[] = ["review"];
  if (pickable && partsOf(item).length) tabs.push("layers");
  if (item.component.controls?.length || (pickable && partsOf(item).length))
    tabs.push("controls");
  return tabs;
}

const TAB_LABEL: Record<RailTab, string> = {
  review: "Notes",
  layers: "Layers",
  controls: "Controls",
};

/** The right rail: notes on the work (from people and review agents; the edits among them go to the agent together),
 *  its structure (Layers) and trying changes to it (Controls, which become an edit). Notes are the one way to tell the
 *  agent anything. Collapsible; hidden, not unmounted, so a half-written note survives. */
export function Rail({ tabs }: { tabs: RailTab[] }) {
  const { item, rail, setRail, edits, values } = useDetail();
  const { byId } = useStore();
  const comments = ((byId.get(item.id) ?? item).comments ?? []).filter(
    (c) => !c.resolved && !c.sent,
  ).length;
  const changes =
    changedControls(item.component.controls ?? [], values).length +
    Object.values(edits).filter(isEdited).length;
  const tab = tabs.includes(rail) ? rail : "review";
  const count = { review: comments, layers: 0, controls: changes };
  const panel = usePanelWidth("rail", 320, 260, 640);
  return (
    <aside
      aria-label="Rail"
      style={{ width: panel.width }}
      className="relative flex shrink-0 flex-col border-l border-line bg-ground"
    >
      <ResizeEdge panel={panel} side="left" label="Resize rail" />
      {/* a head only when there are tabs to pick between: with notes alone it said "Notes" beside a collapse arrow, and the
          header's notes button (lit, N) already says both (11-16, on a real film) */}
      {tabs.length > 1 && (
        <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-2">
          <HeaderTabs<RailTab>
            align="start"
            label="Rail"
            value={tab}
            onChange={setRail}
            testid="rail"
            options={tabs.map((t) => ({
              value: t,
              label: TAB_LABEL[t],
              badge: count[t] > 0 && (
                <span
                  className={cn(
                    "tabular font-mono text-2xs",
                    t === "controls" ? "text-accent" : "text-ink-4",
                  )}
                >
                  {count[t]}
                </span>
              ),
            }))}
          />
          {/* (no arrow to hide it: the header's lit notes button, or N, does) */}
        </div>
      )}
      {tab === "review" && <Review />}
      {tab === "layers" && <Layers />}
      {tab === "controls" && <Controls />}
    </aside>
  );
}

const KIND_ICON = { group: Folder, entity: Bolt, mesh: Box, element: Code };

/** The frame's two trees, Bevy's world and Blitz's page. Hover here outlines in the frame and back. */
export function Layers({ children }: { children?: React.ReactNode }) {
  const {
    item,
    parts: given,
    selected,
    setSelected,
    hovered,
    setHovered,
    setTool,
    outlines,
    setOutlines,
    edits,
  } = useDetail();
  const parts = given ?? partsOf(item as { parts?: Part[] });
  const row = (p: Part, depth: number) => {
    const Icon = KIND_ICON[p.kind];
    const kids = childrenOf(parts, p.id);
    return (
      <li key={p.id}>
        <button
          type="button"
          data-testid={`layer-${p.id}`}
          aria-current={selected === p.id}
          onPointerEnter={() => setHovered(p.id)}
          onPointerLeave={() => setHovered(null)}
          onClick={() => {
            setSelected(selected === p.id ? null : p.id);
            setTool("pick");
          }}
          className={cn(
            "flex h-7 w-full items-center gap-2 rounded-md pr-2 text-left text-xs text-ink-2 transition-colors duration-150 hover:bg-hover",
            hovered === p.id && "bg-hover text-ink",
            selected === p.id &&
              "bg-accent-soft text-accent hover:bg-accent-soft",
          )}
          style={{ paddingLeft: 8 + depth * 14 }}
        >
          <Icon
            className={cn(
              "size-3.5 shrink-0",
              selected === p.id ? "text-accent" : "text-ink-4",
            )}
          />
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          {isEdited(edits[p.id]) && (
            <span
              aria-label="moved"
              className="size-1.5 rounded-full bg-accent"
            />
          )}
          <span className="text-2xs text-ink-4">{p.kind}</span>
        </button>
        {kids.length > 0 && <ul>{kids.map((k) => row(k, depth + 1))}</ul>}
      </li>
    );
  };
  const roots = childrenOf(parts, undefined);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="layers">
      <div className="flex-1 overflow-y-auto p-1.5">
        {(["bevy", "blitz"] as const).map((src) => {
          const mine = roots.filter(
            (r) => (r.source === "bevy") === (src === "bevy"),
          );
          if (!mine.length) return null;
          return (
            <section key={src} className="mb-3">
              <h3 className="flex h-7 items-center gap-1.5 px-2 text-2xs text-ink-4">
                {src === "bevy" ? (
                  <Box className="size-3" />
                ) : (
                  <Code className="size-3" />
                )}
                {src === "bevy" ? "World · Bevy" : "Page · Blitz"}
              </h3>
              <ul>{mine.map((r) => row(r, 0))}</ul>
            </section>
          );
        })}
        {children}
      </div>
      <div className="flex h-10 shrink-0 items-center gap-2 border-t border-line px-3">
        <IconButton
          label="Outlines: every part, kept on (they show while Select is on)"
          active={outlines}
          onClick={() => setOutlines(!outlines)}
          data-testid="outlines-toggle"
        >
          <Outlines />
        </IconButton>
      </div>
    </div>
  );
}

/** Levers. The agent's declared controls come first, grouped as it grouped them; the picked part's position, scale
 *  and opacity after. Nothing here changes the work: it previews, and "Add as edit" turns it into an edit in Notes,
 *  sent to the agent with the others. */
export function Controls({ footer = true }: { footer?: boolean }) {
  const {
    item,
    parts: given,
    values,
    setValue,
    selected,
    edits,
    setEdit,
    resetAdjust,
    setSelected,
    setRail,
  } = useDetail();
  const { addComment } = useStore();
  const agent = authorOf(item, world);
  const controls = item.component.controls ?? [];
  const parts = given ?? partsOf(item as { parts?: Part[] });
  const part = parts.find((p) => p.id === selected);
  const groups = [...new Set(controls.map((c) => c.group ?? ""))];
  const changed = changedControls(controls, values);
  const moved = parts.filter((p) => isEdited(edits[p.id]));
  const n = changed.length + moved.length;

  const send = () => {
    const lines = [
      ...(changed.length
        ? [changed.map((c) => describeControl(c, values)).join(", ")]
        : []),
      ...moved.map((p) => describeEdit(p, edits[p.id])),
    ];
    const only = moved.length === 1 && !changed.length ? moved[0] : undefined;
    addComment(
      item.id,
      `Try: ${lines.join(". ")}.`,
      only
        ? {
            kind: "place",
            x: only.box[0] + only.box[2] / 2,
            y: only.box[1] + only.box[3] / 2,
            part: only.name,
          }
        : undefined,
      undefined,
      "edit",
    );
    resetAdjust();
    setSelected(null);
    setRail("review");
  };

  const control = (c: ControlDef) => {
    const v = valueOf(c, values);
    if (c.kind === "toggle")
      return (
        <Toggle
          key={c.id}
          label={c.label}
          checked={v as boolean}
          onChange={(on) => setValue(c.id, on)}
        />
      );
    if (c.kind === "knob")
      return (
        <Knob
          key={c.id}
          label={c.label}
          value={v as number}
          range={c.range}
          onChange={(x) => setValue(c.id, x)}
        />
      );
    return (
      <Slider
        key={c.id}
        label={c.label}
        value={v as number}
        range={c.range}
        onChange={(x) => setValue(c.id, x)}
      />
    );
  };

  const e = (part && edits[part.id]) ?? NO_EDIT;
  const POS = { min: -960, max: 960, step: 1, default: 0, unit: "" };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="controls-panel">
      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {controls.length > 0 && agent && (
          <p className="flex items-center gap-1.5 text-2xs text-ink-4">
            <AgentMark agent={agent} /> {agent.name} declared these for this{" "}
            {item.type === "play" ? "build" : "frame"}
          </p>
        )}
        {groups.map((g) => {
          const cs = controls.filter((c) => (c.group ?? "") === g);
          const knobs = cs.filter((c) => c.kind === "knob");
          const rest = cs.filter((c) => c.kind !== "knob");
          return (
            <section key={g} className="space-y-4" data-testid={`group-${g}`}>
              {g && <h3 className="text-2xs font-medium text-ink-3">{g}</h3>}
              {knobs.length > 0 && (
                <div className="grid grid-cols-4 gap-1">
                  {knobs.map(control)}
                </div>
              )}
              {rest.map(control)}
            </section>
          );
        })}
        {part ? (
          <section
            className="space-y-4 border-t border-line pt-5"
            data-testid="part-controls"
          >
            <h3 className="flex items-center gap-1 text-2xs text-ink-3">
              {lineage(part, parts).map((p, i, a) => (
                <span
                  key={p.id}
                  className={cn(
                    i === a.length - 1 ? "font-medium text-ink" : "text-ink-4",
                  )}
                >
                  {i > 0 && <span className="mr-1 text-ink-4">›</span>}
                  {p.name}
                </span>
              ))}
            </h3>
            <XYPad
              label="Position"
              x={toPx(e.dx, "x")}
              y={toPx(e.dy, "y")}
              range={POS}
              onChange={(x, y) =>
                setEdit(part.id, (o) => ({ ...o, dx: x / 1920, dy: y / 1080 }))
              }
            />
            <Slider
              label="Scale"
              value={Math.round(e.scale * 100)}
              range={{ min: 10, max: 300, step: 1, default: 100, unit: "%" }}
              onChange={(v) =>
                setEdit(part.id, (o) => ({ ...o, scale: v / 100 }))
              }
            />
            <Slider
              label="Opacity"
              value={Math.round(e.opacity * 100)}
              range={{ min: 0, max: 100, step: 1, default: 100, unit: "%" }}
              onChange={(v) =>
                setEdit(part.id, (o) => ({ ...o, opacity: v / 100 }))
              }
            />
          </section>
        ) : (
          parts.length > 0 && (
            <p className="border-t border-line pt-5 text-2xs text-ink-4">
              Pick a part (P) to move, scale or fade it.
            </p>
          )
        )}
      </div>
      {footer && (
        <div className="flex h-12 shrink-0 items-center gap-2 border-t border-line px-3">
          <span
            className="tabular font-mono text-2xs text-ink-3"
            data-testid="changed-count"
          >
            {n ? `${n} changed` : "No changes"}
          </span>
          <IconButton
            label="Reset all"
            onClick={resetAdjust}
            disabled={!n}
            className="ml-auto"
          >
            <Restart />
          </IconButton>
          <Button
            variant="primary"
            onClick={send}
            disabled={!n}
            data-testid="send-to-agent"
          >
            Add as edit
          </Button>
        </div>
      )}
    </div>
  );
}

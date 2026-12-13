// A whiteboard item opened: Excalidraw, unforked, filling the detail view. Edits save as they're made.
import "./assets";
import "@excalidraw/excalidraw/index.css";
import { Excalidraw } from "@excalidraw/excalidraw";
import { useEffect, useMemo, useRef, useState } from "react";
import { world } from "@/model/data";
import type { WhiteboardItem } from "@/model/types";
import { useStore } from "@/store";
import { Button } from "@/ui/primitives";
import { applyEdits, flowBoard, runFlow } from "./flowBoard";
import type { Graph } from "./flowTypes";
import { BOARD_FONT, commit, fontsIn, planScene, save, saved } from "./scene";

export function Editor({
  item,
  onOpenItem,
}: {
  item: WhiteboardItem;
  onOpenItem: (id: string) => void;
}) {
  const [api, setApi] = useState<any>(null);
  // edits save only once the board's own scene is in: Excalidraw's first onChange is its empty scene, which saved
  // over the board, and the next open showed nothing
  const ready = useRef(false);
  // files go in once: added a second time under the same ids, the images stayed placeholders. Kept across the item's
  // changes, so an agent's write to the open board (whiteboard_write) adds only its new images
  const added = useRef(new Set<string>());
  // a flow board's graph as last laid out, which its edits are read back against
  const graph = useRef<Graph | null>(null);
  const store = useStore();
  const [run, setRun] = useState<{
    state: "idle" | "running" | "failed";
    said?: string;
  }>({ state: "idle" });
  useEffect(() => {
    if (!api) return;
    let live = true;
    const show = (s: any, files = true, final = true) => {
      if (files) {
        const fresh = Object.values(s.files ?? {}).filter(
          (f: any) => !added.current.has(f.id),
        );
        fresh.forEach((f: any) => added.current.add(f.id));
        if (fresh.length) api.addFiles(fresh);
      }
      api.updateScene({ elements: s.elements });
      requestAnimationFrame(() =>
        api.scrollToContent(undefined, { fitToContent: true, animate: false }),
      );
      if (final) ready.current = true;
    };
    void (async () => {
      if (item.flow) {
        // a flow's board is a view of its workflow: laid out from it each time it opens, over what people drew
        const b = await flowBoard(item).catch(
          (e: Error) => (setRun({ state: "failed", said: e.message }), null),
        );
        if (!live || !b) return;
        graph.current = b.graph;
        return show(b);
      }
      const kept = await saved(item);
      if (!live) return;
      if (kept) return show(kept);
      show(await planScene(item), true, false);
      // the first layout measured text before the board's font was in (see fontsIn): lay it out again once it is
      await fontsIn();
      if (live) show(await planScene(item), false);
    })();
    return () => {
      live = false;
      // closing the board makes its edits a version of the project
      if (ready.current) void commit(item);
      ready.current = false;
    };
  }, [api, item]);
  const onEdit = useMemo(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    return (elements: readonly any[], files: any, state: any) => {
      if (!ready.current) return;
      clearTimeout(t);
      t = setTimeout(
        async () => {
          // a flow's edits go into its workflow once a text edit ends, and the board is laid out again from it
          if (item.flow && graph.current && api) {
            if (state?.editingTextElement) return;
            const r = await applyEdits(
              item,
              [...elements],
              graph.current,
            ).catch(
              (e: Error) => (
                setRun({ state: "failed", said: e.message }),
                null
              ),
            );
            if (r) {
              graph.current = r.scene.graph;
              const fresh = Object.values(r.scene.files).filter(
                (f: any) => !added.current.has(f.id),
              );
              fresh.forEach((f: any) => added.current.add(f.id));
              if (fresh.length) api.addFiles(fresh);
              api.updateScene({ elements: r.scene.elements });
              return;
            }
          }
          void save(item, { elements: [...elements], files }).catch(
            () => undefined,
          );
        },
        item.flow ? 600 : 400,
      );
    };
  }, [item, api]);
  const again = async () => {
    setRun({ state: "running" });
    try {
      const { outputs } = await runFlow(item, store);
      setRun({
        state: "idle",
        said: `${outputs.length} output${outputs.length === 1 ? "" : "s"} in the feed`,
      });
    } catch (e) {
      setRun({ state: "failed", said: (e as Error).message });
    }
  };

  return (
    <div className="relative min-h-0 flex-1" data-testid="whiteboard">
      {/* the board fills its slot whatever it holds: Excalidraw sizes its canvases from this box, so a box that grows
          with them grows without end (seen when its stylesheet was missing: the parity frame build overwrote it) */}
      <div className="absolute inset-0">
        <Excalidraw
          theme="dark"
          // dark theme inverts the canvas, so a white background shows dark
          // what the person types is in the board's readable font too, not the hand-drawn default
          initialData={{ appState: { viewBackgroundColor: "#ffffff", currentItemFontFamily: BOARD_FONT } }}
          excalidrawAPI={setApi}
          onChange={(elements, state, files) => onEdit(elements, files, state)}
          onLinkOpen={(el, e) => {
            const m = el.link?.match(/^raea:\/\/item\/(.+)$/);
            if (!m || !world.items.some((i) => i.id === m[1])) return;
            e.preventDefault();
            onOpenItem(m[1]);
          }}
          UIOptions={{
            canvasActions: {
              loadScene: false,
              saveToActiveFile: false,
              export: false,
            },
          }}
        />
      </div>
      {item.flow && (
        <div
          className="absolute right-3 bottom-3 z-10 flex items-center gap-2 rounded-md border border-line bg-side px-2 py-1.5 text-xs"
          data-testid="flow-bar"
        >
          {run.said && (
            <span
              className={run.state === "failed" ? "text-fail" : "text-ink-3"}
              data-testid="flow-said"
              data-text={run.said}
            >
              {run.said}
            </span>
          )}
          <Button
            variant="primary"
            disabled={run.state === "running"}
            onClick={() => void again()}
            data-testid="flow-run"
          >
            {run.state === "running" ? "Running…" : "Run again"}
          </Button>
        </div>
      )}
    </div>
  );
}

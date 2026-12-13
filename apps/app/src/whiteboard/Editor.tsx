// A whiteboard item opened: Excalidraw, unforked, filling the detail view. Edits save as they're made.
import "./assets";
import "@excalidraw/excalidraw/index.css";
import { Excalidraw } from "@excalidraw/excalidraw";
import { useEffect, useMemo, useRef, useState } from "react";
import { world } from "@/model/data";
import type { WhiteboardItem } from "@/model/types";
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
    return (elements: readonly any[], files: any) => {
      if (!ready.current) return;
      clearTimeout(t);
      t = setTimeout(() => {
        void save(item, { elements: [...elements], files }).catch(
          () => undefined,
        );
      }, 400);
    };
  }, [item]);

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
          onChange={(elements, _state, files) => onEdit(elements, files)}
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
    </div>
  );
}

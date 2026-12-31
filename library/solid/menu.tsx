import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import "../css/popover.css";
import "../css/menu.css";

export type MenuItem = {
  label: string;
  icon?: IconName;
  /** in place of an icon, such as a `Logo`: called when the menu opens */
  lead?: () => JSX.Element;
  /** a word at the end of its line */
  hint?: string;
  danger?: boolean;
  onPick: () => void;
};
type Off = false | undefined | null | "" | 0;
const [open, setOpen] = createSignal<{
  x: number;
  y: number;
  title?: string;
  groups: MenuItem[][];
}>();
/** Opens the page's menu where it was right-clicked, or under the button that was pressed. Groups have a line between
 *  them, and what's false in one is left out. */
export function menu(e: MouseEvent, groups: (MenuItem | Off)[][], title?: string) {
  e.preventDefault();
  e.stopPropagation();
  const all = groups.map((g) => g.filter((i): i is MenuItem => !!i)).filter((g) => g.length),
    r = (e.currentTarget as Element).getBoundingClientRect();
  if (all.length)
    setOpen({
      title,
      groups: all,
      ...(e.type === "contextmenu"
        ? { x: e.clientX, y: e.clientY }
        : { x: r.right - 220, y: r.bottom + 6 }),
    });
}
/** The menu that's open, if there is one. One for the whole page. */
export const Menu = () => (
  <Show when={open()} keyed>
    {(m) => (
      <div
        class="raea raea-popover raea-menu"
        role="menu"
        popover="auto"
        ref={(d) =>
          queueMicrotask(() => {
            d.showPopover();
            d.style.left = `${Math.max(8, Math.min(m.x, innerWidth - d.offsetWidth - 8))}px`;
            d.style.top = `${Math.max(8, Math.min(m.y, innerHeight - d.offsetHeight - 8))}px`;
            d.querySelector("button")?.focus();
          })
        }
        onToggle={(e) => (e as ToggleEvent).newState === "closed" && setOpen()}
        onKeyDown={(e) => {
          const all = [...e.currentTarget.querySelectorAll("button")],
            i = all.indexOf(document.activeElement as HTMLButtonElement),
            to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          all.at(to % all.length)!.focus();
        }}
      >
        {m.title && <b>{m.title}</b>}
        <For each={m.groups}>
          {(g) => (
            <div>
              <For each={g}>
                {(i) => (
                  <button
                    type="button"
                    role="menuitem"
                    data-danger={i.danger ? "" : undefined}
                    onClick={() => {
                      setOpen();
                      i.onPick();
                    }}
                  >
                    {i.lead?.()}
                    {i.icon && <Icon name={i.icon} />}
                    {i.label}
                    <small>{i.hint}</small>
                  </button>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    )}
  </Show>
);

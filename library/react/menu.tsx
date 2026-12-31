"use client";
import { type MouseEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import { shared } from "./shared.ts";
import "../css/popover.css";
import "../css/menu.css";

export type MenuItem = {
  label: string;
  icon?: IconName;
  /** in place of an icon, such as a `Logo`: called when the menu opens */
  lead?: () => ReactNode;
  /** a word at the end of its line */
  hint?: string;
  danger?: boolean;
  onPick: () => void;
};
type Off = false | undefined | null | "" | 0;
type Opened = { x: number; y: number; title?: string; groups: MenuItem[][] };
const open = shared<Opened>();
let times = 0;
/** Opens the page's menu where it was right-clicked, or under the button that was pressed. Groups have a line between
 *  them, and what's false in one is left out. */
export function menu(e: MouseEvent, groups: (MenuItem | Off)[][], title?: string) {
  e.preventDefault();
  e.stopPropagation();
  const all = groups.map((g) => g.filter((i): i is MenuItem => !!i)).filter((g) => g.length),
    r = e.currentTarget.getBoundingClientRect();
  if (!all.length) return;
  times++;
  open.set({
    title,
    groups: all,
    ...(e.type === "contextmenu"
      ? { x: e.clientX, y: e.clientY }
      : { x: r.right - 220, y: r.bottom + 6 }),
  });
}
/** The menu that's open, if there is one. One for the whole page. */
export function Menu() {
  const is = open.use();
  return is && <Opened key={times} is={is} />;
}
function Opened({ is }: { is: Opened }) {
  const { x, y, title, groups } = is,
    box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const d = box.current!;
    d.showPopover();
    d.style.left = `${Math.max(8, Math.min(x, innerWidth - d.offsetWidth - 8))}px`;
    d.style.top = `${Math.max(8, Math.min(y, innerHeight - d.offsetHeight - 8))}px`;
    d.querySelector("button")?.focus();
  }, []);
  return (
    <div
      ref={box}
      className="raea raea-popover raea-menu"
      role="menu"
      popover="auto"
      // the one before this says it's closed a little late
      onToggle={(e) => e.newState === "closed" && open.get() === is && open.set()}
      onKeyDown={(e) => {
        const all = [...e.currentTarget.querySelectorAll("button")],
          i = all.indexOf(document.activeElement as HTMLButtonElement),
          to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        all.at(to % all.length)!.focus();
      }}
    >
      {title && <b>{title}</b>}
      {groups.map((g, n) => (
        <div key={n}>
          {g.map((i, n) => (
            <button
              key={n}
              type="button"
              role="menuitem"
              data-danger={i.danger ? "" : undefined}
              onClick={() => {
                open.set();
                i.onPick();
              }}
            >
              {i.lead?.()}
              {i.icon && <Icon name={i.icon} />}
              {i.label}
              <small>{i.hint}</small>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

"use client";
import "../css/base.css";
import { shared } from "./shared.ts";
import "../css/toast.css";

type Said = {
  /** something went wrong */
  tone?: "bad";
  /** the way back */
  undo?: () => void;
  words?: { undo?: string };
};
const said = shared<Said & { says: string }>();
let n = 0;
/** Over a dialog too, which is over the page. */
const show = (d: HTMLDivElement | null) => {
  if (d && !d.matches(":popover-open")) d.showPopover();
};
let later: ReturnType<typeof setTimeout>;
/** Says what was done, on the page's `Toast`. It stays longer when there's something to read or to press. */
export function toast(says: string, more: Said = {}) {
  clearTimeout(later);
  n++;
  said.set({ says, ...more });
  later = setTimeout(() => said.set(), more.undo || more.tone ? 8000 : 3000);
}
/** Takes away what was said, if it was that something went wrong: it's put right. */
export function mended() {
  if (said.get()?.tone === "bad") said.set();
}
/** What's being said, if anything is. One for the whole page. */
export function Toast() {
  const t = said.use();
  return (
    t && (
      <div
        // each is one of its own, so it's over whatever was opened since the last
        key={n}
        className="raea raea-toast"
        data-tone={t.tone}
        role={t.tone ? "alert" : "status"}
        popover="manual"
        ref={show}
      >
        <span>{t.says}</span>
        {t.undo && (
          <button
            type="button"
            onClick={() => {
              t.undo!();
              said.set();
            }}
          >
            {t.words?.undo ?? "Undo"}
          </button>
        )}
      </div>
    )
  );
}

import { createSignal, Show, untrack } from "solid-js";
import "../css/base.css";
import "../css/toast.css";

type Said = {
  /** something went wrong */
  tone?: "bad";
  /** the way back */
  undo?: () => void;
  words?: { undo?: string };
};
const [said, setSaid] = createSignal<Said & { says: string }>();
let later: ReturnType<typeof setTimeout>;
/** Says what was done, on the page's `Toast`. It stays longer when there's something to read or to press. */
export function toast(says: string, more: Said = {}) {
  clearTimeout(later);
  setSaid({ says, ...more });
  later = setTimeout(() => setSaid(), more.undo || more.tone ? 8000 : 3000);
}
/** Takes away what was said, if it was that something went wrong: it's put right. */
export function mended() {
  if (untrack(said)?.tone === "bad") setSaid();
}
/** What's being said, if anything is. One for the whole page. */
export const Toast = () => (
  <Show when={said()} keyed>
    {(t) => (
      <div
        class="raea raea-toast"
        data-tone={t.tone}
        role={t.tone ? "alert" : "status"}
        popover="manual"
        // over a dialog too, which is over the page
        ref={(d) => queueMicrotask(() => d.isConnected && d.showPopover())}
      >
        <span>{t.says}</span>
        <Show when={t.undo}>
          <button
            type="button"
            onClick={() => {
              t.undo!();
              setSaid();
            }}
          >
            {t.words?.undo ?? "Undo"}
          </button>
        </Show>
      </div>
    )}
  </Show>
);

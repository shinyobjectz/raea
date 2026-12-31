import type { JSX } from "@solidjs/web";
import { createEffect, omit, untrack } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { call } from "./call.ts";
import { Icon } from "./icon.tsx";
import "../css/field.css";
import "../css/say.css";

type Own = {
  /** what's said here: said aloud, and shown while it's empty unless there's a `placeholder` */
  label: string;
  placeholder?: string;
  /** what it begins with. Another one takes the place of what was written */
  start?: string;
  /** what's on the button that sends it */
  icon?: IconName;
  /** before the words: who's saying it, or a button */
  lead?: JSX.Element;
  /** it can go with nothing in it */
  allowEmpty?: boolean;
  /** the line itself, to put the keyboard in */
  ref?: (line: HTMLInputElement) => void;
  onText?: (text: string) => void;
  onEscape?: () => void;
  /** It empties once this comes back with something true, and otherwise keeps what was written. */
  onSend: (text: string) => unknown;
  words?: { send?: string };
};
const OWN = [
  ...(["label", "placeholder", "start", "icon", "lead", "allowEmpty"] as const),
  ...(["ref", "onText", "onEscape", "onSend", "words"] as const),
] as const;
export type SayProps = Own & Omit<JSX.IntrinsicElements["form"], keyof Own>;
/** A line to say something in, with what sends it. */
export function Say(p: SayProps) {
  let line!: HTMLInputElement;
  // by itself, because Solid gives an input its `value` again whenever anything else about it changes
  createEffect(
    () => p.start ?? "",
    (start) => {
      line.value = start;
    },
    { defer: true },
  );
  return (
    <form
      {...omit(p, ...OWN)}
      class={["raea raea-say", p.class]}
      onSubmit={async (e) => {
        call(p.onSubmit, e);
        e.preventDefault();
        const text = line.value.trim();
        if ((text || p.allowEmpty) && (await p.onSend(text))) line.value = "";
      }}
    >
      {p.lead}
      <input
        class="raea-input"
        name="text"
        autocomplete="off"
        aria-label={p.label}
        placeholder={p.placeholder ?? p.label}
        ref={(f) => {
          line = f;
          f.value = untrack(() => p.start ?? "");
          p.ref?.(f);
        }}
        onInput={(e) => p.onText?.(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !p.onEscape) return;
          e.stopPropagation();
          p.onEscape();
        }}
      />
      <button type="submit" aria-label={p.words?.send ?? "Send"} data-tip={p.words?.send ?? "Send"}>
        <Icon name={p.icon ?? "send"} />
      </button>
    </form>
  );
}

import type { JSX } from "@solidjs/web";
import { createSignal, omit, Show } from "solid-js";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import "../css/field.css";
import "../css/search.css";

type Own = {
  value?: string;
  /** each letter, as it's typed */
  onChange: (text: string) => void;
  /** what's searched */
  label: string;
  placeholder?: string;
  /** it's only an icon until it's pressed, and again once it's left empty */
  folds?: boolean;
  words?: { open?: string; close?: string };
};
export type SearchProps = Own & Omit<JSX.IntrinsicElements["span"], keyof Own>;
/** A search over what's on the page. */
export function Search(p: SearchProps) {
  const [open, setOpen] = createSignal(false),
    shut = () => {
      setOpen(false);
      p.onChange("");
    };
  let box!: HTMLInputElement;
  const Box = (more: JSX.IntrinsicElements["input"]) => (
    <input
      {...more}
      ref={box}
      class="raea-input"
      autocomplete="off"
      aria-label={p.label}
      placeholder={p.placeholder ?? (p.folds ? undefined : p.label)}
      value={p.value ?? ""}
      onInput={(e) => p.onChange(e.currentTarget.value)}
    />
  );
  const rest = omit(p, "value", "onChange", "label", "placeholder", "folds", "words");
  return (
    <Show
      when={p.folds}
      fallback={
        <label {...(rest as JSX.IntrinsicElements["label"])} class={["raea raea-search", p.class]}>
          <Icon name="search" />
          <Box />
        </label>
      }
    >
      <span
        {...rest}
        class={["raea raea-search", p.class]}
        data-folds=""
        data-open={open() ? "" : undefined}
      >
        <IconButton
          icon="search"
          label={p.words?.open ?? "Search here"}
          onClick={() => {
            setOpen(true);
            requestAnimationFrame(() => box.focus());
          }}
        />
        <Box
          tabindex={open() ? 0 : -1}
          onKeyDown={(e) => e.key === "Escape" && shut()}
          onBlur={() => !p.value && setOpen(false)}
        />
        {open() && (
          <IconButton icon="close" label={p.words?.close ?? "Close search"} onClick={shut} />
        )}
      </span>
    </Show>
  );
}

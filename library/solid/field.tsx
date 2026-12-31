import type { JSX } from "@solidjs/web";
import { createEffect, createUniqueId, omit, Show, untrack } from "solid-js";
import "../css/base.css";
import "../css/field.css";

type Own = {
  label: JSX.Element;
  /** says that it can't be left empty. The input's own `required` holds a form to it */
  required?: boolean;
  /** what's wrong with what's in it */
  error?: string;
  words?: { required?: string };
};
export type FieldProps = Own & Omit<JSX.IntrinsicElements["label"], keyof Own>;
/** Something to fill in, with its name over it: an `Input`, a `<select>`, or an input of your own. */
export function Field(p: FieldProps) {
  const id = createUniqueId();
  let box!: HTMLLabelElement;
  // the browser knows which input it's around, whoever drew that
  createEffect(
    () => !!p.error,
    (wrong) => {
      const its = wrong && box.control;
      if (!its) return;
      its.setAttribute("aria-invalid", "true");
      its.setAttribute("aria-describedby", id);
      return () => {
        its.removeAttribute("aria-invalid");
        its.removeAttribute("aria-describedby");
      };
    },
  );
  return (
    <label
      {...omit(p, "label", "required", "error", "words", "children")}
      ref={[(l) => (box = l), p.ref]}
      class={["raea raea-field", p.class]}
    >
      <span>
        {p.label}
        {p.required && <small>{p.words?.required ?? "Must have"}</small>}
      </span>
      {p.children}
      <Show when={p.error}>
        <small id={id} role="alert">
          {p.error}
        </small>
      </Show>
    </label>
  );
}

type OwnInput = {
  value?: string;
  /** what's in it, once it's left. One that's `required` isn't given while it's empty */
  onChange?: (text: string) => void;
  /** how many lines it has, if it's more than one */
  rows?: number;
};
export type InputProps = OwnInput & Omit<JSX.IntrinsicElements["input"], keyof OwnInput>;
/** A line to type in, or a few. */
export function Input(p: InputProps) {
  type Box = HTMLInputElement & HTMLTextAreaElement;
  let box!: Box;
  // by itself, because Solid gives an input its `value` again whenever anything else about it changes
  createEffect(
    () => p.value ?? "",
    (value) => {
      box.value = value;
    },
    { defer: true },
  );
  const rest = omit(p, "value", "onChange", "rows"),
    begin = (it: HTMLInputElement | HTMLTextAreaElement) => {
      box = it as Box;
      box.value = untrack(() => p.value ?? "");
    },
    put = (e: { currentTarget: { value: string } }) => {
      const text = e.currentTarget.value;
      if (text.trim() || !p.required) p.onChange?.(text);
    };
  return (
    <Show
      when={p.rows}
      fallback={
        <input {...rest} ref={[begin, p.ref]} class={["raea raea-input", p.class]} onChange={put} />
      }
    >
      <textarea
        {...(rest as JSX.IntrinsicElements["textarea"])}
        ref={[begin, p.ref as JSX.IntrinsicElements["textarea"]["ref"]]}
        class={["raea raea-input", p.class]}
        rows={p.rows}
        onChange={put}
      />
    </Show>
  );
}

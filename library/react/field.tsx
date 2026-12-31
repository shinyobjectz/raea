"use client";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
} from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/field.css";

type Own = {
  label: ReactNode;
  /** says that it can't be left empty. The input's own `required` holds a form to it */
  required?: boolean;
  /** what's wrong with what's in it */
  error?: string;
  words?: { required?: string };
};
export type FieldProps = Own & Omit<ComponentProps<"label">, keyof Own>;
/** Something to fill in, with its name over it: an `Input`, a `<select>`, or an input of your own. */
export function Field({
  label,
  required,
  error,
  words,
  ref,
  className,
  children,
  ...rest
}: FieldProps) {
  const id = useId(),
    box = useRef<HTMLLabelElement>(null),
    wrong = !!error;
  useImperativeHandle(ref, () => box.current!);
  // the browser knows which input it's around, whoever drew that
  useEffect(() => {
    const its = wrong && box.current!.control;
    if (!its) return;
    its.setAttribute("aria-invalid", "true");
    its.setAttribute("aria-describedby", id);
    return () => {
      its.removeAttribute("aria-invalid");
      its.removeAttribute("aria-describedby");
    };
  }, [wrong, id]);
  return (
    <label {...rest} ref={box} className={cx("raea raea-field", className)}>
      <span>
        {label}
        {required && <small>{words?.required ?? "Must have"}</small>}
      </span>
      {children}
      {error && (
        <small id={id} role="alert">
          {error}
        </small>
      )}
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
export type InputProps = OwnInput & Omit<ComponentProps<"input">, keyof OwnInput>;
/** A line to type in, or a few. */
export function Input({ value = "", onChange, rows, className, ref, ...rest }: InputProps) {
  const box = useRef<HTMLInputElement>(null),
    is = { className: cx("raea raea-input", className), defaultValue: value };
  useImperativeHandle(ref, () => box.current!);
  useEffect(() => {
    box.current!.value = value;
  }, [value]);
  // the browser's own "change", because React's is every letter
  useEffect(() => {
    const it = box.current!,
      put = () => {
        if (it.value.trim() || !rest.required) onChange?.(it.value);
      };
    it.addEventListener("change", put);
    return () => it.removeEventListener("change", put);
  });
  return rows ? (
    <textarea
      {...(rest as ComponentProps<"textarea">)}
      {...is}
      ref={box as Ref<unknown> as Ref<HTMLTextAreaElement>}
      rows={rows}
    />
  ) : (
    <input {...rest} {...is} ref={box} />
  );
}

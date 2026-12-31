"use client";
import { type ComponentProps, useRef, useState } from "react";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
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
export type SearchProps = Own & Omit<ComponentProps<"span">, keyof Own>;
/** A search over what's on the page. */
export function Search({
  value = "",
  onChange,
  label,
  placeholder,
  folds,
  words,
  className,
  ...rest
}: SearchProps) {
  const [open, setOpen] = useState(false),
    line = useRef<HTMLInputElement>(null),
    shut = () => {
      setOpen(false);
      onChange("");
    },
    box: ComponentProps<"input"> = {
      ref: line,
      className: "raea-input",
      autoComplete: "off",
      "aria-label": label,
      placeholder: placeholder ?? (folds ? undefined : label),
      value,
      onChange: (e) => onChange(e.currentTarget.value),
    };
  if (!folds)
    return (
      <label {...(rest as ComponentProps<"label">)} className={cx("raea raea-search", className)}>
        <Icon name="search" />
        <input {...box} />
      </label>
    );
  return (
    <span
      {...rest}
      className={cx("raea raea-search", className)}
      data-folds=""
      data-open={open ? "" : undefined}
    >
      <IconButton
        icon="search"
        label={words?.open ?? "Search here"}
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => line.current?.focus());
        }}
      />
      <input
        {...box}
        tabIndex={open ? 0 : -1}
        onKeyDown={(e) => e.key === "Escape" && shut()}
        onBlur={() => !value && setOpen(false)}
      />
      {open && <IconButton icon="close" label={words?.close ?? "Close search"} onClick={shut} />}
    </span>
  );
}

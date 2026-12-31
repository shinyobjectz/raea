"use client";
import { type ComponentProps, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import "../css/base.css";
import { Button, IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
import "../css/dialog.css";

type Own = {
  /** what it's called */
  label: string;
  wide?: boolean;
  onClose: () => void;
  words?: { close?: string };
};
export type DialogProps = Own & Omit<ComponentProps<"dialog">, keyof Own>;
/** Something over the page, until it's closed or pressed beside. It's open for as long as it's there. */
export function Dialog({
  label,
  wide,
  onClose,
  onClick,
  words,
  className,
  children,
  ref,
  ...rest
}: DialogProps) {
  const box = useRef<HTMLDialogElement>(null),
    [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => box.current!);
  useLayoutEffect(() => {
    if (!box.current!.open) box.current!.showModal();
    setOpen(true);
  }, []);
  return (
    <dialog
      {...rest}
      ref={box}
      aria-label={label}
      className={cx("raea raea-dialog", className)}
      data-wide={wide ? "" : undefined}
      onClose={() => onClose()}
      onClick={(e) => {
        onClick?.(e);
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <IconButton
        icon="close"
        label={words?.close ?? "Close"}
        className="shut"
        onClick={() => box.current!.close()}
      />
      {/* after it's open, or React's autoFocus finds nothing it can focus on */}
      {open && children}
    </dialog>
  );
}

type OwnAsk = {
  title: string;
  /** what its button says */
  submit: string;
  /** what was filled in. It stays open if this comes back with something false */
  onSubmit: (given: FormData) => unknown;
  onClose: () => void;
};
export type AskProps = OwnAsk & Omit<DialogProps, keyof OwnAsk | "label">;
/** Something to fill in, over the page. */
export const Ask = ({ title, submit, onSubmit, children, ...rest }: AskProps) => (
  <Dialog {...rest} label={title}>
    <form
      className="raea raea-ask"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSubmit(new FormData(e.currentTarget))) rest.onClose();
      }}
    >
      <h2>{title}</h2>
      {children}
      <Button kind="main" type="submit">
        {submit}
      </Button>
    </form>
  </Dialog>
);

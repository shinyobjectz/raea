import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import "../css/base.css";
import { Button, IconButton } from "./button.tsx";
import { call } from "./call.ts";
import "../css/dialog.css";

type Own = {
  /** what it's called */
  label: string;
  wide?: boolean;
  onClose: () => void;
  words?: { close?: string };
};
export type DialogProps = Own & Omit<JSX.IntrinsicElements["dialog"], keyof Own>;
/** Something over the page, until it's closed or pressed beside. It's open for as long as it's there. */
export const Dialog = (p: DialogProps) => (
  <dialog
    {...omit(p, "label", "wide", "onClose", "words", "children")}
    aria-label={p.label}
    class={["raea raea-dialog", p.class]}
    data-wide={p.wide ? "" : undefined}
    ref={(d) => queueMicrotask(() => d.showModal())}
    onClose={() => p.onClose()}
    onClick={(e) => {
      call(p.onClick, e);
      if (e.target === e.currentTarget) e.currentTarget.close();
    }}
  >
    <IconButton
      icon="close"
      label={p.words?.close ?? "Close"}
      class="shut"
      onClick={(e) => (e.currentTarget as Element).closest("dialog")!.close()}
    />
    {p.children}
  </dialog>
);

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
export const Ask = (p: AskProps) => (
  <Dialog {...omit(p, "title", "submit", "onSubmit", "children")} label={p.title}>
    <form
      class="raea raea-ask"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await p.onSubmit(new FormData(e.currentTarget as HTMLFormElement))) p.onClose();
      }}
    >
      <h2>{p.title}</h2>
      {p.children}
      <Button kind="main" type="submit">
        {p.submit}
      </Button>
    </form>
  </Dialog>
);

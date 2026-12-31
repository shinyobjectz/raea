import type { JSX } from "@solidjs/web";
import { omit, Show } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import "../css/button.css";

type Kind = "main" | "solid" | "ghost" | "quiet";
type Own = {
  /** one `main` to a page: what you came to do. `solid` is for the rest, `ghost` for the least of them */
  kind?: Kind;
  icon?: IconName;
  /** it was pressed, and what it does isn't done yet */
  busy?: boolean;
  /** where it leads: it's a link then */
  href?: string;
  target?: string;
  /** what the file it leads to is called once it's here */
  download?: string;
};
export type ButtonProps = Own & Omit<JSX.IntrinsicElements["button"], keyof Own>;
/** A button with words. */
export const Button = (p: ButtonProps) => {
  const rest = omit(p, "kind", "icon", "busy", "href", "target", "download", "children"),
    Inside = () => (
      <>
        {p.icon && <Icon name={p.icon} />}
        {p.children}
      </>
    );
  return (
    <Show
      when={p.href}
      fallback={
        <button
          type="button"
          data-busy={p.busy || undefined}
          {...rest}
          class={["raea raea-button", p.class]}
          data-kind={p.kind ?? "solid"}
        >
          <Inside />
        </button>
      }
    >
      <a
        {...(rest as JSX.IntrinsicElements["a"])}
        class={["raea raea-button", p.class]}
        data-kind={p.kind ?? "solid"}
        href={p.href}
        target={p.target}
        rel={p.target && "noreferrer"}
        download={p.download}
      >
        <Inside />
      </a>
    </Show>
  );
};

type OwnIcon = {
  /** without one, what it shows is its children */
  icon?: IconName;
  /** what it's called: said aloud, and shown on hover where the page has a `Tooltip` */
  label: string;
  kind?: Kind;
  /** whether it's on, for one that stays pressed */
  value?: boolean;
};
export type IconButtonProps = OwnIcon & Omit<JSX.IntrinsicElements["button"], keyof OwnIcon>;
/** A button that is only an icon. A `Dot` in it sits on its corner. */
export const IconButton = (p: IconButtonProps) => (
  <button
    type="button"
    data-tip={p.label}
    aria-pressed={p.value === undefined ? undefined : p.value ? "true" : "false"}
    {...omit(p, "icon", "label", "kind", "value", "children")}
    aria-label={p.label}
    class={["raea raea-button", p.class]}
    data-kind={p.kind ?? "quiet"}
    data-square=""
  >
    {p.icon && <Icon name={p.icon} />}
    {p.children}
  </button>
);

type OwnDot = {
  /** what it means, unless what it's on says so */
  label?: string;
  /** how many: it's a number then */
  count?: number;
};
export type DotProps = OwnDot & Omit<JSX.IntrinsicElements["i"], keyof OwnDot>;
/** Something's here for you, on the corner of whatever it's in. */
export const Dot = (p: DotProps) => (
  <i
    role={p.label ? "img" : undefined}
    aria-label={p.label}
    {...omit(p, "label", "count")}
    class={["raea raea-dot", p.class]}
    data-count={p.count === undefined ? undefined : ""}
  >
    {p.count}
  </i>
);

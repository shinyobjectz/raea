import type { ComponentProps } from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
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
export type ButtonProps = Own & Omit<ComponentProps<"button">, keyof Own>;
/** A button with words. */
export function Button({
  kind = "solid",
  icon,
  busy,
  href,
  target,
  download,
  className,
  children,
  ...rest
}: ButtonProps) {
  const is = { className: cx("raea raea-button", className), "data-kind": kind },
    inside = (
      <>
        {icon && <Icon name={icon} />}
        {children}
      </>
    );
  if (!href)
    return (
      <button type="button" data-busy={busy ? "" : undefined} {...rest} {...is}>
        {inside}
      </button>
    );
  return (
    <a
      {...(rest as ComponentProps<"a">)}
      {...is}
      href={href}
      target={target}
      rel={target && "noreferrer"}
      download={download}
    >
      {inside}
    </a>
  );
}

type OwnIcon = {
  /** without one, what it shows is its children */
  icon?: IconName;
  /** what it's called: said aloud, and shown on hover where the page has a `Tooltip` */
  label: string;
  kind?: Kind;
  /** whether it's on, for one that stays pressed */
  value?: boolean;
};
export type IconButtonProps = OwnIcon & Omit<ComponentProps<"button">, keyof OwnIcon>;
/** A button that is only an icon. A `Dot` in it sits on its corner. */
export const IconButton = ({
  icon,
  label,
  kind = "quiet",
  value,
  className,
  children,
  ...rest
}: IconButtonProps) => (
  <button
    type="button"
    data-tip={label}
    aria-pressed={value}
    {...rest}
    aria-label={label}
    className={cx("raea raea-button", className)}
    data-kind={kind}
    data-square=""
  >
    {icon && <Icon name={icon} />}
    {children}
  </button>
);

type OwnDot = {
  /** what it means, unless what it's on says so */
  label?: string;
  /** how many: it's a number then */
  count?: number;
};
export type DotProps = OwnDot & Omit<ComponentProps<"i">, keyof OwnDot | "children">;
/** Something's here for you, on the corner of whatever it's in. */
export const Dot = ({ label, count, className, ...rest }: DotProps) => (
  <i
    role={label ? "img" : undefined}
    aria-label={label}
    {...rest}
    className={cx("raea raea-dot", className)}
    data-count={count === undefined ? undefined : ""}
  >
    {count}
  </i>
);

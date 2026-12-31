import type { ComponentProps, ReactNode } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/empty.css";

type Own = {
  /** a drawing over the words */
  lead?: ReactNode;
  /** what would change that: a `Button` */
  action?: ReactNode;
};
export type EmptyProps = Own & Omit<ComponentProps<"div">, keyof Own>;
/** Nothing's here: why, and what would change that. */
export const Empty = ({ lead, action, className, children, ...rest }: EmptyProps) => (
  <div {...rest} className={cx("raea raea-empty", className)}>
    {lead}
    <p>{children}</p>
    {action}
  </div>
);

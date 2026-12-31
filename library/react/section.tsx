import type { ComponentProps, ReactNode } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/section.css";

type Own = {
  title: ReactNode;
  /** how many are in it */
  count?: number;
};
export type SectionProps = Own & Omit<ComponentProps<"section">, keyof Own>;
/** A part of a page under its own heading. */
export const Section = ({ title, count, className, children, ...rest }: SectionProps) => (
  <section {...rest} className={cx("raea raea-section", className)}>
    <h2>
      {title}
      {count !== undefined && <small>{count}</small>}
    </h2>
    {children}
  </section>
);

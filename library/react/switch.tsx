"use client";
import type { ComponentProps } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import "../css/switch.css";

type Own = { value?: boolean; onChange?: (on: boolean) => void; label?: string };
export type SwitchProps = Own & Omit<ComponentProps<"input">, keyof Own>;
/** Something that's either so or not. It needs a `label`, unless it's in a `<label>` with words. In a form, one with a
 *  `name` says "yes" while it's on, and without an `onChange` it begins as its `value` and keeps itself. */
export const Switch = ({ value, onChange, label, className, ...rest }: SwitchProps) => (
  <input
    {...rest}
    type="checkbox"
    role="switch"
    aria-label={label}
    className={cx("raea raea-switch", className)}
    value={rest.name ? "yes" : undefined}
    {...(onChange && value !== undefined ? { checked: value } : { defaultChecked: value })}
    onChange={(e) => onChange?.(e.currentTarget.checked)}
  />
);

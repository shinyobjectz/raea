import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import "../css/base.css";
import "../css/switch.css";

type Own = { value?: boolean; onChange?: (on: boolean) => void; label?: string };
export type SwitchProps = Own & Omit<JSX.IntrinsicElements["input"], keyof Own>;
/** Something that's either so or not. It needs a `label`, unless it's in a `<label>` with words. In a form, one with a
 *  `name` says "yes" while it's on. */
export const Switch = (p: SwitchProps) => (
  <input
    {...omit(p, "value", "onChange", "label")}
    type="checkbox"
    role="switch"
    aria-label={p.label}
    class={["raea raea-switch", p.class]}
    value={p.name ? "yes" : undefined}
    checked={p.value}
    onChange={(e) => p.onChange?.(e.currentTarget.checked)}
  />
);

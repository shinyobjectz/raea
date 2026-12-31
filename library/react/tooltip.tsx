"use client";
import { useEffect, useRef } from "react";
import { tips } from "../core/tip.ts";
import "../css/base.css";
import "../css/tag.css";
import "../css/tooltip.css";

/** The name of whatever is under the pointer. One for the whole page: it reads `data-tip` from anything, `data-pic` for a
 *  picture over it, and `data-tags` for what it is, as JSON: `[[tone, name, value], …]`. It stands under what it names, or
 *  to the right of it inside anything with `data-tip-side="right"`. A finger doesn't get one, so whatever has only an icon
 *  has an `aria-label` too. */
export function Tooltip() {
  const tip = useRef<HTMLSpanElement>(null);
  useEffect(() => tips(() => tip.current!), []);
  return <span ref={tip} className="raea raea-tooltip" popover="manual" />;
}

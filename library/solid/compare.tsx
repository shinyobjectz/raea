import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import "../css/base.css";
import "../css/compare.css";

type Own = {
  /** pictures of one frame, the same shape */
  before: string;
  after: string;
  /** where the line is, 0 to 100: `after` is to its right */
  value: number;
  onChange: (value: number) => void;
  words?: {
    before?: string;
    after?: string;
    /** the line, for somebody who can't see it */
    line?: string;
  };
};
export type CompareProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own | "children">;
/** The same frame before and after a change, with a line to drag between them. */
export function Compare(p: CompareProps) {
  const before = () => p.words?.before ?? "Before",
    after = () => p.words?.after ?? "After";
  return (
    <div
      {...omit(p, "before", "after", "value", "onChange", "words", "style")}
      class={["raea raea-compare", p.class]}
      style={{ "--at": `${p.value}%`, ...(p.style as JSX.CSSProperties) }}
    >
      <img src={p.before} alt={before()} />
      <div class="after">
        <img src={p.after} alt={after()} />
      </div>
      <i class="line" />
      <span>{before()}</span>
      <span>{after()}</span>
      <input
        type="range"
        aria-label={p.words?.line ?? `${before()} or ${after()}`}
        min={0}
        max={100}
        step={0.1}
        value={p.value}
        onInput={(e) => p.onChange(+e.currentTarget.value)}
      />
    </div>
  );
}

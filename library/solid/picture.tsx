import type { JSX } from "@solidjs/web";
import { createSignal, omit, onCleanup, Show } from "solid-js";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import { Mark } from "./logo.tsx";
import "../css/picture.css";

type Own = {
  /** what it's a picture of */
  label: string;
  src?: string;
  /** a person's photo. Anything else is framed as a logo */
  round?: boolean;
  /** what it's called in the form it's in */
  name?: string;
  /** in pixels: 64, unless it's in something that says otherwise */
  size?: number;
  style?: JSX.CSSProperties;
  onChange?: (file: File) => void;
};
export type PictureProps = Own & Omit<JSX.IntrinsicElements["label"], keyof Own>;
/** A picture to choose, shown as it will be. */
export function Picture(p: PictureProps) {
  const [mine, setMine] = createSignal<string>(),
    src = () => mine() ?? p.src;
  let made: string | undefined;
  const drop = () => made && URL.revokeObjectURL(made);
  onCleanup(drop);
  return (
    <label
      data-tip={p.label}
      {...omit(p, "label", "src", "round", "name", "size", "onChange", "children")}
      class={["raea raea-picture", p.class]}
      style={{ "--size": p.size && `${p.size}px`, ...p.style }}
      data-round={p.round ? "" : undefined}
    >
      <Show when={src()} fallback={p.children ?? <Icon name="image" />}>
        {p.round ? <img src={src()} alt="" /> : <Mark src={src()!} />}
      </Show>
      <input
        type="file"
        name={p.name ?? "picture"}
        accept="image/*"
        aria-label={p.label}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (!file) return;
          drop();
          made = URL.createObjectURL(file);
          setMine(made);
          p.onChange?.(file);
        }}
      />
    </label>
  );
}

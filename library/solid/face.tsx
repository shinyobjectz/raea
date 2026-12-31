import type { JSX } from "@solidjs/web";
import { For, omit, Show } from "solid-js";
import "../css/base.css";
import { Icon } from "./icon.tsx";
import "../css/face.css";

type Own = {
  /** the address of a picture of them. Without one there's a plain figure, or the children */
  photo?: string;
  /** their name, where it isn't written beside it */
  label?: string;
  /** in pixels: 24, unless it's in something that says otherwise */
  size?: number;
  style?: JSX.CSSProperties;
};
export type FaceProps = Own & Omit<JSX.IntrinsicElements["span"], keyof Own>;
/** A person, or whoever else does something. */
export const Face = (p: FaceProps) => (
  <span
    role={p.label ? "img" : undefined}
    aria-label={p.label}
    {...omit(p, "photo", "label", "size", "children")}
    class={["raea raea-face", p.class]}
    style={{ "--size": p.size && `${p.size}px`, ...p.style }}
  >
    <Show when={p.photo} fallback={p.children ?? <Icon name="user" />}>
      <img src={p.photo} alt="" />
    </Show>
  </span>
);

type OwnFaces = { items: { id: string; photo?: string }[]; most?: number };
export type FacesProps = OwnFaces & Omit<JSX.IntrinsicElements["span"], keyof OwnFaces>;
/** A few people, one over the edge of the next. */
export const Faces = (p: FacesProps) => (
  <Show when={p.items.length}>
    <span {...omit(p, "items", "most")} class={["raea raea-faces", p.class]}>
      <For each={p.items.slice(0, p.most ?? 3)} keyed={(i) => i.id}>
        {(i) => <Face photo={i().photo} />}
      </For>
    </span>
  </Show>
);

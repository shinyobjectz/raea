import type { ComponentProps, CSSProperties } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/face.css";

type Own = {
  /** the address of a picture of them. Without one there's a plain figure, or the children */
  photo?: string;
  /** their name, where it isn't written beside it */
  label?: string;
  /** in pixels: 24, unless it's in something that says otherwise */
  size?: number;
};
export type FaceProps = Own & Omit<ComponentProps<"span">, keyof Own>;
/** A person, or whoever else does something. */
export const Face = ({ photo, label, size, className, style, children, ...rest }: FaceProps) => (
  <span
    role={label ? "img" : undefined}
    aria-label={label}
    {...rest}
    className={cx("raea raea-face", className)}
    style={{ "--size": size && `${size}px`, ...style } as CSSProperties}
  >
    {photo ? <img src={photo} alt="" /> : (children ?? <Icon name="user" />)}
  </span>
);

type OwnFaces = { items: { id: string; photo?: string }[]; most?: number };
export type FacesProps = OwnFaces & Omit<ComponentProps<"span">, keyof OwnFaces | "children">;
/** A few people, one over the edge of the next. */
export const Faces = ({ items, most = 3, className, ...rest }: FacesProps) =>
  items.length > 0 && (
    <span {...rest} className={cx("raea raea-faces", className)}>
      {items.slice(0, most).map((i) => (
        <Face key={i.id} photo={i.photo} />
      ))}
    </span>
  );

"use client";
import { type ComponentProps, type CSSProperties, useEffect, useState } from "react";
import "../css/base.css";
import { cx } from "./cx.ts";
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
  onChange?: (file: File) => void;
};
export type PictureProps = Own & Omit<ComponentProps<"label">, keyof Own>;
/** A picture to choose, shown as it will be. */
export function Picture({
  label,
  src,
  round,
  name = "picture",
  size,
  onChange,
  className,
  style,
  children,
  ...rest
}: PictureProps) {
  const [mine, setMine] = useState<string>(),
    shown = mine ?? src;
  useEffect(() => () => void (mine && URL.revokeObjectURL(mine)), [mine]);
  return (
    <label
      data-tip={label}
      {...rest}
      className={cx("raea raea-picture", className)}
      style={{ "--size": size && `${size}px`, ...style } as CSSProperties}
      data-round={round ? "" : undefined}
    >
      {!shown ? (
        (children ?? <Icon name="image" />)
      ) : round ? (
        <img src={shown} alt="" />
      ) : (
        <Mark src={shown} />
      )}
      <input
        type="file"
        name={name}
        accept="image/*"
        aria-label={label}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (!file) return;
          setMine(URL.createObjectURL(file));
          onChange?.(file);
        }}
      />
    </label>
  );
}

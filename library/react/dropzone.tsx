"use client";
import { type ComponentProps, useState } from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/button.css";
import "../css/chip.css";
import "../css/dropzone.css";

type Own = { onFiles: (files: File[]) => void };
export type DropzoneProps = Own & Omit<ComponentProps<"div">, keyof Own>;
/** A place to drop files on. Give people a `FileButton` too: not everybody can drag. */
export function Dropzone({
  onFiles,
  onDragOver,
  onDragLeave,
  onDrop,
  className,
  ...rest
}: DropzoneProps) {
  const [over, setOver] = useState(false);
  return (
    <div
      {...rest}
      className={cx("raea raea-dropzone", className)}
      data-over={over ? "" : undefined}
      onDragOver={(e) => {
        onDragOver?.(e);
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        onDragLeave?.(e);
        setOver(false);
      }}
      onDrop={(e) => {
        onDrop?.(e);
        e.preventDefault();
        setOver(false);
        onFiles([...e.dataTransfer.files]);
      }}
    />
  );
}

type OwnFile = {
  /** a `chip` stands among chips */
  kind?: "main" | "solid" | "ghost" | "chip";
  icon?: IconName;
  /** what it's called, if its words don't say it all */
  label?: string;
  /** which files: "video/*", ".csv" */
  accept?: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
};
export type FileButtonProps = OwnFile & Omit<ComponentProps<"label">, keyof OwnFile>;
/** A button that chooses files. */
export const FileButton = ({
  kind = "solid",
  icon,
  label,
  accept,
  multiple,
  onFiles,
  className,
  children,
  ...rest
}: FileButtonProps) => (
  <label
    {...rest}
    className={cx(kind === "chip" ? "raea raea-chip" : "raea raea-button", className)}
    data-kind={kind}
  >
    {icon && <Icon name={icon} />}
    {children}
    <input
      type="file"
      accept={accept}
      multiple={multiple}
      aria-label={label}
      onChange={(e) => onFiles([...(e.currentTarget.files ?? [])])}
    />
  </label>
);

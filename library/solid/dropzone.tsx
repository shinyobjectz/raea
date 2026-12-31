import type { JSX } from "@solidjs/web";
import { createSignal, omit } from "solid-js";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { call } from "./call.ts";
import { Icon } from "./icon.tsx";
import "../css/button.css";
import "../css/chip.css";
import "../css/dropzone.css";

type Own = { onFiles: (files: File[]) => void };
export type DropzoneProps = Own & Omit<JSX.IntrinsicElements["div"], keyof Own>;
/** A place to drop files on. Give people a `FileButton` too: not everybody can drag. */
export function Dropzone(p: DropzoneProps) {
  const [over, setOver] = createSignal(false);
  return (
    <div
      {...omit(p, "onFiles", "children")}
      class={["raea raea-dropzone", p.class]}
      data-over={over() ? "" : undefined}
      onDragOver={(e) => {
        call(p.onDragOver, e);
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        call(p.onDragLeave, e);
        setOver(false);
      }}
      onDrop={(e) => {
        call(p.onDrop, e);
        e.preventDefault();
        setOver(false);
        p.onFiles([...e.dataTransfer!.files]);
      }}
    >
      {p.children}
    </div>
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
export type FileButtonProps = OwnFile & Omit<JSX.IntrinsicElements["label"], keyof OwnFile>;
/** A button that chooses files. */
export const FileButton = (p: FileButtonProps) => (
  <label
    {...omit(p, "kind", "icon", "label", "accept", "multiple", "onFiles", "children")}
    class={[p.kind === "chip" ? "raea raea-chip" : "raea raea-button", p.class]}
    data-kind={p.kind ?? "solid"}
  >
    {p.icon && <Icon name={p.icon} />}
    {p.children}
    <input
      type="file"
      accept={p.accept}
      multiple={p.multiple}
      aria-label={p.label}
      onChange={(e) => p.onFiles([...(e.currentTarget.files ?? [])])}
    />
  </label>
);

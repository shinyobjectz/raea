"use client";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import "../css/field.css";
import "../css/say.css";

type Own = {
  /** what's said here: said aloud, and shown while it's empty unless there's a `placeholder` */
  label: string;
  placeholder?: string;
  /** what it begins with. Another one takes the place of what was written */
  start?: string;
  /** what's on the button that sends it */
  icon?: IconName;
  /** before the words: who's saying it, or a button */
  lead?: ReactNode;
  /** it can go with nothing in it */
  allowEmpty?: boolean;
  /** the line itself, to put the keyboard in */
  ref?: Ref<HTMLInputElement>;
  onText?: (text: string) => void;
  onEscape?: () => void;
  /** It empties once this comes back with something true, and otherwise keeps what was written. */
  onSend: (text: string) => unknown;
  words?: { send?: string };
};
export type SayProps = Own & Omit<ComponentProps<"form">, keyof Own>;
/** A line to say something in, with what sends it. */
export function Say({
  label,
  placeholder = label,
  start = "",
  icon = "send",
  lead,
  allowEmpty,
  ref,
  onText,
  onEscape,
  onSend,
  onSubmit,
  words,
  className,
  ...rest
}: SayProps) {
  const line = useRef<HTMLInputElement>(null),
    send = words?.send ?? "Send";
  useImperativeHandle(ref, () => line.current!);
  useEffect(() => {
    line.current!.value = start;
  }, [start]);
  return (
    <form
      {...rest}
      className={cx("raea raea-say", className)}
      onSubmit={async (e) => {
        onSubmit?.(e);
        e.preventDefault();
        const it = line.current!,
          text = it.value.trim();
        if ((text || allowEmpty) && (await onSend(text))) it.value = "";
      }}
    >
      {lead}
      <input
        className="raea-input"
        name="text"
        autoComplete="off"
        aria-label={label}
        placeholder={placeholder}
        defaultValue={start}
        ref={line}
        onChange={(e) => onText?.(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !onEscape) return;
          e.stopPropagation();
          onEscape();
        }}
      />
      <button type="submit" aria-label={send} data-tip={send}>
        <Icon name={icon} />
      </button>
    </form>
  );
}

"use client";
import { type ComponentProps, type CSSProperties, Fragment, type ReactNode, useState } from "react";
import type { Standing } from "../core/arrange.ts";
import type { IconName } from "../core/icons.ts";
import "../css/base.css";
import { Dot } from "./button.tsx";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import { Tag, type Tone } from "./tag.tsx";
import "../css/stories.css";

/** Tall cards in a row, to go along. */
export const Stories = ({ className, ...rest }: ComponentProps<"section">) => (
  <section {...rest} className={cx("raea raea-stories", className)} />
);

/* done first, so green grows from the left */
const BAR = ["approved", "changes", "review", "changing"] as const;
type Own = {
  title: string;
  /** how it stands, in a word or two, on the colour of its `tone` */
  note?: string;
  tone?: Tone;
  /** a picture of its newest version */
  still?: string;
  /** that version, to play while it's pointed at. It isn't fetched before */
  video?: string;
  /** whose it is, over its name: a `Logo` */
  lead?: ReactNode;
  /** in its corner: whoever works on it now */
  corner?: ReactNode;
  /** Something to read, as a report: what it is, said over its name. It looks like a page then */
  reads?: string;
  /** nobody has read it yet: how that's said to somebody who can't see the dot */
  unread?: string;
  /** it's being made, and there's no picture yet */
  busy?: boolean;
  /** how many of its versions stand where, as a bar */
  progress?: Partial<Record<Standing, number>>;
  /** what's there while there's no picture */
  children?: ReactNode;
  onOpen?: () => void;
};
export type StoryProps = Own & Omit<ComponentProps<"button">, keyof Own>;
/** One project: its picture, its name, and where it stands. */
export function Story({
  title,
  note,
  tone,
  still,
  video,
  lead,
  corner,
  reads,
  unread,
  busy,
  progress,
  children,
  onOpen,
  onPointerEnter,
  onPointerLeave,
  className,
  ...rest
}: StoryProps) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      onClick={() => onOpen?.()}
      {...rest}
      className={cx("raea raea-story", className)}
      data-starting={busy && !still ? "" : undefined}
      data-reads={reads ? "" : undefined}
      data-unread={unread ? "" : undefined}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        if (e.pointerType === "mouse") setOver(true);
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        setOver(false);
      }}
    >
      {still ? <img src={still} alt="" /> : children}
      {over && still && video && <video src={video} autoPlay muted loop playsInline />}
      {corner && <span className="corner">{corner}</span>}
      <span className="says">
        {lead}
        {reads && (
          <span>
            <Icon name="file" /> {reads}
            {unread && <Dot label={unread} />}
          </span>
        )}
        <b>{title}</b>
        {note && (
          <span>
            <Tag tone={tone ?? "calm"}>{note}</Tag>
          </span>
        )}
        {progress && (
          <span className="bar">
            {BAR.filter((s) => progress[s]).map((s) => (
              <i key={s} data-standing={s} style={{ flexGrow: progress[s] }} />
            ))}
          </span>
        )}
      </span>
    </button>
  );
}

type OwnButton = {
  title: ReactNode;
  /** what it does. Without one, the pictures lie in a pile */
  icon?: IconName;
  /** a few pictures: the address of each, or something of your own */
  stills?: ReactNode[];
  onOpen?: () => void;
};
export type StoryButtonProps = OwnButton & Omit<ComponentProps<"button">, keyof OwnButton>;
/** A card in the same row that isn't a project: the one that begins a new one, from behind which the last ones look out, or
 *  a pile of those that were put away. */
export const StoryButton = ({
  title,
  icon,
  stills = [],
  onOpen,
  className,
  ...rest
}: StoryButtonProps) => {
  const all = stills.map((x) => (typeof x === "string" ? <img src={x} alt="" /> : x));
  return (
    <button
      type="button"
      onClick={() => onOpen?.()}
      {...rest}
      className={cx("raea raea-story", className)}
      data-kind={icon ? "new" : "pile"}
    >
      {icon ? (
        <>
          {all.map((x, i) => (
            <Fragment key={i}>{x}</Fragment>
          ))}
          <span className="sign">
            <Icon name={icon} />
          </span>
          {title}
        </>
      ) : (
        <>
          <span className="pile">
            {all.map((x, i) => (
              <i key={i} style={{ "--i": i, "--n": all.length } as CSSProperties}>
                {x}
              </i>
            ))}
          </span>
          <span>{title}</span>
        </>
      )}
    </button>
  );
};

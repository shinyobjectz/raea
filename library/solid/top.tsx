import type { JSX } from "@solidjs/web";
import { omit, Show } from "solid-js";
import "../css/base.css";
import { IconButton } from "./button.tsx";
import "../css/top.css";

type Own = {
  /** what it's called: the page's one `<h1>`, unless you give an element of your own */
  title: JSX.Element;
  /** before its name: whose it is */
  lead?: JSX.Element;
  onBack?: () => void;
  /** pressing its name */
  onTitle?: () => void;
  /** after its name */
  beside?: JSX.Element;
  /** in the middle: a `Segment`. In a narrow window it's on a line of its own */
  tabs?: JSX.Element;
  words?: { back?: string; title?: string };
};
export type TopProps = Own & Omit<JSX.IntrinsicElements["header"], keyof Own>;
/** The top of a page: the way back, whose it is and what it's called, where you are in it, and what it can do. */
export const Top = (p: TopProps) => {
  const Name = () => (
    <>
      {p.lead}
      {typeof p.title === "string" ? <h1>{p.title}</h1> : p.title}
    </>
  );
  return (
    <header
      {...omit(p, "title", "lead", "onBack", "onTitle", "beside", "tabs", "words", "children")}
      class={["raea raea-top", p.class]}
      data-tabbed={p.tabs ? "" : undefined}
    >
      {p.onBack && (
        <IconButton icon="back" label={p.words?.back ?? "Back"} onClick={() => p.onBack!()} />
      )}
      <Show
        when={p.onTitle}
        fallback={
          <span class="who">
            <Name />
          </span>
        }
      >
        <button type="button" class="who" title={p.words?.title} onClick={() => p.onTitle!()}>
          <Name />
        </button>
      </Show>
      {p.beside}
      {p.tabs}
      <span class="does">{p.children}</span>
    </header>
  );
};

// The one player, and a project's video as it is now in it: made while it's watched, and drawn by the page where that can.
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, omit, Show } from "solid-js";
import { Player as Plays, type PlayerHandle, type PlayerProps } from "../library/solid/player.tsx";
import { Lanes } from "./lanes.tsx";
import { live, type State } from "./live.ts";

type Own = {
  /** a project's video as it is now, in place of `src` */
  live?: { space: string; project: string; of: string };
  /** what's here while there's neither */
  before?: JSX.Element;
};
export function Player(p: Own & PlayerProps<number>) {
  let handle!: PlayerHandle, into!: HTMLDivElement;
  const /** how far a live one is */
    [made, setMade] = createSignal<State>(),
    /** it waits for what comes next */
    [stuck, setStuck] = createSignal(false),
    none = () => !made()?.url && !p.src,
    // the same one however often the page reads its project again
    watched = createMemo(() => p.live && JSON.stringify(p.live));
  createEffect(watched, (is) => {
    setMade();
    if (!is) return;
    return live(handle.video, JSON.parse(is), setMade, into, {
      frame: handle.moved,
      plays: handle.plays,
    });
  });
  return (
    <>
      <Show when={none()}>{p.before}</Show>
      <Plays
        {...omit(p, "live", "before")}
        hidden={none()}
        src={made()?.url || p.src}
        controller={(h) => {
          handle = h;
          h.video.addEventListener("waiting", () => setStuck(true));
          h.video.addEventListener("canplay", () => setStuck(false));
          p.controller?.(h);
        }}
        screen={made()?.drawn}
        ready={made()?.ready}
        under={<div class="drawn" ref={into} hidden={!made()?.drawn} />}
        foot={
          <Show when={made()?.bars?.length ? made() : undefined}>
            {(is) => (
              <Lanes
                of={is().bars!}
                length={is().length}
                now={p.value}
                onSeek={(s) => handle.seek(s)}
              />
            )}
          </Show>
        }
      >
        {(ratio) => (
          <>
            <Show when={made()}>
              {(is) => (
                <span
                  class={[
                    "now",
                    {
                      busy: !is().done && !is().drawn,
                      wrong: !!is().wrong,
                      stuck: !is().drawn && (stuck() || !is().ready.length),
                    },
                  ]}
                >
                  {is().wrong
                    ? "Can’t be made yet"
                    : is().done || is().drawn
                      ? "Up to date"
                      : "Updating"}
                </span>
              )}
            </Show>
            <Show when={made()?.wrong}>{(why) => <p>{why()}</p>}</Show>
            {p.children?.(ratio)}
          </>
        )}
      </Plays>
    </>
  );
}

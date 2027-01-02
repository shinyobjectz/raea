// The workspace's Android phone, to look at and use: for signing it in to Google Play, and for whatever an app asks that
// only a person should answer. While it's open, agents leave it alone.
import { uiText } from "./lang.ts";
import { createSignal, onCleanup } from "solid-js";
import { phone, SCREEN } from "./api.ts";
import { act, Dialog, IconButton, Say } from "./parts.tsx";

const [WIDE, TALL] = [1080, 1920],
  /** how far a press goes before it's a swipe */
  FAR = 24,
  /** how long between one look and the next */
  EVERY = 350;
type Is = { on: boolean; starting?: boolean; signed?: boolean };
export function Screen(p: { onClose: () => void }) {
  const [src, setSrc] = createSignal<string>(),
    [is, setIs] = createSignal<Is>(),
    [wrong, setWrong] = createSignal<string>();
  let shut = false,
    from: { x: number; y: number; at: number } | undefined;
  onCleanup(() => {
    shut = true;
    if (src()) URL.revokeObjectURL(src()!);
  });
  // one look after another, however long each takes
  void (async () => {
    for (let n = 0; !shut; n++) {
      try {
        if (n % 12 === 0) setIs((await phone("state")) as Is);
        const r = await fetch(SCREEN);
        if (!r.ok) throw new Error((await r.json()).error);
        const next = URL.createObjectURL(await r.blob()),
          was = src();
        if (shut) return URL.revokeObjectURL(next);
        setSrc(next);
        setWrong();
        if (n === 0) setIs((await phone("state")) as Is);
        // the one before is still being shown for a moment
        if (was) setTimeout(() => URL.revokeObjectURL(was), 500);
      } catch (e) {
        setWrong((e as Error).message);
        await new Promise((f) => setTimeout(f, 3000));
      }
      await new Promise((f) => setTimeout(f, EVERY));
    }
  })();
  const at = (e: PointerEvent) => {
      const img = e.currentTarget as HTMLImageElement,
        b = img.getBoundingClientRect(),
        side = img.naturalWidth > img.naturalHeight,
        to = (v: number, most: number) => Math.round(Math.min(1, Math.max(0, v)) * most);
      return {
        x: to((e.clientX - b.left) / b.width, side ? TALL : WIDE),
        y: to((e.clientY - b.top) / b.height, side ? WIDE : TALL),
      };
    },
    key = (k: string) => () => void act(phone("key", { key: k }));
  return (
    <Dialog label={uiText("Phone")} class="phone" onClose={p.onClose}>
      <header>
        <h2>{uiText("Phone")}</h2>
        <p class="line">
          {!is()?.on
            ? "Starting. It takes about half a minute."
            : is()!.signed
              ? "Signed in to Google Play. Agents leave it alone while you’re here."
              : "Not signed in. Open Google Play and sign in once: it stays signed in."}
        </p>
      </header>
      <div class="screen">
        {src() ? (
          <img
            src={src()}
            alt="The phone’s screen"
            draggable={false}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              from = { ...at(e), at: e.timeStamp };
            }}
            onPointerUp={(e) => {
              if (!from) return;
              const to = at(e),
                was = from;
              from = undefined;
              void act(
                phone("touch", {
                  at:
                    Math.hypot(to.x - was.x, to.y - was.y) < FAR
                      ? ["tap", was.x, was.y]
                      : [
                          "swipe",
                          was.x,
                          was.y,
                          to.x,
                          to.y,
                          Math.round(Math.min(2000, Math.max(80, e.timeStamp - was.at))),
                        ],
                }),
              );
            }}
          />
        ) : (
          <p class="line">{wrong() ?? "Starting the phone"}</p>
        )}
      </div>
      <div class="keys">
        <IconButton icon="back" label={uiText("Back")} onClick={key("back")} />
        <IconButton icon="home" label={uiText("Home")} onClick={key("home")} />
        <IconButton icon="play" label="Google Play" onClick={() => void act(phone("store", {}))} />
        <IconButton icon="erase" label={uiText("Delete a letter")} onClick={key("delete")} />
        <IconButton icon="enter" label={uiText("Enter")} onClick={key("enter")} />
      </div>
      <Say
        label={uiText("What to type on the phone")}
        placeholder={uiText("Press a field, then type here")}
        words={{ send: uiText("Type it") }}
        icon="arrow"
        onSend={(text) => void act(phone("type", { text }))}
      />
    </Dialog>
  );
}

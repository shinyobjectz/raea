// What the library's pages do: the parts, live, the props that can be tried beside them, and the buttons that copy.
import { type JSX, render } from "@solidjs/web";
import { createEffect, createSignal, For, Show } from "solid-js";
import { ICONS } from "../core/icons.ts";
import { Input } from "../solid/field.tsx";
import { Menu } from "../solid/menu.tsx";
import { Switch } from "../solid/switch.tsx";
import { Toast } from "../solid/toast.tsx";
import { Tooltip } from "../solid/tooltip.tsx";
import { type Demo, demos, Together, tiles } from "./demos.tsx";

const root = document.documentElement,
  here = <T extends Element>(q: string) => [...document.querySelectorAll<T>(q)],
  copied = async (button: Element, text: Promise<string> | string) => {
    const was = button.textContent;
    // Safari only lets a page copy what it asks for in the press itself
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/plain": Promise.resolve(text).then((t) => new Blob([t], { type: "text/plain" })),
      }),
    ]);
    button.textContent = "Copied";
    setTimeout(() => {
      button.textContent = was;
    }, 1500);
  };

/** One line of what can be tried: a prop by its name, and what it's set to. */
const Try = (p: { name: string; children: JSX.Element }) => (
  <label>
    <code>{p.name}</code>
    {p.children}
  </label>
);
const Pick = (p: {
  of: string[];
  value: string;
  none?: boolean;
  onChange: (to: string) => void;
}) => (
  <select class="raea-input" onChange={(e) => p.onChange(e.currentTarget.value)}>
    {p.none && (
      <option value="" selected={!p.value}>
        none
      </option>
    )}
    <For each={p.of}>
      {(o) => (
        <option value={o} selected={o === p.value}>
          {o}
        </option>
      )}
    </For>
  </select>
);

/** A part, with the props that change its look beside it. What a prop may be is read from its type, by the build. */
function Shown(p: { of: Demo; may: Record<string, string[] | "icons"> }) {
  const [now, setNow] = createSignal(p.of.tries),
    put = (name: string, to: string | number | boolean) =>
      setNow((l) => ({ ...l, [name]: to === "" ? undefined : to })),
    names = Object.keys(p.of.tries);
  return (
    <>
      <div class="stage">{p.of.is(now)}</div>
      <Show when={names.length}>
        <div class="tries" role="group" aria-label="Try its props">
          <For each={names}>
            {(name) => {
              const first = p.of.tries[name],
                may = p.may[name],
                of = may === "icons" ? Object.keys(ICONS).sort() : may;
              return (
                <Try name={name}>
                  {typeof first === "boolean" ? (
                    <Switch value={!!now()[name]} onChange={(on) => put(name, on)} />
                  ) : of ? (
                    <Pick of={of} none value={`${first ?? ""}`} onChange={(to) => put(name, to)} />
                  ) : typeof first === "number" ? (
                    <input
                      type="range"
                      min={0}
                      max={first * 2}
                      value={first}
                      onInput={(e) => put(name, +e.currentTarget.value)}
                    />
                  ) : (
                    <Input
                      value={`${first ?? ""}`}
                      onInput={(e) => put(name, e.currentTarget.value)}
                    />
                  )}
                </Try>
              );
            }}
          </For>
        </div>
      </Show>
    </>
  );
}

const FACES = {
  Geist: "Geist, system-ui, sans-serif",
  "The device's own": "system-ui, sans-serif",
  Serif: "Georgia, serif",
  Mono: "ui-monospace, Menlo, monospace",
};
/** Black or white, whichever is read more easily on it. */
const on = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#111" : "#fff";
};
/** A brand to try: its variables are set on this page, so it's seen on the parts, and written down to be copied. */
function Brand() {
  const [light, setLight] = createSignal("#0b6b4f"),
    [dark, setDark] = createSignal("#54d6a8"),
    [round, setRound] = createSignal(10),
    [face, setFace] = createSignal<keyof typeof FACES>("Geist"),
    is = (): Record<string, string> => ({
      "--main": `light-dark(${light()}, ${dark()})`,
      "--on-main": `light-dark(${on(light())}, ${on(dark())})`,
      "--face": FACES[face()],
      "--small": `${Math.round(round() * 0.6)}px`,
      "--mid": `${round()}px`,
      "--large": `${Math.round(round() * 1.6)}px`,
    }),
    written = () =>
      `:root {\n${Object.entries(is())
        // as the parts that are handed out have them
        .map(([k, v]) => `  ${k.replace("--", "--raea-")}: ${v};`)
        .join("\n")}\n}`;
  createEffect(is, (all) => {
    for (const [k, v] of Object.entries(all)) root.style.setProperty(k, v);
  });
  return (
    <>
      <div class="tries raea" role="group" aria-label="Your brand">
        <Try name="--raea-main, light">
          <input type="color" value={light()} onInput={(e) => setLight(e.currentTarget.value)} />
        </Try>
        <Try name="--raea-main, dark">
          <input type="color" value={dark()} onInput={(e) => setDark(e.currentTarget.value)} />
        </Try>
        <Try name="Corners">
          <input
            type="range"
            min={0}
            max={18}
            value={round()}
            onInput={(e) => setRound(+e.currentTarget.value)}
          />
        </Try>
        <Try name="--raea-face">
          <Pick
            of={Object.keys(FACES)}
            value={face()}
            onChange={(to) => setFace(to as keyof typeof FACES)}
          />
        </Try>
      </div>
      <div class="both">
        <For each={["light", "dark"]}>
          {(look) => (
            <div class="demo raea" style={{ "color-scheme": look }}>
              <Together />
            </div>
          )}
        </For>
      </div>
      <div class="code">
        <button type="button" onClick={(e) => copied(e.currentTarget, written())}>
          Copy
        </button>
        <pre tabindex="0">
          <code>{written()}</code>
        </pre>
      </div>
    </>
  );
}

const may = JSON.parse(document.getElementById("may")?.textContent ?? "{}");
for (const place of here<HTMLElement>("[data-demo]")) {
  const name = place.dataset.demo!,
    Tile = tiles[name];
  render(
    () =>
      !("tile" in place.dataset) ? (
        <Shown of={demos[name]} may={may} />
      ) : Tile ? (
        <Tile />
      ) : (
        demos[name].is(() => demos[name].tries)
      ),
    place,
  );
}
for (const place of here("[data-brand]")) render(() => <Brand />, place);
render(
  () => (
    <>
      <Menu />
      <Toast />
      <Tooltip />
    </>
  ),
  document.getElementById("over")!,
);

for (const radio of here<HTMLInputElement>("[name=kind]")) {
  radio.checked = radio.value === root.dataset.kind;
  radio.addEventListener("change", () => {
    root.dataset.kind = radio.value;
    try {
      localStorage.kind = radio.value;
    } catch {}
  });
}
for (const dark of here("[data-dark]"))
  dark.addEventListener("click", () => {
    dark.ariaPressed = `${root.toggleAttribute("data-look")}`;
  });
const tabs = here("[role=tab]");
for (const tab of tabs) {
  tab.addEventListener("click", () => {
    for (const t of tabs) {
      t.ariaSelected = `${t === tab}`;
      (t as HTMLElement).tabIndex = t === tab ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")!)!.hidden = t !== tab;
    }
  });
  tab.addEventListener("keydown", (e) => {
    if (!/^Arrow(Left|Right)$/.test((e as KeyboardEvent).key)) return;
    const other = tabs.find((t) => t !== tab) as HTMLElement;
    other.click();
    other.focus();
  });
}
for (const button of here("[data-copy]"))
  button.addEventListener("click", () => copied(button, button.nextElementSibling!.textContent!));
for (const button of here<HTMLElement>("[data-agent]"))
  button.addEventListener("click", () => {
    const { agent, solid } = button.dataset;
    copied(
      button,
      fetch(
        `/components/${agent}${solid === undefined || root.dataset.kind === "react" ? "" : "-solid"}.md`,
      )
        .then((r) => r.text())
        .then((t) => `${button.dataset.says}\n\n${t}`),
    );
  });
// on a phone the list is over the page, and begins at the part that's open
here('aside [aria-current="page"]')[0]?.scrollIntoView({ block: "nearest" });

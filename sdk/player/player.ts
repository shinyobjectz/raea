// A film playing in a page. Its code runs in a frame of its own with nothing of the page's: no cookies, no network, no way
// to reach around it. The frame asks for parts of files, and this side reads the ones the film was bundled with.
import type { Bundle } from "./build";

export type { Bundle };
/** All a page needs to play a film: where the engine is, and where each of the film's files is and how large. */
export type Site = {
  /** a folder's address, ending in "/" */
  engine: string;
  names: string[];
  /** its code isn't the page's own, so it's kept away from everything on the page */
  strange?: boolean;
  film: Bundle;
  files: Record<string, { at: string; size: number }>;
};
/** For JSON, which has no Maps and no arrays of small numbers. */
export const pack = (_: string, v: any) =>
  v instanceof Map ? { map: [...v] } : v instanceof Int8Array ? { bytes: [...v] } : v;
export const unpack = (_: string, v: any) =>
  Array.isArray(v?.map) ? new Map(v.map) : Array.isArray(v?.bytes) ? Int8Array.from(v.bytes) : v;
export type State = { frame: number; playing: boolean; frames: number; fps: number } & Record<
  string,
  any
>;

/** What may load in the frame: the engine's own files, a film's code, and nothing from anywhere else. The page itself has to
 *  say `frame-src 'none'` in its own policy, or a film could send its frame to another address with something in it. */
const policy = (engine: string, names: string) =>
  [
    "default-src 'none'",
    `script-src ${engine} blob: 'sha256-${names}' 'wasm-unsafe-eval'`,
    "style-src 'unsafe-inline'",
    "worker-src blob:",
  ].join("; ");

/** Files that came whole though a part was asked for: not everything that serves files can give one. */
const whole = new Map<string, ArrayBuffer>();
async function fetched(at: string, from: number, to?: number) {
  const had = whole.get(at);
  if (had) return had.slice(from, to);
  const r = await fetch(at, {
    headers: to === undefined ? {} : { range: `bytes=${from}-${to - 1}` },
  });
  if (!r.ok) throw new Error(`a file of the film didn't come: ${decodeURIComponent(at)}`);
  const all = await r.arrayBuffer();
  if (r.status === 206 || to === undefined) return all;
  whole.set(at, all);
  return all.slice(from, to);
}

/** Files of the engine's own that a film's frame reads through the page. */
const OWN = ["player:mixing.js", "player:takumi.wasm"];
/** Begins an engine in a page. A film is given to it with `load`, and any other that has the same engine after it. */
export function mount(into: HTMLElement, first: Site, told?: (what: string, more: any) => void) {
  const { names, strange } = first,
    engine = new URL(first.engine, location.href).href;
  let { files } = first;
  const file = (name: string) => {
    if (!Object.hasOwn(files, name)) throw new Error(`the film has no file ${name}`);
    return files[name];
  };
  const frame = document.createElement("iframe"),
    { port1: line, port2 } = new MessageChannel(),
    waiting = new Map<number, { yes: (v: any) => void; no: (e: Error) => void }>();
  let asked = 0,
    here: () => void,
    cannot: (e: Error) => void;
  const ready = new Promise<void>((yes, no) => {
    here = yes;
    cannot = no;
  });
  ready.catch(() => {}); // whoever asks for something is told
  frame.sandbox.add("allow-scripts", ...(strange ? [] : ["allow-same-origin"]));
  frame.allow = "autoplay";
  frame.style.cssText = "border:0;width:100%;height:100%;display:block";
  const imports = JSON.stringify({
    imports: Object.fromEntries(names.map((n) => [n, `${engine}${n.replace("/", "-")}.js`])),
  });
  void crypto.subtle.digest("SHA-256", new TextEncoder().encode(imports)).then((sum) => {
    const hash = btoa(String.fromCharCode(...new Uint8Array(sum)));
    frame.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy(engine, hash)}">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}canvas{width:100%;height:100%;object-fit:contain;display:block}</style>
<canvas></canvas><script type="importmap">${imports}</script>
<script type="module" crossorigin src="${engine}start.js"></script>`;
  });
  const hello = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow || e.data !== "raea is ready") return;
    removeEventListener("message", hello);
    frame.contentWindow!.postMessage("hello", "*", [port2]);
  };
  addEventListener("message", hello);
  // whatever comes from the frame may be the film's doing: it can ask for files by name, and it can say how it goes
  line.onmessage = async ({ data }) => {
    const { id, what, args } = data;
    if (!what) {
      const w = waiting.get(id);
      waiting.delete(id);
      return data.error === undefined ? w?.yes(data.ok) : w?.no(new Error(`${data.error}`));
    }
    if (id === undefined) {
      if (what === "here") here();
      if (what === "cannot") cannot(new Error(`${data.why}`));
      return told?.(what, data);
    }
    try {
      if (what === "read") {
        const [name, from, to] = args,
          ok = await fetched(
            OWN.includes(name) ? `${engine}${name.slice(7)}` : file(`${name}`).at,
            Number(from),
            to === undefined ? undefined : Number(to),
          );
        line.postMessage({ id, ok }, [ok]);
      } else if (what === "size") line.postMessage({ id, ok: file(`${args[0]}`).size });
      else throw new Error(`a film can't ask for ${what}`);
    } catch (e: any) {
      line.postMessage({ id, error: `${e.message}` });
    }
  };
  into.append(frame);
  let beat = requestAnimationFrame(function on() {
    beat = requestAnimationFrame(on);
    line.postMessage({ what: "screen" });
  });
  const ask = async <T>(what: string, ...args: unknown[]): Promise<T> => {
    await ready;
    line.postMessage({ id: ++asked, what, args });
    return new Promise((yes, no) => waiting.set(asked, { yes, no }));
  };
  return {
    frame,
    ready,
    /** Resolves once its first frame is shown: from the start or, over another film, from where that one was. */
    load(site: Site, at?: number) {
      // the one that's on is read from until the new one is
      files = { ...files, ...site.files };
      return ask<any>("load", site.film, at);
    },
    play: () => ask<void>("play"),
    pause: () => ask<number>("pause"),
    seek: (at: number) => ask<any>("seek", at),
    state: () => ask<State>("state"),
    ask,
    remove() {
      removeEventListener("message", hello);
      cancelAnimationFrame(beat);
      line.close();
      frame.remove();
    },
  };
}

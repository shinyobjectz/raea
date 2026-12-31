// The only way out of the frame: one line to the page around it, which reads the film's files and hears how it goes. The
// frame itself has no network, so whatever a film's code does, it gets the files its bundle names and nothing else.
/** A browser's policy for a page says nothing about calls, so what makes them goes before any film's code is here. */
for (const way of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport"])
  Reflect.deleteProperty(globalThis, way);

type Answer = { id: number; ok?: any; error?: string };

export const line = await new Promise<MessagePort>((got) => {
  addEventListener("message", (e) => e.ports[0] && got(e.ports[0]), { once: true });
  parent.postMessage("raea is ready", "*");
});
const waiting = new Map<number, { yes: (v: any) => void; no: (e: Error) => void }>();
let asked = 0;
export function ask<T>(what: string, ...args: unknown[]): Promise<T> {
  line.postMessage({ id: ++asked, what, args });
  return new Promise((yes, no) => waiting.set(asked, { yes, no }));
}
export const tell = (what: string, more: object = {}) => line.postMessage({ what, ...more });

const doing: Record<string, (...args: any[]) => unknown> = {};
/** What the page can ask of the engine. */
export const answers = (all: typeof doing) => Object.assign(doing, all);
line.onmessage = async ({ data }) => {
  if (!data.what) {
    const { id, ok, error } = data as Answer,
      w = waiting.get(id);
    waiting.delete(id);
    return error === undefined ? w?.yes(ok) : w?.no(new Error(error));
  }
  if (data.id === undefined) return void doing[data.what]?.();
  try {
    line.postMessage({ id: data.id, ok: await doing[data.what](...data.args) });
  } catch (e: any) {
    line.postMessage({ id: data.id, error: `${e?.stack ?? e}` });
  }
};

/** Part of a file, by the name its bundle has for it. */
export const read = async (file: string, from: number, to?: number) =>
  new Uint8Array(await ask<ArrayBuffer>("read", file, from, to));
export const size = (file: string) => ask<number>("size", file);

/** Files the engine reads all at once: fonts, pictures, models. They're here before the film's code runs. */
const whole = new Map<string, Uint8Array>();
export const bring = (files: string[]) =>
  Promise.all(files.filter((f) => !whole.has(f)).map(async (f) => whole.set(f, await read(f, 0))));
export function here(file: string) {
  const b = whole.get(file);
  if (!b) throw new Error(`the player wasn't given ${file}: a scene imports the files it shows`);
  return b;
}

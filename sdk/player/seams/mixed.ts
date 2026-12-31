// What the mixer asks for when it's on a thread of its own: samples, from the thread that has the files.
const waiting = new Map<number, (sound: Float32Array) => void>();
let asked = 0;
export const samples = (file: string, how: object) =>
  new Promise<Float32Array>((got) => {
    waiting.set(++asked, got);
    postMessage({ id: asked, file, how });
  });
export const got = (id: number, sound: Float32Array) => {
  waiting.get(id)!(sound);
  waiting.delete(id);
};
/** Music written in code has been played by then: a thread like this has no Web Audio. */
export const played = (m: { sound: Float32Array }) => m.sound;

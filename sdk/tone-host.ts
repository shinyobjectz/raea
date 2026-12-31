// What Tone.js asks of standardized-audio-context, answered by the engine itself.
// (required, not awaited: Tone's modules import each other in circles, and one that waits would stop them all)
const W: any = require("node-web-audio-api");
export const { OfflineAudioContext, AudioWorkletNode, AudioBuffer } = W;
// Tone opens the machine's speaker as it loads; nothing here plays through it, and a server has none
export class AudioContext extends W.OfflineAudioContext {
  constructor() {
    super(2, 128, 48000);
  }
  resume() {
    return Promise.resolve();
  }
  close() {
    return Promise.resolve();
  }
}
export const isAnyAudioNode = (n: unknown) => n instanceof W.AudioNode,
  isAnyAudioParam = (p: unknown) => p instanceof W.AudioParam;
export const isAnyOfflineAudioContext = (c: unknown) => c instanceof W.OfflineAudioContext,
  isAnyAudioContext = (c: unknown) => c instanceof AudioContext,
  isSupported = async () => true;
// Tone reads the listener as it starts, which the engine can't give then: one that stays put
const ears = new WeakMap(),
  at = {
    positionX: 0,
    positionY: 0,
    positionZ: 0,
    forwardX: 0,
    forwardY: 0,
    forwardZ: -1,
    upX: 0,
    upY: 1,
    upZ: 0,
  };
Object.defineProperty(W.BaseAudioContext.prototype, "listener", {
  configurable: true,
  get() {
    return (
      ears.get(this) ??
      ears
        .set(
          this,
          Object.fromEntries(
            Object.entries(at).map(([k, offset]) => [
              k,
              new W.ConstantSourceNode(this, { offset }).offset,
            ]),
          ),
        )
        .get(this)
    );
  },
});
for (const k of Object.keys(W)) if (!(k in globalThis)) (globalThis as any)[k] = W[k];

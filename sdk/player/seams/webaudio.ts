// The browser's own Web Audio, in the shape tone-host.ts takes the one for Node.
const names = Object.getOwnPropertyNames(globalThis).filter((n) =>
  /^(Audio(Buffer|Context|Listener|Node|Param|Worklet)|(Base|Offline)Audio|Analyser|Biquad|Channel(Merger|Splitter)|ConstantSource|Convolver|Delay|DynamicsCompressor|Gain|IIRFilter|Oscillator|Panner|PeriodicWave|StereoPanner|WaveShaper)/.test(
    n,
  ),
);
module.exports = Object.fromEntries(names.map((n) => [n, (globalThis as any)[n]]));

// Chance in a film is the same every time it's drawn: a still is of the film it's from, and one that was stopped goes on as
// it began.
export const seeded =
  (seed = 1) =>
  () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
const { random } = Math;
/** For what a film's files work out as they're loaded. Not a frame's numbers over again: Three.js names things by them. */
export const loading = () => {
  Math.random = seeded(7);
};
export const loaded = () => {
  Math.random = random;
};

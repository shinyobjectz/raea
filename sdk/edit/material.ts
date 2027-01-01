// Offline fitting only. No FFT, file or training data is needed to play a recipe.
import { excite, type Material } from "../foley";
import { fitTexture, type Texture } from "../texture";
import { RATE } from "./cut";
import { fft } from "./listen";

// Compare spectral shape independently from gain, using an FFT instead of the fitter's filters.
export function spectrum(x: Float32Array) {
  const n = 4096,
    bands = Array(14).fill(0),
    re = new Float64Array(n),
    im = new Float64Array(n);
  for (let start = 0; start + n <= x.length; start += n / 2) {
    im.fill(0);
    for (let j = 0; j < n; j++)
      re[j] = x[start + j] * (0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n));
    fft(re, im);
    for (let j = 1; j < n / 2; j++) {
      const i = Math.round(2 * Math.log2((j * RATE) / n / 100));
      if (i >= 0 && i < bands.length) bands[i] += re[j] ** 2 + im[j] ** 2;
    }
  }
  const all = bands.reduce((a, b) => a + b);
  return bands.map((v) => 10 * Math.log10(Math.max(1e-18, v / (all || 1))));
}

type Target = { shape: number[]; motion: number; pressure: number };
/** Match the timbre of real movements through the playback filters themselves. */
export function calibrate(texture: Texture, targets: Target[]): Texture {
  if (!targets.length) return texture;
  for (let pass = 0; pass < 2; pass++) {
    const diff = Array(14).fill(0);
    for (const [i, r] of targets.entries()) {
      const emit = excite({ texture, seed: 79 + i })(r, RATE);
      const shape = spectrum(Float32Array.from({ length: RATE }, emit));
      for (let k = 0; k < diff.length; k++) diff[k] += (r.shape[k] - shape[k]) / targets.length;
    }
    const gains = diff.map((d) => 10 ** (Math.max(-6, Math.min(6, d * 0.6)) / 20));
    const rows = texture.bands.map((row) => row.map((v, k) => v * gains[k]));
    const scale = 255 / (Math.max(...rows.flat()) || 1);
    texture = { ...texture, bands: rows.map((row) => row.map((v) => Math.round(v * scale))) };
  }
  return texture;
}

// Fit a texture to selected stereo windows and use both channels for the target.
export function fitSurface(pcm: Float32Array) {
  const texture = fitTexture(pcm);
  if (!texture || pcm.length < 8192) return texture;
  const sides = [0, 1]
    .map((c) => spectrum(Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm[2 * i + c])))
    .filter((s) => s.some((db) => db > -180));
  return calibrate(
    texture,
    sides.map((shape) => ({ shape, motion: 0.65, pressure: 1 })),
  );
}

/** Separate a friction floor from locally abrupt releases, without assuming a kind
 * of object. A steady recording can just contribute a continuous layer. */
export function fitMaterial(pcm: Float32Array): Material | undefined {
  // 20 ms frames, with eight 2.5 ms measurements to find short changes.
  const hop = (RATE / 50) * 2,
    small = hop / 8;
  const energy: number[] = [],
    peaks: number[] = [];
  let loudest = 0;
  for (let j = 0; j + hop <= pcm.length; j += hop) {
    let sum = 0,
      peak = 0;
    for (let k = j; k < j + hop; k += small) {
      let power = 0;
      for (let n = k; n < k + small; n++) power += pcm[n] * pcm[n];
      peak = Math.max(peak, power);
      sum += power;
    }
    energy.push(sum / 8);
    peaks.push(peak);
    loudest = Math.max(loudest, sum / 8);
  }
  if (!loudest) {
    const texture = fitSurface(pcm);
    return texture ? { texture, noise: 0.06 } : undefined;
  }
  const rub: number[] = [],
    snaps: number[] = [];
  let releases = 0,
    tail = 0,
    base = 0,
    transients = 0;
  for (const [i, power] of energy.entries()) {
    if (power < loudest * 0.0001) continue;
    // Contrast with the local median to keep large gestures from erasing subtle ones.
    const around = energy.slice(Math.max(0, i - 4), i + 5).sort((a, b) => a - b);
    const floor = Math.max(loudest * 0.0001, around[around.length >> 1]);
    if (peaks[i] > floor * 3.2 && power > floor * 1.25) {
      if (snaps.at(-1) !== i - 1) releases++;
      snaps.push(i);
      transients += power;
      const next = energy[i + 1] ?? 0;
      tail += next > floor ? Math.min(1, (next - floor) / (power - floor)) : 0;
    } else {
      rub.push(i);
      base += power;
    }
  }
  function pack(indices: number[]) {
    const audio = new Float32Array(hop * indices.length);
    for (const [j, i] of indices.entries())
      audio.set(pcm.subarray(i * hop, (i + 1) * hop), j * hop);
    return audio;
  }
  const texture = fitSurface(snaps.length && rub.length ? pack(rub) : pcm);
  if (!texture) return;
  const grainTexture = snaps.length && rub.length ? fitSurface(pack(snaps)) : undefined;
  const noise = 0.06;
  if (!grainTexture) return { texture, noise };
  const contrast = Math.sqrt(transients / snaps.length / (base / rub.length)),
    density = (50 * releases) / (snaps.length + rub.length),
    decay = 0.009 + (0.022 * tail) / snaps.length;
  return {
    texture,
    noise,
    grainTexture,
    grain: +(noise * Math.min(3, contrast) * 1.45).toFixed(4),
    density: +density.toFixed(2),
    decay: +decay.toFixed(4),
  };
}

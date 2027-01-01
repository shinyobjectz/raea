/** How much of each pitch there is, worked out in place. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let k = n >> 1;
    for (; j & k; k >>= 1) j ^= k;
    j ^= k;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let z = 1; z < n; z *= 2)
    for (let k = 0; k < z; k++) {
      const c = Math.cos((Math.PI * k) / z),
        d = -Math.sin((Math.PI * k) / z);
      for (let p = k; p < n; p += 2 * z) {
        const q = p + z,
          a = re[q] * c - im[q] * d,
          b = re[q] * d + im[q] * c;
        re[q] = re[p] - a;
        im[q] = im[p] - b;
        re[p] += a;
        im[p] += b;
      }
    }
}

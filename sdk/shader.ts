// Shaders of the film's own, written in TSL, on footage or on the whole picture. And what grading is made of.
import { readFileSync } from "node:fs";
import { LUTCubeLoader } from "three/addons/loaders/LUTCubeLoader.js";
import {
  luminance,
  mix,
  sRGBTransferEOTF,
  sRGBTransferOETF,
  texture3D,
  uniform,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";

/** What a shader works on. `uv` is 0,0 at the top left; `sample` is the picture's colour anywhere, and `rgb` here, as a page
 *  has colours: 0 to 1, and not linear. */
export type Picture = { uv: any; rgb: any; sample: (uv: any) => any };
export type Values = Record<string, number | number[]>;
/** Makes the new colour from the old one. `values` are nodes, which change from frame to frame as the tag's `values` do. */
export type Shader = (picture: Picture, values: any) => any;
export type Shaded = { shader?: Shader; values?: Values };

const made = (v: number | number[]) =>
  uniform(
    (typeof v === "number"
      ? v
      : new [THREE.Vector2, THREE.Vector3, THREE.Vector4][v.length - 2](
          ...(v as [number, number, number, number]),
        )) as any,
  );
/** A tag's values as the shader has them. */
export function nodes(first: Values = {}) {
  const all = Object.fromEntries(Object.entries(first).map(([k, v]) => [k, made(v)]));
  return {
    all,
    set(now: Values = {}) {
      for (const [k, v] of Object.entries(now)) {
        const n: any = all[k];
        if (!n)
          throw new Error(
            `a shader's values are the same ones all the way through: "${k}" wasn't there at first`,
          );
        typeof v === "number" ? (n.value = v) : n.value.set(...v);
      }
    },
  };
}

/** Footage put right, or given a feel. Exposure is in stops; temperature (warmer over 0), tint (greener under 0), contrast and
 *  saturation are 0 for as it was; lift, gamma and gain are for the darks, the middle and the brights: one number, or one
 *  each for red, green and blue. */
export function grade(
  rgb: any,
  v: {
    [K in
      | "exposure"
      | "temperature"
      | "tint"
      | "contrast"
      | "saturation"
      | "lift"
      | "gamma"
      | "gain"]?: any;
  },
) {
  const of = (x: any, or = 0): any =>
      Array.isArray(x) ? vec3(...(x as [number, number, number])) : vec3(x ?? or),
    warm = of(v.temperature).x,
    tint = of(v.tint).x;
  // light and its colour are in linear light; the rest is by eye
  const white: any = vec3(warm.mul(0.4).exp2(), tint.mul(-0.3).exp2(), warm.mul(-0.4).exp2()),
    light = (sRGBTransferEOTF as any)(rgb)
      .mul(of(v.exposure).x.exp2())
      .mul(white.div(luminance(white)));
  let c: any = (sRGBTransferOETF as any)(light)
    .sub(0.45)
    .mul(of(v.contrast).x.add(1))
    .add(0.45)
    .max(0);
  c = c
    .mul(of(v.gain, 1))
    .add(of(v.lift).mul(c.oneMinus()))
    .max(0)
    .pow(of(v.gamma, 1).reciprocal());
  return mix(vec3(luminance(c)), c, of(v.saturation).x.add(1)).clamp(0, 1);
}
/** The colours of a .cube file, as grading programs write them: `const film = lut(file)`, then `film(rgb)`. */
export function lut(file: string) {
  const { texture3D: t, size } = new LUTCubeLoader()
    .setType(THREE.FloatType)
    .parse(readFileSync(file, "utf8")) as any;
  t.image.data = Uint16Array.from(t.image.data, THREE.DataUtils.toHalfFloat);
  t.type = THREE.HalfFloatType;
  t.needsUpdate = true;
  return (rgb: any) =>
    texture3D(
      t,
      rgb
        .clamp(0, 1)
        .mul((size - 1) / size)
        .add(0.5 / size),
    ).rgb;
}

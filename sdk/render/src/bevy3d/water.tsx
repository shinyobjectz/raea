// raea's water: one surface shader for every pool, pond, lake and sea a composition draws, so each project stops
// writing its own (11-27: halcyon's pool, slackwater's lagoon and anchor-tenant's fountain each had theirs). It is a
// ShaderExtension over a StandardMaterial on a flat plane, drawn deferred so the path tracer reflects the world off
// its normal; what comes up through the surface is worked out per pixel for the camera's own view:
//   - the waves: a spectrum of gravity-capillary trains at their real speeds (ω² = gk + σk³/ρ), spread about the wind,
//     each faded as it nears a pixel's size and its slope moved into the roughness, so far water widens its highlight
//     instead of shimmering (the filtering is what keeps it from boiling)
//   - Fresnel at water's 1.33: underfoot you see the bed, at a slant the mirror
//   - the view ray refracted into the water and traced to the bed (a floor `depth` below, and walls given as a signed
//     distance), absorbed on the way by the water's own coefficients (red goes first)
//   - the caustic net: the bed's light focused by the waves above it, from the height's Hessian (bright thin lines
//     where its determinant nears nought), sized to the depth
//   - light the water scatters toward the camera from lights under the surface, and the sky's light coming down
// What a site has that no other has (the bed's tiles, a kidney-shaped wall, lamps in the walls) comes in as WESL
// functions: `bed`, `walls` and `wall`. Lights under water as a list.
import { createElement, type ReactElement } from "react";
import { ShaderExtension } from "./extensions";

type V3 = [number, number, number];

/** what's in the water: its absorption (per metre, red green blue) and the colour of the light it scatters. Pool:
 *  clear and chlorinated, so the red goes in a few metres and the blue carries; lake: tannins and silt; sea: open
 *  water's deep blue; murky: a harbour's, a pond's */
export const WATER_KINDS = {
  pool: { absorb: [0.45, 0.065, 0.022] as V3, scatter: [0.35, 0.8, 1.0] as V3 },
  lake: { absorb: [0.6, 0.18, 0.2] as V3, scatter: [0.45, 0.7, 0.5] as V3 },
  sea: { absorb: [0.5, 0.09, 0.05] as V3, scatter: [0.2, 0.6, 0.9] as V3 },
  murky: { absorb: [0.9, 0.45, 0.6] as V3, scatter: [0.5, 0.6, 0.35] as V3 },
} as const;

export interface WaterLight {
  /** where it is (world metres), under the surface */
  at: V3;
  /** its power, in the units the scene's `unit` multiplies (a wall lamp in a pool: 5.5) */
  power: number;
  /** its colour as linear RGB multipliers ([1, 1, 1]) */
  color?: V3;
  /** the way it faces, if it's a lamp in a wall (it lights mostly that way); omitted, every way */
  aim?: V3;
}

export interface WaterProps {
  /** seconds: the waves' clock (the frame over fps) */
  time: number;
  /** the surface's height (world y) */
  level: number;
  /** the bed's depth below the surface, metres */
  depth: number;
  /** what's in it: its absorption and scatter ("pool") */
  kind?: keyof typeof WATER_KINDS;
  /** the waves' steepness, ka: 0.01 a still pool, 0.02 a light breeze or a sheltered cove, 0.05 choppy (0.013) */
  steepness?: number;
  /** the longest wave, metres (2.4); the spectrum runs 32 trains down from it */
  longest?: number;
  /** the wind's direction, degrees from +x toward +z (20) */
  wind?: number;
  /** how far the trains spread about the wind: 0 all along it, 1 a breeze's (up to 80 degrees either side) (1) */
  spread?: number;
  /** gusts, 0-1 (0): the wind's cat's-paws, patches a few metres across drifting downwind where the short ripples
   *  stand up, calm between them; the long trains stay even. Off, every patch of water is the same sum of trains, and
   *  from high over a pool that reads as one tiled pattern (11-28 Halcyon, the shot from above) */
  gusts?: number;
  /** how strongly the caustic net shows on the bed, 0-1 (0.8) */
  caustics?: number;
  /** the sky's light coming down through the water to the bed (0.08) */
  sky?: number;
  /** how much the water glows with the light it scatters round lights under it (0.14) */
  scatter?: number;
  /** the scene's exposure unit, multiplying everything the shader lights (1) */
  unit?: number;
  /** let the waves too small to see blur the reflection as roughness (false): left off, the water stays under the path
   *  tracer's mirror threshold and reflects sharply, as calm water does; on for a choppy sea seen far off */
  blur?: boolean;
  /** lights under the surface (at most 4) */
  lights?: WaterLight[];
  /** WESL: `fn water_bed(q: vec2<f32>, fw: f32) -> vec3<f32>`, the bed's albedo at world xz (fw: a pixel's size
   *  there, for filtering a pattern). Omitted: plain sand-grey. */
  bed?: string;
  /** WESL: `fn water_walls(xz: vec2<f32>) -> f32`, the walls as a signed distance (negative inside the water).
   *  Omitted: no walls, the bed runs on. */
  walls?: string;
  /** WESL: `fn water_wall(p: vec3<f32>, fw: f32) -> vec3<f32>`, a wall's albedo where the ray meets it. Omitted:
   *  the bed's pattern run up the wall. */
  wall?: string;
  /** WESL: `fn water_under(o: vec3<f32>, d: vec3<f32>, s: f32) -> vec4<f32>`, what stands in the water (a ladder's
   *  treads and rails, steps, a drain's grate): the view ray refracted at o along d, the bed or a wall s along it;
   *  return the nearest hit before s as (albedo, distance), or w < 0 for none. It's drawn through the surface with the
   *  water's own absorption and light, as the bed is (11-27: a pool ladder showed as two poles, everything under the
   *  surface unseen). Omitted: nothing. */
  under?: string;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const v3 = (v: readonly number[]) => `vec3<f32>(${v.map(f).join(", ")})`;

/** the WESL for these props, as a ShaderExtension takes it (exported for a project that wants to read it) */
export function waterSource(p: WaterProps): string {
  const kind = WATER_KINDS[p.kind ?? "pool"];
  const lights = (p.lights ?? []).slice(0, 4);
  if ((p.lights?.length ?? 0) > 4) throw new RangeError(`waterExtension: at most 4 lights under water, got ${p.lights!.length}`);
  const wind = ((p.wind ?? 20) * Math.PI) / 180;
  // each light as a falloff a lamp metered in water has (a near lobe and a far one, the far a fifth of the power),
  // aimed if it's set in a wall, absorbed over its distance
  const lightFns = lights
    .map((l, i) => {
      const aim = l.aim ? `(max(dot(normalize(d${i}), normalize(${v3(l.aim)})), 0.0) * 0.8 + 0.2)` : "1.0";
      return [
        `  let d${i} = p - ${v3(l.at)};`,
        `  let r${i} = dot(d${i}, d${i});`,
        `  sum += ${v3(l.color ?? [1, 1, 1])} * (${f(l.power)} / (1.0 + r${i} / 1.6) + ${f(l.power * 0.2)} / (1.0 + r${i} / 22.0)) * ${aim} * exp(-ABSORB * sqrt(r${i}) * 0.6);`,
      ].join("\n");
    })
    .join("\n");
  const lensDist = lights.length ? lights.map((l) => `length(X - ${v3(l.at)})`).reduce((a, b) => `min(${a}, ${b})`) : "1e6";
  return /* wgsl */ `
const TAU: f32 = 6.2831853;
const LEVEL: f32 = ${f(p.level)};
const BED_Y: f32 = ${f(p.level - p.depth)};
const ABSORB: vec3<f32> = ${v3(kind.absorb)};
const SCATTER_TINT: vec3<f32> = ${v3(kind.scatter)};
const LONGEST: f32 = ${f(p.longest ?? 2.4)};
const WIND: f32 = ${f(wind)};
const SPREAD: f32 = ${f(1.4 * (p.spread ?? 1))};
const GUSTS: f32 = ${f(Math.min(Math.max(p.gusts ?? 0, 0), 1))};
const HAS_WALLS: bool = ${p.walls ? "true" : "false"};
const ROUGH_MAX: f32 = ${p.blur ? "1.0" : "0.031"};

fn water_hash(p: vec2<f32>) -> f32 {
  let q = fract(p * vec2<f32>(123.34, 456.21));
  let r = q + dot(q, q + 45.32);
  return fract(r.x * r.y);
}

${p.bed ?? `fn water_bed(q: vec2<f32>, fw: f32) -> vec3<f32> { return vec3<f32>(0.42, 0.4, 0.34); }`}
${p.walls ?? `fn water_walls(xz: vec2<f32>) -> f32 { return -1e6; }`}
${p.wall ?? `fn water_wall(p: vec3<f32>, fw: f32) -> vec3<f32> { return water_bed(vec2<f32>(p.x + p.z, p.y) + 40.0, fw); }`}
${p.under ?? `fn water_under(o: vec3<f32>, d: vec3<f32>, s: f32) -> vec4<f32> { return vec4<f32>(0.0, 0.0, 0.0, -1.0); }`}

// the lights under water at p, absorbed on the way to it
fn water_lights(p: vec3<f32>) -> vec3<f32> {
  var sum = vec3<f32>(0.0);
${lightFns}
  return sum;
}

// the waves' height: its slope, its Hessian (second derivatives) and the roughness its unresolved trains add
struct Waves { slope: vec2<f32>, hxx: f32, hzz: f32, hxz: f32, lost: f32, q: f32 }

// smooth value noise, 0-1
fn water_noise(p: vec2<f32>) -> f32 {
  let i = floor(p); let u = fract(p); let e = u * u * (3.0 - 2.0 * u);
  let a = water_hash(i); let b = water_hash(i + vec2<f32>(1.0, 0.0));
  let c = water_hash(i + vec2<f32>(0.0, 1.0)); let d = water_hash(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, e.x), mix(c, d, e.x), e.y);
}
// the gusts' strength over the water: cat's-paws ~3 m across riding downwind at 0.5 m/s, a finer patchiness in them
fn water_gust(xz: vec2<f32>, t: f32) -> f32 {
  let wd = vec2<f32>(cos(WIND), sin(WIND));
  let q = xz - wd * t * 0.5;
  let n = 0.65 * water_noise(q / 3.2 + 17.0) + 0.35 * water_noise(q / 1.1 + 41.0);
  return mix(1.0, mix(0.25, 1.45, smoothstep(0.3, 0.72, n)), GUSTS);
}
fn water_waves(xz: vec2<f32>, t: f32, fw: f32, steep: f32) -> Waves {
  var w: Waves;
  w.slope = vec2<f32>(0.0); w.hxx = 0.0; w.hzz = 0.0; w.hxz = 0.0; w.lost = 0.0; w.q = 0.0;
  let gust = water_gust(xz, t);
  for (var i = 0; i < 32; i++) {
    let fi = f32(i);
    let len = LONGEST * pow(0.855, fi);
    // spread about the wind (the golden angle's sine keeps neighbours apart: a few trains at one scale draw a grid)
    let ang = WIND + sin(fi * 2.39996) * SPREAD + (water_hash(vec2<f32>(fi, 3.0)) - 0.5) * 0.5;
    let d = vec2<f32>(cos(ang), sin(ang));
    let k = TAU / len;
    let om = sqrt(9.8 * k + 7.4e-5 * k * k * k);
    // the gust lifts the short trains (under ~0.6 m) where it blows; the long ones run on under it
    let ka = steep * (0.6 + 0.8 * water_hash(vec2<f32>(fi, 9.0))) * select(1.0, 1.6, len < 0.08) * mix(gust, 1.0, smoothstep(0.3, 0.9, len));
    let ph = k * dot(d, xz) - om * t + water_hash(vec2<f32>(fi, 5.0)) * TAU;
    let keep = clamp(len / (fw * 4.0) - 1.0, 0.0, 1.0);
    let c = cos(ph);
    let s = sin(ph);
    w.slope += keep * ka * c * d;
    w.q += keep * 0.5 * ka * s;
    w.lost += (1.0 - keep) * 0.5 * ka * ka;
    // the net on the bed comes from the waves its depth resolves (a tenth of the depth and longer)
    if (len > 0.1 * (LEVEL - BED_Y)) {
      let hk = keep * ka * k * s;
      w.hxx -= hk * d.x * d.x; w.hzz -= hk * d.y * d.y; w.hxz -= hk * d.x * d.y;
    }
  }
  return w;
}

fn surface(in: VertexOutput, pbr: ptr<function, PbrInput>) {
  let P = in.world_position.xyz;
  let t = u_t();
  let fw = max(length(fwidth(P.xz)), 1e-4);
  let w = water_waves(P.xz, t, fw, u_steep());
  let N = normalize(vec3<f32>(-w.slope.x, 1.0 - w.q, -w.slope.y));
  (*pbr).N = N;
  (*pbr).world_normal = N;
  let a0 = 0.015 * 0.015;
  // the unresolved trains' slope as roughness, held under Solari's mirror threshold (roughness 0.001, perceptual
  // 0.0316) unless \`blur\`: above it the reflection goes through the glossy path and the denoiser smears it to a wash
  // (11-27: the neon and the rooms gone from the pool at eye level); the resolved waves still break it up
  (*pbr).material.perceptual_roughness = min(sqrt(sqrt(a0 * a0 + 0.25 * w.lost)), ROUGH_MAX);
  (*pbr).material.base_color = vec4<f32>(0.0, 0.0, 0.0, 1.0);
  (*pbr).material.metallic = 0.0;

  let V = normalize(view.world_position.xyz - P);
  let cv = max(dot(N, V), 1e-3);
  let F = 0.02 + 0.98 * pow(1.0 - cv, 5.0);
  let R = refract(-V, N, 1.0 / 1.33);

  // the refracted ray to the bed, or to a wall where the walls' distance turns positive first
  let s_bed = (P.y - BED_Y) / max(-R.y, 1e-3);
  var s = s_bed;
  var hit_wall = false;
  if (HAS_WALLS) {
    var m = 0.0;
    for (var i = 0; i < 32; i++) {
      let x = P + R * m;
      let d = water_walls(x.xz);
      if (d > -0.002) { hit_wall = true; break; }
      m += max(-d, 0.01);
      if (m >= s_bed) { break; }
    }
    if (hit_wall) { s = m; }
  }
  var X = P + R * s;
  let fwq = fw * (1.0 + s * 0.3);
  var albedo: vec3<f32>;
  var up = 1.0;
  if (hit_wall) { albedo = water_wall(X, fwq); up = 0.75; } else { albedo = water_bed(X.xz, fwq); }
  // what stands in the water, nearer than the bed or the wall
  let uh = water_under(P, R, s);
  if (uh.w >= 0.0 && uh.w < s) { s = uh.w; X = P + R * s; albedo = uh.xyz; up = 0.85; hit_wall = false; }

  // the lights on the bed, focused into the net by the waves above it
  var light = water_lights(X);
  let wc = water_waves(X.xz, t, fwq, u_steep());
  // focused over the depth where the ray lands: the bed's, or the wall's own at that height (11-27: the bed's depth
  // on a wall drew the same net all the way down it, vertical streaks)
  let D = 2.0 * (LEVEL - X.y);
  let det = (1.0 + D * wc.hxx) * (1.0 + D * wc.hzz) - (D * wc.hxz) * (D * wc.hxz);
  let net = clamp(1.0 / max(abs(det), 0.05), 0.0, 20.0);
  // a wall takes the net faintly: its light comes in at a slant and the focus smears down it as streaks
  light = light * mix(1.0, net / (1.0 + 0.06 * net), u_net() * select(1.0, 0.25, hit_wall));
  // the sky's light coming down: diffuse, so the waves don't focus it (a sun would)
  light += vec3<f32>(u_sky()) * exp(-ABSORB * (LEVEL - X.y)) * up;

  // a lamp's own lens, 25 cm across, where the ray meets the wall at one
  let dl = ${lensDist};
  let lens = clamp((0.13 - dl) / 0.02, 0.0, 1.0) * select(0.0, 1.0, hit_wall);
  let bed_l = (albedo * light + lens * vec3<f32>(9.0, 8.0, 6.0)) * exp(-ABSORB * s);

  // the water's own glow: what the lights scatter toward the camera on the way down (8 steps)
  var glow = vec3<f32>(0.0);
  for (var i = 0; i < 8; i++) {
    let si = s * (f32(i) + 0.5) / 8.0;
    glow += water_lights(P + R * si) * exp(-ABSORB * si);
  }
  glow *= u_scatter() * s / 8.0 * SCATTER_TINT;

  var g = (bed_l + glow) * (1.0 - F);
  g = g / (1.0 + 0.18 * g);
  (*pbr).material.emissive = vec4<f32>(g * u_unit() / 2.2, 1.0);
}
`;
}

/** raea's water over a StandardMaterial, as an ExtendedMaterial's extension, on a flat plane at `level`: give the
 *  ExtendedMaterial a black, smooth, deferred base so the path tracer reflects the world off the waves:
 *  <Mesh3d><Plane3d .../><ExtendedMaterial base={<StandardMaterial base_color="#000" perceptual_roughness={0.02}
 *  reflectance={0.35} opaque_render_method="Deferred" />} extension={waterExtension({ time, level, depth })} /></Mesh3d>.
 *  The plane stays flat: the waves move the light, not the silhouette (sdk/guides/craft/bevy/water.md). */
export function waterExtension(p: WaterProps): ReactElement {
  for (const k of ["time", "level", "depth"] as const) if (!Number.isFinite(p[k])) throw new TypeError(`waterExtension: ${k} must be a number, got ${JSON.stringify(p[k])}`);
  if (!(p.depth > 0)) throw new RangeError(`waterExtension: depth is the bed's distance below the surface, more than 0, got ${p.depth}`);
  if (p.kind !== undefined && !(p.kind in WATER_KINDS)) throw new TypeError(`waterExtension: kind is one of ${Object.keys(WATER_KINDS).join(", ")}, got ${JSON.stringify(p.kind)}`);
  return createElement(ShaderExtension, {
    wesl: waterSource(p),
    uniforms: { t: p.time, steep: p.steepness ?? 0.013, net: p.caustics ?? 0.8, sky: p.sky ?? 0.08, scatter: p.scatter ?? 0.14, unit: p.unit ?? 1 },
  });
}

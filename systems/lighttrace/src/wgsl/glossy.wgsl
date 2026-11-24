// The glossy layers of a surface (docs/bake.feature BK3), after Cycles' Principled: a metal (GGX, F82 with a white edge
// tint, which is Schlick) and a dielectric layer of IOR 1.5 over Lambert. The GGX, its sampling and the Fresnels are
// Cycles' (github.com/blender/cycles 6ea3d9bcd81a, kernel/closure/bsdf_microfacet.h, bsdf_util.h and
// kernel/sample/mapping.h, BSD-3-Clause: see NOTICE), written here until tools/cycles-port is on main. What a single
// scatter loses is given back from glossy.rs's table. It needs raea_layers_at(i), that table's cells, STEPS by STEPS:
// by roughness and the cosine's square root: the albedo of a white lobe
// (E), its Schlick part, its dielectric part, and E's mean over the cosines.

const RAEA_STEPS: i32 = 32;

fn raea_ggx_lambda(a2: f32, c: f32) -> f32 {
    return 0.5 * (sqrt(1.0 + a2 * max(1.0 / (c * c) - 1.0, 0.0)) - 1.0);
}

fn raea_ggx_d(a2: f32, c: f32) -> f32 {
    let c2 = min(c * c, 1.0);
    let q = 1.0 - c2 + a2 * c2;
    return a2 / (3.141592654 * q * q);
}

// A microfacet normal from the ones visible from w (Heitz 2018), in the shading frame (z the normal).
fn raea_ggx_sample(w: vec3<f32>, a: f32, r: vec2<f32>) -> vec3<f32> {
    let v = normalize(vec3<f32>(a * w.x, a * w.y, w.z));
    let l2 = v.x * v.x + v.y * v.y;
    var t1 = vec3<f32>(1.0, 0.0, 0.0);
    if (l2 > 1e-7) {
        t1 = vec3<f32>(-v.y, v.x, 0.0) * inverseSqrt(l2);
    }
    let p = 2.0 * r - 1.0;
    var rad = 0.0;
    var phi = 0.0;
    if (p.x * p.x > p.y * p.y) {
        rad = p.x;
        phi = 0.785398163 * (p.y / p.x);
    } else if (p.y != 0.0) {
        rad = p.y;
        phi = 1.570796327 - 0.785398163 * (p.x / p.y);
    }
    let x = rad * cos(phi);
    let y = mix(sqrt(max(1.0 - x * x, 0.0)), rad * sin(phi), 0.5 * (1.0 + v.z));
    let h = x * t1 + y * cross(v, t1) + sqrt(max(1.0 - x * x - y * y, 0.0)) * v;
    return normalize(vec3<f32>(a * h.x, a * h.y, max(0.0, h.z)));
}

// Where a dielectric of IOR 1.5 stands between its F0 and 1 at this cosine (Cycles' generalized Schlick, exponent < 0).
fn raea_dielectric(cosine: f32) -> f32 {
    let c = abs(cosine);
    let g = sqrt(1.25 + c * c);
    let a = (g - c) / (g + c);
    let b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
    return clamp((0.5 * a * a * (1.0 + b * b) - 0.04) / 0.96, 0.0, 1.0);
}

fn raea_layer(rough: f32, mu: f32) -> vec4<f32> {
    let at = clamp(vec2<f32>(sqrt(mu), rough), vec2<f32>(0.0), vec2<f32>(1.0)) * f32(RAEA_STEPS - 1);
    let i = min(vec2<i32>(at), vec2<i32>(RAEA_STEPS - 2));
    let f = at - vec2<f32>(i);
    let k = i.y * RAEA_STEPS + i.x;
    return mix(mix(raea_layers_at(k), raea_layers_at(k + 1), f.x), mix(raea_layers_at(k + RAEA_STEPS), raea_layers_at(k + RAEA_STEPS + 1), f.x), f.y);
}

// A surface seen from one direction: its lobes' weights, and how often the glossy ones are sampled.
struct Lobes {
    diffuse: vec3<f32>,
    metal: vec3<f32>,
    base: vec3<f32>,
    f0: f32,
    coat: f32,
    a: f32,
    p: f32,
}

// What the compensation multiplies a single scatter by (1 + Cycles' Fms times what's missing of the lobe).
fn raea_kept(fss: vec3<f32>, t: vec4<f32>) -> vec3<f32> {
    return 1.0 + fss * t.w / (1.0 - fss * (1.0 - t.w)) * (1.0 - t.x) / t.x;
}

// `gloss`: metallic, roughness, the dielectric's F0 (0: no such layer). `a_least`: the least alpha (filter glossy).
fn raea_lobes(base: vec3<f32>, gloss: vec3<f32>, a_least: f32, mu: f32) -> Lobes {
    var l: Lobes;
    l.base = base;
    l.diffuse = base * (1.0 - gloss.x);
    if (gloss.x <= 0.0 && gloss.z <= 0.0) {
        return l;
    }
    l.a = max(max(gloss.y * gloss.y, a_least), 0.002);
    l.f0 = gloss.z;
    let t = raea_layer(sqrt(l.a), mu);
    l.metal = gloss.x * raea_kept(mix(base, vec3<f32>(1.0), 1.0 / 21.0), t);
    var seen = l.metal * (base * t.x + (1.0 - base) * t.y);
    if (gloss.z > 0.0) {
        // 0.05156: Cycles' average dielectric Fresnel at 1.5 (fresnel_dielectric_Fss) between F0 and 1
        l.coat = (1.0 - gloss.x) * raea_kept(vec3<f32>(mix(gloss.z, 1.0, 0.05156)), t).x;
        let c = l.coat * (gloss.z * t.x + (1.0 - gloss.z) * t.z);
        l.diffuse = base * max(1.0 - gloss.x - c, 0.0);
        seen = seen + c;
    }
    let g = dot(seen, vec3<f32>(1.0));
    l.p = g / max(g + dot(l.diffuse, vec3<f32>(1.0)), 1e-6);
    return l;
}

// The light sent from wi to wo, cosine included, and (w) the density with which raea_lobes_sample picks wi.
fn raea_lobes_eval(l: Lobes, wo: vec3<f32>, wi: vec3<f32>) -> vec4<f32> {
    if (wi.z <= 0.0) {
        return vec4<f32>(0.0);
    }
    let d = wi.z / 3.141592654;
    if (l.p <= 0.0) {
        return vec4<f32>(l.diffuse * d, d);
    }
    let h = normalize(wo + wi);
    let c = dot(wo, h);
    let a2 = l.a * l.a;
    let lo = raea_ggx_lambda(a2, wo.z);
    let one = raea_ggx_d(a2, h.z) / (4.0 * wo.z);
    let s5 = pow(clamp(1.0 - c, 0.0, 1.0), 5.0);
    let f = l.metal * mix(l.base, vec3<f32>(1.0), s5) + l.coat * mix(l.f0, 1.0, raea_dielectric(c));
    return vec4<f32>(l.diffuse * d + f * (one / (1.0 + lo + raea_ggx_lambda(a2, wi.z))), l.p * one / (1.0 + lo) + (1.0 - l.p) * d);
}

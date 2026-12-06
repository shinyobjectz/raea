// raealism's reflections (docs/realism.feature LT9): each pixel traces one direction of its surface's GGX lobe through
// the ray scene, a visible-normal sample (Dupuy and Benyoub 2023) at the roughness its record keeps; a hit sends what
// its surface sends (its record's albedo times the light the world cache has there, over pi, and its own light, so a
// tube is seen in the waxed floor), a miss the sky. accumulate.wesl averages the samples over frames, so a rough floor
// shows a blurred court, not a wet mirror. Written as radiance with 1 + roughness in alpha (0 where there's no surface);
// the main pass (raea's bevy_pbr pbr_functions) takes the accumulated light in place of the environment map's
// specular on glossy surfaces and the GI's own light on rough ones, so indoors the sky is reflected only where it's seen.
import raea_sys_rt::cache::{hash, rand, LIFE};
import raea_sys_rt::gi::{first_hit, hit_between, irradiance_soft, irradiance_at, sky_radiance, records};
import raea_sys_gi::frame::{surface, view, p, reflect_tex, res_then, then_reflect, res_has, res_n};

const PI: f32 = 3.14159265;

// a microfacet normal of a GGX lobe of roughness alpha, seen from v, around n (the visible normals, sampled on a
// spherical cap)
fn lobe(v: vec3<f32>, n: vec3<f32>, alpha: f32, u: vec2<f32>) -> vec3<f32> {
    let up = select(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), abs(n.x) > 0.9);
    let t = normalize(up - n * dot(n, up));
    let b = cross(n, t);
    let wi = vec3(dot(v, t), dot(v, b), dot(v, n));
    let s = normalize(vec3(wi.xy * alpha, wi.z));
    let phi = 2.0 * PI * u.x;
    let z = (1.0 - u.y) * (1.0 + s.z) - s.z;
    let r = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
    let h = vec3(r * cos(phi), r * sin(phi), z) + s;
    let m = normalize(vec3(h.xy * alpha, max(h.z, 1e-6)));
    return normalize(t * m.x + b * m.y + n * m.z);
}

// the roughness this surface had last frame (accumulate.wesl keeps it in its reflection's alpha), -1 where last frame
// didn't see it: where it stood in last frame's view, on the same surface (as accumulate.wesl finds its history)
fn remembered(at: vec3<f32>, n: vec3<f32>, dist: f32) -> f32 {
    if (p.run.w != 1u) {
        return -1.0;
    }
    let c = p.then_clip * vec4(at, 1.0);
    if (c.w <= 0.0) {
        return -1.0;
    }
    let size = vec2<i32>(textureDimensions(then_reflect));
    let q = vec2<i32>(floor(vec2(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5) * vec2<f32>(size)));
    if (any(q < vec2(0)) || any(q >= size)) {
        return -1.0;
    }
    let h = res_then[u32(q.x) + u32(q.y) * u32(size.x)];
    let a = textureLoad(then_reflect, q, 0).a;
    if (!res_has(h) || a < 1.0 || length(h.g.xyz - at) >= 0.05 + 0.03 * dist || dot(res_n(h), n) <= 0.9) {
        return -1.0;
    }
    return (floor(fract(a) * 32.0) + 0.5) / 32.0;
}

// one pixel's lobe sample: its light (rgb) and 1 + its roughness (a)
fn shade(px: vec2<i32>, seed: ptr<function, u32>) -> vec4<f32> {
    let s = surface(px);
    let at = s.at.xyz;
    let w = at - view.world_position;
    let dist = length(w);
    let v = -w / dist;
    // its roughness: last frame's, where this surface stood then; else from its own record, by a ray from the camera
    // that looks only near the depth the prepass found (no hit leaves 0.5)
    var rough = select(remembered(at, s.n, dist), -1.0, (bitcast<u32>(p.sun.w) & 128u) != 0u);
    if (rough < 0.0) {
        let slack = 0.02 + 0.01 * dist;
        let me = hit_between(view.world_position, w / dist, max(dist - slack, 0.0), dist + slack);
        rough = select(0.5, records[me.rec].albedo.w, me.t >= 0.0);
    }
    let alpha = max(rough * rough, 1e-3);
    var d = reflect(-v, lobe(v, s.n, alpha, vec2(rand(seed), rand(seed))));
    if (dot(d, s.n) <= 0.0) {
        d = reflect(-v, s.n);
    }
    let o = at + s.n * (0.01 + 0.001 * dist);
    let h = first_hit(o, d);
    var l = vec3(0.0);
    if (h.t < 0.0) {
        l = sky_radiance(d);
    } else {
        let r = records[h.rec];
        // the surface met, lit as the cache has it there (filtered), and its own light seen directly
        var e: vec3<f32>;
        if ((bitcast<u32>(p.sun.w) & 8192u) != 0u) {
            e = irradiance_at(o + d * h.t, -d, LIFE, seed);
        } else {
            e = irradiance_soft(o + d * h.t, -d, LIFE, seed);
        }
        l = r.albedo.rgb / PI * e + r.emission.rgb;
    }
    if ((bitcast<u32>(p.sun.w) & 512u) != 0u) {
        let raw = textureLoad(then_reflect, px, 0).a;
        return vec4(l, 1.0 + select(0.0, (floor(fract(raw) * 32.0) + 0.5) / 32.0, raw >= 1.0));
    }
    return vec4(l, 1.0 + rough);
}

// A thread a 2x2 quad of pixels: one is traced (by the frame, so each is traced every fourth frame), and each other
// takes its light where it's the same surface and is traced itself only at an edge. A quarter of the rays where
// surfaces are broad; accumulate.wesl's prefilter and history fill in the rest. (11-24 at 1708x960: a ray a pixel
// 3.7 ms, a pair 2.3, then a quad.)
@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<i32>(textureDimensions(reflect_tex));
    let base = vec2<i32>(id.xy) * 2;
    if (base.x >= size.x || base.y >= size.y) {
        return;
    }
    var seed = hash(id.x * 7919u + id.y * 104729u + p.run.x * 17u);
    let turn = (p.run.x + id.x * 3u + id.y * 5u) & 3u;
    let traced = base + vec2(i32(turn & 1u), i32(turn >> 1u));
    let st = surface(traced);
    var l = vec4(0.0);
    let inside = all(traced < size);
    if (inside) {
        if (st.at.w > 0.0) {
            l = shade(traced, &seed);
        }
        textureStore(reflect_tex, traced, l);
    }
    for (var k = 0u; k < 4u; k++) {
        let q = base + vec2(i32(k & 1u), i32(k >> 1u));
        if (k == turn || any(q >= size)) {
            continue;
        }
        let so = surface(q);
        if (so.at.w <= 0.0) {
            textureStore(reflect_tex, q, vec4(0.0));
            continue;
        }
        let same = inside && st.at.w > 0.0 && dot(st.n, so.n) > 0.95 && abs(dot(so.n, st.at.xyz - so.at.xyz)) < 0.02 + 0.002 * length(so.at.xyz - view.world_position);
        // a branch, not select(): select evaluates both, and would trace every pixel
        if (same) {
            textureStore(reflect_tex, q, l);
        } else {
            textureStore(reflect_tex, q, shade(q, &seed));
        }
    }
}

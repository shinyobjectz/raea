// raealism's temporal accumulation (docs/realism.feature LT10): each pixel's light (screen.wesl's, the direct light and
// the bounce) and its reflection (reflect.wesl's lobe sample) averaged with what the same surface had last frame, so a
// pixel's few rays a frame add up to many. Its history is found where its surface stood in last frame's view and kept
// only when last frame's reservoir there (direct.wesl) is the same surface; it's clipped to this frame's neighbourhood
// (mean plus or minus GAMMA deviations), so a light that moved (the camera's lamp) doesn't leave a ghost. A
// reflection's history is kept longer the rougher its surface: a mirror's image moves with the eye, a rough lobe's
// barely does. Alpha keeps each history's length; the main pass reads only whether it's over 0.
//
// Its own group (lib.rs): this frame's textures are written as storage in group 2 of the other passes, read here.

struct Params {
    sun_dir: vec4<f32>,
    sun: vec4<f32>,
    run: vec4<u32>,
    then_clip: mat4x4<f32>,
}
// frame.wesl's Reservoir: here only its surface, g.xyz where (g.w under 0 none) and s.w its normal (octahedral)
struct Reservoir {
    s: vec4<u32>,
    g: vec4<f32>,
}
fn normal_of(r: Reservoir) -> vec3<f32> {
    let e = unpack2x16snorm(r.s.w);
    var v = vec3(e, 1.0 - abs(e.x) - abs(e.y));
    let t = max(-v.z, 0.0);
    v.x += select(t, -t, v.x >= 0.0);
    v.y += select(t, -t, v.y >= 0.0);
    return normalize(v);
}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> res_now: array<Reservoir>;
@group(0) @binding(2) var<storage, read> res_then: array<Reservoir>;
@group(0) @binding(3) var raw_screen: texture_2d<f32>;
@group(0) @binding(4) var raw_reflect: texture_2d<f32>;
@group(0) @binding(5) var then_screen: texture_2d<f32>;
@group(0) @binding(6) var then_reflect: texture_2d<f32>;
@group(0) @binding(7) var out_screen: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var out_reflect: texture_storage_2d<rgba16float, write>;

// the longest a pixel's light remembers, in frames, and a reflection's at its roughest and its smoothest
const SCREEN_FRAMES: f32 = 24.0;
const REFLECT_ROUGH: f32 = 31.0;
const REFLECT_MIRROR: f32 = 6.0;
// how far history may stand from this frame's neighbourhood, in its deviations
const GAMMA: f32 = 3.0;

struct Box {
    lo: vec3<f32>,
    hi: vec3<f32>,
}
// this frame's reflection at px, averaged over the 5x5 around it (every `step` pixels: wider the rougher) on the same
// surface: a rough lobe's samples are alike nearby, so they share; a mirror's stride is 1 and its 5x5 barely blurs
fn alike(px: vec2<i32>, size: vec2<i32>, at: vec3<f32>, n: vec3<f32>, rough: f32) -> vec3<f32> {
    let step = 1 + i32(round(smoothstep(0.05, 0.4, rough) * 3.0));
    var sum = vec3(0.0);
    var weight = 0.0;
    // a 3x3 at twice the step: as wide as a 5x5, but reflect.wesl traces a pixel in each 2x2 and copies it to the
    // others, so the 5x5's neighbours were mostly copies (9 reads, not 25, each a texel and a reservoir)
    for (var y = -2; y <= 2; y += 2) {
        for (var x = -2; x <= 2; x += 2) {
            let q = px + vec2(x, y) * step;
            if (any(q < vec2(0)) || any(q >= size)) {
                continue;
            }
            let c = textureLoad(raw_reflect, q, 0);
            if ((bitcast<u32>(p.sun.w) & 32u) != 0u) {
                sum += c.rgb * c.a;
                weight += c.a;
                continue;
            }
            let o = res_now[u32(q.x) + u32(q.y) * u32(size.x)];
            if (o.g.w < 0.0 || c.a <= 0.0) {
                continue;
            }
            let plane = abs(dot(n, o.g.xyz - at));
            let w = exp(-f32(x * x + y * y) / 4.5) * pow(max(dot(n, normal_of(o)), 0.0), 32.0) * select(0.0, 1.0, plane < 0.02 + 0.01 * length(o.g.xyz - at));
            // weighted by 1 / (1 + luma) (Karis): a lobe sample that met a tube is one bright pixel, not a bright blot
            let k = w / (1.0 + dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)));
            sum += c.rgb * k;
            weight += k;
        }
    }
    return select(textureLoad(raw_reflect, px, 0).rgb, sum / weight, weight > 0.0);
}

// this frame's 3x3 around px: its mean plus or minus GAMMA deviations
fn around(t: texture_2d<f32>, px: vec2<i32>, size: vec2<i32>, gamma: f32) -> Box {
    var m1 = vec3(0.0);
    var m2 = vec3(0.0);
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let c = textureLoad(t, clamp(px + vec2(x, y), vec2(0), size - 1), 0).rgb;
            m1 += c;
            m2 += c * c;
        }
    }
    m1 /= 9.0;
    let sd = sqrt(max(m2 / 9.0 - m1 * m1, vec3(0.0)));
    return Box(m1 - gamma * sd, m1 + gamma * sd);
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<i32>(textureDimensions(raw_screen));
    if (any(vec2<i32>(id.xy) >= size)) {
        return;
    }
    let px = vec2<i32>(id.xy);
    let s = textureLoad(raw_screen, px, 0);
    let r = textureLoad(raw_reflect, px, 0);
    let me = res_now[id.x + id.y * u32(size.x)];
    let has = me.g.w >= 0.0;
    let at = me.g.xyz;
    let nrm = normal_of(me);
    var hs = vec4(0.0);
    var hr = vec4(0.0);
    // last frame's light on this surface, where it stood in last frame's view
    if (has && p.run.w == 1u) {
        let c = p.then_clip * vec4(at, 1.0);
        if (c.w > 0.0) {
            let uv = vec2(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5);
            let q = vec2<i32>(floor(uv * vec2<f32>(size)));
            if (all(q >= vec2(0)) && all(q < size)) {
                let h = res_then[u32(q.x) + u32(q.y) * u32(size.x)];
                // how far the surface stands (clip w, its depth last frame), for how near the same surface must be
                let dist = c.w;
                if (h.g.w >= 0.0 && length(h.g.xyz - at) < 0.05 + 0.03 * dist && dot(normal_of(h), nrm) > 0.9) {
                    hs = textureLoad(then_screen, q, 0);
                    hr = textureLoad(then_reflect, q, 0);
                }
            }
        }
    }
    // the light: history clipped to this frame's neighbourhood, then this frame's share of it
    var out_s = s;
    if (s.a > 0.0) {
        let n = min(hs.a + 1.0, SCREEN_FRAMES);
        let b = around(raw_screen, px, size, GAMMA);
        out_s = vec4(mix(clamp(hs.rgb, b.lo, b.hi), s.rgb, 1.0 / n), n);
    }
    var out_r = vec4(0.0);
    if (r.a > 0.0) {
        let rough = r.a - 1.0;
        // alpha keeps the frames (whole, at most 31) and the roughness (the fraction, for reflect.wesl's next frame): one of
        // 32 bins, at its centre, which fp16's 1/64 steps under 32 hold exactly; a value recomputed from a decoded one
        // would otherwise round down a step a frame
        let n = min(floor(hr.a) + 1.0, round(mix(REFLECT_MIRROR, REFLECT_ROUGH, smoothstep(0.05, 0.35, rough))));
        // no clip box for the reflection (GAMMA_REFLECT is wide open): its history is kept as it is
        let here = select(r.rgb, alike(px, size, at, nrm, rough), has);
        out_r = vec4(mix(hr.rgb, here, 1.0 / n), n + (floor(clamp(rough, 0.0, 1.0) * 31.999) + 0.5) / 32.0);
    }
    // RAEA_GI_VIEW=rough: the roughness the reflections use, red under 0.15, green to 0.35, blue over
    if (bitcast<u32>(p.sun_dir.w) == 4u && r.a > 0.0) {
        let rough = r.a - 1.0;
        out_s = vec4(select(0.0, 3e4, rough < 0.15), select(0.0, 3e4, rough >= 0.15 && rough < 0.35), select(0.0, 3e4, rough >= 0.35), 1.0);
    }
    // RAEA_GI_VIEW=roughv: the roughness as a level (r this frame's, g the kept one, b the frames kept / 32)
    if (bitcast<u32>(p.sun_dir.w) == 7u && r.a > 0.0) {
        out_s = vec4(r.a - 1.0, (floor(fract(out_r.a) * 32.0) + 0.5) / 32.0, floor(out_r.a) / 32.0, 1.0) * 400.0;
    }
    // RAEA_GI_VIEW=remember: whether last frame's kept roughness matches this frame's: red within 0.03, green lower,
    // blue higher, black no history
    if (bitcast<u32>(p.sun_dir.w) == 6u && r.a > 0.0) {
        let was = (floor(fract(hr.a) * 32.0) + 0.5) / 32.0;
        let d = was - (r.a - 1.0);
        out_s = select(vec4(select(0.0, 3e4, abs(d) < 0.03), select(0.0, 3e4, d <= -0.03), select(0.0, 3e4, d >= 0.03), 1.0), vec4(0.0, 0.0, 0.0, 1.0), hr.a < 1.0);
    }
    // RAEA_GI_VIEW=history: how many frames the reflection holds, red under 3, green under 10, blue 10 and more
    if (bitcast<u32>(p.sun_dir.w) == 5u && r.a > 0.0) {
        out_s = vec4(select(0.0, 3e4, out_r.a < 3.0), select(0.0, 3e4, out_r.a >= 3.0 && out_r.a < 10.0), select(0.0, 3e4, out_r.a >= 10.0), 1.0);
    }
    textureStore(out_screen, px, out_s);
    textureStore(out_reflect, px, out_r);
}

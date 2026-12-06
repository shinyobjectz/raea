// raealism's direct light from the scene's emitters, a pixel at a time (docs/realism.feature LT6, D7; ReSTIR DI, Bitterli
// et al. 2020): each pixel keeps a reservoir, one point on one emitter chosen from many, and the weight that makes its
// light an unbiased-in-expectation estimate. `initial` draws CANDIDATES points by power (gi.wesl `pick`), keeps one by
// the light it gives here, tests it with a shadow ray, and merges it with the reservoir its surface had last frame;
// `spatial` merges in a few neighbours on the same surface and shades with one more shadow ray. Two rays a pixel find the
// tubes and the lamp that 16 cosine rays a probe rarely met, and each pixel's own shadows come with them.
//
// A reservoir keeps its emitter by index and barycentrics, not a world point, so a moving emitter (the camera's lamp)
// is re-read where it is now. The lists of emitters and of pixels are this frame's; an index past the list is dropped.
import raea_sys_rt::cache::{hash, rand};
import raea_sys_rt::gi::{emitters, emitter_power, emitter_count, pick, blocked, luma};
import raea_sys_gi::frame::{surface, view, p, Surface, res_scratch, res_then, res_now, res_light, Reservoir, oct_pack, oct_unpack, tile_lights, TileLight, LIGHT_TILES, LIGHT_TILE};

const CANDIDATES: u32 = 8u;
// how many of this frame's draws a reservoir's history may count for: more holds a sample longer
const HISTORY: f32 = 20.0;
const NEIGHBOURS: u32 = 4u;
const RADIUS: f32 = 24.0;

// one emitter point as it is this frame: where, facing, and the radiance it sends
struct Point {
    x: vec3<f32>,
    face: vec3<f32>,
    light: vec3<f32>,
    ok: bool,
}
fn point(i: u32, b1: f32, b2: f32) -> Point {
    if (i >= emitter_count() || emitter_power() <= 0.0) {
        return Point(vec3(0.0), vec3(0.0, 1.0, 0.0), vec3(0.0), false);
    }
    let t = emitters[i];
    return Point(t.a.xyz + t.e1.xyz * b1 + t.e2.xyz * b2, normalize(cross(t.e1.xyz, t.e2.xyz)), t.light.rgb, true);
}

// the light a point gives a surface at `at` facing n, unshadowed (irradiance a unit of emitter area)
fn gives(q: Point, at: vec3<f32>, n: vec3<f32>) -> vec3<f32> {
    if (!q.ok) {
        return vec3(0.0);
    }
    let w = q.x - at;
    let dd = max(dot(w, w), 1e-4);
    let l = w * inverseSqrt(dd);
    // one-sided, as raster draws it: light leaves a triangle's front (its winding's normal), never its back
    return q.light * (max(dot(n, l), 0.0) * max(-dot(q.face, l), 0.0) / dd);
}

fn visible(at: vec3<f32>, n: vec3<f32>, x: vec3<f32>) -> bool {
    let o = at + n * 0.01;
    let w = x - o;
    let d = length(w);
    return d > 0.0 && !blocked(o, w / d, d * 0.999 - 0.01);
}

// a reservoir as the passes work on it: its sample (index as bits, barycentrics, weight W), its count and weight sum
// (x, y), and its surface (where, w 1 when it has one; its normal); stored packed (frame.wesl's Reservoir)
struct Live {
    s: vec4<f32>,
    m: vec4<f32>,
    at: vec4<f32>,
    n: vec4<f32>,
}
fn load(r: Reservoir) -> Live {
    let b = unpack2x16unorm(r.s.y);
    let has = r.g.w >= 0.0;
    return Live(vec4(bitcast<f32>(r.s.x), b, bitcast<f32>(r.s.z)), vec4(max(r.g.w, 0.0), 0.0, 0.0, 0.0), vec4(r.g.xyz, select(0.0, 1.0, has)), vec4(oct_unpack(r.s.w), 0.0));
}
fn store(l: Live) -> Reservoir {
    return Reservoir(vec4(bitcast<u32>(l.s.x), pack2x16unorm(l.s.yz), bitcast<u32>(l.s.w), oct_pack(l.n.xyz)), vec4(l.at.xyz, select(-1.0, l.m.x, l.at.w > 0.0)));
}

fn empty(s: Surface) -> Live {
    return Live(vec4(0.0), vec4(0.0), vec4(s.at.xyz, s.at.w), vec4(s.n, 0.0));
}

fn index(px: vec2<i32>) -> u32 {
    return u32(px.x) + u32(px.y) * u32(view.viewport.z);
}

// a reservoir's light here, by its sample's index and barycentrics (s.x as bits, s.y, s.z)
fn here(r: Live, at: vec3<f32>, n: vec3<f32>) -> vec3<f32> {
    return gives(point(bitcast<u32>(r.s.x), r.s.y, r.s.z), at, n);
}

// r takes in reservoir q (its sample, weight q.s.w, count q.m.x) as seen from (at, n), whose sample gives ph here (the
// luma of `here`, read from the emitter list unless the caller knows it); when it takes q's sample, r.m.z keeps ph,
// so `settle` needn't read the emitter again
fn merge_known(r: ptr<function, Live>, q: Live, ph: f32, seed: ptr<function, u32>) {
    let w = ph * q.s.w * q.m.x;
    (*r).m.y += w;
    (*r).m.x += q.m.x;
    if (w > 0.0 && rand(seed) * (*r).m.y < w) {
        (*r).s = vec4(q.s.xyz, (*r).s.w);
        (*r).m.z = ph;
    }
}
fn merge(r: ptr<function, Live>, q: Live, at: vec3<f32>, n: vec3<f32>, seed: ptr<function, u32>) {
    merge_known(r, q, luma(here(q, at, n)), seed);
}

// once merged: the weight that makes its sample's light an estimate of the whole (its light here kept in m.z)
fn settle(r: ptr<function, Live>) {
    let ph = (*r).m.z;
    (*r).s.w = select(0.0, (*r).m.y / ((*r).m.x * ph), ph > 0.0 && (*r).m.x > 0.0);
}

// this frame's light tiles: each entry an emitter picked by power (RTXDI's presampling)
@compute @workgroup_size(64, 1, 1)
fn presample(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= LIGHT_TILES * LIGHT_TILE || emitter_power() <= 0.0) {
        return;
    }
    var seed = hash(id.x * 2654435761u + p.run.x * 97u);
    let i = pick(rand(&seed));
    let t = emitters[i];
    let lum = luma(t.light.rgb);
    tile_lights[id.x] = TileLight(vec4(t.a.xyz, bitcast<f32>(i)), vec4(pack2x16float(t.e1.xy), pack2x16float(vec2(t.e1.z, t.e2.x)), pack2x16float(t.e2.yz), bitcast<u32>(lum)));
}

@compute @workgroup_size(8, 8, 1)
fn initial(@builtin(global_invocation_id) id: vec3<u32>, @builtin(workgroup_id) wg: vec3<u32>) {
    let size = vec2<u32>(view.viewport.zw);
    if (any(id.xy >= size)) {
        return;
    }
    let px = vec2<i32>(id.xy);
    let s = surface(px);
    var r = empty(s);
    if (s.at.w <= 0.0 || emitter_power() <= 0.0) {
        res_scratch[index(px)] = store(r);
        return;
    }
    let at = s.at.xyz;
    let n = s.n;
    var seed = hash(id.x * 7919u + id.y * 104729u + p.run.x * 31u);
    // the candidates, drawn by power (from the workgroup's light tile) and uniformly over each triangle's area
    // (resampled importance sampling)
    let total = emitter_power();
    let tile = (hash((wg.x * 73856093u) ^ (wg.y * 19349663u) ^ p.run.x) % LIGHT_TILES) * LIGHT_TILE;
    var sum = 0.0;
    var chosen = 0.0;
    // half the workgroups draw fresh candidates each frame, a checkerboard of 8x8 tiles that swaps: the others keep
    // their history this frame, and `spatial` mixes the two. By workgroup, not by pixel: a SIMD group runs its loop as
    // long as any of its threads does, so a checkerboard of pixels cost as much as every pixel drawing
    let draws = select(0u, CANDIDATES, ((wg.x + wg.y + p.run.x) & 1u) == 0u || (bitcast<u32>(p.sun.w) & 8u) != 0u);
    for (var k = 0u; k < draws; k++) {
        let t = tile_lights[tile + min(u32(rand(&seed) * f32(LIGHT_TILE)), LIGHT_TILE - 1u)];
        let i = bitcast<u32>(t.a.w);
        var b1 = rand(&seed);
        var b2 = rand(&seed);
        if (b1 + b2 > 1.0) {
            b1 = 1.0 - b1;
            b2 = 1.0 - b2;
        }
        let u = unpack2x16float(t.b.y);
        let e1 = vec3(unpack2x16float(t.b.x), u.x);
        let e2 = vec3(u.y, unpack2x16float(t.b.z));
        let q = Point(t.a.xyz + e1 * b1 + e2 * b2, normalize(cross(e1, e2)), vec3(bitcast<f32>(t.b.w)), true);
        // its light here (gives' luma: a grey light of the emitter's luminance), over its chance: drawn by power, area
        // times luminance, and uniformly over its area, so the chance is luminance over the total power
        let ph = gives(q, at, n).x;
        let w = ph / (bitcast<f32>(t.b.w) / total);
        sum += w;
        if (w > 0.0 && rand(&seed) * sum < w) {
            r.s = vec4(bitcast<f32>(i), b1, b2, 0.0);
            chosen = ph;
        }
    }
    r.m = vec4(f32(draws), sum, 0.0, 0.0);
    if (chosen > 0.0) {
        r.s.w = sum / (f32(draws) * chosen);
        // visibility reuse: a candidate behind something gives nothing to keep
        let q = point(bitcast<u32>(r.s.x), r.s.y, r.s.z);
        if ((bitcast<u32>(p.sun.w) & 1u) == 0u && !visible(at, n, q.x)) {
            r.s.w = 0.0;
        }
    }
    // last frame's reservoir on this surface: where this point stood in last frame's view, on the same surface
    if (p.run.w == 1u && (bitcast<u32>(p.sun.w) & 2u) == 0u) {
        let c = p.then_clip * vec4(at, 1.0);
        if (c.w > 0.0) {
            let uv = vec2(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5);
            let q = vec2<i32>(floor(view.viewport.xy + uv * view.viewport.zw));
            if (all(q >= vec2(0)) && all(q < vec2<i32>(size))) {
                var h = load(res_then[index(q)]);
                let dist = length(at - view.world_position);
                if (h.at.w > 0.0 && length(h.at.xyz - at) < 0.05 + 0.03 * dist && dot(h.n.xyz, n) > 0.9) {
                    // the history counts at most HISTORY times this frame's draws
                    h.m.x = min(h.m.x, HISTORY * f32(CANDIDATES));
                    // this frame's draw goes in with its weight sum (its W times its count), then the history
                    var merged = Live(r.s, vec4(0.0), r.at, r.n);
                    merge_known(&merged, r, chosen, &seed);
                    merge(&merged, h, at, n, &seed);
                    settle(&merged);
                    r = merged;
                }
            }
        }
    }
    res_scratch[index(px)] = store(r);
}

@compute @workgroup_size(8, 8, 1)
fn spatial(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(view.viewport.zw);
    if (any(id.xy >= size)) {
        return;
    }
    let px = vec2<i32>(id.xy);
    let packed = res_scratch[index(px)];
    if (packed.g.w < 0.0) {
        res_now[index(px)] = packed;
        return;
    }
    let me = load(packed);
    let at = me.at.xyz;
    let n = me.n.xyz;
    var seed = hash(id.x * 1973u + id.y * 9277u + p.run.x * 131u);
    var r = Live(me.s, vec4(0.0), me.at, me.n);
    merge(&r, me, at, n, &seed);
    let dist = length(at - view.world_position);
    let neighbours = select(NEIGHBOURS, 1u, (bitcast<u32>(p.sun.w) & 16u) != 0u);
    for (var k = 0u; k < neighbours; k++) {
        let a = rand(&seed) * 6.2831853;
        let d = sqrt(rand(&seed)) * RADIUS;
        let q = px + vec2<i32>(round(vec2(cos(a), sin(a)) * d));
        if (any(q < vec2(0)) || any(q >= vec2<i32>(size)) || all(q == px)) {
            continue;
        }
        let op = res_scratch[index(q)];
        if (op.g.w < 0.0 || abs(dot(n, op.g.xyz - at)) > 0.05 + 0.02 * dist) {
            continue;
        }
        let o = load(op);
        if (dot(o.n.xyz, n) < 0.9) {
            continue;
        }
        merge(&r, o, at, n, &seed);
    }
    settle(&r);
    res_now[index(px)] = store(r);
}

// each pixel's light from its merged sample, tested with its own shadow ray (a neighbour's sample may be hidden from
// here): a kernel of its own, so the merging above holds no ray query and keeps more threads in flight. A sample the
// ray finds hidden is dropped from the reservoir (W 0), so next frame's history doesn't carry it on: the visibility
// reuse `initial`'s own ray did, from the ray that's traced anyway (RTXDI's final visibility)
@compute @workgroup_size(8, 8, 1)
fn shade(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(view.viewport.zw);
    if (any(id.xy >= size)) {
        return;
    }
    let i = index(vec2<i32>(id.xy));
    let r = res_now[i];
    var e = vec3(0.0);
    let w = bitcast<f32>(r.s.z);
    if (r.g.w >= 0.0 && w > 0.0) {
        let at = r.g.xyz;
        let n = oct_unpack(r.s.w);
        let b = unpack2x16unorm(r.s.y);
        let q = point(r.s.x, b.x, b.y);
        if ((bitcast<u32>(p.sun.w) & 4u) != 0u || visible(at, n, q.x)) {
            e = gives(q, at, n) * w;
        } else {
            res_now[i].s.z = 0u;
        }
    }
    res_light[i] = vec2(pack2x16float(e.rg), pack2x16float(vec2(e.b, 0.0)));
}

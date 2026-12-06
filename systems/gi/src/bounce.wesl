// raealism's bounce light by ReSTIR GI (Ouyang et al. 2021; docs/realism.feature LT8), in the screen probes' place
// (RAEA_GI_BOUNCE=probes keeps them). A reservoir every 2x2 pixels, on the surface one of its pixels shows (a different
// one each frame): `initial` traces one cosine ray, its hit lit as the world cache has it there (the filtered read,
// cache.wesl `read_soft`) plus what the hit itself emits, or the sky; the hit is a sample, kept with the light it sends
// back. It merges with the reservoir its surface had last frame (found by reprojection, same plane and normal), so a
// pixel's samples add up over frames. `spatial` merges three neighbours on the same surface, each moved to this point
// by the ratio of squared distances to its sample, and a neighbour's sample that wins is tested with a ray (a sample
// behind a pillar from here is dropped for this point's own). `resolve` gives each pixel the light of the four
// reservoirs around it, each re-aimed at the pixel's own normal and weighed by how alike their surfaces are, so detail
// is the pixel's own and nothing crosses an edge. The screen pass's other duties (the direct light, the views, the
// cache where no reservoir is on the pixel's surface) are screen.wesl's, as before.
//
// A reservoir lives in frame.wesl's probe buffers (48 bytes each, as a probe; Metal has no binding left): `soft` this
// frame's after `initial`, `now` after `spatial` (next frame's `then`). at: its point (xyz), its count (w; 0 none). n:
// its sample's point (xyz), W (w). e: the sample's light as f16s (x rg, y b), the point's normal and the sample's
// facing (octahedral, z and w), all as bits.
import raea_sys_rt::cache::{hash, rand, find, radiance, cells, sunlit, LIFE, NONE};
import raea_sys_rt::gi::{first_hit, blocked, irradiance_soft, irradiance_at, sky_radiance, cosine, records, met_emission, luma};
import raea_sys_gi::frame::{surface, view, now, then, soft, p, Probe, out_tex, res_light, oct_pack, oct_unpack};

enable wgpu_ray_query;

const PI: f32 = 3.14159265;
/// how many samples a reservoir's history may count for
const HISTORY: f32 = 20.0;
const NEIGHBOURS: u32 = 3u;
/// how far a neighbour may be, in reservoirs
const RADIUS: f32 = 12.0;

struct Gi {
    v: vec3<f32>,
    m: f32,
    s: vec3<f32>,
    w: f32,
    l: vec3<f32>,
    nv: vec3<f32>,
    ns: vec3<f32>,
}
fn load(q: Probe) -> Gi {
    let e = bitcast<vec4<u32>>(q.e);
    let rg = unpack2x16float(e.x);
    return Gi(q.at.xyz, q.at.w, q.n.xyz, q.n.w, vec3(rg, unpack2x16float(e.y).x), oct_unpack(e.z), oct_unpack(e.w));
}
fn store(g: Gi) -> Probe {
    // f16's largest, so a bright tube's light stays finite
    let l = min(g.l, vec3(65000.0));
    let e = vec4(pack2x16float(l.rg), pack2x16float(vec2(l.b, 0.0)), oct_pack(g.nv), oct_pack(g.ns));
    return Probe(vec4(g.v, g.m), vec4(g.s, g.w), bitcast<vec4<f32>>(e));
}
fn none() -> Probe {
    return Probe(vec4(0.0), vec4(0.0), vec4(0.0));
}

fn half_size() -> vec2<u32> {
    return (vec2<u32>(view.viewport.zw) + 1u) / 2u;
}
fn slot(h: vec2<u32>) -> u32 {
    return h.x + h.y * half_size().x;
}

// what a sample is worth at a point facing n: the luma of the light it sends times the cosine there
fn worth(g: Gi, at: vec3<f32>, n: vec3<f32>) -> f32 {
    return luma(g.l) * max(dot(n, normalize(g.s - at)), 0.0);
}
// a sample taken at `taken` moved to `at`: the ratio of its solid angles (squared distances; its own facing isn't kept,
// so the cosines' ratio is taken as 1), 0 when the move is too far to trust
fn moved(g: Gi, taken: vec3<f32>, at: vec3<f32>) -> f32 {
    let a = dot(g.s - taken, g.s - taken);
    let b = max(dot(g.s - at, g.s - at), 1e-6);
    let j = a / b;
    return select(0.0, j, j > 0.1 && j < 10.0);
}

// r takes in q, worth ph here (its target, already moved), with its count; returns whether r took its sample
fn merge(r: ptr<function, Gi>, sum: ptr<function, f32>, chosen: ptr<function, f32>, q: Gi, ph: f32, seed: ptr<function, u32>) -> bool {
    let w = ph * q.w * q.m;
    *sum += w;
    (*r).m += q.m;
    if (w > 0.0 && rand(seed) * *sum < w) {
        (*r).s = q.s;
        (*r).l = q.l;
        (*r).ns = q.ns;
        *chosen = ph;
        return true;
    }
    return false;
}
fn settle(r: ptr<function, Gi>, sum: f32, chosen: f32) {
    (*r).w = select(0.0, sum / ((*r).m * chosen), chosen > 0.0 && (*r).m > 0.0);
}

@compute @workgroup_size(8, 8, 1)
fn initial(@builtin(global_invocation_id) id: vec3<u32>) {
    let hs = half_size();
    if (any(id.xy >= hs)) {
        return;
    }
    let size = vec2<i32>(view.viewport.zw);
    let turn = (p.run.x + id.x * 3u + id.y * 5u) & 3u;
    let px = min(vec2<i32>(id.xy) * 2 + vec2(i32(turn & 1u), i32(turn >> 1u)), size - 1);
    let s = surface(px);
    let i = slot(id.xy);
    if (s.at.w <= 0.0) {
        soft[i] = none();
        return;
    }
    let at = s.at.xyz;
    let n = s.n;
    let dist = length(at - view.world_position);
    var seed = hash(id.x * 7919u + id.y * 104729u + p.run.x * 61u);
    // one cosine ray: its hit lit by the cache (filtered), and its own light; or the sky, far off along it
    let o = at + n * (0.02 + 0.002 * dist);
    let d = cosine(n, &seed);
    let h = first_hit(o, d);
    var r = Gi(at, 1.0, o + d * 1e4, 0.0, vec3(0.0), n, -d);
    if (h.t < 0.0) {
        r.l = sky_radiance(d);
    } else {
        let rec = records[h.rec];
        r.s = o + d * h.t;
        var e: vec3<f32>;
        if ((bitcast<u32>(p.sun.w) & 8192u) != 0u) {
            e = irradiance_at(r.s, -d, LIFE, &seed);
        } else {
            e = irradiance_soft(r.s, -d, LIFE, &seed);
        }
        r.l = rec.albedo.rgb / PI * e + rec.emission.rgb * met_emission();
    }
    // drawn by the cosine (pdf cos / pi), kept by its target (luma times the cosine): weight pi luma, W pi / cos
    var sum = PI * luma(r.l);
    var chosen = worth(r, at, n);
    // last frame's reservoir on this surface
    if (p.run.w == 1u && (bitcast<u32>(p.sun.w) & 2u) == 0u) {
        let c = p.then_clip * vec4(at, 1.0);
        if (c.w > 0.0) {
            let uv = vec2(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5);
            let q = vec2<i32>(floor(uv * view.viewport.zw)) / 2;
            if (all(q >= vec2(0)) && all(q < vec2<i32>(hs))) {
                let hp = then[slot(vec2<u32>(q))];
                if (hp.at.w > 0.0) {
                    var hg = load(hp);
                    if (length(hg.v - at) < 0.05 + 0.03 * dist && dot(hg.nv, n) > 0.9) {
                        hg.m = min(hg.m, HISTORY);
                        // a move too far to trust leaves the history out, its count too (counted, it would darken)
                        let j = moved(hg, hg.v, at);
                        if (j > 0.0) {
                            _ = merge(&r, &sum, &chosen, hg, worth(hg, at, n) * j, &seed);
                        }
                    }
                }
            }
        }
    }
    settle(&r, sum, chosen);
    soft[i] = store(r);
}

@compute @workgroup_size(8, 8, 1)
fn spatial(@builtin(global_invocation_id) id: vec3<u32>) {
    let hs = half_size();
    if (any(id.xy >= hs)) {
        return;
    }
    let i = slot(id.xy);
    let mine = soft[i];
    if (mine.at.w <= 0.0) {
        now[i] = mine;
        return;
    }
    let me = load(mine);
    let at = me.v;
    let n = me.nv;
    let dist = length(at - view.world_position);
    var seed = hash(id.x * 1973u + id.y * 9277u + p.run.x * 173u);
    var r = me;
    r.m = 0.0;
    var sum = 0.0;
    var chosen = 0.0;
    _ = merge(&r, &sum, &chosen, me, worth(me, at, n), &seed);
    var theirs = false;
    let neighbours = select(NEIGHBOURS, 0u, (bitcast<u32>(p.sun.w) & 16u) != 0u);
    for (var k = 0u; k < neighbours; k++) {
        let a = rand(&seed) * 6.2831853;
        let d = sqrt(rand(&seed)) * RADIUS;
        let q = vec2<i32>(id.xy) + vec2<i32>(round(vec2(cos(a), sin(a)) * d));
        if (any(q < vec2(0)) || any(q >= vec2<i32>(hs)) || all(q == vec2<i32>(id.xy))) {
            continue;
        }
        let op = soft[slot(vec2<u32>(q))];
        if (op.at.w <= 0.0 || abs(dot(n, op.at.xyz - at)) > 0.05 + 0.02 * dist) {
            continue;
        }
        let o = load(op);
        if (dot(o.nv, n) < 0.9) {
            continue;
        }
        let j = moved(o, o.v, at);
        if (j <= 0.0) {
            continue;
        }
        if (merge(&r, &sum, &chosen, o, worth(o, at, n) * j, &seed)) {
            theirs = true;
        }
    }
    settle(&r, sum, chosen);
    // a neighbour's sample may be hidden from here: tested, and this point's own kept where it is
    if (theirs && (bitcast<u32>(p.sun.w) & 4u) == 0u) {
        let o = at + n * (0.02 + 0.002 * dist);
        let w = r.s - o;
        let len = length(w);
        if (len > 0.0 && blocked(o, w / len, len * 0.999 - 0.01)) {
            r = me;
        }
    }
    r.m = min(r.m, HISTORY);
    now[i] = store(r);
}

// each pixel's bounce from the four reservoirs around it, then screen.wesl's other duties
@compute @workgroup_size(8, 8, 1)
fn resolve(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = textureDimensions(out_tex);
    if (any(id.xy >= size)) {
        return;
    }
    let px = vec2<i32>(id.xy);
    let s = surface(px);
    if (s.at.w <= 0.0) {
        textureStore(out_tex, px, vec4(0.0));
        return;
    }
    let at = s.at.xyz;
    let n = s.n;
    let part = bitcast<u32>(p.sun_dir.w);
    let lit = res_light[u32(px.x) + u32(px.y) * u32(view.viewport.z)];
    let direct = vec3(unpack2x16float(lit.x), unpack2x16float(lit.y).x) / PI * select(1.0, 0.0, part == 2u);
    let rest = select(1.0, 0.0, part == 1u);
    let reach = 0.05 + 0.02 * length(at - view.world_position);
    let hs = vec2<i32>(half_size());
    let g = (vec2<f32>(id.xy) + 0.5) / 2.0 - 0.5;
    let i0 = vec2<i32>(floor(g));
    let f = g - floor(g);
    var sum = vec3(0.0);
    var weight = 0.0;
    var best = 0.0;
    for (var k = 0; k < 4; k++) {
        let o = vec2(k & 1, k >> 1);
        let t = clamp(i0 + o, vec2(0), hs - 1);
        let qp = now[slot(vec2<u32>(t))];
        if (qp.at.w <= 0.0) {
            continue;
        }
        let q = load(qp);
        let b = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
        let same = pow(max(dot(q.nv, n), 0.0), 8.0) * exp(-abs(dot(q.nv, at - q.v)) / reach);
        let w = (b + 0.02) * same;
        // its sample's light re-aimed at this pixel's own normal: an estimate of the irradiance here
        sum += q.l * max(dot(n, normalize(q.s - at)), 0.0) * q.w * w;
        weight += w;
        best = max(best, same);
    }
    if (best > 0.1) {
        textureStore(out_tex, px, vec4(sum / weight / PI * rest + direct, 1.0));
        return;
    }
    var seed = hash(id.x * 1973u + id.y * 9277u + p.run.x);
    let c = find(at + n * 0.02, n, LIFE, &seed);
    if (c == NONE) {
        textureStore(out_tex, px, vec4(0.0));
        return;
    }
    let r = radiance[c];
    if (r.a < 1.0) {
        textureStore(out_tex, px, vec4(0.0));
        return;
    }
    let sun = p.sun.xyz * max(dot(cells[c].n.xyz, p.sun_dir.xyz), 0.0) * sunlit[c];
    textureStore(out_tex, px, vec4(max(r.rgb - sun, vec3(0.0)) / PI * rest + direct, 1.0));
}

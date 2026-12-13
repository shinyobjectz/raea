// raea GI's screen probes (lib.rs; docs/realism.feature LT8, D6): one every 16 pixels, on the surface its tile's middle
// pixel shows (or where that is sky, the first of its quarters' middles that isn't). Each traces 16 rays a frame by the
// cosine about its normal through the ray scene, as raea-sys-rt's gi.wesl does: a hit sees its instance's record, lit
// by what the world cache has learned there; a miss sees the sky. The light arriving (irradiance, lux; the sun on the
// probe itself left out, raster draws it) is kept as a running mean over up to HISTORY frames. Its history is the
// probe that stood where it stands last frame (its place through last frame's view), kept only when that one was on
// the same surface. `pool` then takes each probe with its neighbours on its own surface (probe space, D6), and the
// screen pass (screen.wesl) fills the pixels between by depth and normal.
import raea_sys_rt::cache::{find, hash, radiance, cells, sunlit, lamplit, LIFE, NONE};
import raea_sys_rt::gi::{first_hit, normal_of, irradiance_at, sky_radiance, cosine, records};
import raea_sys_gi::frame::{surface, view, now, then, soft, p, Probe, Surface, TILE};

@if(!SOFT_RT) enable wgpu_ray_query;

const PI: f32 = 3.14159265;
/// rays a probe a frame; a workgroup holds four probes
const RAYS: u32 = 16u;
/// the most frames a probe's mean holds while its light holds still (R7: 24 boiled the trailer room's walls)
const HISTORY: f32 = 96.0;
/// the frames its quick mean (and the quick mean of its square) holds, which says when the light has moved (R7)
const QUICK: f32 = 16.0;
/// how many of the quick mean's own standard errors the long mean may stand from it before it's clipped back (1.5:
/// 3 left lightbench at 0.191 against 0.188, 1 let the sunroom boil)
const BAND: f32 = 1.5;
/// and at least this share of it, so a probe whose light barely varies isn't clipped by its last few frames
const FLOOR: f32 = 0.03;
/// the frames the world cache's light counts for in a probe that has lost its history (R7's cache-assisted start)
const SEED: f32 = 8.0;

fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// the indirect light the world cache has learned at a surface (irradiance, lux): its cell's light less the sun and the
// lamps, which raster draws (as screen.wesl reads it); none where the cell is new or there is none
fn cached(at: vec3<f32>, n: vec3<f32>, seed: ptr<function, u32>) -> vec4<f32> {
    let c = find(at + n * 0.02, n, LIFE, seed);
    if (c == NONE || radiance[c].a < 1.0) {
        return vec4(0.0);
    }
    let sun = p.sun.xyz * max(dot(cells[c].n.xyz, p.sun_dir.xyz), 0.0) * sunlit[c];
    return vec4(max(radiance[c].rgb - sun - lamplit[c].rgb, vec3(0.0)), 1.0);
}

var<workgroup> light: array<vec3<f32>, 64>;
// each ray's share of the glossy sketch (Probe's s0 and s1): a hit's radiance over its cosine, and its luminance times
// its direction over its cosine (the cosine kept off 0.1, so a grazing ray can't take the sketch)
var<workgroup> gloss: array<vec3<f32>, 64>;
var<workgroup> gloss_dir: array<vec3<f32>, 64>;
var<workgroup> spot: array<vec4<f32>, 4>;
var<workgroup> facing: array<vec3<f32>, 4>;

/// where in its tile a probe looks for a surface, in order
const SPOTS = array<vec2<i32>, 5>(vec2(8, 8), vec2(4, 4), vec2(12, 4), vec2(4, 12), vec2(12, 12));

/// how far a probe may move and still be the one it was (m), at a distance from the camera
fn near(dist: f32) -> f32 {
    return 0.05 + 0.03 * dist;
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let local = li / RAYS;
    let probe = wg.x * 4u + local;
    let tiles = p.run.yz;
    let inside = probe < tiles.x * tiles.y;
    let tile = vec2<i32>(vec2<u32>(probe % tiles.x, probe / tiles.x) * TILE);
    if (li % RAYS == 0u) {
        var s = Surface(vec4(0.0), vec3(0.0, 1.0, 0.0));
        if (inside) {
            for (var k = 0u; k < 5u; k++) {
                s = surface(tile + SPOTS[k]);
                if (s.at.w > 0.0) {
                    break;
                }
            }
        }
        spot[local] = s.at;
        facing[local] = s.n;
    }
    workgroupBarrier();
    let at = spot[local];
    let n = facing[local];
    let dist = length(at.xyz - view.world_position);
    var l = vec3(0.0);
    var g = vec3(0.0);
    var gd = vec3(0.0);
    if (at.w > 0.0) {
        var seed = hash(probe * 7919u + (li % RAYS) * 104729u + p.run.x);
        let o = at.xyz + n * (0.02 + 0.002 * dist);
        let d = cosine(n, &seed);
        let h = first_hit(o, d);
        if (h.t < 0.0) {
            l = sky_radiance(d);
        } else {
            let r = records[h.rec];
            l = r.albedo.rgb / PI * irradiance_at(o + d * h.t, normal_of(o, d, h), LIFE, &seed) + r.emission.rgb;
            let w = 1.0 / max(dot(n, d), 0.1);
            g = l * w;
            gd = luma(l) * d * w;
        }
    }
    light[li] = l;
    gloss[li] = g;
    gloss_dir[li] = gd;
    workgroupBarrier();
    if (li % RAYS != 0u || !inside) {
        return;
    }
    if (at.w <= 0.0) {
        now[probe] = Probe(vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0));
        return;
    }
    // cosine samples' irradiance: pi times the mean radiance they see
    var e = vec3(0.0);
    for (var k = 0u; k < RAYS; k++) {
        e += light[li + k];
    }
    e *= PI / f32(RAYS);
    var s0 = vec3(0.0);
    var s1 = vec3(0.0);
    for (var k = 0u; k < RAYS; k++) {
        s0 += gloss[li + k];
        s1 += gloss_dir[li + k];
    }
    s0 /= f32(RAYS);
    s1 /= f32(RAYS);
    // the sketch's own history: last frame's probe's, only where it had one (not the cache's seed, which has no direction)
    var kept_s = 0.0;
    var old_s0 = vec3(0.0);
    var old_s1 = vec3(0.0);
    var held = 0.0;
    var old = vec3(0.0);
    var quick = 0.0;
    var quick2 = 0.0;
    if (p.run.w == 1u) {
        let c = p.then_clip * vec4(at.xyz, 1.0);
        if (c.w > 0.0) {
            let uv = vec2(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5);
            let t = vec2<i32>(floor((view.viewport.xy + uv * view.viewport.zw) / f32(TILE)));
            if (all(t >= vec2(0)) && all(t < vec2<i32>(tiles))) {
                let was = then[u32(t.x) + u32(t.y) * tiles.x];
                if (was.at.w > 0.0 && length(was.at.xyz - at.xyz) < near(dist) && dot(was.n.xyz, n) > 0.8) {
                    held = was.at.w;
                    old = was.e.rgb;
                    kept_s = was.at.w;
                    old_s0 = was.s0.rgb;
                    old_s1 = was.s1.xyz;
                    quick = was.e.w;
                    quick2 = was.n.w;
                }
            }
        }
    }
    // a probe with no history starts from what the cache has learned where it stands, as SEED frames of it, so a
    // disoccluded surface (or the first frame) shows the cache's settled light, not 16 rays' worth, and settles sooner
    if (held == 0.0) {
        var cs = hash(probe * 4513u + 17u);
        let w = cached(at.xyz, n, &cs);
        if (w.a > 0.0) {
            held = SEED;
            old = w.rgb;
        }
    }
    // the light's level over the last QUICK frames, and how much it varies, beside the long mean: a long mean holds a
    // cache's first, darker frames (lightbench's stills, 0.188 -> 0.193) and a change of light for seconds, but cut by
    // a fixed share it read the sunroom's noise as change and lost its steadiness. So the long mean is clipped, as TAA
    // clips its history, into the band the quick mean's noise allows (BAND standard errors): where 16 rays a frame
    // are noisy it keeps all its frames, where they agree it follows the light at once
    let y = luma(e);
    let has = held >= QUICK && quick > 0.0;
    let a = select(1.0, 1.0 / min(held + 1.0, QUICK), has);
    let q = mix(select(y, quick, has), y, a);
    let q2 = mix(select(y * y, quick2, has), y * y, a);
    if (has) {
        let spread = sqrt(max(q2 - q * q, 0.0) / QUICK);
        let band = max(BAND * spread, FLOOR * q);
        let long_y = luma(old);
        // twice the room above: one bright ray in many (a sunlit patch) leaves most quick means below the true one
        let clipped = clamp(long_y, q - band, q + 2.0 * band);
        if (long_y > 1e-6 && clipped != long_y) {
            old *= clipped / long_y;
            // the glossy sketch follows the light's level as the mean does
            old_s0 *= clipped / long_y;
            old_s1 *= clipped / long_y;
        } else if (long_y <= 1e-6 && clipped > 1e-6) {
            old = e;
        }
    }
    let k = min(held + 1.0, HISTORY);
    let ks = min(kept_s + 1.0, HISTORY);
    now[probe] = Probe(vec4(at.xyz, k), vec4(n, q2), vec4(mix(old, e, 1.0 / k), q), vec4(mix(old_s0, s0, 1.0 / ks), 0.0), vec4(mix(old_s1, s1, 1.0 / ks), 0.0));
}

// Each probe with the probes up to two tiles around it that stand on its surface (their planes and normals alike), the
// nearer and the longer held counting more: a probe's 16 rays a frame rarely find a small bright light (FLOOR3's
// ceiling lenses), so alone neighbouring probes disagree and show as tiles.
@compute @workgroup_size(64, 1, 1)
fn pool(@builtin(global_invocation_id) id: vec3<u32>) {
    let tiles = vec2<i32>(p.run.yz);
    if (id.x >= u32(tiles.x * tiles.y)) {
        return;
    }
    let c = now[id.x];
    if (c.at.w <= 0.0) {
        soft[id.x] = c;
        return;
    }
    let t = vec2<i32>(i32(id.x) % tiles.x, i32(id.x) / tiles.x);
    let reach = near(length(c.at.xyz - view.world_position));
    var sum = vec3(0.0);
    var s0 = vec3(0.0);
    var s1 = vec3(0.0);
    var weight = 0.0;
    for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
            let u = t + vec2(dx, dy);
            if (any(u < vec2(0)) || any(u >= tiles)) {
                continue;
            }
            let q = now[u32(u.x + u.y * tiles.x)];
            if (q.at.w <= 0.0) {
                continue;
            }
            let same = pow(max(dot(c.n.xyz, q.n.xyz), 0.0), 8.0) * exp(-abs(dot(c.n.xyz, q.at.xyz - c.at.xyz)) / reach);
            let w = same * exp(-f32(dx * dx + dy * dy) / 4.5) * q.at.w;
            sum += q.e.rgb * w;
            s0 += q.s0.rgb * w;
            s1 += q.s1.xyz * w;
            weight += w;
        }
    }
    soft[id.x] = Probe(c.at, c.n, vec4(sum / weight, 0.0), vec4(s0 / weight, 0.0), vec4(s1 / weight, 0.0));
}

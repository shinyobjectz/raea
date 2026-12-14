// raea GI's screen pass (lib.rs; docs/realism.feature LT8): each pixel's indirect diffuse light, from the four screen
// probes around it (probes.wesl, filtered), each weighed by how near the pixel lies to it on the screen, how alike their normals
// are and how near the pixel is to the probe's plane, so light doesn't cross an edge. Where no probe is on the pixel's
// surface (a thing smaller than a probe's tile), the world cache is read at the pixel's own surface with the sun's
// and the lamps' shares taken out (raster draws them, their shadows with them). Written as the irradiance volume's light is (irradiance
// over pi), and in alpha 1 plus how open the pixel's surface is to the sky (its cell's `open`, cache.wesl; 1 where its
// cell is new), which scales the environment map's specular; 0 where the pixel is sky, outside the view, or its cell
// is new, so the main pass draws Bevy's own light there.
import raea_sys_rt::cache::{find, hash, rand, radiance, cells, sunlit, lamplit, open, LIFE, NONE};
import raea_sys_rt::gi::{first_hit, hit_light, records};
import raea_sys_gi::frame::{surface, view, soft, out_tex, spec_tex, spec_then, p, TILE};

@if(!SOFT_RT) enable wgpu_ray_query;

const PI: f32 = 3.14159265;
/// the share of a pixel's glossy light this frame's ray gives where its history holds (a running mean of about 25: at
/// 0.1 its one ray a frame boiled the trailer room's floor and shelf edges)
const GLOSS_NEW: f32 = 0.04;

// A direction from a surface's GGX lobe as the eye at `v` sees it, about the normal `n` (sampling.wesl's
// sample_ggx_vndf, in world space: that module brings the path tracer's group 0, which is this pass's)
fn ggx_ray(n: vec3<f32>, v: vec3<f32>, alpha: f32, seed: ptr<function, u32>) -> vec3<f32> {
    let t = normalize(cross(n, select(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), abs(n.x) > 0.9)));
    let b = cross(n, t);
    let vl = vec3(dot(v, t), dot(v, b), dot(v, n));
    let vh = normalize(vec3(alpha * vl.x, alpha * vl.y, vl.z));
    let phi = 2.0 * PI * rand(seed);
    let z = (1.0 - rand(seed)) * (1.0 + vh.z) - vh.z;
    let r = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
    let h = vec3(r * cos(phi), r * sin(phi), z) + vh;
    let ml = normalize(vec3(alpha * h.x, alpha * h.y, max(h.z, 0.0)));
    let m = t * ml.x + b * ml.y + n * ml.z;
    return 2.0 * dot(v, m) * m - v;
}

// The scene's own glossy light at a pixel's surface, one ray from its lobe this frame: what the ray meets, lit as the
// probes' rays light it (hit_light), and none where it meets the sky, whose glossy light stays the environment map's
// (scaled by openness: one ray a pixel seeing the sky through a window flickered). The roughness is the record's of
// the instance the pixel shows, found by a short ray into its surface; none where that ray finds nothing near.
fn glossy(at: vec3<f32>, n: vec3<f32>, seed: ptr<function, u32>) -> vec3<f32> {
    let into = normalize(at - view.world_position);
    let own = first_hit(at - into * 0.05, into);
    if (own.t < 0.0 || own.t > 0.1) {
        return vec3(0.0);
    }
    let rough = records[own.rec].albedo.w;
    // a direction above the surface: the lobe's own loss to shadowing is in the main pass's F_ab already, so a draw
    // below the surface is drawn again (counted as none, the glossy light at grazing views fell by half: the sunroom's
    // walls and floor, seen at a slant), and after four, the mirror's direction
    var d = reflect(into, n);
    for (var k = 0; k < 4; k++) {
        let t = ggx_ray(n, -into, max(rough * rough, 0.002), seed);
        if (dot(t, n) > 0.0) {
            d = t;
            break;
        }
    }
    let o = at + n * 0.02;
    let h = first_hit(o, d);
    if (h.t < 0.0) {
        return vec3(0.0);
    }
    return hit_light(o, d, h, LIFE, seed);
}

// This frame's glossy light at a pixel into its running mean: its history where the pixel's surface stood last frame
// (through last frame's view), kept where its depth then matches
fn keep_glossy(px: vec2<i32>, at: vec3<f32>, now: vec3<f32>) {
    let w = (view.clip_from_world * vec4(at, 1.0)).w;
    var out = now;
    if (p.run.w == 1u) {
        let c = p.then_clip * vec4(at, 1.0);
        if (c.w > 0.0) {
            let uv = vec2(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5);
            let q = vec2<i32>(floor(view.viewport.xy + uv * view.viewport.zw));
            let size = vec2<i32>(textureDimensions(spec_then));
            if (all(q >= vec2(0)) && all(q < size)) {
                let was = textureLoad(spec_then, q, 0);
                if (was.a > 0.0 && abs(was.a - c.w) < 0.02 * c.w + 0.02) {
                    out = mix(was.rgb, now, GLOSS_NEW);
                }
            }
        }
    }
    textureStore(spec_tex, px, vec4(select(vec3(0.0), out, all(out == out)), w));
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = textureDimensions(out_tex);
    if (any(id.xy >= size)) {
        return;
    }
    let px = vec2<i32>(id.xy);
    let s = surface(px);
    if (s.at.w <= 0.0) {
        textureStore(out_tex, px, vec4(0.0));
        textureStore(spec_tex, px, vec4(0.0));
        return;
    }
    let at = s.at.xyz;
    let n = s.n;
    var seed = hash(id.x * 1973u + id.y * 9277u + p.run.x);
    if (p.sun.w > 0.5) {
        let shine = glossy(at, n, &seed);
        keep_glossy(px, at, shine);
        if (p.sun.w > 1.5) {
            textureStore(out_tex, px, vec4(shine, 2.0));
            return;
        }
    } else {
        textureStore(spec_tex, px, vec4(0.0));
    }
    let c = find(at + n * 0.02, n, LIFE, &seed);
    // how open the surface is to the sky: the mean, over the cells about it, of the share of their bounce rays that
    // reached the sky (a cell is fixed in the world and keeps its means, where a screen probe loses its history at an
    // edge and its openness boiled). The same four cells each frame, the seed the pixel's own and not the frame's: read
    // through a jitter that changed every frame, a pixel took a different cell's openness each frame, and the bright
    // specular it scales boiled at the trailer room's desk (worst square 8.6%)
    var vis = 1.0;
    if (p.sun_dir.w > 0.5) {
        var still = hash(id.x * 7907u + id.y * 3571u);
        var sum = 0.0;
        var found = 0.0;
        // each cell weighed by how many frames its mean holds, so one claimed a moment ago (a few rays' worth) moves
        // the pixel little while it settles; eight cells, as one cell's mean still wanders a few percent (R7)
        for (var k = 0; k < 8; k++) {
            let o = find(at + n * 0.02, n, LIFE, &still);
            if (o != NONE && open[o].y > 0.0) {
                sum += open[o].x * open[o].y;
                found += open[o].y;
            }
        }
        if (found > 0.0) {
            vis = sum / found;
        }
    }
    let reach = 0.05 + 0.02 * length(at - view.world_position);
    let tiles = vec2<i32>(p.run.yz);
    // where the pixel lies between the middles of the tiles around it
    let g = (vec2<f32>(id.xy) + 0.5) / f32(TILE) - 0.5;
    let i0 = vec2<i32>(floor(g));
    let f = g - floor(g);
    var sum = vec4(0.0);
    var weight = 0.0;
    var best = 0.0;
    for (var k = 0; k < 4; k++) {
        let o = vec2(k & 1, k >> 1);
        let t = clamp(i0 + o, vec2(0), tiles - 1);
        let q = soft[u32(t.x + t.y * tiles.x)];
        if (q.at.w <= 0.0) {
            continue;
        }
        let b = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1);
        let same = pow(max(dot(q.n.xyz, n), 0.0), 8.0) * exp(-abs(dot(q.n.xyz, at - q.at.xyz)) / reach);
        // a little of each probe whatever the distance, so one on another surface can be stood in for by its neighbour
        let w = (b + 0.02) * same;
        sum += q.e * w;
        weight += w;
        best = max(best, same);
    }
    if (best > 0.1) {
        textureStore(out_tex, px, vec4(sum.rgb / weight / PI, 1.0 + vis));
        return;
    }
    if (c == NONE) {
        textureStore(out_tex, px, vec4(0.0));
        return;
    }
    let r = radiance[c];
    if (r.a < 1.0) {
        textureStore(out_tex, px, vec4(0.0));
        return;
    }
    // the sun as the cell saw it: on its own side, the share of its learning the sun was in view
    let sun = p.sun.xyz * max(dot(cells[c].n.xyz, p.sun_dir.xyz), 0.0) * sunlit[c];
    // and the point and spot lights' share, as raster draws them too
    textureStore(out_tex, px, vec4(max(r.rgb - sun - lamplit[c].rgb, vec3(0.0)) / PI, 1.0 + vis));
}

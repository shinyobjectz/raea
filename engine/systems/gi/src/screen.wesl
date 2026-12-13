// raea GI's screen pass (lib.rs; docs/realism.feature LT8): each pixel's indirect diffuse light, from the four screen
// probes around it (probes.wesl, filtered), each weighed by how near the pixel lies to it on the screen, how alike their normals
// are and how near the pixel is to the probe's plane, so light doesn't cross an edge. Where no probe is on the pixel's
// surface (a thing smaller than a probe's tile), the world cache is read at the pixel's own surface with the sun's
// and the lamps' shares taken out (raster draws them, their shadows with them). Written as the irradiance volume's light is (irradiance
// over pi), and in alpha 1 plus how open the pixel's surface is to the sky (its cell's `open`, cache.wesl; 1 where its
// cell is new), which scales the environment map's specular; 0 where the pixel is sky, outside the view, or its cell
// is new, so the main pass draws Bevy's own light there.
import raea_sys_rt::cache::{find, hash, radiance, cells, sunlit, lamplit, open, LIFE, NONE};
import raea_sys_gi::frame::{surface, view, soft, out_tex, spec_tex, p, TILE};

const PI: f32 = 3.14159265;

fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// The glossy light from a direction: the probes' L1 sketch (frame.wesl Probe s0, s1) read there through a lobe as wide
// as the cosine's, its first band at 2/3 (exact where the light is the same from every side), never below none. Rough
// surfaces' reflections, blurred as a lobe of perceptual roughness about 0.6 or more blurs them; a shinier one's is
// blurrier than it should be but holds its light (the sunroom's walls at 0.6 against the path tracer, renderer step 6).
fn glossy(s0: vec3<f32>, s1: vec3<f32>, r: vec3<f32>) -> vec3<f32> {
    let y = luma(s0);
    if (y <= 1e-6) {
        return vec3(0.0);
    }
    return s0 * 0.25 * max(1.0 + 2.0 * dot(s1, r) / y, 0.0);
}

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = textureDimensions(out_tex);
    if (any(id.xy >= size)) {
        return;
    }
    let px = vec2<i32>(id.xy);
    let s = surface(px);
    // none unless the probes find some below
    textureStore(spec_tex, px, vec4(0.0));
    if (s.at.w <= 0.0) {
        textureStore(out_tex, px, vec4(0.0));
        return;
    }
    let at = s.at.xyz;
    let n = s.n;
    var seed = hash(id.x * 1973u + id.y * 9277u + p.run.x);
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
    var s0 = vec3(0.0);
    var s1 = vec3(0.0);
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
        s0 += q.s0.rgb * w;
        s1 += q.s1.xyz * w;
        weight += w;
        best = max(best, same);
    }
    if (best > 0.1) {
        textureStore(out_tex, px, vec4(sum.rgb / weight / PI, 1.0 + vis));
        // the eye's ray off the surface, as the main pass reflects it (its R)
        let eye = normalize(view.world_position - at);
        let r = 2.0 * dot(n, eye) * n - eye;
        textureStore(spec_tex, px, vec4(glossy(s0 / weight, s1 / weight, r), 1.0));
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

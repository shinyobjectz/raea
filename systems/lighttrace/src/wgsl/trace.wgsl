// The light that bounces, per texel (docs/bake.feature BK3): paths from the texel's origin through the model's own
// triangles (one BLAS, one TLAS) by wgpu's ray queries. What a texel keeps is the mean light its cosine-weighted rays
// bring back, so the lightmap times a surface's albedo is the light it sends on. At each hit the surface's emission
// is added and the path goes on by its BSDF (Lambert, diffuse.wgsl, under the glossy layers of glossy.wgsl); a miss sees
// the sky; after the second bounce Russian roulette ends paths by their weight, unbiased. As Cycles does by default
// (filter glossy 1), a lobe is no sharper than its path's least likely turn: a caustic is blurred, not a firefly. Passes add to `accum` (rgb, samples).

struct Params {
    // toward the sun (w: the cosine of its half angle) and its irradiance facing it, all zero when there's none
    sun_dir: vec4<f32>,
    sun: vec4<f32>,
    count: u32,
    // the first sample of this pass (the random numbers are a sample's own)
    base: u32,
    per_pass: u32,
    bounces: u32,
    offset: f32,
    // the first texel of this dispatch (a bake's texels go in chunks)
    first: u32,
    sky_w: u32,
    sky_h: u32,
    rotation: f32,
    _pad0: f32,
    _pad1: f32,
    _pad2: f32,
}

// tex: 1 when textured, then the texture's first word, width and height; gloss: metallic, roughness, the dielectric's F0
struct Surface {
    albedo: vec4<f32>,
    emission: vec4<f32>,
    tex: vec4<u32>,
    gloss: vec4<f32>,
}

@group(0) @binding(0) var tlas: acceleration_structure;
// each vertex's place, and its u in w
@group(0) @binding(1) var<storage, read> positions: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> indices: array<u32>;
@group(0) @binding(3) var<storage, read> surfaces: array<Surface>;
// per texel: its point off the surface (w: which starts are open, see `start`), the hemisphere's normal, and its
// footprint's two sides
@group(0) @binding(4) var<storage, read> texels: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read_write> accum: array<vec4<f32>>;
@group(0) @binding(6) var<uniform> params: Params;
// each vertex's v
@group(0) @binding(7) var<storage, read> vs: array<f32>;
// the textures one after another, sRGB, 8 bits a channel
@group(0) @binding(8) var<storage, read> images: array<u32>;
// the panorama, top row first, its light already at its strength; then glossy.rs's table
@group(0) @binding(9) var<storage, read> sky: array<vec4<f32>>;

fn raea_layers_at(k: i32) -> vec4<f32> {
    return sky[params.sky_w * params.sky_h + u32(k)];
}

// The nearest hit. Its own function: a ray_query declared in a loop is zeroed again each turn, which naga writes for
// Metal as an assignment Metal's intersection_query deletes.
fn nearest(o: vec3<f32>, d: vec3<f32>) -> RayIntersection {
    var rq: ray_query;
    rayQueryInitialize(&rq, tlas, RayDesc(0u, 0xffu, 0.0, 1.0e30, o, d));
    while (rayQueryProceed(&rq)) {}
    return rayQueryGetCommittedIntersection(&rq);
}

fn blocked(o: vec3<f32>, d: vec3<f32>) -> bool {
    var rq: ray_query;
    rayQueryInitialize(&rq, tlas, RayDesc(RAY_FLAG_TERMINATE_ON_FIRST_HIT, 0xffu, 0.0, 1.0e30, o, d));
    while (rayQueryProceed(&rq)) {}
    return rayQueryGetCommittedIntersection(&rq).kind != RAY_QUERY_INTERSECTION_NONE;
}

// The panorama as raea draws it (systems/environment): its middle straight ahead (-Z), its right half to +X, turned
// counter-clockwise from above by `rotation`; bilinear, wrapping round.
fn sky_at(d: vec3<f32>) -> vec3<f32> {
    let size = vec2<f32>(f32(params.sky_w), f32(params.sky_h));
    // straight up or down has no longitude, and atan2(0, 0) may be NaN: any will do
    var lon = 0.0;
    if (d.x != 0.0 || d.z != 0.0) {
        lon = atan2(d.x, -d.z);
    }
    let u = fract(0.5 + (lon + params.rotation) / 6.283185307);
    let v = acos(clamp(d.y, -1.0, 1.0)) / 3.141592654;
    let at = vec2<f32>(u, v) * size - 0.5;
    let f = fract(at);
    let i = vec2<i32>(floor(at));
    let w = i32(params.sky_w);
    let x0 = u32((i.x + w) % w);
    let x1 = u32((i.x + 1 + w) % w);
    let y0 = u32(clamp(i.y, 0, i32(params.sky_h) - 1)) * params.sky_w;
    let y1 = u32(clamp(i.y + 1, 0, i32(params.sky_h) - 1)) * params.sky_w;
    return mix(mix(sky[y0 + x0].rgb, sky[y0 + x1].rgb, f.x), mix(sky[y1 + x0].rgb, sky[y1 + x1].rgb, f.x), f.y);
}

// A texture's colour at uv, linear, its nearest texel, repeating.
fn image_at(tex: vec4<u32>, uv: vec2<f32>) -> vec3<f32> {
    let q = fract(uv);
    let x = min(u32(q.x * f32(tex.z)), tex.z - 1u);
    let y = min(u32(q.y * f32(tex.w)), tex.w - 1u);
    let c = unpack4x8unorm(images[tex.y + y * tex.z + x]).rgb;
    return select(pow((c + 0.055) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
}

// Where a sample starts: one of the texel's 4 x 4 points, the open ones in turn (Cycles jitters its samples over the
// texel too: a ledge narrower than a texel is half of it, not all or nothing). Bit 16 alone is the centre.
fn start(i: u32, at: vec3<f32>, open: u32, turn: u32) -> vec3<f32> {
    var left = open & 0xffffu;
    if (left == 0u) {
        return at;
    }
    for (var k = turn % countOneBits(left); k > 0u; k = k - 1u) {
        left = left & (left - 1u);
    }
    let c = firstTrailingBit(left);
    let q = (vec2<f32>(f32(c % 4u), f32(c / 4u)) + 0.5) / 4.0 - 0.5;
    return at + texels[4u * i + 2u].xyz * q.x + texels[4u * i + 3u].xyz * q.y;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i = params.first + gid.x;
    if (i >= params.count) {
        return;
    }
    let at = texels[4u * i];
    let open = bitcast<u32>(at.w);
    if (open == 0u) {
        return;
    }
    let n0 = texels[4u * i + 1u].xyz;
    var sum = vec3<f32>(0.0);
    for (var s = 0u; s < params.per_pass; s = s + 1u) {
        var rng = raea_hash(i * 0x9e3779b9u ^ raea_hash(params.base + s));
        var o = start(i, at.xyz, open, params.base + s + raea_hash(i));
        var n = n0;
        var weight = vec3<f32>(1.0);
        var light = vec3<f32>(0.0);
        var d = raea_diffuse_sample(n, vec2<f32>(raea_rand(&rng), raea_rand(&rng)));
        var likely = dot(n, d) / 3.141592654;
        for (var b = 0u; b < params.bounces; b = b + 1u) {
            let hit = nearest(o, d);
            if (hit.kind == RAY_QUERY_INTERSECTION_NONE) {
                light = light + weight * sky_at(d);
                break;
            }
            let p = hit.primitive_index;
            let srf = surfaces[p];
            light = light + weight * srf.emission.rgb;
            let a = positions[indices[3u * p]].xyz;
            let bb = positions[indices[3u * p + 1u]].xyz;
            let c = positions[indices[3u * p + 2u]].xyz;
            var ng = normalize(cross(bb - a, c - a));
            if (dot(ng, d) > 0.0) {
                ng = -ng;
            }
            let w = hit.barycentrics;
            o = a * (1.0 - w.x - w.y) + bb * w.x + c * w.y + ng * params.offset;
            n = ng;
            var albedo = srf.albedo.rgb;
            if (srf.tex.x == 1u) {
                let i0 = indices[3u * p];
                let i1 = indices[3u * p + 1u];
                let i2 = indices[3u * p + 2u];
                let k = 1.0 - w.x - w.y;
                albedo = albedo * image_at(srf.tex, vec2<f32>(positions[i0].w * k + positions[i1].w * w.x + positions[i2].w * w.y, vs[i0] * k + vs[i1] * w.x + vs[i2] * w.y));
            }
            let x = normalize(cross(n, select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.x) < 0.9)));
            let frame = mat3x3<f32>(x, cross(n, x), n);
            var wo = -d * frame;
            wo.z = max(wo.z, 1e-4);
            let lobes = raea_lobes(albedo, srf.gloss.xyz, 0.5 * sqrt(max(0.0, 1.0 - likely)), wo.z);
            // the sun at the hit (never at the texel: its direct light stays live), from a point of its disk
            let toward = params.sun_dir.xyz;
            let facing = dot(n, toward);
            if (params.sun_dir.w > 0.0 && facing > 0.0) {
                let z = 1.0 - raea_rand(&rng) * (1.0 - params.sun_dir.w);
                let phi = 6.283185307 * raea_rand(&rng);
                let r = sqrt(max(0.0, 1.0 - z * z));
                let sa = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(toward.x) < 0.9);
                let st = normalize(cross(toward, sa));
                let sd = normalize(st * (r * cos(phi)) + cross(toward, st) * (r * sin(phi)) + toward * z);
                if (!blocked(o, sd)) {
                    light = light + weight * params.sun.rgb * raea_lobes_eval(lobes, wo, sd * frame).rgb;
                }
            }
            let u = vec2<f32>(raea_rand(&rng), raea_rand(&rng));
            if (lobes.p <= 0.0) {
                d = raea_diffuse_sample(n, u);
                weight = weight * lobes.diffuse;
                likely = min(likely, dot(n, d) / 3.141592654);
            } else {
                if (raea_rand(&rng) < lobes.p) {
                    d = reflect(-wo, raea_ggx_sample(wo, lobes.a, u));
                } else {
                    d = raea_diffuse_sample(vec3<f32>(0.0, 0.0, 1.0), u);
                }
                let f = raea_lobes_eval(lobes, wo, d);
                if (f.w <= 0.0) {
                    break;
                }
                weight = weight * f.rgb / f.w;
                likely = min(likely, f.w);
                d = normalize(frame * d);
            }
            if (b >= 2u) {
                let q = min(max(weight.r, max(weight.g, weight.b)), 1.0);
                if (raea_rand(&rng) >= q) {
                    break;
                }
                weight = weight / q;
            }
        }
        sum = sum + light;
    }
    accum[i] = accum[i] + vec4<f32>(sum, f32(params.per_pass));
}

// raea GI's probes (gi.rs; docs/realism.feature LT2, LT3): a grid of probes around the camera, each refreshed by 64
// rays through the scene's TLAS. A ray that misses sees the sky (the camera's environment); one that hits sees its
// instance's record (records.rs, LT4's first tier: averaged albedo and emission; the surface faces the ray), lit by what the world cache has
// learned there (cache.wesl: the sun and every bounce, the sky shadowed by what's around), or, where its cell is new,
// by the sun through one shadow ray and the sky's diffuse light, unshadowed. Each probe keeps a running mean of its
// ambient cube (the light arriving along +-x, +-y, +-z) and writes it into Bevy's irradiance volume, which every
// standard material samples in place of its environment's diffuse light. `learn` and `blend` are the cache's update.
import raea_sys_rt::cache::{read, rand, hash, radiance, cells, deltas, life, live, count, learned, sunlit, lamplit, open, upkeep, LIFE, OPEN_FRAMES};
// raea's own ray scene at binding 1, where the TLAS is otherwise (bvh.rs)
@if(SOFT_RT) import raea_sys_rt::trace::soft_trace;

@if(!SOFT_RT) enable wgpu_ray_query;

struct Params {
    /// the grid's centre (world), the spacing between probes (m)
    grid: vec4<f32>,
    /// probes along x, y, z; probes in all
    res: vec4<u32>,
    /// the first probe this dispatch, rounds each probe traces, the frame's salt, rounds a probe new to its slot traces
    run: vec4<u32>,
    /// toward the sun; 1 when there's a sky to see
    sun_dir: vec4<f32>,
    /// the sun's illuminance times its colour (lux); the sky's intensity
    sun: vec4<f32>,
    /// the turn into the sky cubemap's frame (a quaternion)
    sky_turn: vec4<f32>,
    /// how many of `lamps` are real (x)
    lamps: vec4<u32>,
}

@group(0) @binding(0) var<uniform> p: Params;
@if(!SOFT_RT) @group(0) @binding(1) var tlas: acceleration_structure;
@group(0) @binding(2) var sky: texture_cube<f32>;
@group(0) @binding(3) var sky_diffuse: texture_cube<f32>;
@group(0) @binding(4) var sky_sampler: sampler;
// each probe's six faces (rgb and how many rounds its mean holds), kept by its place in the world (`slot`), so the grid
// can move a probe at a time and keep what the probes it still covers have learned
@group(0) @binding(5) var<storage, read_write> cubes: array<vec4<f32>>;
@group(0) @binding(6) var voxels: texture_storage_3d<rgba16float, write>;
// which world probe each slot holds (xyz) and whether it holds one (w), so a slot taken over starts afresh
@group(0) @binding(7) var<storage, read_write> tags: array<vec4<i32>>;
// each TLAS instance's record at its custom index (records.rs): its averaged albedo, and its emission (the radiance
// raster draws it with)
struct Record {
    albedo: vec4<f32>,
    emission: vec4<f32>,
}
@group(0) @binding(8) var<storage, read> records: array<Record>;
// the point and spot lights (gi.rs Lamp): where each is and its range; its intensity (candela) times its colour, and a
// spot's inner cone's cosine; where a spot aims and its outer cone's cosine (-2 for a point light)
struct Lamp {
    at: vec4<f32>,
    light: vec4<f32>,
    aim: vec4<f32>,
}
@group(0) @binding(9) var<storage, read> lamps: array<Lamp>;

const PI = 3.14159265;
const RAYS = 64u;
// the most frames a probe's mean is kept over: after that each frame's rays count a 32nd
const HISTORY = 32.0;
const CASTS = 1u;
const ALL = 2u;

var<workgroup> light: array<vec3<f32>, 64>;
var<workgroup> dirs: array<vec3<f32>, 64>;
var<workgroup> fresh: u32;

// The probe at a place in the grid: its world position, and its slot (its place on a world lattice, wrapped into the
// grid: the same probe keeps its slot while the grid moves around it).
fn probe_at(ijk: vec3<u32>) -> vec3<f32> {
    return p.grid.xyz + ((vec3<f32>(ijk) + 0.5) - vec3<f32>(p.res.xyz) * 0.5) * p.grid.w;
}
// its cell on the world lattice, in integers (the grid's centre is a whole number of spacings: follow() rounds it)
fn cell_of(ijk: vec3<u32>) -> vec3<i32> {
    return vec3<i32>(round(p.grid.xyz / p.grid.w)) - vec3<i32>(p.res.xyz / 2u) + vec3<i32>(ijk);
}
fn slot_of(l: vec3<i32>) -> u32 {
    let r = vec3<i32>(p.res.xyz);
    let s = ((l % r) + r) % r;
    return u32(s.x) + u32(s.y) * p.res.x + u32(s.z) * p.res.x * p.res.y;
}
fn grid_ijk(i: u32) -> vec3<u32> {
    let r = p.res.xyz;
    return vec3<u32>(i % r.x, (i / r.x) % r.y, i / (r.x * r.y));
}

fn unit(h: u32) -> f32 {
    return f32(h >> 8u) / 16777216.0;
}

fn turn(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

// a uniformly random rotation (Shoemake), so each round's 64 directions lie differently and the mean converges
fn random_turn(s: u32) -> vec4<f32> {
    let u1 = unit(hash(s));
    let u2 = unit(hash(s ^ 0x9e3779b9u));
    let u3 = unit(hash(s ^ 0x85ebca6bu));
    let a = sqrt(1.0 - u1);
    let b = sqrt(u1);
    return vec4(a * sin(2.0 * PI * u2), a * cos(2.0 * PI * u2), b * sin(2.0 * PI * u3), b * cos(2.0 * PI * u3));
}

// the i-th of n directions spread evenly over the sphere (spherical Fibonacci)
fn fib(i: u32, n: u32) -> vec3<f32> {
    let z = 1.0 - (2.0 * f32(i) + 1.0) / f32(n);
    let r = sqrt(max(1.0 - z * z, 0.0));
    let a = f32(i) * 2.39996323;
    return vec3(r * cos(a), r * sin(a), z);
}

// The queries live in functions of their own, a fresh one each call (traced_ao.wesl: Metal can't reassign one).
// the first surface along a ray: how far (-1 where the ray reaches the sky), its instance's record, and where raea
// traces its own scene the triangle's normal facing back along the ray (`normal_of`)
struct Hit {
    t: f32,
    rec: u32,
    n: vec3<f32>,
}
@if(!SOFT_RT) fn first_hit(o: vec3<f32>, d: vec3<f32>) -> Hit {
    var rq: ray_query;
    rayQueryInitialize(&rq, tlas, RayDesc(0u, ALL, 0.01, 10000.0, o, d));
    rayQueryProceed(&rq);
    let h = rayQueryGetCommittedIntersection(&rq);
    if (h.kind == RAY_QUERY_INTERSECTION_NONE) {
        return Hit(-1.0, 0u, vec3(0.0));
    }
    return Hit(h.t, h.instance_custom_data, vec3(0.0));
}
@if(SOFT_RT) fn first_hit(o: vec3<f32>, d: vec3<f32>) -> Hit {
    let h = soft_trace(o, d, 0.01, 10000.0, ALL, false);
    return Hit(h.t, h.rec, h.n);
}

// The surface's normal where a ray from o along d hit at t, facing back along the ray: the plane through that hit and
// the hits of two rays beside it, parallel and a few millimetres off (a ray query has no triangle's normal, and no
// vertices to make one). Where a ray beside it misses, or lands much further than the slope a surface could have
// (an edge, two surfaces), it is the ray's own way back, as it was before (LT4). A cell keyed and lit by that way back
// stood on a plane across the ray, not on the surface: a floor met at a grazing angle had its cells jittered into
// the floor, where they saw neither the sun nor the room (the sunroom's gi lit by nothing but the sun).
@if(!SOFT_RT) fn hit_normal(o: vec3<f32>, d: vec3<f32>, t: f32) -> vec3<f32> {
    let back = -d;
    let u = normalize(cross(d, select(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), abs(d.x) > 0.9)));
    let v = cross(d, u);
    let e = max(0.002, 0.002 * t);
    let a = first_hit(o + u * e, d);
    let b = first_hit(o + v * e, d);
    if (a.t < 0.0 || b.t < 0.0 || abs(a.t - t) > 30.0 * e || abs(b.t - t) > 30.0 * e) {
        return back;
    }
    let p0 = o + d * t;
    let c = cross(o + u * e + d * a.t - p0, o + v * e + d * b.t - p0);
    if (dot(c, c) < 1e-14) {
        return back;
    }
    let n = normalize(c);
    return select(n, -n, dot(n, back) < 0.0);
}

// The normal of what a ray from o along d hit (first_hit's h), facing back along the ray: the triangle's own where
// raea traces its own scene, else hit_normal's from two rays beside it
@if(SOFT_RT) fn normal_of(o: vec3<f32>, d: vec3<f32>, h: Hit) -> vec3<f32> {
    return select(h.n, -d, h.t < 0.0);
}
@if(!SOFT_RT) fn normal_of(o: vec3<f32>, d: vec3<f32>, h: Hit) -> vec3<f32> {
    return hit_normal(o, d, h.t);
}

// whether a point sees the sun: only what casts shadows stops it (lib.rs's CASTS), as the shadow maps have it
@if(!SOFT_RT) fn sees_sun(o: vec3<f32>, d: vec3<f32>) -> bool {
    var rq: ray_query;
    rayQueryInitialize(&rq, tlas, RayDesc(RAY_FLAG_TERMINATE_ON_FIRST_HIT, CASTS, 0.01, 10000.0, o, d));
    rayQueryProceed(&rq);
    return rayQueryGetCommittedIntersection(&rq).kind == RAY_QUERY_INTERSECTION_NONE;
}

// whether a point sees another `reach` away along d: only what casts shadows stops it
@if(SOFT_RT) fn sees_sun(o: vec3<f32>, d: vec3<f32>) -> bool {
    return soft_trace(o, d, 0.01, 10000.0, CASTS, true).t < 0.0;
}
@if(SOFT_RT) fn sees(o: vec3<f32>, d: vec3<f32>, reach: f32) -> bool {
    return soft_trace(o, d, 0.01, reach, CASTS, true).t < 0.0;
}
@if(!SOFT_RT) fn sees(o: vec3<f32>, d: vec3<f32>, reach: f32) -> bool {
    var rq: ray_query;
    rayQueryInitialize(&rq, tlas, RayDesc(RAY_FLAG_TERMINATE_ON_FIRST_HIT, CASTS, 0.01, reach, o, d));
    rayQueryProceed(&rq);
    return rayQueryGetCommittedIntersection(&rq).kind == RAY_QUERY_INTERSECTION_NONE;
}

// The light one lamp, picked at random, sends to a surface at o facing n if nothing is between (irradiance, lux),
// over the chance of picking it: Bevy's falloff (the inverse square, windowed to the lamp's range) and a spot's cone,
// as raster lights it; and the way to the lamp and how far, for its shadow ray. No light when there are no lamps.
struct LampRay {
    light: vec3<f32>,
    dir: vec3<f32>,
    reach: f32,
}
fn lamp_ray(o: vec3<f32>, n: vec3<f32>, seed: ptr<function, u32>) -> LampRay {
    let count = p.lamps.x;
    if (count == 0u) {
        return LampRay(vec3(0.0), n, 0.0);
    }
    let l = lamps[min(u32(rand(seed) * f32(count)), count - 1u)];
    let to = l.at.xyz - o;
    let d2 = max(dot(to, to), 1e-4);
    let dir = to * inverseSqrt(d2);
    let ndl = dot(n, dir);
    if (ndl <= 0.0) {
        return LampRay(vec3(0.0), dir, 0.0);
    }
    let window = saturate(1.0 - pow(d2 / (l.at.w * l.at.w), 2.0));
    var e = l.light.rgb * window * window / d2 * ndl;
    if (l.aim.w > -1.5) {
        let scale = 1.0 / max(l.light.w - l.aim.w, 1e-4);
        let cone = saturate(dot(-dir, l.aim.xyz) * scale - l.aim.w * scale);
        e *= cone * cone;
    }
    return LampRay(e * f32(count), dir, sqrt(d2) - 0.02);
}

// a world direction in the sky cubemap's frame, as Bevy's environment_map.wesl turns it (cubemaps are left-handed)
fn sky_dir(d: vec3<f32>) -> vec3<f32> {
    var s = turn(p.sky_turn, d);
    s.z = -s.z;
    return s;
}
fn sky_radiance(d: vec3<f32>) -> vec3<f32> {
    if (p.sun_dir.w < 0.5) {
        return vec3(0.0);
    }
    return textureSampleLevel(sky, sky_sampler, sky_dir(d), 0.0).rgb * p.sun.w;
}
// the sky's irradiance over pi on a surface facing n, unshadowed (Bevy's diffuse map: what an albedo multiplies)
fn sky_irradiance(n: vec3<f32>) -> vec3<f32> {
    if (p.sun_dir.w < 0.5) {
        return vec3(0.0);
    }
    return textureSampleLevel(sky_diffuse, sky_sampler, sky_dir(n), 0.0).rgb * p.sun.w;
}

// The light arriving at a stand-in surface (irradiance, lux): what the cache has learned there, or where its cell is
// new, the sun through one shadow ray and the sky's diffuse light, unshadowed (LT2's stand-in).
fn irradiance_at(hit: vec3<f32>, n: vec3<f32>, keep: u32, seed: ptr<function, u32>) -> vec3<f32> {
    let cached = read(hit, n, keep, seed);
    if (cached.a > 0.0 && finite(cached.rgb)) {
        return cached.rgb;
    }
    let ndl = dot(n, p.sun_dir.xyz);
    var e = PI * sky_irradiance(n);
    if (ndl > 0.0 && sees_sun(hit + n * 0.02, p.sun_dir.xyz)) {
        e += p.sun.xyz * ndl;
    }
    return e;
}

// a direction about n, by the cosine (Malley: a point on the disc lifted to the hemisphere)
fn cosine(n: vec3<f32>, seed: ptr<function, u32>) -> vec3<f32> {
    let r = sqrt(rand(seed));
    let a = 2.0 * PI * rand(seed);
    let t = normalize(cross(n, select(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), abs(n.x) > 0.9)));
    let b = cross(n, t);
    return normalize(t * (r * cos(a)) + b * (r * sin(a)) + n * sqrt(max(1.0 - r * r, 0.0)));
}

// whether every component is a number (not NaN or infinite): its exponent bits not all set. One NaN taken into a cell
// never leaves its mean and spreads through every bounce that reads it, and the screen draws it black
fn finite(v: vec3<f32>) -> bool {
    return all((bitcast<vec3<u32>>(v) & vec3(0x7f800000u)) != vec3(0x7f800000u));
}

fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// whether a listed cell learns this frame: about upkeep.run.y of the live cells do, the same ones in `learn` and
// `blend` (the same first draw from the cell's seed)
fn learns(cell: u32, seed: ptr<function, u32>) -> bool {
    *seed = hash(cell ^ upkeep.run.x);
    return rand(seed) < f32(upkeep.run.y) / f32(max(count, 1u));
}

// one workgroup a probe, one ray a thread each round
@compute @workgroup_size(64, 1, 1)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let ijk = grid_ijk((p.run.x + wg.x) % p.res.w);
    let at = probe_at(ijk);
    let cell = cell_of(ijk);
    let probe = slot_of(cell);
    // a slot that held another probe (the grid moved over it) or none starts its means again
    if (li == 0u) {
        let tag = tags[probe];
        fresh = select(0u, 1u, tag.w == 0 || any(tag.xyz != cell));
        tags[probe] = vec4(cell, 1);
    }
    workgroupBarrier();
    let restart = workgroupUniformLoad(&fresh) == 1u;
    // a probe new to its slot traces the warm rounds (run.w), so it is lit the frame it is first reached
    let rounds = select(p.run.y, max(p.run.y, p.run.w), restart);
    for (var round = 0u; round < rounds; round++) {
        let q = random_turn(hash(p.run.z * 7919u + round * 104729u + probe));
        let d = turn(q, fib(li, RAYS));
        var l = vec3(0.0);
        let h = first_hit(at, d);
        if (h.t < 0.0) {
            l = sky_radiance(d);
        } else {
            let hit = at + d * h.t;
            var seed = hash(p.run.z * 7919u + round * 104729u + probe * RAYS + li);
            let r = records[h.rec];
            l = r.albedo.rgb / PI * irradiance_at(hit, normal_of(at, d, h), LIFE, &seed) + r.emission.rgb;
        }
        light[li] = l;
        dirs[li] = d;
        workgroupBarrier();
        // six threads, one a face of the cube: irradiance over pi from uniform sphere samples, (4 / N) sum L cos
        if (li < 6u) {
            let axis = li / 2u;
            let neg = li & 1u;
            let sign = select(1.0, -1.0, neg == 1u);
            var e = vec3(0.0);
            for (var k = 0u; k < RAYS; k++) {
                e += light[k] * max(dirs[k][axis] * sign, 0.0);
            }
            e *= 4.0 / f32(RAYS);
            let slot = probe * 6u + li;
            var old = cubes[slot];
            if (restart && round == 0u) {
                old = vec4(0.0);
            }
            let count = min(old.w + 1.0, HISTORY);
            cubes[slot] = vec4(mix(old.rgb, e, 1.0 / count), count);
        }
        workgroupBarrier();
    }
}

// Every probe's cube into Bevy's irradiance volume, each frame (the grid may have moved, so every texel may now be
// another probe's): (x, y, z) a probe, the negative face's half below in y, each axis a third of z. A slot not yet
// holding its probe writes nothing new.
@compute @workgroup_size(64, 1, 1)
fn resolve(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= p.res.w) {
        return;
    }
    let ijk = grid_ijk(id.x);
    let cell = cell_of(ijk);
    let probe = slot_of(cell);
    let tag = tags[probe];
    let held = tag.w == 1 && all(tag.xyz == cell);
    let r = p.res.xyz;
    for (var face = 0u; face < 6u; face++) {
        let c = select(vec3(0.0), cubes[probe * 6u + face].rgb, held);
        textureStore(voxels, vec3<u32>(ijk.x, ijk.y + r.y * (face & 1u), ijk.z + r.z * (face / 2u)), vec4(c, 1.0));
    }
}

// The cache's update, a wave at a time (R4: the rays in flat buffers, traced by a pass that does nothing else). Each
// cell chosen this frame (`learns`) learns from the sun through one shadow ray, a lamp through another, and one bounce
// by the cosine, which sees the cell it meets (last frame's light there, times the stand-in's albedo) or the sky. Over
// frames that is every bounce. learn_rays lists the cells and writes their three rays; trace_rays traces them; shade
// takes their hits, and where a bounce met a cell not learned yet, writes a fourth, the sun at the hit, which
// trace_last traces; finish adds it and leaves each cell's light (rgb) and whether it saw the sun (a) in `learned`.
const WAVE = 131072u;
// a ray: where from and how far (xyz, w), which way, and what it asks (w, as a float: 0 none, 1 any CASTS hit, 2 the nearest)
struct Ray {
    o: vec4<f32>,
    d: vec4<f32>,
}
// a ray's hit: the normal facing back (xyz) and how far (w; -1 none), and the record (x)
struct WaveHit {
    nt: vec4<f32>,
    rec: vec4<u32>,
}
// a listed cell: its place in `live`, its seed, its light so far (rgb) and whether it saw the sun (a), the lamp's light
// if its ray is clear, and the sun's at the bounce if the fourth ray is clear
struct Learner {
    idx: vec4<u32>,
    e: vec4<f32>,
    lamp: vec4<f32>,
    later: vec4<f32>,
}
@group(2) @binding(0) var<storage, read_write> rays: array<Ray>;
@group(2) @binding(1) var<storage, read_write> wave_hits: array<WaveHit>;
@group(2) @binding(2) var<storage, read_write> learners: array<Learner>;
// the cells listed; the dispatches for three rays a cell and one (x, y, z each)
@group(2) @binding(3) var<storage, read_write> wave: array<atomic<u32>, 8>;
// R5's ray order (upkeep.run.w: 0 a cell's three rays together, 1 every cell's sun rays, then lamp rays, then bounces,
// 2 that with the cells sorted by where their rays start and which way their bounce goes): the cells counted into
// SORT_BINS bins by key, then (SORT_BINS on) each bin's next place in `order`
const SORT_BINS = 32768u;
@group(2) @binding(4) var<storage, read_write> bins: array<atomic<u32>>;
@group(2) @binding(5) var<storage, read_write> order: array<u32>;
var<workgroup> sums: array<u32, 256>;

// a coordinate's bin, by the log of its distance from the eye: a quarter metre near it, coarser away, 64 m at the edge
fn axis_bin(x: f32) -> u32 {
    let l = sign(x) * log2(1.0 + abs(x) / 0.25);
    return u32(clamp(floor(l + 8.0), 0.0, 15.0));
}

// where a cell's rays start (4 bits an axis, Morton order) under which way its bounce goes (the octant, on top)
fn sort_key(o: vec3<f32>, d: vec3<f32>) -> u32 {
    let q = vec3(axis_bin(o.x - upkeep.eye.x), axis_bin(o.y - upkeep.eye.y), axis_bin(o.z - upkeep.eye.z));
    var m = 0u;
    for (var b = 0u; b < 4u; b++) {
        m |= (((q.x >> b) & 1u) << (3u * b)) | (((q.y >> b) & 1u) << (3u * b + 1u)) | (((q.z >> b) & 1u) << (3u * b + 2u));
    }
    let octant = select(0u, 1u, d.x < 0.0) | select(0u, 2u, d.y < 0.0) | select(0u, 4u, d.z < 0.0);
    return (octant << 12u) | m;
}

const NONE_RAY = 0u;
const ANY_RAY = 1u;
const NEAR_RAY = 2u;

fn ray(o: vec3<f32>, reach: f32, d: vec3<f32>, kind: u32) -> Ray {
    return Ray(vec4(o, reach), vec4(d, f32(kind)));
}

@compute @workgroup_size(64, 1, 1)
fn learn_rays(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= count) {
        return;
    }
    let cell = live[id.x];
    var seed = 0u;
    if (!learns(cell, &seed)) {
        return;
    }
    let slot = atomicAdd(&wave[0], 1u);
    if (slot >= WAVE) {
        // past the wave's room: kept as it is this frame
        learned[id.x] = vec4(radiance[cell].rgb, sunlit[cell]);
        return;
    }
    let c = cells[cell];
    let n = c.n.xyz;
    let o = c.at.xyz + n * 0.02;
    let ndl = dot(n, p.sun_dir.xyz);
    let lamp = lamp_ray(o, n, &seed);
    let d = cosine(n, &seed);
    let at = 4u * slot;
    rays[at] = ray(o, 10000.0, p.sun_dir.xyz, select(NONE_RAY, ANY_RAY, ndl > 0.0));
    rays[at + 1u] = ray(o, lamp.reach, lamp.dir, select(NONE_RAY, ANY_RAY, dot(lamp.light, lamp.light) > 0.0));
    rays[at + 2u] = ray(o, 10000.0, d, NEAR_RAY);
    rays[at + 3u] = ray(o, 0.0, d, NONE_RAY);
    var key = 0u;
    if (upkeep.run.w == 2u) {
        key = sort_key(o, d);
        atomicAdd(&bins[key], 1u);
    }
    learners[slot] = Learner(vec4(id.x, seed, key, 0u), vec4(p.sun.xyz * max(ndl, 0.0), 0.0), vec4(lamp.light, 0.0), vec4(0.0));
}

// the dispatches for this frame's wave (three rays a cell, then one), and where sorted, each bin's first place in
// `order` (the counts before it: each thread sums its run of bins, the workgroup scans the sums)
@compute @workgroup_size(256, 1, 1)
fn wave_args(@builtin(local_invocation_index) li: u32) {
    if (li == 0u) {
        let n = min(atomicLoad(&wave[0]), WAVE);
        atomicStore(&wave[1], (3u * n + 63u) / 64u);
        atomicStore(&wave[2], 1u);
        atomicStore(&wave[3], 1u);
        atomicStore(&wave[4], (n + 63u) / 64u);
        atomicStore(&wave[5], 1u);
        atomicStore(&wave[6], 1u);
    }
    if (upkeep.run.w != 2u) {
        return;
    }
    let per = SORT_BINS / 256u;
    var total = 0u;
    for (var k = 0u; k < per; k++) {
        total += atomicLoad(&bins[li * per + k]);
    }
    sums[li] = total;
    workgroupBarrier();
    for (var step = 1u; step < 256u; step *= 2u) {
        let add = select(0u, sums[max(li, step) - step], li >= step);
        workgroupBarrier();
        sums[li] += add;
        workgroupBarrier();
    }
    var at = sums[li] - total;
    for (var k = 0u; k < per; k++) {
        let c = atomicLoad(&bins[li * per + k]);
        atomicStore(&bins[SORT_BINS + li * per + k], at);
        at += c;
    }
}

// each listed cell into its bin's next place (sorted), or its own
@compute @workgroup_size(64, 1, 1)
fn order_rays(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= min(atomicLoad(&wave[0]), WAVE)) {
        return;
    }
    if (upkeep.run.w == 2u) {
        order[atomicAdd(&bins[SORT_BINS + learners[id.x].idx.z], 1u)] = id.x;
    } else {
        order[id.x] = id.x;
    }
}

fn trace_ray(r: Ray) -> WaveHit {
    let kind = u32(r.d.w);
    if (kind == ANY_RAY) {
        return WaveHit(vec4(0.0, 0.0, 0.0, select(1.0, -1.0, sees(r.o.xyz, r.d.xyz, r.o.w))), vec4(0u));
    }
    if (kind == NEAR_RAY) {
        let h = first_hit(r.o.xyz, r.d.xyz);
        return WaveHit(vec4(normal_of(r.o.xyz, r.d.xyz, h), h.t), vec4(h.rec, 0u, 0u, 0u));
    }
    return WaveHit(vec4(0.0, 0.0, 0.0, -1.0), vec4(0u));
}

@compute @workgroup_size(64, 1, 1)
fn trace_rays(@builtin(global_invocation_id) id: vec3<u32>) {
    let n = min(atomicLoad(&wave[0]), WAVE);
    if (id.x >= 3u * n) {
        return;
    }
    // R4's order: a cell's three rays together; else a kind at a time, the cells in `order`
    var at = 4u * (id.x / 3u) + id.x % 3u;
    if (upkeep.run.w != 0u) {
        at = 4u * order[id.x % n] + id.x / n;
    }
    wave_hits[at] = trace_ray(rays[at]);
}

@compute @workgroup_size(64, 1, 1)
fn shade(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= min(atomicLoad(&wave[0]), WAVE)) {
        return;
    }
    let l = learners[id.x];
    let cell = live[l.idx.x];
    var seed = l.idx.y;
    let at = 4u * id.x;
    let o = rays[at + 2u].o.xyz;
    let d = rays[at + 2u].d.xyz;
    // the sun and the lamp where their rays are clear
    let sun = u32(rays[at].d.w) == ANY_RAY && wave_hits[at].nt.w < 0.0;
    var e = select(vec3(0.0), l.e.rgb, sun);
    let lamp = select(vec3(0.0), l.lamp.rgb, u32(rays[at + 1u].d.w) == ANY_RAY && wave_hits[at + 1u].nt.w < 0.0);
    // the lamps' light, its own mean too (`lamplit`), so a pixel whose raster draws the lamps can take it out
    e += lamp;
    let kept = select(1.0 / min(radiance[cell].a + 1.0, upkeep.size.z), 1.0, upkeep.run.z == 1u);
    lamplit[cell] = vec4(mix(lamplit[cell].rgb, lamp, kept), 0.0);
    let h = wave_hits[at + 2u];
    // whether it reached the sky, into the cell's openness (its own count, so it outlasts the light's mean)
    let was = select(open[cell], vec2(0.0), upkeep.run.z == 1u);
    let frames = min(was.y + 1.0, OPEN_FRAMES);
    open[cell] = vec2(mix(was.x, select(0.0, 1.0, h.nt.w < 0.0), 1.0 / frames), frames);
    var later = vec4(0.0);
    if (h.nt.w < 0.0) {
        // a cosine sample's irradiance: pi times the radiance it sees
        e += PI * sky_radiance(d);
    } else {
        // what the surface met sends back, its albedo of the light the cell met there has learned (that cell lives as
        // long as the one reading it), and its own light; where that cell is new, the sky's diffuse light and the
        // sun through the fourth ray (irradiance_at's stand-in)
        let r = records[h.rec.x];
        let hit = o + d * h.nt.w;
        let n = h.nt.xyz;
        let cached = read(hit, n, atomicLoad(&life[cell]), &seed);
        e += PI * r.emission.rgb;
        if (cached.a > 0.0 && finite(cached.rgb)) {
            e += r.albedo.rgb * cached.rgb;
        } else {
            e += r.albedo.rgb * PI * sky_irradiance(n);
            let ndl = dot(n, p.sun_dir.xyz);
            if (ndl > 0.0) {
                rays[at + 3u] = ray(hit + n * 0.02, 10000.0, p.sun_dir.xyz, ANY_RAY);
                later = vec4(r.albedo.rgb * p.sun.xyz * ndl, 0.0);
            }
        }
    }
    learners[id.x].e = vec4(e, select(0.0, 1.0, sun));
    learners[id.x].later = later;
}

@compute @workgroup_size(64, 1, 1)
fn trace_last(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= min(atomicLoad(&wave[0]), WAVE)) {
        return;
    }
    wave_hits[4u * id.x + 3u] = trace_ray(rays[4u * id.x + 3u]);
}

@compute @workgroup_size(64, 1, 1)
fn finish(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= min(atomicLoad(&wave[0]), WAVE)) {
        return;
    }
    let l = learners[id.x];
    let at = 4u * id.x + 3u;
    let e = l.e.rgb + select(vec3(0.0), l.later.rgb, u32(rays[at].d.w) == ANY_RAY && wave_hits[at].nt.w < 0.0);
    learned[l.idx.x] = vec4(select(vec3(0.0), e, finite(e)), l.e.a);
}

// Each cell that learned this frame takes its new light into its mean: up to upkeep.size.z frames, fewer while its
// light is changing (its luminance step against its light), so a door opening or a sky changing shows within frames.
@compute @workgroup_size(64, 1, 1)
fn blend(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= count) {
        return;
    }
    let cell = live[id.x];
    var seed = 0u;
    if (!learns(cell, &seed)) {
        return;
    }
    let old = radiance[cell];
    let now = learned[id.x].rgb;
    let delta = deltas[cell];
    let n = min(old.a + 1.0, upkeep.size.z);
    let most = mix(upkeep.size.z, 1.0, pow(saturate(abs(delta) / max(luma(old.rgb), 0.001)), 1.0 / 8.0));
    let reset = upkeep.run.z == 1u;
    let w = select(1.0 / min(n, most), 1.0, reset);
    let mixed = mix(old.rgb, now, w);
    deltas[cell] = select(mix(delta, luma(mixed) - luma(old.rgb), 1.0 / 8.0), 0.0, reset);
    radiance[cell] = vec4(mixed, n);
    sunlit[cell] = mix(sunlit[cell], learned[id.x].a, w);
}

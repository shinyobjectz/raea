// RAEA_RT_SOFT_CHECK (bvh.rs `check`): the same rays through the hardware's TLAS and raea's own scene, counted by how
// they agree. Each ray starts at a random point in the scene's box (the upper tree root's two children) and goes a random
// way; both take the nearest hit of any instance (ALL) past 0.01, as gi.wesl's first_hit does.
import raea_sys_rt::trace::{soft_trace, top};

enable wgpu_ray_query;

// rays; both missed; both hit the same record at the same distance; distance differs; record differs; only the
// hardware hit; only raea's hit
@group(0) @binding(0) var<storage, read_write> tally: array<atomic<u32>, 8>;
@group(0) @binding(2) var tlas: acceleration_structure;

const ALL = 2u;

fn pcg(v: u32) -> u32 {
    let s = v * 747796405u + 2891336453u;
    let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return (w >> 22u) ^ w;
}
fn unit(seed: ptr<function, u32>) -> f32 {
    *seed = pcg(*seed);
    return f32(*seed >> 8u) / 16777216.0;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
    let n = bitcast<u32>(top[0].y);
    if (n < 2u) {
        return;
    }
    let lo = min(top[1].xyz, top[3].xyz);
    let hi = max(top[2].xyz, top[4].xyz);
    var seed = pcg(id.x + id.y * 4194240u);
    let o = mix(lo, hi, vec3(unit(&seed), unit(&seed), unit(&seed)));
    let z = 2.0 * unit(&seed) - 1.0;
    let a = 6.2831853 * unit(&seed);
    let r = sqrt(max(1.0 - z * z, 0.0));
    let d = vec3(r * cos(a), r * sin(a), z);
    var rq: ray_query;
    rayQueryInitialize(&rq, tlas, RayDesc(0u, ALL, 0.01, 10000.0, o, d));
    rayQueryProceed(&rq);
    let h = rayQueryGetCommittedIntersection(&rq);
    let s = soft_trace(o, d, 0.01, 10000.0, ALL, false);
    let hard = h.kind != RAY_QUERY_INTERSECTION_NONE;
    let own = s.t >= 0.0;
    atomicAdd(&tally[0], 1u);
    if (!hard && !own) {
        atomicAdd(&tally[1], 1u);
    } else if (hard && !own) {
        atomicAdd(&tally[5], 1u);
    } else if (!hard && own) {
        atomicAdd(&tally[6], 1u);
    } else if (abs(h.t - s.t) > 1e-3 * max(1.0, h.t)) {
        atomicAdd(&tally[3], 1u);
    } else if (h.instance_custom_data != s.rec) {
        atomicAdd(&tally[4], 1u);
    } else {
        atomicAdd(&tally[2], 1u);
    }
}

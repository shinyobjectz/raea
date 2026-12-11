// raea's own ray scene traced (renderer R4; bvh.rs builds it, bvh.wesl's pack lays it out): a header (where the
// triangles start, how many), the LBVH's internal nodes with both children's boxes, then the triangles. Bound at group
// 0, binding 1: gi.wesl's, where the TLAS is when the hardware traces (SOFT_RT), and check.wesl's.
@group(0) @binding(1) var<storage, read> bvh: array<vec4<f32>>;

// A ray through raea's own LBVH (bvh.wesl): the nearest triangle whose mask meets `mask` between tmin and tmax, or the
// first found when `first`; its distance (-1 for none), record and normal, facing back along the ray. A stack of
// nodes still to visit, the nearer child first.
struct Traced {
    t: f32,
    rec: u32,
    n: vec3<f32>,
}
const LEAF = 0x80000000u;
const DEPTH = 64u;
fn soft_trace(o: vec3<f32>, d: vec3<f32>, tmin: f32, tmax: f32, mask: u32, first: bool) -> Traced {
    var best = Traced(-1.0, 0u, vec3(0.0));
    let head = bvh[0];
    let base = bitcast<u32>(head.x);
    let n = bitcast<u32>(head.y);
    if (n == 0u) {
        return best;
    }
    let inv = 1.0 / select(d, vec3(1e-30), abs(d) < vec3(1e-30));
    var far = tmax;
    var stack: array<u32, DEPTH>;
    var top = 0u;
    var node = select(0u, LEAF, n == 1u);
    loop {
        if ((node & LEAF) != 0u) {
            let k = base + 3u * (node & ~LEAF);
            let a = bvh[k];
            let e1 = bvh[k + 1u];
            let e2 = bvh[k + 2u].xyz;
            if ((bitcast<u32>(e1.w) & mask) != 0u) {
                let pv = cross(d, e2);
                let det = dot(e1.xyz, pv);
                if (abs(det) > 1e-12) {
                    let id = 1.0 / det;
                    let tv = o - a.xyz;
                    let u = dot(tv, pv) * id;
                    let q = cross(tv, e1.xyz);
                    let v = dot(d, q) * id;
                    let t = dot(e2, q) * id;
                    if (u >= 0.0 && v >= 0.0 && u + v <= 1.0 && t > tmin && t < far) {
                        far = t;
                        let g = normalize(cross(e1.xyz, e2));
                        best = Traced(t, bitcast<u32>(a.w), select(g, -g, dot(g, d) > 0.0));
                        if (first) {
                            return best;
                        }
                    }
                }
            }
        } else {
            let at = 1u + 4u * node;
            let l0 = bvh[at];
            let l1 = bvh[at + 1u];
            let r0 = bvh[at + 2u].xyz;
            let r1 = bvh[at + 3u].xyz;
            let tl = enters(l0.xyz, l1.xyz, o, inv, tmin, far);
            let tr = enters(r0, r1, o, inv, tmin, far);
            let left = bitcast<u32>(l0.w);
            let right = bitcast<u32>(l1.w);
            if (tl >= 0.0 && tr >= 0.0) {
                let near_left = tl <= tr;
                if (top < DEPTH) {
                    stack[top] = select(left, right, near_left);
                    top += 1u;
                }
                node = select(right, left, near_left);
                continue;
            }
            if (tl >= 0.0) {
                node = left;
                continue;
            }
            if (tr >= 0.0) {
                node = right;
                continue;
            }
        }
        if (top == 0u) {
            break;
        }
        top -= 1u;
        node = stack[top];
    }
    return best;
}

// where a ray enters a box within (tmin, tmax), or -1 where it misses it
fn enters(lo: vec3<f32>, hi: vec3<f32>, o: vec3<f32>, inv: vec3<f32>, tmin: f32, tmax: f32) -> f32 {
    let a = (lo - o) * inv;
    let b = (hi - o) * inv;
    let t0 = max(max(min(a.x, b.x), min(a.y, b.y)), max(min(a.z, b.z), tmin));
    let t1 = min(min(max(a.x, b.x), max(a.y, b.y)), min(max(a.z, b.z), tmax));
    return select(-1.0, t0, t0 <= t1);
}


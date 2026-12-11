// raea's own ray scene traced (renderer R4; bvh.rs builds it), in two levels as the hardware's is. `top`: a header
// (where the instances start, how many), the upper tree's internal nodes over the instances' world boxes, then each
// instance (5 vec4s: its world-to-mesh transform by rows, then where its mesh starts in `meshes`, its triangles, its
// record and its mask). `meshes`: each mesh's own LBVH in its own space (bvh.wesl's pack). Bound at group 0, bindings
// 1 and 10: gi.wesl's, where the TLAS is when the hardware traces (SOFT_RT), and check.wesl's.
@group(0) @binding(1) var<storage, read> top: array<vec4<f32>>;
@group(0) @binding(10) var<storage, read> meshes: array<vec4<f32>>;

// a hit: its distance (-1 for none), the instance's record, and the surface's normal facing back along the ray
struct Traced {
    t: f32,
    rec: u32,
    n: vec3<f32>,
}
const LEAF = 0x80000000u;
const DEPTH = 64u;

// The nearest triangle a ray meets between tmin and tmax whose instance's mask meets `mask`, or the first found when
// `first`. A stack of the upper tree's nodes still to visit, the nearer child first; each instance reached takes the
// ray into its mesh's space (unnormalised, so distances stay the world's) and through its mesh's tree.
fn soft_trace(o: vec3<f32>, d: vec3<f32>, tmin: f32, tmax: f32, mask: u32, first: bool) -> Traced {
    var best = Traced(-1.0, 0u, vec3(0.0));
    let head = top[0];
    let base = bitcast<u32>(head.x);
    let n = bitcast<u32>(head.y);
    if (n == 0u) {
        return best;
    }
    var far = tmax;
    var stack: array<u32, DEPTH>;
    var depth = 0u;
    var node = select(0u, LEAF, n == 1u);
    let inv = 1.0 / select(d, vec3(1e-30), abs(d) < vec3(1e-30));
    loop {
        if ((node & LEAF) != 0u) {
            let at = base + 5u * (node & ~LEAF);
            let about = top[at + 3u];
            if ((bitcast<u32>(about.w) & mask) != 0u) {
                let r0 = top[at];
                let r1 = top[at + 1u];
                let r2 = top[at + 2u];
                let mo = vec3(dot(r0, vec4(o, 1.0)), dot(r1, vec4(o, 1.0)), dot(r2, vec4(o, 1.0)));
                let md = vec3(dot(r0.xyz, d), dot(r1.xyz, d), dot(r2.xyz, d));
                let h = mesh_trace(bitcast<u32>(about.x), bitcast<u32>(about.y), mo, md, tmin, far, first);
                if (h.t >= 0.0) {
                    far = h.t;
                    let g = normalize(r0.xyz * h.n.x + r1.xyz * h.n.y + r2.xyz * h.n.z);
                    best = Traced(h.t, bitcast<u32>(about.z), select(g, -g, dot(g, d) > 0.0));
                    if (first) {
                        return best;
                    }
                }
            }
        } else {
            let at = 1u + 4u * node;
            let next = visit(top[at], top[at + 1u], top[at + 2u], top[at + 3u], o, inv, tmin, far);
            if (next.y != LEAF - 1u) {
                if (depth < DEPTH) {
                    stack[depth] = next.y;
                    depth += 1u;
                }
            }
            if (next.x != LEAF - 1u) {
                node = next.x;
                continue;
            }
        }
        if (depth == 0u) {
            break;
        }
        depth -= 1u;
        node = stack[depth];
    }
    return best;
}

// The nearest triangle of one mesh (its tree from `start` in `meshes`, n triangles) along a ray in its space, or the
// first found when `first`: its distance and its normal, in the mesh's space.
fn mesh_trace(start: u32, n: u32, o: vec3<f32>, d: vec3<f32>, tmin: f32, tmax: f32, first: bool) -> Traced {
    var best = Traced(-1.0, 0u, vec3(0.0));
    let tris = start + 4u * (n - 1u);
    var far = tmax;
    var stack: array<u32, DEPTH>;
    var depth = 0u;
    var node = select(0u, LEAF, n == 1u);
    let inv = 1.0 / select(d, vec3(1e-30), abs(d) < vec3(1e-30));
    loop {
        if ((node & LEAF) != 0u) {
            let k = tris + 3u * (node & ~LEAF);
            let a = meshes[k].xyz;
            let e1 = meshes[k + 1u].xyz;
            let e2 = meshes[k + 2u].xyz;
            let pv = cross(d, e2);
            let det = dot(e1, pv);
            if (abs(det) > 1e-20) {
                let id = 1.0 / det;
                let tv = o - a;
                let u = dot(tv, pv) * id;
                let q = cross(tv, e1);
                let v = dot(d, q) * id;
                let t = dot(e2, q) * id;
                if (u >= 0.0 && v >= 0.0 && u + v <= 1.0 && t > tmin && t < far) {
                    far = t;
                    best = Traced(t, 0u, cross(e1, e2));
                    if (first) {
                        return best;
                    }
                }
            }
        } else {
            let at = start + 4u * node;
            let next = visit(meshes[at], meshes[at + 1u], meshes[at + 2u], meshes[at + 3u], o, inv, tmin, far);
            if (next.y != LEAF - 1u) {
                if (depth < DEPTH) {
                    stack[depth] = next.y;
                    depth += 1u;
                }
            }
            if (next.x != LEAF - 1u) {
                node = next.x;
                continue;
            }
        }
        if (depth == 0u) {
            break;
        }
        depth -= 1u;
        node = stack[depth];
    }
    return best;
}

// An internal node's children the ray enters (its four rows: the left box with both children, the right box): the
// nearer to go to next (x), the farther to come back to (y), LEAF - 1 for none
fn visit(l0: vec4<f32>, l1: vec4<f32>, r0: vec4<f32>, r1: vec4<f32>, o: vec3<f32>, inv: vec3<f32>, tmin: f32, tmax: f32) -> vec2<u32> {
    let tl = enters(l0.xyz, l1.xyz, o, inv, tmin, tmax);
    let tr = enters(r0.xyz, r1.xyz, o, inv, tmin, tmax);
    let left = bitcast<u32>(l0.w);
    let right = bitcast<u32>(l1.w);
    let none = LEAF - 1u;
    if (tl >= 0.0 && tr >= 0.0) {
        return select(vec2(right, left), vec2(left, right), tl <= tr);
    }
    if (tl >= 0.0) {
        return vec2(left, none);
    }
    if (tr >= 0.0) {
        return vec2(right, none);
    }
    return vec2(none, none);
}

// where a ray enters a box within (tmin, tmax), or -1 where it misses it
fn enters(lo: vec3<f32>, hi: vec3<f32>, o: vec3<f32>, inv: vec3<f32>, tmin: f32, tmax: f32) -> f32 {
    let a = (lo - o) * inv;
    let b = (hi - o) * inv;
    let t0 = max(max(min(a.x, b.x), min(a.y, b.y)), max(min(a.z, b.z), tmin));
    let t1 = min(min(max(a.x, b.x), max(a.y, b.y)), min(max(a.z, b.z), tmax));
    return select(-1.0, t0, t0 <= t1);
}


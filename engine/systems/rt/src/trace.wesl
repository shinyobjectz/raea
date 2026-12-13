@if(SCENE_SOFT) import raea_sys_rt::scene::bindings::{alpha_accepts, RAY_MASK_ALPHA as MASK_ALPHA};
// raea's own ray scene traced (renderer R4; bvh.rs builds it), in two levels as the hardware's is. `top`: a header
// (where the instances start, how many), the upper tree's internal nodes over the instances' world boxes, then each
// instance (5 vec4s: its world-to-mesh transform by rows, then where its mesh starts in `meshes`, its triangles, its
// record and its mask). `meshes`: each mesh's own tree in its own space, four-wide (bvh.wesl's pack, R8). Bound at
// group 0: for gi.wesl and check.wesl at bindings 1 and 10 (where gi's TLAS is when the hardware traces, SOFT_RT); for
// the scene binder's shaders (SCENE_SOFT: the path tracer) at 5 and 6, its two TLASes' slots, each instance's record
// being its slot there.
@if(!SCENE_SOFT) @group(0) @binding(1) var<storage, read> top: array<vec4<f32>>;
@if(!SCENE_SOFT) @group(0) @binding(10) var<storage, read> meshes: array<vec4<f32>>;
@if(SCENE_SOFT) @group(0) @binding(5) var<storage, read> top: array<vec4<f32>>;
@if(SCENE_SOFT) @group(0) @binding(6) var<storage, read> meshes: array<vec4<f32>>;
// an instance a ray may pass through (the binder's MASK_ALPHA, imported above), whose triangles are hit only if
// alpha_accepts says so
@if(!SCENE_SOFT) const MASK_ALPHA = 0u;
@if(!SCENE_SOFT) fn alpha_accepts(instance: u32, primitive: u32, uv: vec2<f32>, t: f32, o: vec3<f32>, d: vec3<f32>) -> bool {
    return true;
}

// a hit: its distance (-1 for none), the instance's record, the surface's normal facing back along the ray, the
// triangle's index in its mesh and where on it (the barycentrics of its second and third corners)
struct Traced {
    t: f32,
    rec: u32,
    n: vec3<f32>,
    prim: u32,
    uv: vec2<f32>,
}
const NO_ALPHA = 0xffffffffu;
const LEAF = 0x80000000u;
const DEPTH = 64u;
// a mesh tree's stack: up to three children pushed a wide level, and a tree no deeper than ceil((30 + log2 n) / 2)
// wide levels (bvh.wesl's delta breaks equal Morton codes by index, so each binary level adds a bit to the shared
// prefix): 96 holds any mesh up to 2^32 triangles. 64 dropped subtrees of the room's large meshes for some rays (PT2:
// the trailer room's ceiling corner lost ~40% of its light on two shot frames)
const MESH_DEPTH = 96u;

// The nearest triangle a ray meets between tmin and tmax whose instance's mask meets `mask`, or the first found when
// `first`. A stack of the upper tree's nodes still to visit, the nearer child first; each instance reached takes the
// ray into its mesh's space (unnormalised, so distances stay the world's) and through its mesh's tree.
fn soft_trace(o: vec3<f32>, d: vec3<f32>, tmin: f32, tmax: f32, mask: u32, first: bool) -> Traced {
    var best = Traced(-1.0, 0u, vec3(0.0), 0u, vec2(0.0));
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
                let rec = bitcast<u32>(about.z);
                let alpha = select(NO_ALPHA, rec, (bitcast<u32>(about.w) & MASK_ALPHA) != 0u);
                let h = mesh_trace(bitcast<u32>(about.x), bitcast<u32>(about.y), mo, md, tmin, far, first, alpha, o, d);
                if (h.t >= 0.0) {
                    far = h.t;
                    let g = normalize(r0.xyz * h.n.x + r1.xyz * h.n.y + r2.xyz * h.n.z);
                    best = Traced(h.t, rec, select(g, -g, dot(g, d) > 0.0), h.prim, h.uv);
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
// first found when `first`: its distance, its normal in the mesh's space, its index and where on it. An instance a ray
// may pass through (`alpha` its record, else NO_ALPHA) asks alpha_accepts of each triangle met, with the ray in the
// world (wo, wd), as the hardware's any-hit query does.
fn mesh_trace(start: u32, n: u32, o: vec3<f32>, d: vec3<f32>, tmin: f32, tmax: f32, first: bool, alpha: u32, wo: vec3<f32>, wd: vec3<f32>) -> Traced {
    var best = Traced(-1.0, 0u, vec3(0.0), 0u, vec2(0.0));
    let tris = start + 7u * (n - 1u);
    var far = tmax;
    var stack: array<u32, MESH_DEPTH>;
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
                let prim = bitcast<u32>(meshes[k].w);
                if (u >= 0.0 && v >= 0.0 && u + v <= 1.0 && t > tmin && t < far && (alpha == NO_ALPHA || alpha_accepts(alpha, prim, vec2(u, v), t, wo, wd))) {
                    far = t;
                    best = Traced(t, 0u, cross(e1, e2), prim, vec2(u, v));
                    if (first) {
                        return best;
                    }
                }
            }
        } else {
            // four boxes at once: the children the ray enters, the farther pushed first so the nearest is taken next
            let at = start + 7u * node;
            let kids = bitcast<vec4<u32>>(meshes[at + 6u]);
            let ax = (meshes[at] - o.x) * inv.x;
            let ay = (meshes[at + 1u] - o.y) * inv.y;
            let az = (meshes[at + 2u] - o.z) * inv.z;
            let bx = (meshes[at + 3u] - o.x) * inv.x;
            let by = (meshes[at + 4u] - o.y) * inv.y;
            let bz = (meshes[at + 5u] - o.z) * inv.z;
            let t0 = max(max(min(ax, bx), min(ay, by)), max(min(az, bz), vec4(tmin)));
            let t1 = min(min(max(ax, bx), max(ay, by)), min(max(az, bz), vec4(far)));
            let hit = (t0 <= t1) & (kids != vec4(WIDE_NONE));
            let t = select(vec4(1e30), t0, hit);
            // a sorting network over the four in scalars, nearest first: no vector indexed at run time, which Metal
            // keeps in memory, not registers (that version traced the trailer room's GI in 6.48 ms against 5.92)
            var ta = t.x; var ka = kids.x;
            var tb = t.y; var kb = kids.y;
            var tc = t.z; var kc = kids.z;
            var td = t.w; var kd = kids.w;
            order(&ta, &ka, &tb, &kb);
            order(&tc, &kc, &td, &kd);
            order(&ta, &ka, &tc, &kc);
            order(&tb, &kb, &td, &kd);
            order(&tb, &kb, &tc, &kc);
            if (td < 1e30 && depth < MESH_DEPTH) {
                stack[depth] = kd;
                depth += 1u;
            }
            if (tc < 1e30 && depth < MESH_DEPTH) {
                stack[depth] = kc;
                depth += 1u;
            }
            if (tb < 1e30 && depth < MESH_DEPTH) {
                stack[depth] = kb;
                depth += 1u;
            }
            if (ta < 1e30) {
                node = ka;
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

const WIDE_NONE = 0x7fffffffu;

// two (distance, child) pairs in order of distance
fn order(t0: ptr<function, f32>, k0: ptr<function, u32>, t1: ptr<function, f32>, k1: ptr<function, u32>) {
    let swap = *t1 < *t0;
    let t = *t0;
    let k = *k0;
    *t0 = select(t, *t1, swap);
    *k0 = select(k, *k1, swap);
    *t1 = select(*t1, t, swap);
    *k1 = select(*k1, k, swap);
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


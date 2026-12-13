// raea's own ray scene's lower level (R4, bvh.rs): an LBVH (Karras 2012) a mesh, in the mesh's own space, built on the
// GPU once a mesh, one mesh after another through the same scratch buffers. reset starts a mesh's bounds, flatten
// reads its triangles from the mesh allocator's slab, morton gives each a 30-bit code of its centroid, eight 4-bit
// passes of a stable radix sort (count, scan, scatter) order them, karras makes the n-1 internal nodes, fit gives
// each its box (one dispatch a level: a node is fitted once both children were in an earlier dispatch, as Metal
// promises nothing between workgroups within one), and pack writes the mesh where trace.wesl's mesh_trace reads it:
// a four-wide node for each binary node (its grandchildren: the binary tree two levels at a time, R8; a node at an
// odd depth is written and never reached), then its triangles in sorted order, from `first` in `out`. The upper level,
// the instances, is bvh.rs's own (`top`).

struct Build {
    /// the mesh's triangles; where pack writes it in `out` (vec4s); its triangles again (flatten); unused
    n: u32,
    first: u32,
    count: u32,
    rec: u32,
    /// unused, its first vertex in the slab, floats a vertex, its indices (0 none, 1 u16, 2 u32)
    mask: u32,
    first_vertex: u32,
    stride: u32,
    index_kind: u32,
    /// its first index in the slab, the sort pass's shift, the sort's blocks, the fit pass (from 1)
    first_index: u32,
    shift: u32,
    blocks: u32,
    level: u32,
    /// the transform flatten applies (the identity: a mesh is kept in its own space), by rows
    row0: vec4<f32>,
    row1: vec4<f32>,
    row2: vec4<f32>,
}

@group(0) @binding(0) var<uniform> b: Build;
@group(0) @binding(1) var<storage, read> vertices: array<f32>;
@group(0) @binding(2) var<storage, read> indices: array<u32>;
// three a triangle, as flatten wrote them: (v0, record), (v1, mask), (v2, 0)
@group(0) @binding(3) var<storage, read_write> tris: array<vec4<f32>>;
// the centroids' bounds as ordered uints: min xyz, max xyz
@group(0) @binding(4) var<storage, read_write> bounds: array<atomic<u32>, 6>;
// codes and triangle numbers, two halves each (the sort's source and target), sorted into the first
@group(0) @binding(5) var<storage, read_write> keys: array<u32>;
@group(0) @binding(6) var<storage, read_write> vals: array<u32>;
// each block's count of each digit, digit by digit, then their exclusive scan
@group(0) @binding(7) var<storage, read_write> hist: array<u32>;
// the internal nodes' children (2 a node), then when each was fitted (0 not yet, else the fit pass that did)
@group(0) @binding(8) var<storage, read_write> links: array<u32>;
// each internal node's box: lo, hi
@group(0) @binding(9) var<storage, read_write> boxes: array<vec4<f32>>;
@group(0) @binding(10) var<storage, read_write> out: array<vec4<f32>>;

const LEAF = 0x80000000u;

fn ordered(f: f32) -> u32 {
    let u = bitcast<u32>(f);
    return select(u | 0x80000000u, ~u, (u & 0x80000000u) != 0u);
}
fn unordered(u: u32) -> f32 {
    return bitcast<f32>(select(~u, u & 0x7fffffffu, (u & 0x80000000u) != 0u));
}

fn index_at(k: u32) -> u32 {
    if (b.index_kind == 2u) {
        return indices[k];
    }
    let w = indices[k >> 1u];
    return select(w & 0xffffu, w >> 16u, (k & 1u) == 1u);
}

fn corner(j: u32) -> vec3<f32> {
    let at = (b.first_vertex + j) * b.stride;
    let v = vec4(vertices[at], vertices[at + 1u], vertices[at + 2u], 1.0);
    return vec3(dot(b.row0, v), dot(b.row1, v), dot(b.row2, v));
}

@compute @workgroup_size(64)
fn flatten(@builtin(global_invocation_id) id: vec3<u32>) {
    let i = id.x + id.y * 65535u * 64u;
    if (i >= b.count) {
        return;
    }
    var ix = vec3(3u * i, 3u * i + 1u, 3u * i + 2u);
    if (b.index_kind != 0u) {
        let k = b.first_index + 3u * i;
        ix = vec3(index_at(k), index_at(k + 1u), index_at(k + 2u));
    }
    let v0 = corner(ix.x);
    let v1 = corner(ix.y);
    let v2 = corner(ix.z);
    // v0's w: the triangle's index in the mesh, which the trace hands back (the path tracer's primitive_index, PT2)
    tris[3u * i] = vec4(v0, bitcast<f32>(i));
    tris[3u * i + 1u] = vec4(v1, 0.0);
    tris[3u * i + 2u] = vec4(v2, 0.0);
    let c = (v0 + v1 + v2) / 3.0;
    for (var a = 0u; a < 3u; a++) {
        atomicMin(&bounds[a], ordered(c[a]));
        atomicMax(&bounds[a + 3u], ordered(c[a]));
    }
}

// a mesh's bounds start empty
@compute @workgroup_size(1)
fn reset() {
    for (var a = 0u; a < 3u; a++) {
        atomicStore(&bounds[a], 0xffffffffu);
        atomicStore(&bounds[a + 3u], 0u);
    }
}

// ten bits spread to every third
fn spread(x: u32) -> u32 {
    var v = x & 0x3ffu;
    v = (v | (v << 16u)) & 0x030000ffu;
    v = (v | (v << 8u)) & 0x0300f00fu;
    v = (v | (v << 4u)) & 0x030c30c3u;
    v = (v | (v << 2u)) & 0x09249249u;
    return v;
}

@compute @workgroup_size(64)
fn morton(@builtin(global_invocation_id) id: vec3<u32>) {
    let i = id.x + id.y * 65535u * 64u;
    if (i >= b.n) {
        return;
    }
    let lo = vec3(unordered(atomicLoad(&bounds[0])), unordered(atomicLoad(&bounds[1])), unordered(atomicLoad(&bounds[2])));
    let hi = vec3(unordered(atomicLoad(&bounds[3])), unordered(atomicLoad(&bounds[4])), unordered(atomicLoad(&bounds[5])));
    let c = (tris[3u * i].xyz + tris[3u * i + 1u].xyz + tris[3u * i + 2u].xyz) / 3.0;
    let q = clamp((c - lo) / max(hi - lo, vec3(1e-6)), vec3(0.0), vec3(1.0)) * 1023.0;
    keys[i] = (spread(u32(q.x)) << 2u) | (spread(u32(q.y)) << 1u) | spread(u32(q.z));
    vals[i] = i;
}

// the radix sort: blocks of 1024 keys, 256 threads, four keys a thread (consecutive, so the scatter keeps order)
const BLOCK = 1024u;
const ITEMS = 4u;
var<workgroup> counted: array<atomic<u32>, 16>;
var<workgroup> before: array<u32, 4096>;
var<workgroup> sums: array<u32, 256>;

// this pass reads the half its parity names and writes the other
fn halves() -> vec2<u32> {
    let odd = (b.shift / 4u) % 2u == 1u;
    return select(vec2(0u, b.n), vec2(b.n, 0u), odd);
}

@compute @workgroup_size(256)
fn count(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) lid: u32) {
    if (lid < 16u) {
        atomicStore(&counted[lid], 0u);
    }
    workgroupBarrier();
    let src = halves().x;
    for (var k = 0u; k < ITEMS; k++) {
        let i = wg.x * BLOCK + k * 256u + lid;
        if (i < b.n) {
            atomicAdd(&counted[(keys[src + i] >> b.shift) & 15u], 1u);
        }
    }
    workgroupBarrier();
    if (lid < 16u) {
        hist[lid * b.blocks + wg.x] = atomicLoad(&counted[lid]);
    }
}

// one workgroup: every block's digit counts, digit by digit, to where its keys of that digit start
@compute @workgroup_size(256)
fn scan(@builtin(local_invocation_index) lid: u32) {
    let len = 16u * b.blocks;
    let per = (len + 255u) / 256u;
    let start = lid * per;
    var own = 0u;
    for (var j = 0u; j < per; j++) {
        if (start + j < len) {
            own += hist[start + j];
        }
    }
    sums[lid] = own;
    workgroupBarrier();
    for (var off = 1u; off < 256u; off *= 2u) {
        var v = 0u;
        if (lid >= off) {
            v = sums[lid - off];
        }
        workgroupBarrier();
        sums[lid] += v;
        workgroupBarrier();
    }
    var run = sums[lid] - own;
    for (var j = 0u; j < per; j++) {
        if (start + j < len) {
            let h = hist[start + j];
            hist[start + j] = run;
            run += h;
        }
    }
}

@compute @workgroup_size(256)
fn scatter(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) lid: u32) {
    let h = halves();
    let first = wg.x * BLOCK + lid * ITEMS;
    var mine: array<u32, 16>;
    for (var k = 0u; k < ITEMS; k++) {
        if (first + k < b.n) {
            mine[(keys[h.x + first + k] >> b.shift) & 15u] += 1u;
        }
    }
    for (var d = 0u; d < 16u; d++) {
        before[d * 256u + lid] = mine[d];
    }
    workgroupBarrier();
    for (var off = 1u; off < 256u; off *= 2u) {
        var v: array<u32, 16>;
        for (var d = 0u; d < 16u; d++) {
            if (lid >= off) {
                v[d] = before[d * 256u + lid - off];
            }
        }
        workgroupBarrier();
        for (var d = 0u; d < 16u; d++) {
            before[d * 256u + lid] += v[d];
        }
        workgroupBarrier();
    }
    var seen: array<u32, 16>;
    for (var k = 0u; k < ITEMS; k++) {
        let i = first + k;
        if (i < b.n) {
            let key = keys[h.x + i];
            let d = (key >> b.shift) & 15u;
            let at = hist[d * b.blocks + wg.x] + before[d * 256u + lid] - mine[d] + seen[d];
            seen[d] += 1u;
            keys[h.y + at] = key;
            vals[h.y + at] = vals[h.x + i];
        }
    }
}

// the common prefix of sorted keys i and j, their places breaking ties; -1 outside
fn delta(i: i32, j: i32) -> i32 {
    if (j < 0 || j >= i32(b.n)) {
        return -1;
    }
    let x = keys[u32(i)] ^ keys[u32(j)];
    if (x == 0u) {
        return 32 + i32(countLeadingZeros(u32(i) ^ u32(j)));
    }
    return i32(countLeadingZeros(x));
}

@compute @workgroup_size(64)
fn karras(@builtin(global_invocation_id) id: vec3<u32>) {
    let n1 = b.n - 1u;
    let u = id.x + id.y * 65535u * 64u;
    if (u >= n1) {
        return;
    }
    let i = i32(u);
    let d = select(-1, 1, delta(i, i + 1) - delta(i, i - 1) > 0);
    let least = delta(i, i - d);
    var most = 2;
    while (delta(i, i + most * d) > least) {
        most *= 2;
    }
    var l = 0;
    for (var t = most / 2; t >= 1; t /= 2) {
        if (delta(i, i + (l + t) * d) > least) {
            l += t;
        }
    }
    let j = i + l * d;
    let prefix = delta(i, j);
    var s = 0;
    var t = l;
    loop {
        t = (t + 1) / 2;
        if (delta(i, i + (s + t) * d) > prefix) {
            s += t;
        }
        if (t <= 1) {
            break;
        }
    }
    let split = i + s * d + min(d, 0);
    let left = select(u32(split), u32(split) | LEAF, min(i, j) == split);
    let right = select(u32(split + 1), u32(split + 1) | LEAF, max(i, j) == split + 1);
    links[2u * u] = left;
    links[2u * u + 1u] = right;
    // not fitted yet
    links[2u * n1 + u] = 0u;
}

// a leaf's box: its triangle's, in sorted order
fn leaf_box(k: u32) -> array<vec3<f32>, 2> {
    let t = vals[k];
    let a = tris[3u * t].xyz;
    let c = tris[3u * t + 1u].xyz;
    let e = tris[3u * t + 2u].xyz;
    return array(min(a, min(c, e)), max(a, max(c, e)));
}

fn child_box(c: u32) -> array<vec3<f32>, 2> {
    if ((c & LEAF) != 0u) {
        return leaf_box(c & ~LEAF);
    }
    return array(boxes[2u * c].xyz, boxes[2u * c + 1u].xyz);
}

// fitted in an earlier dispatch (fit's level counts from 1)
fn done(c: u32) -> bool {
    if ((c & LEAF) != 0u) {
        return true;
    }
    let f = links[2u * (b.n - 1u) + c];
    return f != 0u && f < b.level;
}

@compute @workgroup_size(64)
fn fit(@builtin(global_invocation_id) id: vec3<u32>) {
    let n1 = b.n - 1u;
    let u = id.x + id.y * 65535u * 64u;
    if (u >= n1 || links[2u * n1 + u] != 0u) {
        return;
    }
    let l = links[2u * u];
    let r = links[2u * u + 1u];
    if (!done(l) || !done(r)) {
        return;
    }
    let a = child_box(l);
    let c = child_box(r);
    boxes[2u * u] = vec4(min(a[0], c[0]), 0.0);
    boxes[2u * u + 1u] = vec4(max(a[1], c[1]), 0.0);
    links[2u * n1 + u] = b.level;
}

// the mesh from `first` in `out`: each internal node as a four-wide one over its grandchildren (a child that is a
// triangle stands for itself), seven vec4s: the four boxes' lo x, lo y, lo z, hi x, hi y, hi z, then their links
// (NONE where fewer than four), so trace.wesl tests four boxes in one vec4's arithmetic; then each triangle in sorted
// order as mesh_trace tests it: v0, v1 - v0, v2 - v0
const NONE = 0x7fffffffu;
@compute @workgroup_size(64)
fn pack(@builtin(global_invocation_id) id: vec3<u32>) {
    let u = id.x + id.y * 65535u * 64u;
    let base = b.first + 7u * (b.n - 1u);
    if (u < b.n - 1u) {
        var kids = vec4(NONE);
        var lo = array(vec4(0.0), vec4(0.0), vec4(0.0));
        var hi = array(vec4(0.0), vec4(0.0), vec4(0.0));
        var k = 0u;
        for (var side = 0u; side < 2u; side++) {
            let c = links[2u * u + side];
            var two = vec2(c, NONE);
            if ((c & LEAF) == 0u) {
                two = vec2(links[2u * c], links[2u * c + 1u]);
            }
            for (var j = 0u; j < 2u; j++) {
                if (two[j] != NONE) {
                    var x = child_box(two[j]);
                    kids[k] = two[j];
                    for (var axis = 0u; axis < 3u; axis++) {
                        lo[axis][k] = x[0][axis];
                        hi[axis][k] = x[1][axis];
                    }
                    k += 1u;
                }
            }
        }
        let at = b.first + 7u * u;
        out[at] = lo[0];
        out[at + 1u] = lo[1];
        out[at + 2u] = lo[2];
        out[at + 3u] = hi[0];
        out[at + 4u] = hi[1];
        out[at + 5u] = hi[2];
        out[at + 6u] = bitcast<vec4<f32>>(kids);
    }
    if (u < b.n) {
        let t = vals[u];
        let v0 = tris[3u * t].xyz;
        out[base + 3u * u] = vec4(v0, tris[3u * t].w);
        out[base + 3u * u + 1u] = vec4(tris[3u * t + 1u].xyz - v0, 0.0);
        out[base + 3u * u + 2u] = vec4(tris[3u * t + 2u].xyz - v0, 0.0);
    }
}

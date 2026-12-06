// raealism's direct-light shadow rays in Metal's own ray tracing (docs/realism.feature D18): direct.wesl `shade`,
// with Metal's `intersector` in place of the `intersection_query` wgpu's WGSL becomes (Apple's slower path, which also
// fetches each hit's triangle data). A shadow ray needs only whether anything is in the way: an opaque, any-hit
// intersector. Loaded through wgpu's passthrough (lib.rs `native`), its own group in this order (wgpu's Metal backend
// numbers a layout's buffers in turn): the TLAS, the emitters (raea-sys-rt emitters.rs), this frame's reservoirs
// (frame.wesl's res_now), each pixel's light (res_light) and the params below. Same results as direct.wesl `shade`.
#include <metal_stdlib>
#include <metal_raytracing>
using namespace metal;
using namespace metal::raytracing;

// frame.wesl's Reservoir
struct Reservoir {
    uint4 s;
    float4 g;
};
// gi.wesl's Emitter: a corner (w its alias threshold), two edges (w the area, then the power), the radiance it sends
struct Tri {
    float4 a;
    float4 e1;
    float4 e2;
    float4 light;
};
struct Params {
    uint width;
    uint height;
    // the emitters' rows, the trailer (its a.w the power in all) included
    uint rows;
    // RAEA_GI_TEST's bits (4: no shadow rays)
    uint flags;
};

// gi.wesl's ALL: every instance a shadow ray can meet
constant uint ALL = 2u;

static float3 oct_unpack(uint b) {
    float2 e = unpack_snorm2x16_to_float(b);
    float3 v = float3(e, 1.0 - fabs(e.x) - fabs(e.y));
    float t = max(-v.z, 0.0);
    v.x += v.x >= 0.0 ? -t : t;
    v.y += v.y >= 0.0 ? -t : t;
    return normalize(v);
}

kernel void shade(
    instance_acceleration_structure tlas [[buffer(0)]],
    const device Tri* emitters [[buffer(1)]],
    device Reservoir* res [[buffer(2)]],
    device uint2* light [[buffer(3)]],
    constant Params& p [[buffer(4)]],
    uint2 id [[thread_position_in_grid]])
{
    if (id.x >= p.width || id.y >= p.height) {
        return;
    }
    uint i = id.x + id.y * p.width;
    Reservoir r = res[i];
    float3 e = float3(0.0);
    float w = as_type<float>(r.s.z);
    uint count = p.rows - 1u;
    if (r.g.w >= 0.0 && w > 0.0 && r.s.x < count && emitters[count].a.w > 0.0) {
        float3 at = r.g.xyz;
        float3 n = oct_unpack(r.s.w);
        float2 b = unpack_unorm2x16_to_float(r.s.y);
        Tri t = emitters[r.s.x];
        float3 x = t.a.xyz + t.e1.xyz * b.x + t.e2.xyz * b.y;
        float3 face = normalize(cross(t.e1.xyz, t.e2.xyz));
        // direct.wesl `gives`: one-sided, as raster draws it
        float3 to = x - at;
        float dd = max(dot(to, to), 1e-4);
        float3 l = to * rsqrt(dd);
        float3 g = t.light.rgb * (max(dot(n, l), 0.0) * max(-dot(face, l), 0.0) / dd);
        if (any(g > 0.0)) {
            // direct.wesl `visible`
            float3 o = at + n * 0.01;
            float3 d = x - o;
            float len = length(d);
            float tmax = len * 0.999 - 0.01;
            bool seen = len > 0.0;
            if (seen && tmax > 0.01 && (p.flags & 4u) == 0u && !((p.flags & 32768u) != 0u && at.x > -19.0)) {
                intersector<instancing> it;
                it.accept_any_intersection(true);
                it.assume_geometry_type(geometry_type::triangle);
                it.force_opacity(forced_opacity::opaque);
                ray q(o, d / len, 0.01, (p.flags & 16384u) != 0u ? min(tmax, 0.5) : tmax);
                seen = it.intersect(q, tlas, ALL).type == intersection_type::none;
            }
            if (seen) {
                e = g * w;
            } else {
                // hidden: dropped, so next frame's history doesn't carry it on (direct.wesl `shade`)
                res[i].s.z = 0u;
            }
        }
    }
    light[i] = uint2(as_type<uint>(half2(e.rg)), as_type<uint>(half2(e.b, 0.0h)));
}

// The passes that read each surface's own data (surface.rs), as bytes: each written as the linear value the frame's
// sRGB output encodes back to exactly those bytes, so a PNG keeps them.
//   material: roughness, metallic, 0 (the standard material's, times its metallic-roughness map's g and b)
//   id:       the mesh's id (surface.rs's ids.json names it): low byte, middle byte, high byte
//   uv:       its first UV set, 12 bits each (fract: a tiling UV wraps): u >> 4, (u & 15) << 4 | v >> 8, v & 255
//   rest:     where the point sits on the mesh before skinning or posing, across the mesh's own bounds, a byte an axis

import bevy_pbr::render::forward_io::VertexOutput;

struct SurfaceParams {
    mode: u32,
    id: u32,
    // 1: a base colour map, 2: a metallic-roughness map, 4: alpha-masked
    flags: u32,
    alpha_cutoff: f32,
    base_color: vec4<f32>,
    // roughness, metallic
    rm: vec4<f32>,
    // the mesh's rest-pose bounds: lowest corner, size
    lo: vec4<f32>,
    size: vec4<f32>,
};

@group(constants::MATERIAL_BIND_GROUP) @binding(0) var<uniform> p: SurfaceParams;
@group(constants::MATERIAL_BIND_GROUP) @binding(1) var base_t: texture_2d<f32>;
@group(constants::MATERIAL_BIND_GROUP) @binding(2) var base_s: sampler;
@group(constants::MATERIAL_BIND_GROUP) @binding(3) var mr_t: texture_2d<f32>;
@group(constants::MATERIAL_BIND_GROUP) @binding(4) var mr_s: sampler;

// a byte a channel, as the linear value whose sRGB encoding is that byte
fn bytes(v: vec3<u32>) -> vec4<f32> {
    let b = vec3<f32>(min(v, vec3(255u))) / 255.0;
    return vec4(select(pow((b + 0.055) / 1.055, vec3(2.4)), b / 12.92, b <= vec3(0.04045)), 1.0);
}

fn uv_of(in: VertexOutput) -> vec2<f32> {
    @if(VERTEX_UVS_A) {
        return in.uv;
    }
    @if(!VERTEX_UVS_A) {
        return vec2(0.0);
    }
}

@fragment
fn fragment(in: VertexOutput) -> @location(0) vec4<f32> {
    let uv = uv_of(in);
    if ((p.flags & 4u) != 0u) {
        var a = p.base_color.a;
        if ((p.flags & 1u) != 0u) {
            a *= textureSample(base_t, base_s, uv).a;
        }
        if (a < p.alpha_cutoff) {
            discard;
        }
    }
    switch p.mode {
        case 0u: {
            var r = p.rm.x;
            var m = p.rm.y;
            if ((p.flags & 2u) != 0u) {
                let t = textureSample(mr_t, mr_s, uv);
                r *= t.g;
                m *= t.b;
            }
            return bytes(vec3<u32>(vec3(clamp(r, 0.0, 1.0), clamp(m, 0.0, 1.0), 0.0) * 255.0 + 0.5));
        }
        case 1u: {
            return bytes(vec3(p.id & 255u, (p.id >> 8u) & 255u, (p.id >> 16u) & 255u));
        }
        case 2u: {
            let q = vec2<u32>(clamp(fract(uv), vec2(0.0), vec2(0.99999)) * 4096.0);
            return bytes(vec3(q.x >> 4u, ((q.x & 15u) << 4u) | (q.y >> 8u), q.y & 255u));
        }
        default: {
            var at = vec3(0.0);
            @if(VERTEX_COLORS) {
                at = clamp((in.color.xyz - p.lo.xyz) / max(p.size.xyz, vec3(1e-6)), vec3(0.0), vec3(1.0));
            }
            return bytes(vec3<u32>(at * 255.0 + 0.5));
        }
    }
}

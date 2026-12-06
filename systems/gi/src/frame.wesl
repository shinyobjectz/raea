// What raealism's screen probes (probes.wesl) and its screen pass (screen.wesl) share, group 2 of both (lib.rs): the
// view's surfaces from its prepasses, the screen the main pass reads, the probes (this frame's and last frame's) and
// the frame's parameters.
import bevy_render::view::View;

@group(2) @binding(0) var<uniform> view: View;
@group(2) @binding(1) var depth_tex: texture_depth_2d;
@group(2) @binding(2) var normal_tex: texture_2d<f32>;
@group(2) @binding(3) var out_tex: texture_storage_2d<rgba16float, write>;

// A probe: where it stands (xyz) and how many frames its mean holds (w; 0 where its tile shows only sky), its
// surface's normal, and the light arriving there (irradiance, lux), less the sun on the probe itself (raster draws it).
struct Probe {
    at: vec4<f32>,
    n: vec4<f32>,
    e: vec4<f32>,
}
@group(2) @binding(4) var<storage, read_write> now: array<Probe>;
@group(2) @binding(5) var<storage, read> then: array<Probe>;

struct Params {
    /// toward the sun (xyz); w's bits RAEA_GI_VIEW (1 the direct light alone, 2 the rest alone, 0 both)
    sun_dir: vec4<f32>,
    /// the sun's light (rgb, lux), as the cache's cells were lit by it
    sun: vec4<f32>,
    /// the frame's salt; probes across and down; 1 when `then` holds last frame's probes
    run: vec4<u32>,
    /// last frame's clip_from_world, where a probe finds its history
    then_clip: mat4x4<f32>,
}
@group(2) @binding(6) var<uniform> p: Params;
// this frame's probes filtered in probe space (probes.wesl `filter`), which the screen pass reads; `now` keeps each
// probe's own mean, so the filter doesn't feed back into its history
@group(2) @binding(7) var<storage, read_write> soft: array<Probe>;

// Each pixel's direct light from the emitters (direct.wesl, ReSTIR DI), 32 bytes, since every pass that reads them
// costs their bytes (a pass that only copied the 80 bytes they were took 1.6 ms at 1708x960): s its sample (an
// emitter's index; two barycentrics as unorm16s; its weight, f32 bits) and its surface's normal (octahedral, snorm16s);
// g its surface's point and its count (-1 where the pixel has no surface). This frame's draws, last frame's merged,
// this frame's merged. accumulate.wesl keeps a copy of the struct and its readers.
struct Reservoir {
    s: vec4<u32>,
    g: vec4<f32>,
}
@group(2) @binding(8) var<storage, read_write> res_scratch: array<Reservoir>;
@group(2) @binding(9) var<storage, read> res_then: array<Reservoir>;
@group(2) @binding(10) var<storage, read_write> res_now: array<Reservoir>;

// a normal as two snorm16s (octahedral), and back
fn oct_pack(n: vec3<f32>) -> u32 {
    let a = n / (abs(n.x) + abs(n.y) + abs(n.z));
    let e = select(a.xy, (1.0 - abs(a.yx)) * select(vec2(-1.0), vec2(1.0), a.xy >= vec2(0.0)), a.z < 0.0);
    return pack2x16snorm(e);
}
fn oct_unpack(b: u32) -> vec3<f32> {
    let e = unpack2x16snorm(b);
    var v = vec3(e, 1.0 - abs(e.x) - abs(e.y));
    let t = max(-v.z, 0.0);
    v.x += select(t, -t, v.x >= 0.0);
    v.y += select(t, -t, v.y >= 0.0);
    return normalize(v);
}
fn res_has(r: Reservoir) -> bool {
    return r.g.w >= 0.0;
}
fn res_n(r: Reservoir) -> vec3<f32> {
    return oct_unpack(r.s.w);
}
// each pixel's mirror ray's light (reflect.wesl), which the main pass reads at raea's bevy_pbr binding 42
@group(2) @binding(11) var reflect_tex: texture_storage_2d<rgba16float, write>;
// direct.wesl's light tiles: LIGHT_TILES lists of LIGHT_TILE emitters, each drawn by power this frame (`presample`), so
// a pixel's candidates come from one list its neighbours share and stay in cache. 32 bytes each, as much as a candidate
// needs (its candidates' reads were most of `initial`): a the corner (xyz) and the emitter's index (bits); b its two
// edges as f16s (e1.xy, e1.z and e2.x, e2.yz) and its luminance (f32 bits). Shading reads the emitter itself.
struct TileLight {
    a: vec4<f32>,
    b: vec4<u32>,
}
@group(2) @binding(12) var<storage, read_write> tile_lights: array<TileLight>;
// each pixel's direct light as `spatial` shaded it (irradiance, lux; rgb as f16s), for screen.wesl
@group(2) @binding(14) var<storage, read_write> res_light: array<vec2<u32>>;
// last frame's accumulated reflection (accumulate.wesl's out_reflect): alpha the frames it holds (whole) plus its
// surface's roughness (the fraction: one of 32 bins, at its centre), so reflect.wesl finds a surface's roughness without a ray
@group(2) @binding(13) var then_reflect: texture_2d<f32>;
const LIGHT_TILES: u32 = 128u;
const LIGHT_TILE: u32 = 1024u;

/// pixels a probe, across and down
const TILE: u32 = 16u;

/// A pixel's surface: where it is (xyz; w 1, or 0 where the pixel shows sky or lies outside the view) and its normal.
struct Surface {
    at: vec4<f32>,
    n: vec3<f32>,
}
fn surface(px: vec2<i32>) -> Surface {
    let uv = (vec2<f32>(px) + 0.5 - view.viewport.xy) / view.viewport.zw;
    let d = textureLoad(depth_tex, px, 0);
    // sky (reverse z: 0 is infinitely far), or outside the view
    if (d <= 0.0 || any(uv < vec2(0.0)) || any(uv > vec2(1.0))) {
        return Surface(vec4(0.0), vec3(0.0, 1.0, 0.0));
    }
    let w = view.world_from_clip * vec4(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
    let n = normalize(textureLoad(normal_tex, px, 0).xyz * 2.0 - 1.0);
    return Surface(vec4(w.xyz / w.w, 1.0), n);
}

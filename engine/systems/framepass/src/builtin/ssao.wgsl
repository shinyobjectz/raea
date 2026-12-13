// raea's ambient occlusion, the realistic preset's "ssao" (renderer step 2, G-d): XeGTAO's horizon search and slice
// integral in view space from the depth and normal prepasses, drawn at half size into the target ao_raw. Bevy's SSAO
// before it measured the same on the light check's sunroom at a higher cost. A frame pass's WGSL: shade() reads
// depth(), normal(), view_position() and its uniforms radius (metres) and power. Copy it into a <FramePass> to change it.
const PI: f32 = 3.14159265;
const HALF_PI: f32 = 1.57079633;
const SLICES: i32 = 3;
const STEPS: i32 = 6;

fn view_normal(uv: vec2<f32>) -> vec3<f32> {
    let n = normal(uv);
    let r = raea_pass.world_from_view;
    return normalize(vec3<f32>(dot(n, r[0].xyz), dot(n, r[1].xyz), dot(n, r[2].xyz)));
}

fn shade(in: FullscreenVertexOutput) -> vec4<f32> {
    let uv = in.uv;
    let d = depth(uv);
    if d > 1e29 { return vec4<f32>(1.0); }
    let p = view_position(uv);
    let n = view_normal(uv);
    let v = normalize(-p);
    let radius = u_radius();
    // the radius on screen, in uv, each axis
    let span = vec2<f32>(radius / (d * raea_pass.lens.x), radius / (d * raea_pass.lens.y)) * 0.5;
    let falloff_range = 0.615 * radius;
    let falloff_mul = -1.0 / falloff_range;
    let falloff_add = (radius - falloff_range) / falloff_range + 1.0;
    // interleaved gradient noise, a slice angle and a step offset per pixel
    let px = floor(in.position.xy);
    let noise = fract(52.9829189 * fract(0.06711056 * px.x + 0.00583715 * px.y));
    let noise2 = fract(noise * 1.61803399 + 0.5);
    var visibility = 0.0;
    for (var s = 0; s < SLICES; s++) {
        let phi = (f32(s) + noise) * PI / f32(SLICES);
        let omega = vec2<f32>(cos(phi), -sin(phi));
        let dir = vec3<f32>(cos(phi), sin(phi), 0.0);
        let ortho = dir - dot(dir, v) * v;
        let axis = normalize(cross(ortho, v));
        let pn = n - axis * dot(n, axis);
        let pn_len = length(pn);
        let cos_n = clamp(dot(pn, v) / max(pn_len, 1e-5), -1.0, 1.0);
        let nang = sign(dot(ortho, pn)) * acos(cos_n);
        let low0 = cos(nang + HALF_PI);
        let low1 = cos(nang - HALF_PI);
        var hc0 = low0;
        var hc1 = low1;
        for (var j = 0; j < STEPS; j++) {
            var t = (f32(j) + noise2) / f32(STEPS);
            t = t * t;
            let off = omega * span * t;
            let d0 = view_position(uv + off) - p;
            let d1 = view_position(uv - off) - p;
            let l0 = length(d0);
            let l1 = length(d1);
            let w0 = clamp(l0 * falloff_mul + falloff_add, 0.0, 1.0);
            let w1 = clamp(l1 * falloff_mul + falloff_add, 0.0, 1.0);
            hc0 = max(hc0, mix(low0, dot(d0 / max(l0, 1e-5), v), w0));
            hc1 = max(hc1, mix(low1, dot(d1 / max(l1, 1e-5), v), w1));
        }
        var h0 = -acos(clamp(hc1, -1.0, 1.0));
        var h1 = acos(clamp(hc0, -1.0, 1.0));
        h0 = nang + max(h0 - nang, -HALF_PI);
        h1 = nang + min(h1 - nang, HALF_PI);
        let iarc0 = (cos_n + 2.0 * h0 * sin(nang) - cos(2.0 * h0 - nang)) / 4.0;
        let iarc1 = (cos_n + 2.0 * h1 * sin(nang) - cos(2.0 * h1 - nang)) / 4.0;
        visibility += pn_len * (iarc0 + iarc1);
    }
    visibility = pow(clamp(visibility / f32(SLICES), 0.03, 1.0), u_power());
    return vec4<f32>(visibility, 0.0, 0.0, 1.0);
}

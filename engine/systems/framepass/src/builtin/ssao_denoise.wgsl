// raea's ambient occlusion, its second half: ao_raw denoised by a depth-aware 5 x 5 filter at full size, into the
// target ambient_occlusion, which the main pass reads as SSAO's (ambient and indirect light only).
fn shade(in: FullscreenVertexOutput) -> vec4<f32> {
    let uv = in.uv;
    let d = depth(uv);
    if d > 1e29 { return vec4<f32>(1.0); }
    let texel = 1.0 / vec2<f32>(textureDimensions(tex_ao_raw));
    var sum = 0.0;
    var weight = 0.0;
    for (var y = -2; y <= 2; y++) {
        for (var x = -2; x <= 2; x++) {
            let q = uv + vec2<f32>(f32(x), f32(y)) * texel;
            let w = exp(-abs(depth(q) - d) / (0.02 * d)) * (1.0 - 0.1 * f32(abs(x) + abs(y)));
            sum += textureSampleLevel(tex_ao_raw, samp_ao_raw, q, 0.0).x * w;
            weight += w;
        }
    }
    return vec4<f32>(sum / max(weight, 1e-5), 0.0, 0.0, 1.0);
}

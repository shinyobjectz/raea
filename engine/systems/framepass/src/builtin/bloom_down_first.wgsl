// raea's bloom, its first downsample: the frame's 13 taps, each group weighted by Karis's average so a lone bright
// pixel doesn't bloom ([COD] slide 168), into the first level at half the camera's size.
fn bloom_tap(uv: vec2<f32>, o: vec2<f32>) -> vec3<f32> {
    let px = 1.0 / vec2<f32>(textureDimensions(raea_frame));
    return textureSampleLevel(raea_frame, raea_frame_sampler, raea_view_uv(uv) + o * px, 0.0).rgb;
}

fn karis(c: vec3<f32>) -> f32 {
    return 1.0 / (1.0 + dot(c, vec3<f32>(0.2126, 0.7152, 0.0722)) / 4.0);
}

fn shade(in: FullscreenVertexOutput) -> vec4<f32> {
    let uv = in.uv;
    let a = bloom_tap(uv, vec2(-2.0, 2.0));
    let b = bloom_tap(uv, vec2(0.0, 2.0));
    let c = bloom_tap(uv, vec2(2.0, 2.0));
    let d = bloom_tap(uv, vec2(-2.0, 0.0));
    let e = bloom_tap(uv, vec2(0.0, 0.0));
    let f = bloom_tap(uv, vec2(2.0, 0.0));
    let g = bloom_tap(uv, vec2(-2.0, -2.0));
    let h = bloom_tap(uv, vec2(0.0, -2.0));
    let i = bloom_tap(uv, vec2(2.0, -2.0));
    let j = bloom_tap(uv, vec2(-1.0, 1.0));
    let k = bloom_tap(uv, vec2(1.0, 1.0));
    let l = bloom_tap(uv, vec2(-1.0, -1.0));
    let m = bloom_tap(uv, vec2(1.0, -1.0));
    let g0 = (a + b + d + e) * (0.125 / 4.0);
    let g1 = (b + c + e + f) * (0.125 / 4.0);
    let g2 = (d + e + g + h) * (0.125 / 4.0);
    let g3 = (e + f + h + i) * (0.125 / 4.0);
    let g4 = (j + k + l + m) * (0.5 / 4.0);
    let s = g0 * karis(g0) + g1 * karis(g1) + g2 * karis(g2) + g3 * karis(g3) + g4 * karis(g4);
    // above 0 so no black boxes spread up the levels, below f32's limit so no NaN
    return vec4<f32>(clamp(s, vec3<f32>(0.0001), vec3<f32>(3.4e37)), 1.0);
}

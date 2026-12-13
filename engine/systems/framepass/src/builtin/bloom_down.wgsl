// raea's bloom, the realistic preset's "bloom" (renderer step 2, G-d): Bevy's (bevy_post_process bloom.wesl) as frame
// passes. A downsample: [COD]'s 13-tap filter of the level above, `src`, into this level's target at half its size.
// The first level reads the frame instead (bloom_down_first.wgsl).
fn shade(in: FullscreenVertexOutput) -> vec4<f32> {
    let uv = in.uv;
    let a = textureSample(tex_src, samp_src, uv, vec2<i32>(-2, 2)).rgb;
    let b = textureSample(tex_src, samp_src, uv, vec2<i32>(0, 2)).rgb;
    let c = textureSample(tex_src, samp_src, uv, vec2<i32>(2, 2)).rgb;
    let d = textureSample(tex_src, samp_src, uv, vec2<i32>(-2, 0)).rgb;
    let e = textureSample(tex_src, samp_src, uv).rgb;
    let f = textureSample(tex_src, samp_src, uv, vec2<i32>(2, 0)).rgb;
    let g = textureSample(tex_src, samp_src, uv, vec2<i32>(-2, -2)).rgb;
    let h = textureSample(tex_src, samp_src, uv, vec2<i32>(0, -2)).rgb;
    let i = textureSample(tex_src, samp_src, uv, vec2<i32>(2, -2)).rgb;
    let j = textureSample(tex_src, samp_src, uv, vec2<i32>(-1, 1)).rgb;
    let k = textureSample(tex_src, samp_src, uv, vec2<i32>(1, 1)).rgb;
    let l = textureSample(tex_src, samp_src, uv, vec2<i32>(-1, -1)).rgb;
    let m = textureSample(tex_src, samp_src, uv, vec2<i32>(1, -1)).rgb;
    let s = (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (e + j + k + l + m) * 0.125;
    return vec4<f32>(s, 1.0);
}

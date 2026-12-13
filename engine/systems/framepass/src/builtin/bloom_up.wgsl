// raea's bloom, an upsample: the level below, `low`, through a 3 x 3 tent ([COD] slide 162), mixed by `blend` (Bevy's
// energy-conserving blend constant for that level) into bloom_high: this level's downsample (the texture `high`), or
// for the last pass the frame. raea adds bloom_high's one line to each pass (builtin.rs).
fn bloom_tent(uv: vec2<f32>) -> vec3<f32> {
    let p = 1.0 / vec2<f32>(textureDimensions(tex_low));
    var s = textureSample(tex_low, samp_low, uv).rgb * 0.25;
    s += (textureSample(tex_low, samp_low, uv + vec2(0.0, p.y)).rgb + textureSample(tex_low, samp_low, uv - vec2(0.0, p.y)).rgb
        + textureSample(tex_low, samp_low, uv + vec2(p.x, 0.0)).rgb + textureSample(tex_low, samp_low, uv - vec2(p.x, 0.0)).rgb) * 0.125;
    s += (textureSample(tex_low, samp_low, uv + p).rgb + textureSample(tex_low, samp_low, uv - p).rgb
        + textureSample(tex_low, samp_low, uv + vec2(p.x, -p.y)).rgb + textureSample(tex_low, samp_low, uv + vec2(-p.x, p.y)).rgb) * 0.0625;
    return s;
}

fn shade(in: FullscreenVertexOutput) -> vec4<f32> {
    let high = bloom_high(in.uv);
    return vec4<f32>(mix(high.rgb, bloom_tent(in.uv), u_blend()), high.a);
}

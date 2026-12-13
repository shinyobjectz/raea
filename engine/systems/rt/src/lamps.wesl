// The point and spot lights, as raea GI's cache (gi.wesl `lamp_ray`) and the path tracer (pathtracer.wesl
// `sample_lamp`) both light with them (lamps.rs Lamp): Bevy's point and spot lights, their range's window and a spot's
// cone as Bevy's lights.wesl has them, each a point (no radius: hard shadows).

// the point and spot lights (gi.rs Lamp): where each is and its range; its intensity (candela) times its colour, and a
// spot's inner cone's cosine; where a spot aims and its outer cone's cosine (-2 for a point light)
struct Lamp {
    at: vec4<f32>,
    light: vec4<f32>,
    aim: vec4<f32>,
}

struct LampRay {
    light: vec3<f32>,
    dir: vec3<f32>,
    reach: f32,
}
// one lamp's light at o facing n (irradiance: its cosine in), unshadowed, the way to it and how far
fn lamp_at(l: Lamp, o: vec3<f32>, n: vec3<f32>) -> LampRay {
    let to = l.at.xyz - o;
    let d2 = max(dot(to, to), 1e-4);
    let dir = to * inverseSqrt(d2);
    let ndl = dot(n, dir);
    if (ndl <= 0.0) {
        return LampRay(vec3(0.0), dir, 0.0);
    }
    let window = saturate(1.0 - pow(d2 / (l.at.w * l.at.w), 2.0));
    var e = l.light.rgb * window * window / d2 * ndl;
    if (l.aim.w > -1.5) {
        let scale = 1.0 / max(l.light.w - l.aim.w, 1e-4);
        let cone = saturate(dot(-dir, l.aim.xyz) * scale - l.aim.w * scale);
        e *= cone * cone;
    }
    return LampRay(e, dir, sqrt(d2) - 0.02);
}


use crate::glossy::{STEPS, d, dielectric, g2, table};
use crate::*;

// (a floor of 20 km puts its rays' starts within its own rounding at this offset, and they meet it)
const FLOOR: f32 = 400.0;

fn surface(base: f32, metallic: f32, roughness: f32, f0: f32) -> Surface {
    Surface { albedo: [base; 3], metallic, roughness, f0, ..Surface::default() }
}

/// The light on a point half a metre over a wide floor, facing it, with a panel glowing 1 over it or not.
fn over_a_floor(floor: Surface, panel: bool, s: &Settings) -> f32 {
    let mut p = vec![[-FLOOR, 0.0, -FLOOR], [-FLOOR, 0.0, 3.0 * FLOOR], [3.0 * FLOOR, 0.0, -FLOOR]];
    let mut t = vec![[0, 1, 2]];
    let mut surfaces = vec![floor];
    if panel {
        p.extend(PANEL);
        t.extend([[3, 4, 5], [3, 5, 6]]);
        surfaces.extend([Surface { emission: [1.0; 3], ..Surface::default() }; 2]);
    }
    let st = Starts { origin: &[[0.0, 0.5, 0.0]; 64], normal: &[[0.0, -1.0, 0.0]; 64], sides: &[[[0.0; 3]; 2]; 64], open: &[CENTRE; 64], offset: 1e-4 };
    let l = trace(&World { positions: &p, triangles: &t, surfaces: &surfaces, uvs: &[], textures: &[] }, &st, s, &mut |_, _| {}).unwrap();
    l.iter().map(|l| l[0]).sum::<f32>() / 64.0
}

const PANEL: [[f32; 3]; 4] = [[2.0, 4.0, -2.0], [6.0, 4.0, -2.0], [6.0, 4.0, 2.0], [2.0, 4.0, 2.0]];
const KINDS: [(&str, f32, f32, f32, f32); 5] = [("rough metal", 0.8, 1.0, 0.9, 0.0), ("smooth metal", 0.8, 1.0, 0.1, 0.0), ("plastic", 0.5, 0.0, 0.3, 0.04), ("half metal", 0.6, 0.5, 0.6, 0.04), ("chalk", 0.5, 0.0, 1.0, 0.0)];

/// What the kernel should send from wi to wo (its z the normal), the cosine included, after a turn of density `likely`.
fn sent(t: &[[f32; 4]], (_, base, metallic, rough, f0): (&str, f32, f32, f32, f32), likely: f32, wo: [f32; 3], wi: [f32; 3]) -> f32 {
    let mu = wo[2];
    if wi[2] <= 0.0 || mu <= 0.0 {
        return 0.0;
    }
    if metallic == 0.0 && f0 == 0.0 {
        return base * wi[2] / std::f32::consts::PI;
    }
    let a = (rough * rough).max(0.5 * (1.0 - likely).max(0.0).sqrt());
    let at = [mu.sqrt(), a.sqrt()].map(|x| x.min(1.0) * (STEPS - 1) as f32);
    let [j, i] = at.map(|x| (x as usize).min(STEPS - 2));
    let (f, g) = (at[0] - j as f32, at[1] - i as f32);
    let cell = |k: usize| (t[i * STEPS + j][k] * (1.0 - f) + t[i * STEPS + j + 1][k] * f) * (1.0 - g) + (t[(i + 1) * STEPS + j][k] * (1.0 - f) + t[(i + 1) * STEPS + j + 1][k] * f) * g;
    let mix = |a: f32, b: f32, s: f32| a + (b - a) * s;
    let kept = |fss: f32| 1.0 + fss * cell(3) / (1.0 - fss * (1.0 - cell(3))) * (1.0 - cell(0)) / cell(0);
    let h: [f32; 3] = std::array::from_fn(|k| wo[k] + wi[k]);
    let l = h.iter().map(|x| x * x).sum::<f32>().sqrt();
    let c = (0..3).map(|k| wo[k] * h[k] / l).sum::<f32>();
    let coat = if f0 > 0.0 { (1.0 - metallic) * kept(mix(f0, 1.0, (0.0894977 - 0.04) / 0.96)) } else { 0.0 };
    let diffuse = base * (1.0 - metallic - coat * (f0 * cell(0) + (1.0 - f0) * cell(2))).max(0.0);
    let fresnel = metallic * kept(mix(base, 1.0, 1.0 / 21.0)) * mix(base, 1.0, (1.0 - c).clamp(0.0, 1.0).powi(5)) + coat * mix(f0, 1.0, dielectric(c));
    diffuse * wi[2] / std::f32::consts::PI + fresnel * d(a * a, h[2] / l) * g2(a * a, mu, wi[2]) / (4.0 * mu)
}

/// The mean over the point's own rays of `at` (the ray from the floor up to the point, its cosine over pi, where it hit).
fn over_rays(at: impl Fn([f32; 3], f32, [f32; 3], u32) -> f32) -> f32 {
    const N: u32 = 1 << 20;
    let total: f64 = (0..N).map(|k| {
        let (u, v) = ((k as f32 + 0.5) / N as f32, k.reverse_bits() as f32 / 4294967296.0);
        let (r, phi, z) = (u.sqrt(), std::f32::consts::TAU * v, (1.0 - u).sqrt().max(1e-3));
        let wo = [r * phi.cos(), r * phi.sin(), z];
        at(wo, z / std::f32::consts::PI, [-wo[0] * 0.5 / z, -wo[1] * 0.5 / z, 0.0], k) as f64
    }).sum();
    (total / N as f64) as f32
}

/// Whatever the surface, white ones send on all they get: a point over one sees the sky's 1.
#[test]
fn white_glossy_surfaces_send_on_all_their_light() {
    let s = Settings { samples: 4096, per_pass: 64, bounces: 4, ..Settings::default() };
    let mut off = 0;
    for (name, metallic, f0) in [("metal", 1.0, 0.0), ("dielectric", 0.0, 0.04), ("half", 0.5, 0.04)] {
        for rough in [0.1, 0.5, 0.75, 1.0] {
            let l = over_a_floor(surface(1.0, metallic, rough, f0), false, &s);
            println!("{name} of roughness {rough}: {l:.4} for 1");
            off += ((l - 1.0).abs() >= 0.01) as u32;
        }
    }
    assert_eq!(off, 0, "white surfaces off by 1% or more");
}

/// The sun off a floor, against the same light summed on the CPU with the functions held to Cycles' (glossy.rs).
#[test]
fn the_suns_glint_is_the_lobes_own() {
    let t = table();
    let toward = [0.6f32, 0.8, 0.0];
    let sun = Sun { dir: toward, irradiance: [1.0; 3], half_angle: 1e-3 };
    let s = Settings { samples: 16384, per_pass: 64, bounces: 1, sky: Sky::even([0.0; 3]), sun: Some(sun) };
    for kind in KINDS {
        let got = over_a_floor(surface(kind.1, kind.2, kind.3, kind.4), false, &s);
        // the floor's frame here: x, z of the world, then up
        let want = over_rays(|wo, likely, _, _| sent(&t, kind, likely, wo, [toward[0], toward[2], toward[1]]));
        println!("sun, {}: {got:.5} for {want:.5}", kind.0);
        assert!((got / want - 1.0).abs() < 0.01, "{}: {got} for {want}", kind.0);
    }
}

/// A glowing panel found by the paths' own turns, against the same light summed over the panel.
#[test]
fn a_panels_reflection_is_found_by_its_turns() {
    let t = table();
    let s = Settings { samples: 16384, per_pass: 64, bounces: 2, sky: Sky::even([0.0; 3]), sun: None };
    let mut off = 0;
    for kind in KINDS {
        let got = over_a_floor(surface(kind.1, kind.2, kind.3, kind.4), true, &s);
        let want = over_rays(|wo, likely, p, k| {
            let [u, v] = [0.754_877_666_246_693, 0.569_840_290_998_053].map(|g: f64| (k as f64 * g).fract() as f32);
            let to = [PANEL[0][0] + 4.0 * u - p[0], PANEL[0][2] + 4.0 * v - p[1], PANEL[0][1]];
            let r2 = to.iter().map(|x| x * x).sum::<f32>();
            let wi = to.map(|x| x / r2.sqrt());
            sent(&t, kind, likely, wo, wi) * wi[2] * 16.0 / r2
        });
        println!("panel, {}: {got:.5} for {want:.5}", kind.0);
        off += ((got / want - 1.0).abs() >= 0.015) as u32;
    }
    assert_eq!(off, 0, "kinds off by 1.5% or more");
}

/// The share of rays that meet the plane they leave, off a tilted triangle `far` m from the origin, at an offset of `rel`
/// of that: from the texels themselves, and from where a bounce lands (a point over it, the plane half grey).
fn meets_itself(far: f32, rel: f32) -> [f32; 2] {
    let [u, v] = [[0.64f32, 0.48, 0.6], [-0.6, 0.8, 0.0]];
    let n = [-0.48f32, -0.36, 0.8];
    let at = |a: f32, b: f32, h: f32| -> [f32; 3] { std::array::from_fn(|k| [0.6, 0.64, 0.48][k] * far + (u[k] * a + v[k] * b + n[k] * h) * far) };
    let p = [at(-0.4, -0.4, 0.0), at(1.0, -0.4, 0.0), at(-0.4, 1.0, 0.0)];
    let hash = |k: u32| (k.wrapping_mul(0x9e37_79b9) >> 8) as f32 / 16777216.0;
    let origin: Vec<[f32; 3]> = (0..4096).map(|k| at(0.3 * hash(k) - 0.2, 0.3 * hash(k + 7919) - 0.2, rel)).collect();
    let over: Vec<[f32; 3]> = (0..4096).map(|k| at(0.1 * hash(k) - 0.1, 0.1 * hash(k + 7919) - 0.1, 1e-3)).collect();
    let run = |from: &[[f32; 3]], normal: [f32; 3], albedo: f32, bounces: u32| {
        let m = from.len();
        let st = Starts { origin: from, normal: &vec![normal; m], sides: &vec![[[0.0; 3]; 2]; m], open: &vec![CENTRE; m], offset: rel * far };
        let l = trace(&World { positions: &p, triangles: &[[0, 1, 2]], surfaces: &[Surface { albedo: [albedo; 3], ..Surface::default() }], uvs: &[], textures: &[] }, &st, &Settings { samples: 256, bounces, ..Settings::default() }, &mut |_, _| {}).unwrap();
        l.iter().map(|l| l[0]).sum::<f32>() / m as f32
    };
    let direct = 1.0 - run(&origin, n, 0.0, 1);
    // half grey once: 0.5 of the sky; every further meeting halves it
    let bounced = 1.0 - run(&over, n.map(|c| -c), 0.5, 3) / 0.5;
    [direct, bounced]
}

#[test]
fn a_surface_never_meets_itself() {
    let mut off = 0;
    for far in [1.0, 15.0, 300.0, 5000.0] {
        for rel in [1e-5, 1e-6, 3e-7, 1e-7] {
            let [direct, bounced] = meets_itself(far, rel);
            println!("{far} m, offset {rel:e} of it: {direct:.5} of the texels' rays, {bounced:.5} of the bounces'");
            off += (rel >= 1e-6 && (direct.abs() > 1e-3 || bounced.abs() > 5e-3)) as u32;
        }
    }
    assert_eq!(off, 0);
}

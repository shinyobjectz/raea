//! The GGX the kernel's glossy bounces use (docs/bake.feature BK3), on the CPU: the directional albedo a rough metal or
//! dielectric layer keeps, tabled, so the kernel can give back what a single scatter loses and keep what's under a
//! dielectric's layer. The functions are Cycles' (github.com/blender/cycles, BSD-3-Clause, see NOTICE:
//! kernel/closure/bsdf_microfacet.h, bsdf_util.h, kernel/sample/mapping.h), written here in Rust and in wgsl/glossy.wgsl until
//! tools/cycles-port is on main, and held to its own output below.

use std::f32::consts::PI;

/// Rows and columns of the table: roughness, then the cosine to the viewer.
pub const STEPS: usize = 32;

pub fn lambda(a2: f32, c: f32) -> f32 {
    0.5 * ((1.0 + a2 * (1.0 / (c * c) - 1.0).max(0.0)).sqrt() - 1.0)
}

/// Cycles' bsdf_G: the combined masking and shadowing of the two directions.
pub fn g2(a2: f32, ci: f32, co: f32) -> f32 {
    1.0 / (1.0 + lambda(a2, ci) + lambda(a2, co))
}

pub fn d(a2: f32, c: f32) -> f32 {
    let c2 = (c * c).min(1.0);
    a2 / (PI * (1.0 - c2 + a2 * c2).powi(2))
}

/// A microfacet normal from the ones visible from `wi` (Heitz 2018, as Cycles samples it), in the shading frame.
pub fn vndf(wi: [f32; 3], [ax, ay]: [f32; 2], r: [f32; 2]) -> [f32; 3] {
    let n = |v: [f32; 3]| {
        let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        [v[0] / l, v[1] / l, v[2] / l]
    };
    let w = n([ax * wi[0], ay * wi[1], wi[2]]);
    let l2 = w[0] * w[0] + w[1] * w[1];
    let t1 = if l2 > 1e-7 { [-w[1] / l2.sqrt(), w[0] / l2.sqrt(), 0.0] } else { [1.0, 0.0, 0.0] };
    let t2 = [w[1] * t1[2] - w[2] * t1[1], w[2] * t1[0] - w[0] * t1[2], w[0] * t1[1] - w[1] * t1[0]];
    let (a1, b1) = (2.0 * r[0] - 1.0, 2.0 * r[1] - 1.0);
    let (rad, phi) = if a1 == 0.0 && b1 == 0.0 { (0.0, 0.0) } else if a1 * a1 > b1 * b1 { (a1, PI / 4.0 * (b1 / a1)) } else { (b1, PI / 2.0 - PI / 4.0 * (a1 / b1)) };
    let x = rad * phi.cos();
    let s = 0.5 * (1.0 + w[2]);
    let y = (1.0 - x * x).max(0.0).sqrt() * (1.0 - s) + rad * phi.sin() * s;
    let z = (1.0 - x * x - y * y).max(0.0).sqrt();
    let h: [f32; 3] = std::array::from_fn(|k| x * t1[k] + y * t2[k] + z * w[k]);
    n([ax * h[0], ay * h[1], h[2].max(0.0)])
}

/// Where a dielectric of IOR 1.5 stands between its F0 (0.04) and 1 (Cycles' fresnel_dielectric_cos).
pub fn dielectric(c: f32) -> f32 {
    let g = (1.25 + c * c).sqrt();
    let (a, b) = ((g - c) / (g + c), (c * (g + c) - 1.0) / (c * (g - c) + 1.0));
    ((0.5 * a * a * (1.0 + b * b) - 0.04) / 0.96).clamp(0.0, 1.0)
}

/// The table, a row a roughness (0 to 1) and a column the square root of the cosine to the viewer (0 to 1): a white lobe's albedo (single scatter), the part of
/// it Schlick's (1 - c)^5 weighs, the part `dielectric` weighs, and the row's mean albedo over the cosines.
pub fn table() -> Vec<[f32; 4]> {
    const N: u32 = 1024;
    let mut out = vec![[0.0f32; 4]; STEPS * STEPS];
    for (i, row) in out.chunks_mut(STEPS).enumerate() {
        let a = (i as f32 / (STEPS - 1) as f32).powi(2).max(1e-3);
        for (j, cell) in row.iter_mut().enumerate() {
            let mu = (j as f32 / (STEPS - 1) as f32).powi(2).max(1e-4);
            let wo = [(1.0 - mu * mu).sqrt(), 0.0, mu];
            for k in 0..N {
                let h = vndf(wo, [a, a], [(k as f32 + 0.5) / N as f32, k.reverse_bits() as f32 / 4294967296.0]);
                let c = wo[0] * h[0] + wo[1] * h[1] + wo[2] * h[2];
                let z = 2.0 * c * h[2] - wo[2];
                if z > 0.0 {
                    let g = g2(a * a, z, mu) * (1.0 + lambda(a * a, mu)) / N as f32;
                    for (sum, f) in cell.iter_mut().zip([1.0, (1.0 - c).clamp(0.0, 1.0).powi(5), dielectric(c)]) {
                        *sum += f * g;
                    }
                }
            }
        }
        // the mean of E over the cosines, 2 mu dmu with mu = y^2, a trapezoid between the nodes
        let y = |j: usize| j as f32 / (STEPS - 1) as f32;
        let at = |j: usize| 4.0 * row[j][0] * y(j).powi(3);
        let mean = (1..STEPS).map(|j| (at(j - 1) + at(j)) / 2.0 / (STEPS - 1) as f32).sum::<f32>();
        row.iter_mut().for_each(|c| c[3] = mean);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Cases of tools/cycles-port's oracle (Cycles 6ea3d9bcd81a, built as C++): the two alphas, a cosine, wi, the disk's two
    /// numbers; then D, G (with wi.z), lambda and the sampled normal.
    #[test]
    fn the_ggx_is_cycles() {
        #[rustfmt::skip]
        let cases: [([f32; 2], f32, [f32; 3], [f32; 2], [f32; 3], [f32; 3]); 3] = [
            ([0.030198643, 0.0263823215], 0.547724247, [0.16266492, -0.762519956, 0.626181662], [0.495889366, 0.548348844], [0.000591959222, 0.999115765, 0.000531673431], [-0.000647504407, 0.00159752904, 0.999998569]),
            ([0.982707202, 0.182275727], 0.108885549, [-0.725084424, 0.324529201, 0.607398808], [0.56473726, 0.590222061], [0.307646185, 0.187696591, 4.01351929], [-0.52829963, -0.00960596558, 0.849003613]),
            ([0.342305034, 0.509727001], 0.47010687, [-0.767907083, -0.492557466, 0.409519047], [0.999985695, 0.494606256], [0.0575702898, 0.817566216, 0.0943524837], [0.531567872, -0.846983373, 0.0074105612]),
        ];
        for (a, c, wi, r, want, normal) in cases {
            let a2 = a[0] * a[0];
            for (got, want) in [d(a2, c), g2(a2, c, wi[2]), lambda(a2, c)].into_iter().zip(want) {
                assert!((got - want).abs() <= (2e-5 * want.abs()).max(2e-6), "{got} for {want}");
            }
            let h = vndf(wi, a, r);
            assert!(h.iter().zip(normal).all(|(g, w)| (g - w).abs() < 1e-4), "{h:?} for {normal:?}");
        }
        // the dielectric at eta 1.5 the kernel fixes, by its own closed forms: F0 at normal incidence and 1 at grazing
        assert!(dielectric(1.0).abs() < 1e-5 && (dielectric(0.0) - 1.0).abs() < 1e-5);
    }

    /// A white lobe keeps all its light when it's smooth, loses some when rough, and its parts stay inside it.
    #[test]
    fn the_table_is_a_lobes_albedo() {
        let t = table();
        assert!((t[STEPS - 1][0] - 1.0).abs() < 0.01, "smooth, face on: {}", t[STEPS - 1][0]);
        // at alpha 1, seen face on, D is 1/pi and G 2z/(1 + z): the albedo is 1 - ln 2
        let rough = t[STEPS * STEPS - 1][0];
        assert!((rough - (1.0 - std::f32::consts::LN_2)).abs() < 2e-3, "rough, face on: {rough}");
        assert!(t.iter().all(|c| c[0] <= 1.002 && c[1] <= c[0] && c[2] <= c[0] && c[3] > 0.0 && c[3] <= 1.002));
    }
}

// Cycles' microfacet and Fresnel functions in WGSL (also valid WESL), for raealism's path tracer (docs/realism.feature
// LT5, LT11). Ported from Cycles (github.com/blender/cycles, Apache-2.0, Blender Foundation):
// src/kernel/closure/bsdf_microfacet.h, src/kernel/closure/bsdf_util.h, src/kernel/sample/mapping.h,
// src/util/projection.h, at the commit tools/cycles-port/oracle.sh pins. Each function keeps its Cycles name and is held
// to Cycles' own output by tools/cycles-port/check.ts.

const CYCLES_PI: f32 = 3.14159265358979323846;

fn cycles_sqr(x: f32) -> f32 { return x * x; }

// bsdf_lambda_from_sqr_alpha_tan_n<GGX>: Heitz 2014, equation 72
fn bsdf_lambda_ggx_from(sqr_alpha_tan_n: f32) -> f32 {
  return 0.5 * (sqrt(1.0 + sqr_alpha_tan_n) - 1.0);
}

// bsdf_lambda_from_sqr_alpha_tan_n<BECKMANN>: the approximation below Heitz 2014's equation 69
fn bsdf_lambda_beckmann_from(sqr_alpha_tan_n: f32) -> f32 {
  if (sqr_alpha_tan_n < 0.39) { return 0.0; }
  let a = inverseSqrt(sqr_alpha_tan_n);
  return ((0.396 * a - 1.259) * a + 1.0) / ((2.181 * a + 3.535) * a);
}

fn bsdf_lambda_ggx(alpha2: f32, cos_n: f32) -> f32 {
  return bsdf_lambda_ggx_from(alpha2 * max(1.0 / cycles_sqr(cos_n) - 1.0, 0.0));
}

fn bsdf_lambda_beckmann(alpha2: f32, cos_n: f32) -> f32 {
  return bsdf_lambda_beckmann_from(alpha2 * max(1.0 / cycles_sqr(cos_n) - 1.0, 0.0));
}

// bsdf_G<m>(alpha2, cos_NI, cos_NO): the combined shadowing-masking term
fn bsdf_g2_ggx(alpha2: f32, cos_ni: f32, cos_no: f32) -> f32 {
  return 1.0 / (1.0 + bsdf_lambda_ggx(alpha2, cos_ni) + bsdf_lambda_ggx(alpha2, cos_no));
}

fn bsdf_g2_beckmann(alpha2: f32, cos_ni: f32, cos_no: f32) -> f32 {
  return 1.0 / (1.0 + bsdf_lambda_beckmann(alpha2, cos_ni) + bsdf_lambda_beckmann(alpha2, cos_no));
}

// bsdf_D<m>: the normal distribution function
fn bsdf_d_ggx(alpha2: f32, cos_nh: f32) -> f32 {
  let c2 = min(cycles_sqr(cos_nh), 1.0);
  return alpha2 / (CYCLES_PI * cycles_sqr(1.0 - c2 + alpha2 * c2));
}

fn bsdf_d_beckmann(alpha2: f32, cos_nh: f32) -> f32 {
  let c2 = min(cycles_sqr(cos_nh), 1.0);
  return 1.0 / (exp((1.0 - c2) / (c2 * alpha2)) * CYCLES_PI * alpha2 * cycles_sqr(c2));
}

// fresnel_dielectric_cos: reflectance without the refracted direction; 1 under total internal reflection
fn fresnel_dielectric_cos(cosi: f32, eta: f32) -> f32 {
  let c = abs(cosi);
  var g = eta * eta - 1.0 + c * c;
  if (g > 0.0) {
    g = sqrt(g);
    let a = (g - c) / (g + c);
    let b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
    return 0.5 * a * a * (1.0 + b * b);
  }
  return 1.0;
}

// fresnel_dielectric_Fss: the average single-scattering Fresnel of a dielectric (a fit)
fn fresnel_dielectric_fss(eta: f32) -> f32 {
  if (eta < 1.0) { return 0.997118 + eta * (0.1014 - eta * (0.965241 + eta * 0.130607)); }
  return (eta - 1.0) / (4.08567 + 1.00071 * eta);
}

// fresnel_f82_B (scalar): the F82 conductor model's B term from F0 and the value at ~82 degrees
fn fresnel_f82_b(f0: f32, f82: f32) -> f32 {
  let f = 6.0 / 7.0;
  let f5 = cycles_sqr(cycles_sqr(f)) * f;
  let schlick = mix(f0, 1.0, f5);
  return (7.0 / (f5 * f)) * (schlick - f82);
}

// fresnel_f82 (scalar): Schlick with the F82 correction (Hoffman 2019, as Cycles' Principled metal)
fn fresnel_f82(cosi: f32, f0: f32, b: f32) -> f32 {
  let s = clamp(1.0 - cosi, 0.0, 1.0);
  let s5 = cycles_sqr(cycles_sqr(s)) * s;
  let schlick = mix(f0, 1.0, s5);
  return clamp(schlick - b * cosi * s5 * s, 0.0, 1.0);
}

// sample_uniform_disk: Shirley-Chiu concentric map of the unit square onto the disk
fn sample_uniform_disk(r: vec2<f32>) -> vec2<f32> {
  let a = 2.0 * r.x - 1.0;
  let b = 2.0 * r.y - 1.0;
  if (a == 0.0 && b == 0.0) { return vec2<f32>(0.0); }
  var rad: f32;
  var phi: f32;
  if (a * a > b * b) {
    rad = a;
    phi = (CYCLES_PI / 4.0) * (b / a);
  } else {
    rad = b;
    phi = (CYCLES_PI / 2.0) - (CYCLES_PI / 4.0) * (a / b);
  }
  return vec2<f32>(rad * cos(phi), rad * sin(phi));
}

// microfacet_ggx_sample_vndf: a microfacet normal from GGX's distribution of visible normals (Heitz 2018), in the
// shading frame (z the normal)
fn microfacet_ggx_sample_vndf(wi: vec3<f32>, alpha_x: f32, alpha_y: f32, r: vec2<f32>) -> vec3<f32> {
  let wi_ = normalize(vec3<f32>(alpha_x * wi.x, alpha_y * wi.y, wi.z));
  let lensq = cycles_sqr(wi_.x) + cycles_sqr(wi_.y);
  var t1 = vec3<f32>(1.0, 0.0, 0.0);
  var t2 = vec3<f32>(0.0, 1.0, 0.0);
  if (lensq > 1e-7) {
    t1 = vec3<f32>(-wi_.y, wi_.x, 0.0) * inverseSqrt(lensq);
    t2 = cross(wi_, t1);
  }
  var t = sample_uniform_disk(r);
  t.y = mix(sqrt(max(1.0 - cycles_sqr(t.x), 0.0)), t.y, 0.5 * (1.0 + wi_.z));
  let p = vec3<f32>(t.x, t.y, sqrt(max(1.0 - dot(t, t), 0.0)));
  let h_ = p.x * t1 + p.y * t2 + p.z * wi_;
  return normalize(vec3<f32>(alpha_x * h_.x, alpha_y * h_.y, max(0.0, h_.z)));
}

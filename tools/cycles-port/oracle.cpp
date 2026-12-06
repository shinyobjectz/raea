// The oracle: Cycles' own kernel functions (pinned commit, built on the CPU as plain C++) on fixed inputs, printed as
// JSON for check.ts to hold the WGSL port to. Inputs come from a fixed LCG, so every run gives the same cases.
#include "kernel/device/cpu/compat.h"
#include "kernel/device/cpu/globals.h"
#include "kernel/types.h"
#include "kernel/closure/bsdf_util.h"
#include "kernel/closure/bsdf_microfacet.h"
#include <cstdio>
#include <cstdint>
using namespace ccl;

static uint32_t state = 12345u;
static float rnd() { state = state * 1664525u + 1013904223u; return (state >> 8) * (1.0f / 16777216.0f); }

int main() {
  const int n = 4096;
  printf("{\"cycles\":\"%s\",\"inputs\":[", CYCLES_COMMIT);
  float in[n][12];
  for (int k = 0; k < n; k++) {
    float ax = 0.01f + 0.99f * rnd(), ay = 0.01f + 0.99f * rnd(), c = 0.01f + 0.99f * rnd(), eta = 1.0f + 1.5f * rnd();
    if (k % 7 == 0) eta = 1.0f / eta;  // inside the medium: total internal reflection cases
    float f0 = rnd(), f82 = rnd(), r0 = rnd(), r1 = rnd();
    float th = 1.5f * rnd(), ph = 6.2831853f * rnd();
    float3 wi = make_float3(sinf(th) * cosf(ph), sinf(th) * sinf(ph), cosf(th));
    float v[12] = {ax, ay, c, eta, f0, f82, r0, r1, wi.x, wi.y, wi.z, 0.0f};
    for (int i = 0; i < 12; i++) in[k][i] = v[i];
    printf("%s[", k ? "," : "");
    for (int i = 0; i < 12; i++) printf("%s%.9g", i ? "," : "", v[i]);
    printf("]");
  }
  printf("],\"outputs\":[");
  for (int k = 0; k < n; k++) {
    float *v = in[k];
    float a2 = v[0] * v[0], c = v[2];
    float B = fresnel_f82_B(v[4], v[5]);
    float3 h = microfacet_ggx_sample_vndf(make_float3(v[8], v[9], v[10]), v[0], v[1], make_float2(v[6], v[7]));
    float o[12] = {
        bsdf_D<MicrofacetType::GGX>(a2, c), bsdf_D<MicrofacetType::BECKMANN>(a2, c),
        bsdf_G<MicrofacetType::GGX>(a2, c, v[10]), bsdf_G<MicrofacetType::BECKMANN>(a2, c, v[10]),
        bsdf_lambda<MicrofacetType::GGX>(a2, c), fresnel_dielectric_cos(c, v[3]), fresnel_dielectric_Fss(v[3]),
        B, fresnel_f82(c, v[4], B), h.x, h.y, h.z};
    printf("%s[", k ? "," : "");
    for (int i = 0; i < 12; i++) printf("%s%.9g", i ? "," : "", o[i]);
    printf("]");
  }
  printf("]}\n");
}

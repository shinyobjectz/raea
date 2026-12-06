# cycles-port

Cycles' kernel (github.com/blender/cycles, Apache-2.0; some closures BSD-3-Clause) ported to WGSL for raealism's
path tracer and shading models (docs/realism.feature LT5, LT11), one function at a time, each held to Cycles' own
output. The method and why it beats C++-to-Rust translators are in docs/blender-research.md ("E").

```sh
tools/cycles-port/oracle.sh                      # Cycles at the pinned commit, built on the CPU: oracle.json (not in git)
deno run --allow-read tools/cycles-port/check.ts # the port on this GPU (WebGPU on wgpu) against it; exit 1 on drift
```

- `oracle.cpp`: the Cycles functions called on 4,096 fixed cases. A new function goes here first, with its inputs.
- `cycles_bsdf.wgsl`: the port. Each function keeps its Cycles name and says which file it came from. It is plain WGSL,
  so it is also valid WESL for systems/rt.
- `check.ts`: the port's outputs against the oracle's; relative tolerance 2e-5 (absolute 2e-6 near zero), sampled
  directions 1e-4 absolute.

Ported and passing on an M5 Pro (2026-11-22): GGX and Beckmann D, G2 and lambda; dielectric Fresnel and its average;
the F82 conductor model (Principled metal); GGX visible-normal sampling with the concentric disk map. Next, in the order
LT5 and LT11 need them: the microfacet eval/sample pair with multiscatter energy preservation (needs the albedo
tables), sheen (microflakes, tables), Oren-Nayar with energy conservation, the light tree, Chiang/Huang hair, random-walk
subsurface.

When the port ships inside raea, Cycles' copyright and the Apache-2.0 notice go into raea's NOTICE.

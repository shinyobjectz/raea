# Blender inside raea: what exists, what's possible

Shane, 2026-11-22: "investigate ... if we included blender binary or a fork of it in raea and custom built it to work
better for our needs, with things like cycles, eevee etc being more inherent options and workflows or even utilizing the
incredible work inside blender to improve and write our own rendering code in rust"; then "maybe theres a different set
of blender rendering engines to talk about ... blender does so much cool shit having it inherent and integrated would be
really nice"; then "what about if we did Cpp2Rust or CRUST".

## The answer in short

- **Blender itself stays a separate program that raea manages, never a fork.** It is GPL, and a fork would bind us to
  rebuilding all of Blender on three operating systems every release (about every four months) for small gains. raea
  already drives Blender further than most tools do. The next steps are to make it feel built in: whole compositions
  rendered with `--engine cycles|eevee`, geometry nodes and simulations as components, and Cycles light bakes feeding
  `<Lightmap>`.
- **Cycles is the prize, and it is not GPL.** It is Apache-2.0: 640 files carry Apache-2.0 and 26 carry BSD-3-Clause
  (closures inherited from OSL). raea may copy it, translate it or link it, with credit in NOTICE. Its kernel is
  exactly what raealism's unstarted LT5 (path tracer) and LT11 (skin, hair, cloth and layered shading models) need.
- **Port Cycles' kernel into WESL, one function at a time, each one checked against Cycles compiled as C++.** I proved
  this today (below): Cycles' GGX D and G2 terms and its dielectric Fresnel, ported to WGSL and run on the Mac's GPU
  through wgpu, match Cycles' own code to within float rounding over 1,024 inputs (worst relative error 2.8e-7).
- **Generic C++-to-Rust translators (Cpp2Rust, CRUST, C2Rust) are the wrong tool here.** The kernel's destination is
  a GPU shader, not CPU Rust, and translating GPL code into Rust leaves it GPL. A per-function port with an oracle is a
  translator that comes with proof of equivalence, which DARPA's TRACTOR programme names as the hard part.
- **EEVEE is GPL and wired into Blender's draw manager.** It can't be lifted out, but it can be read for ideas, under
  the same clean-room rule as the vork study.
- **Among the other engines, Mitsuba 3 matters most.** It is a differentiable renderer (BSD) that fits LT18 ("photos
  reverse-engineered") well: it fits materials and light to a photo by gradient descent. Goo Engine and Malt matter
  for stylised looks.

## What raea already has

| Piece | Where | State |
|---|---|---|
| `raea setup blender`: finds Blender or downloads the 5.2 LTS (sha256-checked) to ~/.raea/tools/blender, installs raea's add-on and the MCP add-on | apps/tools/src/blender.rs | done (SK11, BL29 on macOS, Windows, Linux) |
| `raea blender run X.py`: a library of headless scripts (convert, decimate, repair, split, bake, rig, cloth, contents, take) triggered by measured findings | sdk/guides/craft/bevy/blender/, core/meshcheck/src/blender.rs | done (BL1-BL16, BL40) |
| `raea/blender`: Blender's whole Python API typed in TypeScript (1,809 structs, 2,498 operators), lazy batches, Python's errors, mathutils in TS | sdk/blender | done (BL22-BL35) |
| The person's own running Blender, live | sdk/blender/python/raea_blender | done (BL28) |
| `<BlenderShot>`: a composition layer drawn by Blender with eevee, cycles or workbench, cached in the asset store | apps/engines/src/shot.rs, runtime/shots | done (BL36) |
| `raea scene export` / `raea blender open EDIT.tsx` / `raea blender back FILE.blend`: the scene to Blender and the changes back as edits at TSX lines | apps/interchange, apps/engines/src/round.rs | done (BL37-BL39) |
| `<Lightmap>` on a glTF mesh | systems/material lightmap.rs, runtime/look | exists, but nothing bakes into it |
| raealism: own GI (world cache, screen probes, TLAS), path tracer planned | docs/realism.feature, branch `realism` | LT1-LT4, LT8, LT12, LT21 in progress; **LT5 and LT11 not started** |

Measured today on this Mac (Blender 5.2.1 LTS, `raea blender shot`, one 640×360 frame, 32 samples): EEVEE took 10 s
(mostly shader compilation, 420 MB peak) and Cycles 1.3 s (75 MB). Both frames were correct. The rule in BL-era docs
that Blender never places, lights or frames a raea scene still stands: the TSX is the scene.

## The licences decide the shape

| Code | Licence | What raea may do |
|---|---|---|
| Blender (whole program, EEVEE, Workbench, Grease Pencil, geometry nodes, sculpt, sims) | GPL-2.0-or-later (GPL-3 as distributed) | Run it as its own program and ship it beside raea with its source (GPL allows "mere aggregation"). A fork, a link, or a translation of its code is GPL. |
| Cycles (github.com/blender/cycles, pushed 2026-11-16) | Apache-2.0, some closures BSD-3-Clause, 3 files MIT | Copy, translate, link or ship it inside raea, with credit and NOTICE. |
| OIDN, OpenPGL (path guiding), MaterialX, LuxCore, pbrt-v4 | Apache-2.0 | Same. |
| OSL, Mitsuba 3 | BSD-3-Clause | Same. |
| Malt, appleseed | MIT | Same. |
| Goo Engine | GPL (a Blender fork) | Same as Blender. |

**One thing to fix whatever we choose:** raea's Blender bridge add-on (`sdk/blender/python`, `headless.py`) imports
`bpy` and is licensed FSL-1.1 through sdk/blender's package.json. Blender's FAQ says shared scripts that call its
Python API must be GPL. The question is contested, but the safe move is cheap: license the Python half of the bridge
GPL-2.0-or-later. It is small, it talks to raea over a socket, and the TypeScript side stays FSL.

## The options

### A. Blender as a managed tool, made to feel built in (recommended)

This is what raea already does. Deepen it so Blender's best work is one prop away:

1. **`raea render --engine cycles|eevee EDIT.tsx`** for a whole 3D composition, not just a `<BlenderShot>` layer:
   scene export, then BL38's builder, then a render, then frames into the film. What can't cross (text, splats,
   particles, WGSL shaders, 2D layers; scene.json's `left`) is composited by raea or listed. This gives a
   production-path-traced film today, at Blender's quality, while LT5 is built.
2. **Cycles as LT1's third reference.** `raea light check` compares raea against its own reference. A Cycles render
   of the same exported scene is an independent second opinion, which shows whether a difference is raea's bug or
   the reference's.
3. **Cycles bakes into `<Lightmap>`.** bake.py already bakes AO and normals. Add combined or diffuse light bakes for
   static interiors and props, so a game or film gets offline-quality bounce at zero runtime cost. This doesn't suit
   Berlin's moving sun and changing weather, which raealism handles.
4. **Geometry nodes as a component.** `<BlenderGeometry file="x.blend" group="Ivy" inputs={{ density: 3 }} />`
   evaluated headless and cached like BlenderShot (by the .blend's identity, the inputs and Blender's version), its
   mesh loaded as a model. take.py already applies modifiers, and this generalises it with inputs from TSX.
5. **Simulations baked to raea formats.** cloth.py bakes a cloth to morph targets. Rigid bodies (to keyframes),
   Mantaflow smoke and fire (to OpenVDB, for systems/volume), and hair or particles (to curves) would follow the same
   pattern. raea reads no Alembic, VDB or USD today, so each needs a reader or a conversion.
6. **Grease Pencil and stylised lines** as a `<BlenderShot>` layer (it renders already); worth a guide section.

Cost: weeks, all in code raea already owns. No new licence questions once the bridge is GPL.

### B. Bundling the official Blender binary in raea's installer

This is legal: aggregation plus a source offer, provided the bridge is GPL. But Blender is 898 MB on disk and raea.app
is 1.0 GB, so bundling would nearly double the download for something many projects never use. The
download-on-first-use that `raea setup blender` already does is the better form of the same thing, and it fits the
plugin-catalog approach (plugin-catalog-default-macos). Make the download automatic the first time a command needs
Blender, and pin the version raea tested against.

### C. Forking Blender ("raea Blender")

A fork could build headless only (`WITH_HEADLESS`), strip the UI, start faster and carry raea patches. The costs:

- It is GPL, published with its source.
- Building Blender for macOS, Windows and Linux means its precompiled-library tree, tens of GB per platform and hours
  per build.
- It means rebasing on every release, which comes roughly every four months.
- The gain over stock Blender run headless is small. Startup is already about a second, and BL36's cache makes reruns
  free.

Not worth it. Anything raea needs from Blender's code should go upstream as a patch.

### D. Linking Cycles itself into raea (raea-sys-cycles)

Cycles builds standalone (`make update && make`; a Hydra/USD delegate is optional). A Rust crate over a small C ABI
could hand it raea's Bevy world each frame: meshes, skinned poses baked on the CPU, transforms, the camera, lights,
and `StandardMaterial` mapped to a Principled BSDF graph. That gives a real path tracer on Metal, CUDA, OptiX, HIP and
oneAPI with no Blender and no GPL.

Costs:

- A large C++ dependency build per platform (OIIO, OpenEXR, Embree, OIDN, OpenPGL, optionally OSL and USD).
- Metal kernels compile at runtime, which this Mac has already shown can hang (blender-metal-lock-hang).
- raea's WGSL material hooks don't cross into Cycles.
- It duplicates LT5, and Shane rejected Solari because it wasn't ours.

This is worth doing as an offline oracle (option A.2 gets most of that without the build). As raea's shipping film
tier, it is Shane's call, not a default.

### E. Porting Cycles into raealism (recommended, and proven)

raealism's renderer is WESL on wgpu, so a Cycles kernel function's destination is WESL. Rust is only the host
side, which Bevy and systems/rt already are. The kernel is written as `ccl_device` functions in plain C++ (one
source compiled to CUDA, MSL, HIP and CPU). Most of the closures, light sampling and sampling code are pure
functions, which makes them easy to port and easy to check.

**What I built and measured (first in the session scratchpad; now in `tools/cycles-port/`, BL47):**

1. Sparse-cloned Cycles. `src/kernel` is 74,158 lines; `closure/`, `light/` and `sample/` together are 12,721.
2. Compiled the kernel headers on the CPU as plain C++ (clang++, C++20, NEON, two stub headers for TBB) and printed a
   32×32 grid of `bsdf_D<GGX>`, `bsdf_G<GGX>` (two-direction) and `fresnel_dielectric_cos` as JSON: the oracle.
3. Ported the three functions to WGSL (40 lines, Apache credit at the top) and ran them as a compute shader on the
   Mac's GPU through Deno's WebGPU (wgpu, the same GPU layer as raea).
4. Results: D worst relative error 1.21e-7, G2 2.40e-7, Fresnel 2.80e-7. That is float rounding, so the port is exact.

5. 11-22, moved into the repo as `tools/cycles-port/` (oracle.sh pins Cycles 6ea3d9bc, oracle.cpp, cycles_bsdf.wgsl,
   check.ts) and widened to 4,096 random cases and twelve outputs: GGX and Beckmann D, G2 and lambda, dielectric
   Fresnel and its average, the F82 conductor model and GGX visible-normal sampling. All pass on the M5 Pro: worst
   relative error 3e-7 to 9e-5, the sampled direction within 1.2e-5 absolute.

Scaled up, every ported function gets the same test in raea's own test suite: the C++ oracle built once by a script
from a pinned Cycles commit, and the WESL run through raea's compute path. A port that drifts fails a test, not a
render review.

Which Cycles pieces map to which raealism scenarios:

| Cycles source | What it is | raealism |
|---|---|---|
| closure/bsdf_microfacet.h | GGX and Beckmann, VNDF sampling, multiscatter energy preservation, F82-tint and generalized-Schlick Fresnel, thin film | LT5 (full materials at every bounce), LT11 (layered: clear coat, water film) |
| closure/bsdf_principled_hair_huang.h, _chiang.h | far-field hair models | LT11 hair (two-lobe cards first; Huang for the film tier) |
| closure/bssrdf.h, integrator/subsurface_random_walk.h | random-walk subsurface scattering | LT11 skin |
| closure/bsdf_sheen.h (BSD) | microflake sheen, without the velvet haze at grazing angles | LT11 cloth (realism.feature names that haze) |
| closure/bsdf_diffuse.h, bsdf_burley.h, bsdf_oren_nayar.h | diffuse, including energy-conserving Oren-Nayar | LT5 |
| light/tree.h | light tree for many lights (sampling by power and orientation) | LT6 (every light feeds the GI, emitters sampled by power) |
| light/background.h | importance-sampled environment light | LT5, LT6 |
| sample/ (Sobol-Burley, blue-noise tables) | low-discrepancy sampling | LT5, LT12 (fewer samples for the same noise) |
| integrator/guiding.h + OpenPGL (Apache) | path guiding | LT5 film tier |
| integrator/mnee.h | manifold next-event estimation (caustics through glass and water) | LT9 (glass, wet streets) |
| closure/volume*.h, integrator/shade_volume.h (null scattering, the 5.0 default) | volumes | LT9 (fog) |
| the sky texture (multiple-scattering model, new in Blender 5.0) | physical sky | Berlin's four skies |
| OIDN (Apache) | denoiser | LT19 already names OIDN for the film tier |

### F. EEVEE: read it, don't copy it

EEVEE (source/blender/draw/engines/eevee, GPL-2.0-or-later) is about 60 files built on Blender's draw manager and GPU
module. It can't be extracted, and copying it would make raea GPL. Its techniques are public (Clément Foucault's
talks, the Blender developer docs), and some overlap with raealism: horizon-scan screen-space GI, sphere and volume
light probes, virtual shadow maps, ray-traced reflections with a denoiser, froxel volumes, and the shader-compile
pipeline whose speed 5.0 improved fourfold. realism.feature already follows the hardware Lumen and GI-1.0 design,
which aims higher than EEVEE's GI. So EEVEE is a reference to read, under the vork rule: notes outside this public
repository, and raea's own code.

### G. C++-to-Rust translators (Cpp2Rust, CRUST, C2Rust, TRACTOR)

- **Cpp2Rust** (PLDI 2026, INESC-ID/IST with Google) translates a subset of C++ into safe Rust. It inserts runtime
  ownership checks through its own reference-counted pointer type. On its two test libraries it measured 2% slower on
  WOFF2 and 6× slower on Brunsli (heavy pointer arithmetic). The output is safe but not idiomatic.
- **CRUST** (NishanthSpShetty/crust, Apache-2.0) handles basic C/C++ constructs and has been dormant since 2021.
- **C2Rust** is C only. DARPA's **TRACTOR** is C only and still early: its programme manager said at NDSS 2026 that
  it is too early to name winners, and that evidence of equivalence is harder than translation.

None of these suits this job:

- The Cycles kernel has to run on the GPU, which in raea means WESL. A CPU Rust translation of `ccl_device` code
  would need a second translation anyway.
- The host side of Cycles (scene graph, device queues, BVH building) is exactly what Bevy, wgpu and systems/rt
  already do in Rust.
- Translating Blender itself (millions of lines of C, C++ and Python) is DARPA-scale, and the result would still be
  GPL, because a translation is a derived work.

What does work is option E's method: an agent ports one pure function at a time, and the original C++ checks it.
That is a translator with an equivalence check built in, and it is cheap here because the kernel's functions are
pure maths.

## Other engines around Blender

| Engine | Licence | What it is | Platforms | Worth it for raea |
|---|---|---|---|---|
| Cycles | Apache-2.0 | Blender's path tracer | CPU everywhere; Metal, CUDA/OptiX, HIP, oneAPI | Yes: port it (E), oracle (A.2) |
| EEVEE | GPL | Blender's real-time engine | Blender's GPU module (OpenGL, Vulkan, Metal) | Through BlenderShot; read for ideas |
| Workbench | GPL | Flat, matcap and clay viewport look | Same | Through BlenderShot (previews, boards) |
| Mitsuba 3 | BSD-3 | Differentiable spectral renderer (EPFL), Python | LLVM on the CPU everywhere; CUDA/OptiX on NVIDIA; no Metal GPU | **Yes, for LT18:** fit a set's materials and light to a photo by gradient descent, then carry the fitted values into raea. On a Mac it runs on the CPU, so the GPU port is the open question. |
| LuxCoreRender | Apache-2.0 | Unbiased path tracer, strong on caustics (light tracing), spectral | CPU; OpenCL and CUDA (the Mac GPU path to verify) | As a caustics reference only |
| pbrt-v4 | Apache-2.0 | The textbook renderer | CPU; CUDA/OptiX | Reference implementations to read alongside Cycles |
| Goo Engine | GPL | EEVEE fork for anime and cel shading (Dillon Goo Studios) | Blender's | Ideas for stylised looks (Sticky Feet style); through Blender only |
| Malt | MIT | Programmable NPR pipeline for Blender, GLSL | OpenGL | Ideas and permissive code for NPR passes |
| appleseed | MIT | Physically based renderer, now quiet | CPU | Low |
| Radeon ProRender | Add-on Apache-2.0; SDK binary is AMD's | AMD's renderer | Metal, Vulkan, CPU | Low (closed core) |

If the "carnage" in the request meant **Karma** (Houdini's renderer, proprietary), it renders through USD/Hydra.
Exporting raea scenes as USD (scene.json is close already) would let Cycles' Hydra delegate, Karma, RenderMan and
Arnold all render them. That is a separate, larger interchange project.

## Built (2026-11-22): Blender's renderers in a raea project, and why three.js films look real

Three library scripts, run with `raea blender run`, no Rust changes (docs/blender.feature BL42-BL44):

- `look.py` gives a scene from `raea blender open` the composition's sky (`<Environment>`'s panorama, intensity and
  rotation in raea's units), tone curve, exposure and lens, then saves it or renders a still in Cycles or EEVEE.
  Option A.1 works by hand today: `raea blender open EDIT.tsx --no-window -o DIR`, then `look.py --still`.
- `lightbake.py` is A.3: Cycles bakes each mesh's diffuse light (sky, lamps, every bounce) into a 16-bit PNG
  lightmap. The sun is subtracted so it stays live in raea, and the script prints the `<Model>`, `<Lightmap>` and
  `lightmap_exposure` TSX.
- `geonodes.py` is the script half of A.4: a .blend's geometry-node group evaluated with `--set` inputs into a .glb.

**Why other people's three.js scenes look real and raea's don't.** I read the realistic three.js films' write-ups
(the Clearwater, Dreamloop and pdoom posts, Elvar's teardown skill, the Metrarium write-up: "a physically modeled
sky, where every hour's light comes from the sun's real position", "a film-style tone curve and auto exposure").
None of them have a better renderer than raea. They light from a real sky instead of a flat ambient, balance a
strong sun against that sky, bake bounce light offline (in Blender or by hand), finish in a camera-like composite
(exposure, ACES or AgX, bloom, grain, vignette, chromatic aberration), and work from a reference picture through
long screenshot-review loops. raea's guides led with a 9,600 lux sun plus `<AmbientLight>`. That is the CG look.

Measured on a table set (concrete, wood, a chrome ball, a vase) against the same scene in Cycles, RMSE at
1280x720 with flat colours:

| raea setup | RMSE |
|---|---|
| the guides' sun + ambient | 0.154 |
| the three.js recipe in raea's own components: HDRI sky at 0.25, 45,000 lux warm sun, AgX at -0.8 EV, high AO, f/2.8 DoF, light bloom and grade | 0.074 |
| the same plus Cycles' light baked into `<Lightmap>` | 0.040 |

Textured, the same three were 0.171, 0.081 and 0.036. The recipe halves the gap to Cycles, and the bake halves it
again. That is now the guide `bevy/realism`. The remaining difference is mostly reflections: raster raea reflects
only the sky, so the chrome ball doesn't show the table, and that is LT9's job.

Gaps this found, each a scenario now:

- Scene export drops the look (environment, tone mapping, DoF, grade) and `uv_transform` and ARM maps, so look.py
  has to be given them by hand and a tiled texture bakes stretched (BL41).
- No whole-composition `raea render --engine cycles` yet (BL45), and no `<BlenderGeometry>` component (BL46).
- raea has no film grain or halation component. The three.js films use both, and Grade covers the rest.
- No scene reflections in raster (LT9), and no sub-frame motion blur.
- `Camera3d` ignores an untyped `focus` prop at run time. Focus is `<DepthOfField focal_distance>` inside the camera.
  The typecheck catches it (it caught it in the new guide), but a JS composition would silently focus at 10 m.

## Proposed next steps, in order

1. GPL the Python half of the Blender bridge (licence hygiene; small).
2. E, first slice: ~~a pinned-Cycles oracle script plus a WESL test harness~~ (tools/cycles-port, done), then port the microfacet,
   diffuse and sheen closures and the light tree as LT5's material and light foundation.
3. A.2: Cycles as an independent reference in `raea light check` for the four reference scenes.
4. A.1: `raea render --engine cycles|eevee` for whole compositions.
5. ~~A.3~~ (lightbake.py, done) and A.4: `<BlenderGeometry>` on top of geonodes.py (BL46).
6. A Mitsuba 3 spike on one LT15 photo, fitting a set's albedo and roughness and the sun's strength, before committing
   LT18 to it.

Each would become scenarios in docs/blender.feature (A) or docs/realism.feature (E, Mitsuba) before any work.

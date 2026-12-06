@spec
Feature: Light baked by raea: bounce light into lightmaps on raea's own ray tracer, no Blender
  Shane, 2026-11-23, while a test agent built the atelier scene (an architect's loft, every object modeled in raea)
  and baked its bounce light through Blender: "worth researching how we could do baking of bounce lights without
  blender and in raea", then "write in a spec and have another subagent buidl all 5".

  Why: the realism recipe (sdk/guides/craft/bevy/realism.md, docs/blender-research.md) halves the gap to Cycles with a
  sky, a balanced sun and a lens finish, and halves it again with bounce light baked into <Lightmap> (RMSE against
  Cycles 0.154 -> 0.081 -> 0.040 on the test set). Today that bake is Cycles through `raea blender open` + look.py +
  lightbake.py. It costs a Blender install, an export round trip that drops things (the atelier agent found
  `raea blender open` losing the export's meshes/ folder), lightmaps only on a glTF <Model> (so the baked set is one
  model, and `scene lint` and the review see one part), and a lit scene that isn't quite the scene raea draws.

  Blender stays what it is good at for raea: geometry steps (bevel, boolean, remesh, UV, geometry nodes) and Cycles as
  the reference the bake is measured against. Light is computed by raea.

  The model this file sets:
    1. A bake is a pure function of what it's asked: the static parts (their geometry, materials and placement), the
       sky, the lights it carries and the settings. It is kept in the composition's asset store under that key, as
       systems/bake keeps physics bakes (docs: systems/bake/src/lib.rs), so a render, a `render --at` and a play read
       the same bytes and nothing is baked twice.
    2. What is baked is the light that bounces: the sky, emissive surfaces and the lights marked baked, through every
       bounce, plus the sun's bounce. The sun's direct light stays live (as lightbake.py subtracts it), so anything
       that moves still casts its shadow and is lit as before.
    3. It runs on wgpu ray queries (Metal on Apple silicon's ray hardware, Vulkan, DX12), over a BLAS and TLAS the bake
       builds from the meshes raea draws, not systems/rt's (BK3 says why). Every OS raea ships on; never Mac-only. A
       device without ray queries is told so, with the reason, and the composition renders unbaked.
    4. Shading is Cycles', from tools/cycles-port (each function held to Cycles' own output), so the bake and the
       reference agree by construction, and LT5's path tracer (docs/realism.feature) reuses the same kernel.
    5. It lights raea's own meshes (Mesh3d, solids, raea/room) directly, as well as a <Model>'s, with no export.

  Background:
    Given systems/rt (raea-sys-rt): BLAS per mesh from Bevy's own buffers, a TLAS of visible opaque instances,
      glass left out so sky and sun reach through windows; its traced AO, raealism's world probes and cache (LT2, LT3)
    And raea-sys-lighttrace, the kernel of BK3, split from the bake so systems/rt and LT5's path tracer can build on it
    And tools/cycles-port/cycles_bsdf.wgsl: GGX/Beckmann D, G2, Fresnel, F82 conductors, VNDF sampling, passing against
      Cycles on an M5 Pro; diffuse and energy-conserving Oren-Nayar next
    And <Lightmap> (sdk/render/src/bevy3d/lightmap.tsx, systems/material lightmap.rs): Bevy's lightmap on a <Model>'s
      glTF meshes by name, sampled by the mesh's second UVs, scaled by its material's lightmap_exposure
    And lightbake.py (sdk/guides/craft/bevy/blender/): Cycles' DIFFUSE bake per mesh into a 16-bit PNG, smart-project
      lightmap UVs, sun subtracted, edges smoothed; the reference this file measures against
    And Godot 4's LightmapGI (MIT) as the design to learn from: xatlas UVs, texels rasterized in lightmap space, a GPU
      ray tracer, a denoiser, dilation; Unity's progressive lightmapper and Cycles' own bake as the other two

  Rule: the bar (BK0)

    @done
    Scenario: BK0. The bake's test set, its references and its numbers
      Given the plan
        | crate              | file                                 | lines | job                                                                 |
        | raea-app-lightbake | apps/lightbake/src/lib.rs            | 220   | `raea make bake light EDIT.tsx [--composition ID] [--samples N] [--compare DIR]`: bake, then report |
        | raea-app-lightbake | apps/lightbake/src/compare.rs        | 220   | the same set's Cycles bake (lightbake.py) and Cycles still (look.py --engine cycles) beside raea's: stops and RMSE per mesh and per frame, time, memory |
        | raea-app-lightbake | apps/lightbake/sets.json             | 40    | the test set: blender-research's table set, a Cornell box, a sunlit room with one window, the atelier's static set |
      Then each set has a Cycles reference at 1024 samples: its lightmaps and a still from a fixed camera
      And `raea make bake light --compare DIR` writes DIR/report.json and a table: for each set, raea's bake against Cycles'
        bake (mean and worst-tile stops per mesh) and raea's frame against the Cycles still (RMSE, as blender-research
        measured), bake time and peak memory
      And the bar is: the frame with raea's bake within 0.045 RMSE of Cycles on the table set (lightbake.py gives
        0.040), no mesh off by more than a third of a stop on average, in under a quarter of lightbake.py's time
      And the numbers before any BK step lands are recorded in this file, as LT1's are in docs/realism.feature
      And built 11-23: `raea make bake light --compare DIR` (apps/lightbake), the sets in apps/lightbake/sets.json, their
        compositions in bench/bake/ (each set's -cycles composition draws lightbake.py's maps from media/baked/). The
        atelier is listed but has no reference yet: its Manifold solids stop `raea blender open`, so it joins at BK5
        with its own tools/bake.sh bake as the comparison
      And measured 11-23 on the M5 Pro, before any bake code: Cycles at 1024 samples (look.py's still at 1280x720,
        lightbake.py at the set's texels a metre), each raea frame against the Cycles still
        | set     | frame                  | RMSE   | mean stops | worst tile | lightbake.py  | the still     |
        | table   | raea, unbaked          | 0.0964 | 0.355      | 3.10       | 242 s, 851 MB | 139 s, 1.8 GB |
        | table   | raea, Cycles' maps     | 0.0445 | 0.090      | 1.97       |               |               |
        | cornell | raea, unbaked          | 0.7075 | 5.449      | 8.64       | 235 s, 328 MB | 272 s, 1.7 GB |
        | cornell | raea, Cycles' maps     | 0.0758 | 0.140      | 1.00       |               |               |
        | window  | raea, unbaked          | 0.1884 | 1.210      | 3.32       | 126 s, 767 MB | 506 s, 2.1 GB |
        | window  | raea, Cycles' maps     | 0.1446 | 1.121      | 3.02       |               |               |
      And what they say: on the table set, Cycles' maps take raea from 0.096 to 0.045, as blender-research's 0.154 ->
        0.040 did. Today's unbaked frame is nearer Cycles than the guide's sun + ambient was, but its shaded floor is
        darker (39/255 from the sky alone, against the guide's 0.61). The table's worst tile with the maps is the chrome
        ball, which raster raea draws reflecting only the sky (LT9's). The bar's time is a quarter of 242 s: 60 s
        for the table set. The Cornell box, lit only by its emissive panel, is black in raster raea and within 0.076
        of Cycles with the maps: emissives and colour bleeding carry. The window room is not near Cycles even with
        Cycles' own maps: lightbake.py's maps are cooler than the light in Cycles' still (walls facing the window come
        out neutral where the still is orange), and neither raea's <Environment> (0.151 with it at 0) nor
        lightbake.py's indirect clamp (0.145 with --clamp 0) explains it. Until that is found, the window room's
        frame numbers aren't a bar; BK5's per-mesh numbers on it (map_stops, texel for texel on lightbake.py's UVs)
        don't go through the tone curve and still count

  Rule: the five parts (BK1-BK5)

    @needs:BK0
    @done
    Scenario: BK1. Lightmap UVs for every static mesh
      Given the plan
        | crate               | file                              | lines | job                                                                 |
        | raea-sys-weathering | systems/weathering/src/lib.rs     | 265   | `layout(glb, request)`: charts.rs's atlas alone, no causes traced: the model with TEXCOORD_1, the atlas's size and density, every texel's point |
        | raea-sys-weathering | systems/weathering/src/tests.rs   | 351   | a layout alone is the bake's atlas, byte for byte |
      Then every mesh a bake covers gets non-overlapping second UVs, charts at least 2 texels apart at its resolution
      And its texel density follows its world area (a 6 m wall and a 6 cm stapler at the same texels a metre, capped
        by `texels` and a per-bake atlas size), so nothing is stretched or wasted
      And the UVs are a pure function of the mesh: the same mesh gives the same atlas, cached with the bake
      And thin and degenerate triangles are measured: a chart under a texel is merged or flagged, never left unlit
      And one second UV set serves the lightmap and raea/wear's cause maps (Shane, 11-23: the bake works with the wear
        SDK): systems/weathering (docs/wear.feature WR1) already lays TEXCOORD_1 out for its cause maps and refuses a
        material that reads it, so a second atlas would collide. The light bake lays its maps over weathering's atlas,
        `raea_sys_atlas::layout` (in raea-sys-weathering when BK1 landed; split out at BK2), with the request `raea make wear bake` takes: given the wear bake's own request, it
        is the wear bake's atlas byte for byte (the test says so); a light-only bake asks {env: {density: texels,
        max_side}}
      And built 11-23 after measuring the two on the test set: xatlas (MIT, vendored and built through cc, a map per
        mesh at 64 texels a metre, 1024 a side, padding 2) against weathering's charts.rs (planar charts within 15
        degrees, joined and folded by merge.rs, shelf-packed into one atlas with a 1-texel gutter each side, triangles
        shut inside a closed shell given no texels), both at 64 texels a metre over each set's world triangles
        | set     | layout      | islands | texels | used  | seam texels | stretch | no texels | time    |
        | table   | weathering  | 196     | 2.06 M | 73.8% | 28 428      | 0.000   | 110       | 13 ms   |
        | table   | xatlas      | 54      | 1.20 M | 69.2% | 19 494      | 0.011   | 0         | 69 ms   |
        | window  | weathering  | 61      | 1.32 M | 75.1% | 31 368      | 0.000   | 23        | 7 ms    |
        | window  | xatlas      | 72      | 1.22 M | 85.5% | 37 544      | 0.008   | 0         | 24 ms   |
        | atelier | weathering  | 15 642  | 7.45 M | 51.1% | 545 675     | 0.021   | 38 030    | 1.6 s   |
        | atelier | xatlas      | 28 913  | 7.90 M | 51.0% | 707 545     | 0.042   | 29 426    | 255 s   |
        (islands: groups of triangles joined in the UVs; texels: the maps' area; used: the share on a surface; seam
        texels: the islands' outlines; stretch: each triangle's texels a square metre against the layout's density,
        area-weighted mean |log2|; no texels: hidden triangles, and for weathering also the details folded onto the
        chart they sit on, which read its texels; for xatlas the triangles its fit shrank under a texel)
      And what they say: on the atelier, the one real set, weathering's charts are 160 times faster, with half the
        islands, 23% less seam and half the stretch at the same use, and xatlas's 255 s for UVs alone would spend the
        bar's whole 60 s four times over. xatlas is a little better on the small sets (the table's ball and vase are
        curved, the window room packs to 85%). Weathering's charts are the atlas; the xatlas vendoring went
      And a model whose material already reads TEXCOORD_1 is refused with the reason, as WR1 refuses it (a model
        lightbake.py baked); keeping a model's own second UVs is BK5's question, and the bake keys of `raea make wear bake`
        don't change (weathering's bytes are the same)

    @needs:BK1
    @done
    Scenario: BK2. Each texel's place in the world
      Given the plan
        | crate              | file                                 | lines | job                                                                 |
        | raea-sys-atlas     | systems/atlas/src/lib.rs             | 130   | the atlas both bakes share, split out of raea-sys-weathering (it was at 1999 of 2000 lines and a system may build only on a facility): Ask, layout() |
        | raea-sys-atlas     | systems/atlas/src/scene.rs           | 323   | moved from raea-sys-weathering as it was                            |
        | raea-sys-atlas     | systems/atlas/src/charts.rs          | 436   | moved                                                               |
        | raea-sys-atlas     | systems/atlas/src/merge.rs           | 193   | moved                                                               |
        | raea-sys-atlas     | systems/atlas/src/rays.rs            | 80    | the hidden-triangle step and the samples, moved from weathering's rays.rs |
        | raea-sys-lightbake | systems/lightbake/src/lib.rs         | 20    | the crate: the bake over raea/wear's atlas                          |
        | raea-sys-lightbake | systems/lightbake/src/texels.rs      | 160   | the layout's texels (BK1: weathering's world point, normal and triangle under each, an edge band of 0.75 of a texel) with their ray origins; the inside test; the model's world triangles |
        | raea-sys-lightbake | systems/lightbake/src/texels/tests.rs | 160  | a slab with a block sunk in it and a box set on it by its node: points on the surface, the sunk part marked, the open not; the same texels twice; a worn model's request gives its wear atlas; the measured run |
      Then each mesh's atlas has, per texel, its world position, shading normal and whether it is covered, read from
        BK1's layout (charts.rs already rasterizes every triangle in its chart, a triangle under a texel included,
        and fills the edge band), not rasterized a second time
      And a texel whose position is inside other geometry (a table leg's foot in the floor, a wall's end inside the
        next wall) is found by a short ray test and marked, so it neither goes black nor leaks light into the bake
      And positions are offset along the normal by a scale-aware epsilon, so the trace never hits its own surface
      And built 11-23: `raea_sys_lightbake::texels::texels(glb, request)` lays the model out (BK1's layout, raea_sys_atlas::laid; the
        light-only request is `request(texels, max_side)`, a worn model passes its wear bake's), takes
        the model's world triangles as the parry3d BVH the atlas was laid out over, moves each point
        off its surface by 1e-6 of the model's size or farthest coordinate (at least a micron; 1e-5 and 10 until BK3 found
        what it costs), and casts 16
        cosine-weighted rays from each: a texel is inside when at least half its rays meet a back face and more meet
        back faces than front ones (a floor that is one plane is met from below one way and not at all the other).
        CPU and rayon for now, as weathering's own rays; BK3's GPU pass may take the test over
      And raea-sys-atlas (a facility) now holds the atlas, out of raea-sys-weathering, so the light bake builds on it
        and not sideways on another system: weathering's bakes are the same bytes and keys after the move (the table
        and window sets baked before and after, 12 files equal), and its 11 tests pass
      And BK2 landed with a leak, found by BK3's glowing box and fixed 11-23: a chart's edge band takes its points from
        the edge itself, so an origin on a floor's edge was in the plane of the wall standing on it and half its rays
        left a closed room (408 of the box's 1944 texels read 1.16 for 2.0: a dark line along every joint). Its tests
        had left a strip along the contact lines out of their checks. Each origin is now four offsets in from its
        triangle's edges, moved half a texel at most (a needle narrower than that would send it to its far end), and
        the box's edge texels read 2.015. The triangles come from raea_sys_atlas::laid, numbered as the texels number
        them; the layout's model is no longer read back
      And measured 11-23 at 64 texels a metre, debug build on the M5 Pro (BK1's layout included in both times), after
        the fix; the atelier's row is from before it
        | set     | atlas     | texels    | inside           | offset   | layout | with texels |
        | table   | 2048x1008 | 1 549 350 | 8 772 (0.57%)    | 0.17 mm  | 0.27 s | 3.1 s       |
        | cornell | 1024x296  | 232 060   | 19 372 (8.4%)    | 0.04 mm  | 0.05 s | 0.7 s       |
        | window  | 2048x644  | 979 867   | 99 153 (10.1%)   | 0.08 mm  | 0.16 s | 2.7 s       |
        | atelier | 4096x1820 | 4 136 248 | 200 649 (4.9%)   | 0.15 mm  | 41 s   | 70 s        |
      And what they say: what's marked is what overlaps. In the window room it is the band where each wall box runs
        into the next wall, the floor and the ceiling, the floor under the sofa's and table's feet, and the walls
        behind the window's piers. Those are a tenth of its texels, which would have gone black or leaked the outside
        in. The texel step costs seconds in a debug build. The atelier's layout takes 41 s in debug against 1.6 s in
        a release raea (BK1), so the bar's 60 s is the trace's to spend

    @needs:BK2
    Scenario: BK3. The light that bounces, traced on raea's ray tracer
      Given the plan
        | crate              | file                                 | lines | job                                                                 |
        | raea-sys-lightbake | systems/lightbake/src/trace_tests.rs | 240   | a white furnace, a wall's form factor, a glowing box, a red wall's bleed, the sun at a texel and at a hit, a panorama's direction, a ray straight up, a textured floor, the same bytes twice; the measured run |
        | raea-sys-lightbake | systems/lightbake/src/own.rs         | 185   | a model read on its own second UVs (a map a mesh, as lightbake.py lays them): its world triangles, base colour and textures, and each map's texels |
        | raea-sys-lightbake | systems/lightbake/src/own/tests.rs   | 150   | its texels on a known quad; the ignored run against a Cycles bake of the same .glb |
        | raea-sys-lighttrace | systems/lighttrace/src/wgsl/diffuse.wgsl | 40 | the diffuse BSDF and the paths' random numbers, a module systems/rt and LT5's path tracer can include as it is |
        | raea-sys-lighttrace | systems/lighttrace/src/glossy.rs   | 130   | GGX on the CPU (Cycles'), and the table of a rough lobe's albedo the kernel reads |
        | raea-sys-lighttrace | systems/lighttrace/src/wgsl/glossy.wgsl | 130 | a metal's and a dielectric's layers over Lambert: weights, evaluation, sampling |
        | raea-sys-lighttrace | systems/lighttrace/src/tests.rs   | 130   | white surfaces keep all their light; the sun and a panel off a floor against a CPU sum |
        | raea-sys-lighttrace | systems/lighttrace/src/lib.rs       | 265   | the passes: dispatch per atlas, samples accumulated over passes, progress, cancel |
        | raea-sys-lighttrace | systems/lighttrace/src/wgsl/trace.wgsl | 250   | per texel: cosine-weighted paths against the bake's own TLAS; the sky from the composition's <Environment>, emissives, baked lights; Russian roulette; Cycles' BSDFs from cycles-port at each bounce |
      Then each texel integrates the incoming diffuse light over its hemisphere along paths of up to `bounces`
        (default 4) through a BLAS and TLAS the bake builds itself from the meshes raea draws, by the wgpu ray queries
        systems/rt uses. (Not rt's own: a bake runs offline, before any frame, with no Bevy render world to hold them,
        and over rt its tests would be a cold engine build. What is shared is the WGSL, not the structures), the materials at each hit being the composition's
        StandardMaterials (base colour, its texture, roughness, metallic, emissive) as the raster reads them
      And the colour that bounces is the albedo raea draws at the hit, extensions included: ProceduralExtension's
        patterns (systems/procmat, its dust, dirt and edges), WearExtension (systems/wear) and raea/wear's recipes over
        the cause maps (sdk/wear), so a grimy brick wall bounces grimy brick. The kernel evaluates them from one WGSL
        module shared with the raster, not a copy (Shane, 11-23); Blender's export drops these materials, so this is
        a bake Cycles' round trip can't make
      And what a module must take as arguments to be shared, read from the three sources 11-23 (nothing built): a
        compute kernel has no screen derivatives, no implicit-level texture reads and no eye
        | what the raster uses                             | where                                 | what the kernel gives                                    |
        | fwidth of the normal over the position's (edges) | procmat.wesl, worn.ts                 | the turn of the triangle's vertex normals over its edges |
        | fwidth of the plane, fading fine threads         | procmat.wesl (fabric, brushed)        | the hit's texel size                                     |
        | a pixel's size (cracks no thinner than one)      | sdk/wear index.ts, wear_geo's px      | the hit's texel size                                     |
        | textureSample of the four cause maps             | sdk/wear causes.ts                    | textureSampleLevel, level 0                              |
        | the eye, for the parallax behind lost render     | sdk/wear causes.ts, wear_geo          | the normal (no parallax: a bounce has no one eye)        |
        | metallic, which the marks also change            | worn.ts; iron, zinc, copper, brass    | the bounce is base colour x (1 - metallic)               |
        | u_NAME(), tex_NAME, samp_NAME, from the hook     | systems/shader's module()             | the same names over the kernel's own bindings            |
      And systems/procmat's module is written as systems/procmat/src/drawn.wesl, not compiled or used yet; procmat.wesl
        takes it, its own copy deleted, in the commit that builds it, with a frame before and after held to the same
        bytes (fabric and brushed to one step of 8 bits: their scale moves outside the derivative). WearExtension and raea/wear are text made in TypeScript (worn.ts, sdk/wear), so the kernel gets theirs
        from the composition's material, not from a file
      And the atelier's static set is traced and held to the Cycles bake its own agent made of it (lightbake.py; the
        eighth bake read 11-23: 202 meshes of one primitive, 699 902 triangles, 198 maps of 128-1024 a side), as soon as
        the trace can: each mesh's map against Cycles' by map_stops, with its time and memory. Its light is a panorama (strength
        0.366, rotation 2.449 in the blend its bake used), one sun and no lamps
      And measured 11-23 on the M5 Pro, in progress: own.rs reads the .glb on its own second UVs, the .glb's positions
        and second UVs being equal in every bake compared. Cycles 512 samples, 56 texels a metre, smooth 2; the trace
        1024 samples, 4 bounces, with no fitted gain; 2 358 922 texels of 198 meshes, the same in every row. "biased" is
        meshes whose mean signed error is over 1/3 stop; light is total over total. Rows 1-4 and 6 bake the scene with
        every material plain diffuse (base colour x (1 - metallic)), unclamped, in a scratch copy, so the trace and
        Cycles differ only in the tracing
        | compared                                              | mean stops | bias   | light | over 1/3 | biased |
        | noise: Cycles / Cycles, another seed                  | 0.161      | -0.001 | 1.000 | 54       | 2      |
        | Cycles' clamp 3 / no clamp                            | 0.017      | -0.017 | 0.963 | 5        | 5      |
        | materials: Cycles diffuse-only / real, no clamp       | 0.284      | -0.272 | 0.863 | 132      | 128    |
        | trace / Cycles, diffuse-only, no clamp                | 0.218      | -0.064 | 0.994 | 94       | 46     |
        | trace / Cycles, real materials, no clamp              | 0.389      | -0.336 | 0.857 | 157      | 140    |
        | trace / the atelier's own bake (clamp 3)              | 0.384      | -0.319 | 0.889 | 155      | 135    |
      And what they say: on matched materials the trace's total light is within 0.6% of Cycles' and the floor, deck,
        walls and door are within 0.02 stops at the median. 14% of the light is the metals' and speculars' bounces, so
        GGX and F82 were needed (built, below). The 46 "biased" meshes are not an
        error of the trace's, except 5 of them (4 the footprint's, bench_strips the offset's): that count is by mean log error on smoothed maps and it drops texels
        where one side is 0. By each mesh's total light, zeros counted and no smoothing, 8 of 198 are over 1/3 stop (Cycles
        against itself, smoothed: 1, and 95% of meshes within 0.05). Time: the trace 17-25 s, 10 s at 256 samples and
        119 s at 4096, peak 1.2 GB, setup 70-200 s in a debug build; Cycles' diffuse-only bake 5m33s, 2.7 GB, the
        atelier's own 5m36s, 3.4 GB for its whole script
      And the 8, by the trace's light over Cycles': 4 are the footprint. The trace starts every ray at the texel's
        centre, and Cycles jitters its samples over the texel; on 30 mm texels a sheet's 6 mm ledge is all or nothing.
        Traced 8x8 points a texel and averaged, over the same texels: bench_stock 0.333 -> 0.960, bench_mat 1.333 ->
        1.006, dt_ledge 1.291 -> 0.997, dt_rule 0.765 -> 1.068; bench_strips only 0.616 -> 0.679 (the offset, below). Built after it:
        a texel starts from the open ones of 16 points over its footprint (on its triangle, clear of its edges, not
        inside other geometry, as BK2's rays judge them), so a partly buried texel is lit by what can be seen of it. A texel
        under a sheet's edge, three quarters of it covered, reads 0.2495 for 0.249 where its centre alone reads 0; one
        three quarters inside a block reads 0.52 from its open quarter
      And 3 are the reference's (mug_coffee, books_5 and tower_base): Cycles' adaptive sampling (on by default, threshold 0.01; lightbake.py doesn't turn
        it off) stops a dark pocket's pixel before it has seen the light, so a cup or a shelf's back bakes too dark. With
        it off (1024 samples, the same meshes, raw floats): mug_coffee 1.94 -> 1.012, books_5 1.279 -> 1.021, meet_tea
        1.216 -> 1.030, tower_base 1.183 -> 1.040, books_0 1.199 -> 1.072. Neither the sun's subtraction nor the PNGs'
        16-bit clipping (0.92-1.05 of the raw floats) nor the sheets' gaps (a fixture of sheets 0.05-5 mm apart: both
        black at 0.2 mm) explain it. BK0's own references were baked the same way
      And against the honest reference, measured 11-23 with jittered starts, a release build: Cycles' diffuse-only atelier
        with adaptive sampling off, unsmoothed, unclamped, 512 samples, raw floats (12m49s against 3m55s with it on, the
        same scene), by each mesh's total light, zeros counted; the trace 1024 samples, 4 bounces. (Cycles' own second
        seed, smoothed, is over 1/3 stop on 1 of 198.) The atelier's own bakes were made with adaptive sampling on
        | a texel's samples start from                      | over 1/3 stop | over 1/10 | total light |
        | the open part of it (what the bake does)          | 3 of 198      | 21        | 0.997       |
        | all of it, buried points too (as Cycles averages) | 1 of 198      | 10        | 0.993       |
        | the open part, at the offset below                | 1 of 198      | 15        | 1.000       |
        | all of it, at the offset below                    | 0 of 198      | 5         | 0.995       |
        They differ where a texel is partly buried: Cycles' average counts the dark inside, so it bakes such a texel darker
        than what can be seen of it; the bake keeps the open part. Left, over the whole footprint: bench_stock 1.188,
        site_base, site_contours, house_base and house_roof about 1.10, bench_strips 1.068; not explained
      And the offset was bench_strips: rays started 1e-5 of the model's size off a surface, 0.15 mm in the atelier, whose
        strips are stacked 0.2 mm apart, so a ray had 0.05 mm of each gap and the sun's first half millimetre in it was
        lost. By offset (bench_strips, lamp_shade_in, dt_tape; whole footprint, over Cycles'): 0.15 mm 0.558, 1.376,
        0.865; 50 microns 0.638, 1.117, 0.954; 20 1.007, 1.049, 0.980; 10 1.063, 1.022, 0.989; 2 1.059, 1.002, 0.997. It is
        1e-6 now. No ray off a tilted plane meets it, from the texel or from a bounce, down to 3e-7 of its distance from
        the origin (1 m to 5 km); the first do at 1e-7, on Metal. Vulkan and DX12 haven't run it. A fixed 0.1 mm under a
        40 km floor does meet it (0.8% of the light lost)
      And the times: setup in release, the atelier's own .glb 12.8 s to read and lay out, 2 992 000 texels on
        its own UVs, and 16.7 s to trace 1024 samples, peak 1.5 GB. On the atlas bake of BK2 (64 texels a metre): the table
        set 0.85 s with its texels, 0.84 s to trace 512 samples (1.5 M texels), and the atelier 19.9 s and 8.5 s (4.3 M texels).
        Other sessions were rendering. The bar is 60 s on the table set, all in: not yet timed with reading,
        cleaning (BK4) and writing in it. The 16-ray probe on the CPU is fast enough there, and 20 of the atelier's 28 s
      And each bounce goes on by the surface's glossy layers over Lambert, as Cycles' Principled does: a metal (GGX, F82
        with a white tint) and a dielectric of IOR 1.5 at Specular 0.5, what a rough lobe loses given back from a table
        glossy.rs makes. GGX, its sampling and the Fresnels are Cycles' formulas (bsdf_microfacet.h, bsdf_util.h,
        mapping.h at 6ea3d9bcd81a: BSD-3-Clause, in NOTICE, not Apache-2.0), written in systems/lighttrace until
        tools/cycles-port is on main and then swapped for its functions; three cases of its oracle are copied into the
        tests (D, G, lambda, the visible-normal sample). Filter glossy is Cycles' default 1: after a texel's diffuse turn a
        lobe's alpha is at least 0.41. Held to a CPU sum: the sun off five surfaces within 0.03%, a panel found by the
        paths' own turns within 0.6%, white surfaces keep 0.997-0.9998 of their light
      And against Cycles' real materials, adaptive sampling off (unclamped, unsmoothed, 512 samples, 15m02s, peak 2.7 GB;
        all 202 materials MULTI_GGX, IOR 1.5, Specular 0.5), the trace 1024 samples, 4 bounces, by each mesh's total light
        | the trace                                         | over 1/3 stop | over 1/10 | total light | time   |
        | Lambert only, the whole of a texel                | 108 of 198    | 190       | 0.858       | 20.3 s |
        | glossy layers, the whole of a texel               | 0 of 198      | 5         | 0.997       | 22.1 s |
        | glossy layers, its open part (what the bake does) | 1 of 198      | 16        | 1.002       | 18.1 s |
        Off most over the whole: bench_stock 1.166 and the dim house, site and roof models 1.08-1.10, not explained; over
        the open part: meet_sheet_0 1.325. (Other sessions' renders ran beside these.)
      And where the energy table is read is ours: at the blurred alpha, so a blurred lobe keeps its light; Cycles reads it at
        the material's own alpha, before the blur. Measured, the trace's light over Cycles' for ours, then Cycles' way:
        all meshes 0.9972, 0.9952; the 36 with any metal 1.0021, 1.0002; the 17 of metallic 0.5 and over 0.9997, 0.9974.
        Cycles' way is darker by at most 3.4% on one mesh (mug_coffee); the mean error a mesh is 0.0177 and 0.0175 stops
      And trace() refuses a texel without the samples asked for, or light that isn't finite
      And a picture a material reads that isn't there is refused by lightbake.py and look.py before they write (Cycles draws
        it magenta and bounces it: a first reference made from a copy without its textures was 6 times too bright and is
        discarded). They also have --no-adaptive, not the default. Both files are another lane's, not on main
      And the trace's own indirect clamp is gone: at 3 it kept 0.869 of Cycles' light at the same clamp where unclamped
        it keeps 0.994 (Cycles' own clamp keeps 0.963), so it was not Cycles' clamp. A bake is unclamped
      And a ray straight up gave a non-finite value on Metal (a panorama's longitude, atan2(0, 0)), one texel of the
        atelier at 1024 samples; a test casts 134 million of them
      And that comparison is read knowing what the reference is: Cycles' own materials as the .glb has them, not raea's
        drawn ones (the export drops uv_transform, _arm maps and tints; 39 materials are metal, which Cycles reflects
        and Lambert here doesn't); clamped at 3, smoothed twice, its maps' light only where Cycles has some. Cycles'
        map times its scale is the mean incoming light, as the trace's is, so the two are compared with no fitted gain
      And a <ShaderExtension> a user wrote can't run in the kernel in general (its hook reads Bevy's PbrInput, the view
        and its own textures): it bounces its base colour, and `raea make bake light` names each material it did that for
      And raea/wear's caused wear (touch, edges, cavity, run-off's stains and deposits, sun fade, soot, crumbling, age and
        neglect) comes from the baked cause maps and the scene's settings, the same every frame, and bounces as any other
        albedo does. Only its per-frame layer over that (wx: wet, snow, storm, ice; season: damp, dust, leaves, melt) is
        not the surface's own, and the bake bounces it at the values the composition gives; with no weather given it
        bakes dry (decided 11-23; BK5's key)
      # Considered and not taken 11-23: drawing each material into the atlas in texture space, which would give a user's
      # shader too but needs a Bevy render in the bake.
      And the bounce matches the frame: the season's values are those wearShader draws, so "dry" is wx all 0 with the
        season as drawn (with no weather given that is day 172, whose dust is 0.595, kept in the bake; decided 11-23)
      And the sky is the composition's <Environment> panorama at its intensity and rotation; emissive surfaces light
        the set; the sun's direct light is left out at the first hit and kept at every later bounce (so a sunlit floor
        lights the ceiling), and a light marked `bake` is carried whole
      And samples accumulate over passes (`samples`, default 512 a texel), a pass small enough that the window and the
        machine stay responsive, with progress printed and a stall guard's line each pass
      And a white furnace (a white set under a white sky) converges to the sky's value at every texel, within 1%
      And the same request on the same machine gives the same bytes (fixed seeds per texel and pass)
      And a device without ray queries is refused with its name and backend, and any GPU error is the bake's error:
        never a black map kept as light (the first kernel failed to compile on Metal and came back as zeros)
      And in progress, 11-23: the trace of a constant sky, emissive triangles and an albedo a triangle, Lambert (written
        here: cycles-port isn't on main). A white furnace reads the sky at all 2834 open texels; a 40 m black wall's
        shadow is its form factor within 0.002 at 0.5, 1, 2 and 4 m; a closed box glowing 1 with an albedo of a half
        reads 2.004 for 2; breaking the cosine, the offset, the roulette, its weight, the emission or their order each
        fails one of them. Only Metal has run it. At 512 samples and 4 bounces, every surface 0.7 grey under a white
        sky, the trace alone takes 0.8 s on the table set, 0.3 s on the Cornell box and 0.9 s on the window room
        (M5 Pro; linear in samples, 5.6 s at 4096). Built since: the panorama
        with its strength and rotation, the sun at later hits by shadow rays and out at the first, base colour textures.
        Not built: baked lights, and the albedo raea draws under procmat, wear and sdk/wear; a metallic-roughness texture
        (a material's factors only) and smooth normals at a hit (the triangle's own)

    @needs:BK3
    Scenario: BK4. A clean map: denoised, dilated, no seams
      Given the plan
        | crate              | file                                 | lines | job                                                                 |
        | raea-sys-lightbake | systems/lightbake/src/clean.rs       | 220   | denoise guided by normal and position, dilation past chart edges, seam texels averaged, 16-bit out |
        | raea-sys-lightbake | systems/lightbake/src/clean.wgsl     | 120   | the edge-aware filter (a-trous on normal, position and chart), as Godot's JNLM does it |
      Then the noise at 512 samples a texel is filtered without blurring across a crease, a chart edge or a contact
        shadow (the filter's weights from normal, position and chart id)
      And every chart is dilated by its padding, so bilinear and mip sampling never reads an empty texel
      And texels that meet across a UV seam are made equal, so a seam never shows as a line in the frame
      And the map is 16-bit HDR (KTX2, which Bevy reads, or 16-bit PNG as lightbake.py writes), with the exposure
        that puts it at raea's brightness, as lightbake.py's lightmap_exposure does
      And Open Image Denoise (Apache-2.0) may replace the filter where it is installed; the built-in filter is the
        default on every OS

    @needs:BK4
    Scenario: BK5. A bake in a composition: <LightBake> and `raea make bake light`
      Given the plan
        | crate              | file                                 | lines | job                                                                 |
        | raea-sys-lightbake | systems/lightbake/src/lib.rs         | 200   | the bake as a pure function of its request, kept in the asset store by key; the native call |
        | raea-sys-lightbake | systems/lightbake/src/apply.rs       | 160   | each baked mesh's lightmap and second UVs on raea's own Mesh3d and on a <Model>'s meshes |
        | @raea/render       | sdk/render/src/bevy3d/lightbake.tsx  | 120   | <LightBake samples bounces texels> around the static parts it bakes; re-exported from raea/3d |
      Then `<LightBake>` around a composition's static parts bakes them on the first frame a render, a play or a
        `render --at` needs it, and every later frame and run reads the kept bake
      And the BLAS come from the composition's own mesh data (Mesh3d, solids and room parts with their transforms, a
        <Model>'s meshes), never from a re-export
      And it lights raea's own Mesh3d, solids and raea/room parts in place, as well as a <Model>'s meshes, so the
        parts stay parts: `raea scene lint`, `raea render --review` and `raea make` see each one, not one baked model
      And the key holds each worn material's wear settings (age: years, soot, upkeep), its cause maps and its weather
        and season values (wx, season), so each combination bakes once, when it's first used, and is kept; with no
        weather given it bakes dry (wx 0, the season as wearShader draws it)
      And a weather or season animated over the shot bakes once, at its values on the composition's first frame with the
        <LightBake> in it, whichever frame is rendered first (so `render --at` and a full render read one bake and a
        frame has one look); it isn't refused and isn't baked each frame, and the bake's report and `raea make bake light`
        name the values used and say the weather moves over the shot (decided 11-23)
      # Not built, a later scenario: two bakes, at the start and the end of a weather change, mixed by its uniform.
      And a change to a static part, a material, the sky or a setting changes the key and bakes again; a change to
        anything outside <LightBake> (the camera, a moving part, the sun's direct light) doesn't
      And `raea make bake light EDIT.tsx` bakes ahead of a render and says what it baked (meshes, texels, samples, time)
      And `raea guide bevy/lights` gets a "Baked light" section that puts <LightBake> first, with lightbake.py kept as
        the Cycles reference to compare against; the realism guide's bake step points to it once that guide lands
      And on BK0's test set, a composition with <LightBake> meets the bar, and the atelier's static set bakes in raea
        with its Blender bake as the comparison
      And the test set gains a worn set: the table set's parts under ProceduralExtension and WearExtension materials
        with their cause maps, its frame measured against raea's own frame of the same parts with the bounce read from
        the drawn albedo (its Cycles reference stays flat-colour, since the export drops the extensions, and says so)

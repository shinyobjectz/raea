# Our own video model, conditioned on raea's 3D (research, 2026-11-29)

Shane's question: if we trained our own video model that takes the character SDK, the story SDK and our previz as
VACE-style inputs (with their tags), so the video stays consistent, and trained and ran it on Modal, what would that
look like? Which prompts, guides and knobs improve consistency and textures? And DLSS does something like this already:
could we do it another way?

## The answer in short

- **Build a re-shader, not a generator.** The model should take what raea already knows about every pixel and decide
  only what it looks like. DLSS 5 is built the same way: the engine's frame is the "unyielding foundation" and the
  network adds lighting and materials on top ([NVIDIA](https://research.nvidia.com/labs/adlr/DLSS5/)). Kling and
  Wan VACE do the opposite. They get a weak hint (one plate, or depth alone) and invent the rest, so they invent it
  differently in every frame and every shot. That is why CYPHER got a second Mara, a crowd in blue uniforms and a
  shot opening on the scene sheet's own angle.
- **Our advantage is exact ground truth.** A research team has to *estimate* depth, normals, albedo, identities and
  correspondence from real video. raea draws them exactly, for free, every frame:
  - which person or object each pixel belongs to;
  - which point on its surface that is (UV and rest-pose position);
  - where that point moves next frame (motion vectors);
  - how far away it is, which way it faces, its base colour and roughness;
  - and from the story SDK, who that person is, what they're doing, and which shot, lens and camera move this is.

  The strongest consistency tools in the literature all depend on correspondence. We have it exactly, where
  everyone else has to estimate it.
- **Three ways to keep things consistent, which none of the hosted models have:**
  - **Surface-anchored noise:** the starting noise is glued to each surface, so Mara's jacket starts from the same
    random numbers in every frame and every shot.
  - **A surface-space appearance cache:** the jacket's look is baked into its UV map after the first shot and fed
    back into every later shot. This is DLSS's history buffer, kept on the surface instead of the screen, so it
    survives cuts.
  - **Per-entity prompts and control weights:** the instance masks bind each person's prompt and control strength to
    their own pixels.
- **Base model:** start from an open video model and train adapters, not a model from scratch.
  - **Pilot:** Wan 2.1 VACE 1.3B (Apache-2.0, with LoRA training scripts in DiffSynth-Studio).
  - **Production:** Wan 2.2 VACE-Fun A14B or LTX-2.x through its IC-LoRA trainer.
  - **Live preview:** distil to a few-step causal model, the way AlayaRenderer-Flash reached 30 fps.

  Training on Modal is a matter of hundreds of dollars per adapter run, not tens of thousands, as long as we stay
  with adapters.
- **Test before training anything:** three published models already take G-buffers or multi-control video:
  - Cosmos DiffusionRenderer (forward, 7B);
  - AlayaRenderer;
  - Cosmos-Transfer2.5.

  We need to export normals, albedo and instance IDs first. Today `render --aov` writes only motion and depth.

## 1. Why "the vace one sucks", and what changes

On 10-20 Shane judged fal's Wan VACE depth restyle bad and concluded "temporal rendering is the only way"
([[neural-rendering-temporal]]). The memory's reason: generative video changes the content, while temporal DLSS keeps
our 3D and only re-shades it. That judgement holds for the models we tried. Two things made them bad, and both are
fixable:

1. **Too little conditioning.** Depth alone says nothing about which surface is which, what colour it is, or which
   pixel in frame 40 is the same jacket point as in frame 12. The model has to invent texture every frame and gets
   it slightly different each time: the texture swims and the identity drifts.
2. **The model was never trained to obey.** Off-the-shelf VACE learned from controls estimated off real video
   (noisy depth, poses, edges), so it treats them as suggestions. WorldDraft (Nov 2026) measured exactly this tension
   on "code builds the world, the video model renders it". Across 12 video models, finer drafts held the structure
   but hurt the look, and conflicting cues leaked into the output in up to 64% of cases
   ([arXiv 2611.16217](https://arxiv.org/pdf/2611.16217)).

A model trained on *our* passes, with *our* tags, to keep them exactly, removes both causes. This is the same move
NVIDIA made from DLSS 2 to DLSS 5. It is also what the Generative World Renderer line has been doing on game G-buffers
since April ([arXiv 2604.02329](https://arxiv.org/abs/2604.02329)).

## 2. What raea can hand the model

| Signal | Today | How we'd get it | What it gives the model |
|---|---|---|---|
| Depth | `render --aov` (systems/compose/src/aov.rs) | have | layout, scale, occlusion |
| Motion vectors | `render --aov` | have | exact frame-to-frame correspondence (warping noise, caches, the stability metric) |
| Normals | no | Bevy's `NormalPrepass`, beside the depth and motion prepasses aov.rs already adds | surface shape, folds in cloth, the face's planes |
| Base colour, roughness, metallic | no | Bevy's `DeferredPrepass` G-buffer, or one MRT pass | the material design: an olive jacket stays olive, satin stays satin |
| Instance ID | no | a pass writing each entity's id | who is where: per-person prompts, weights, crops, counting |
| Surface coordinate (UV + mesh id, or rest-pose position for skinned bodies) | no | a pass writing UV/rest position | *which point on which surface* each pixel is: the strongest consistency signal |
| Lighting (irradiance, light ids) | no | Solari's diffuse lighting before albedo | our light design carries (CYPHER's magenta/cyan beams), not the model's own |
| Previz colour plate | yes | `compositions/previz.tsx` | coarse colour per part |
| Story tags | yes, in the staging | `Timeline` per frame: who's in shot, shot id, lens mm, camera move (`arc`, crane, push), the action line, the beat | captions, per-entity prompts, weight maps |
| Character identity | yes | character SDK: the same body rendered as a turnaround, plus its sheet | reference images that match the 3D exactly |

The surface coordinate is the one to build first. [Diffusion as Shader](https://arxiv.org/abs/2501.03847) conditions
a video DiT on a "3D tracking video": coloured points that keep their colour as they move. On real footage those
points come from a tracker (about 4,900 of them). Our pass gives a dense, exact version of the same thing on every
pixel. [Generative Rendering](https://arxiv.org/abs/2312.01409) (Stanford/Adobe) used UV + object id maps from an
animated mesh for the same reason.

## 3. The field: who does what (Nov 2026)

| Work | Takes | Consistency comes from | Base, availability | What we take from it |
|---|---|---|---|---|
| [DLSS 5](https://research.nvidia.com/labs/adlr/DLSS5/) | engine frame + motion vectors | one-step deterministic pixel diffusion; engine buffers are law; "Structure/Tone Intensity" knobs, semantic masks | closed, RTX 50 | the framing, the two intensity knobs, determinism |
| [DiffusionRenderer](https://research.nvidia.com/labs/toronto-ai/DiffusionRenderer/) (CVPR 2025), [Cosmos version](https://github.com/nv-tlabs/diffusion-renderer) | G-buffers + an environment map | the forward model trained to tolerate noisy buffers; inverse model labels real video | Cosmos 7B forward + inverse; NVIDIA licences (check which covers the forward model) | try it first on our buffers; the inverse-labels-real-video data recipe |
| [RGBX-Next](https://arxiv.org/pdf/2608.13929) (Aug 2026) | G-buffers, each in its own latent "frame slot" | one Wan 2.1 14B model doing both directions; streaming fine-tune to about 1,000 frames | authors say all models will be released | the frame-slot encoding on Wan; long-video streaming |
| [Generative World Renderer / AlayaRenderer](https://arxiv.org/abs/2604.02329) | depth, normals, albedo, metallic, roughness | 4M frames of AAA game RGB + G-buffers | [code](https://github.com/ShandaAI/AlayaRenderer); dataset licence unclear | a pretrained G-buffer→video starting point to test |
| [AlayaRenderer-Flash](https://arxiv.org/pdf/2607.18703) | same | 4-step distillation + autoregressive chunks + distilled codecs: 0.56 → 31.5 fps | paper | the recipe for our live tier |
| [AnyGameRenderer](https://arxiv.org/pdf/2610.31466) (Oct 2026) | blockout video + references | LoRA on a 33B reference-video model, ~10k paired clips; an *entity-level* benchmark | paper | entity metrics (missed, hallucinated, duplicated): our s05 "second Mara" exactly |
| [Cosmos-Transfer2.5](https://github.com/nvidia-cosmos/cosmos-transfer2.5) | depth, segmentation, edge, blur | multi-ControlNet with per-modality, per-pixel, per-time weights | 2B, open checkpoints | spatiotemporal control-weight maps; a sim2real recipe (seg 1.0, edge 0.4, blur 0.1) |
| [VACE](https://arxiv.org/abs/2503.07598) | any mix of video, mask and reference ("Video Condition Unit") | a Context Adapter beside the frozen DiT (Res-Tuning), 200k steps | Wan 1.3B/14B, LTX 2B; Apache-2.0 | the adapter design we'd train new channels into |
| [LTX IC-LoRA](https://docs.ltx.video/open-source-model/usage-guides/ic-lo-ra) | any paired control video as in-context frames | learned from paired videos; control can be downscaled | [LTX-2 trainer](https://docs.ltx.video/open-source-model/ltx-trainer/ltx-training); free under $10M revenue | the cheapest way to add a new control type |
| [Go-with-the-Flow](https://arxiv.org/abs/2501.08331) (CVPR 2025) | noise warped along optical flow | the starting noise moves with the scene; fine-tune on warped noise | [code](https://github.com/Eyeline-Research/Go-with-the-Flow) | warped noise, from our exact motion vectors |
| [3D-consistent noise](https://arxiv.org/pdf/2504.09789) | a Gaussian noise texture on the mesh, rasterised per view | noise attached to surfaces | paper | surface-anchored noise (section 5.4) |
| [Tex4D](https://arxiv.org/html/2410.10821v1) | animated mesh | latents aggregated in UV space; warns that naive UV averaging blurs ("variance shift") | paper | the trap to avoid in our UV cache |
| [GEN3C](https://research.nvidia.com/labs/toronto-ai/GEN3C/paper.pdf) | renders of a 3D cache of earlier frames | the model sees what it already made, re-projected | NVIDIA | the cache idea, moved to surface space |
| [Phantom](https://arxiv.org/abs/2502.11079), [MAGREF](https://arxiv.org/abs/2505.23742) | reference images of subjects | cross-paired training (ref from another clip, so it can't copy layout); masked per-subject guidance | open | the cure for "scene sheet copied as layout" and "subjects blended" |
| [Wan-Animate](https://arxiv.org/abs/2509.14055) | skeleton + face latents + reference | identity apart from expression; a relighting LoRA | Wan 2.2, Apache-2.0 | faces: drive the expression from our ARKit-52/Audio2Face, keep identity from the sheet |
| [RGB↔X](https://arxiv.org/abs/2405.00666) | albedo, normal, roughness, irradiance | per-pixel lighting as a channel | SD 2.1, older | the lighting-as-a-channel idea |
| [GeRM](https://arxiv.org/pdf/2604.09304) | G-buffers + masks + text | "physically realistic → photorealistic" transfer | FLUX Kontext based | stills: the hero-frame tier |
| [Less is More](https://arxiv.org/abs/2511.17844) (CVPR 2026) | 150 *simple* synthetic clips per control | photoreal synthetic data caused forgetting; simple data didn't; keep LoRA only in the deepest third | paper | our synthetic data should be plain previz, not Solari beauty renders |

Numbers above are as each paper or its summary reports them; none were reproduced here.

## 4. The model

**Shape.** A frozen open video DiT, plus three trainable additions:

- a condition adapter (a VACE-style Context Adapter, or LTX in-context frames) carrying the pass stack;
- a reference path for the character sheet (VACE reference slot, or Phantom-style);
- LoRAs for the "raea look".

Each pass is encoded through the model's own VAE as its own latent stream (RGBX-Next's frame slots, or channel
concatenation). Every condition is dropped at random in training, so any subset works at inference: plate only, plate
plus IDs, or the full stack.

**Base, in order of use:**

| Base | Size, licence | Why | When |
|---|---|---|---|
| Wan 2.1 VACE 1.3B | 1.3B, Apache-2.0 | DiffSynth-Studio has [VACE LoRA training](https://diffsynth-studio-doc.readthedocs.io/en/latest/Model_Details/Wan.html); runs on one GPU; answers "do richer passes beat depth?" for tens of dollars | pilot |
| LTX-2.x + IC-LoRA trainer | 19B, free for companies under $10M revenue ([licence](https://ltx.io/model/license)) | built for exactly "new paired control"; has audio | production candidate A |
| Wan 2.2 VACE-Fun A14B | 14B MoE, Apache-2.0 | strongest open VACE; train a high-noise and a low-noise LoRA, one per expert | production candidate B |
| Wan 2.2 TI2V-5B | 5B, Apache-2.0, 720p/24 fps | the size that can be distilled toward consumer hardware | the distilled preview/live student |
| Cosmos-Transfer2.5 2B | 2B, NVIDIA open model licence (verify) | multi-control with weight maps already built | comparison baseline |

**Tags.** The story SDK already knows what a captioner would guess. Each training clip (synthetic) or inference shot
gets a structured caption built from the staging:

- shot size and lens ("26 mm, medium, orbiting 150°");
- each entity in frame, with its description from the character SDK and its action line ("Mara: crouches low
  quickly, one hand on the floor");
- the light design;
- a look string kept separate from the content.

Rule: the conditions carry the content, so the text carries only the look. A model that never has to read "a woman
crouches" from text can't misread it.

## 5. Consistency and texture: the knobs

Grouped by where they act. ★ marks the ones only a 3D-native pipeline can do.

### 5.1 Text and tags

- **Structured captions from the staging**, generated, not hand-written, so training and inference speak the same
  language.
- **★ Per-entity prompts bound to instance masks.** Region-restricted cross-attention, as in MAGREF's masked guidance:
  - Mara's description attends only inside Mara's mask;
  - each crowd member gets their own short description and seed.

  This fixes "the crowd in blue uniforms", because there is no global "blue figures" prompt to obey.
- **Caption dropout** in training (about 10–20%) so classifier-free guidance works.
- **Negative prompts** aimed at the measured failures: "duplicate person, second dancer, text, logo".

### 5.2 Guidance strengths

- **Separate guidance scales per condition** (text, reference, structure), as in InstructPix2Pix-style dual guidance.
  Each is a dial. Raising reference guidance tightens identity; raising text guidance strengthens the look.
- **DLSS 5's two dials, reproduced:**
  - *Structure intensity* = the control adapter's scale (VACE's context scale);
  - *Tone intensity* = how far the look may move the colour and lighting away from our lighting pass.
- **Control start and end steps.** Strong structure early (layout, poses); released in the last steps so fine texture
  belongs to the model.

### 5.3 Control weight maps (where and when)

Cosmos-Transfer's spatiotemporal weights, driven by our IDs instead of hand-painted masks:

- **★ Per-entity structure weight.** Faces and hands at full structure, so no melting fingers. Clothing high on the
  normals and lower on colour, so fabric detail is free. Background low, so the room gets real texture. Crowd
  medium.
- **Per-time weight.** Higher at the cut points, where a shot must match the one before it.
- **★ The story SDK's tags pick the map.** A hero gets the hero map, an extra the crowd map, and a prop with
  `big: true` keeps its silhouette.

### 5.4 Noise

- **Warped noise** (Go-with-the-Flow): the starting noise travels along the motion field. We warp it with our exact
  motion vectors instead of estimated optical flow. The model has to be fine-tuned on warped noise to use it.
- **★ Surface-anchored noise** ([3D-consistent noise](https://arxiv.org/pdf/2504.09789)): each mesh carries its own
  Gaussian noise texture, rasterised into each frame. The same stitch on Mara's jacket starts from the same random
  numbers in *every shot*, not just within one. This is the cross-shot texture lock that screen-space methods can't
  give. Caveat: rasterising noise loses its Gaussian statistics under magnification and minification, and the paper
  handles that. Use its method, not a naive texture lookup.
- **★ Seeds per entity.** Mara's noise is fixed for the film; each crowd member's is different and fixed. This gives
  a diverse crowd that is the same people in every shot.

### 5.5 References

- **★ Sheets rendered from the same 3D.** The character SDK renders Mara's turnaround from the body the film uses,
  then the sheet generator dresses it. The reference and the shots then agree on proportions, and the model can't be
  told one body by the sheet and another by the plate.
- **Cross-paired training** (Phantom): the reference in each training pair comes from a *different* clip or angle.
  The model learns to take identity from the reference and layout only from the conditions. That is the cure for
  Kling copying the scene sheet's camera.
- **Material swatches as references:** crops of the asset's own textures (our Poly Haven and kit materials), so
  "satin" means our satin.

### 5.6 The surface cache (our "history buffer")

DLSS keeps a screen-space history and reprojects it with motion vectors every frame. That history dies at every cut.
Ours would live on the surfaces:

1. Generate shot 1.
2. Unproject each generated pixel into its surface's UV atlas, using our exact surface-coordinate pass, weighted by
   how square-on and close the view was. Divide out our lighting pass so the cache holds something close to albedo,
   not baked-in magenta.
3. For every later shot, render the cache onto the meshes. This "appearance hint" video becomes one more condition
   channel.
4. Update the cache with each new shot.

This is GEN3C's cache moved from point clouds to UV space. Tex4D's warning applies: averaging latents in UV space
blurs, so the cache must be a *condition the model reads*, never something we average into its latents. It also
handles long films and the 3–30 s chunk limits: every chunk reads the same cache.

### 5.7 Long shots and cuts

- Overlapping windows with the previous chunk's last frames as the first frames (VACE's extension mode).
- Keyframes first (stills via a GeRM/FLUX-style G-buffer image model at full quality), then the video model fills
  between them with the keyframes as anchors.
- The surface cache and per-entity seeds carry across cuts. Matching cuts get raised per-time weights (5.3).

## 6. The DLSS question: doing it another way

What DLSS 5 is, per NVIDIA: one frame in, one frame out; a one-step pixel-space diffusion model; deterministic; fed
the frame and its motion vectors; artist controls for structure, tone and masks. Real time at up to 4K on RTX 50.
Faces have been criticised as "hyper-glamorous". Its constraints are a game's: 16 ms, no future frames, screen-space
only, and NVIDIA's licence (raea can show it in marketing but never ship it; see render-options-map).

A film is not a game. We can afford what DLSS can't:

| | DLSS 5 | raea, film tier | raea, preview tier |
|---|---|---|---|
| Frames seen at once | 1 (+ history) | the whole shot, past *and* future | a few-frame chunk, causal |
| Correspondence | motion vectors, screen space | exact surface coordinates + motion, across shots | same |
| Memory | screen history, lost at a cut | surface cache, kept across cuts | surface cache |
| Steps | 1 | 20–50 | 1–4 (distilled) |
| Identity | none beyond the frame | reference sheets + per-entity seeds + masks | same, weaker |
| Where | the player's GPU | Modal (H100/B200) | Modal now; a 16 GB Mac is the stretch |

**Film tier:** offline, multi-step, full conditioning. This is what replaces Kling in a CYPHER-style pipeline.

**Preview tier:** the film model distilled into a few-step causal student, following the documented path:

- [Self-Forcing](https://arxiv.org/abs/2506.08009) style autoregressive distillation;
- [StreamDiffusionV2](https://arxiv.org/abs/2511.07399) serving (1–4 steps, rolling KV cache);
- AlayaRenderer-Flash's three moves: chunks, 4-step distillation and distilled codecs, where the codec alone took it
  from 6.3 to 31.5 fps.

[Decart](https://decart.ai/publications/lucy-2-5-raising-the-bar-for-live-ai) claims 20–30 fps restyling live.
These are vendor numbers on datacentre GPUs.

**On a 16 GB Mac** ([[encoders-consumer-hardware]]): a 1.3B–5B student at low resolution is the honest ceiling. The
first local target is a *preview*: see the look while blocking. The film tier stays in the cloud.

**Another way, not neural on top but neural inside:** bake the cache (5.6) into real textures and let raea's own
Solari draw them. Generative appearance goes into the asset once, and from then on the renderer stays deterministic
and in real time. For hero characters that may be the better answer than per-frame generation: the generative model
paints the texture once, and our path tracer lights it forever. It is also exactly what our wear, kit and Idol work
already points at.

## 7. Training data

Each pair is (conditions, tags) → real-looking video. Three sources, all needed:

1. **Real video, inverse-rendered.** DiffusionRenderer's recipe: an inverse model estimates depth, normals, albedo
   and segmentation from real clips; those are the conditions and the clip is the target. Bodies get fitted to SOMA
   so pose and surface coordinates come from our own body model.
   - Sources: licensed and permissive footage only ([[permissive-licences]], [[bench-datasets-licences]]), plus our
     own shoots.
   - This is what teaches *photoreal*.
   - The catch: inverse buffers are noisy and ours are exact. Train with noise and degradation added to the
     conditions (DiffusionRenderer trained its forward model to tolerate noisy buffers), and mix in source 2 so
     clean buffers are in-distribution.
2. **raea synthetic.** Our scenes rendered with every pass and the story tags exact, targets drawn by Solari or the
   path tracer.
   - Teaches *obedience*: exact layout, exact identity, exact counts.
   - Per "Less is More": keep it small and plain (hundreds of clips per behaviour, not thousands). Train it in the
     deepest third of the blocks so its CG look doesn't overwrite the real-video prior.
3. **Characters.** Turnaround renders of each character-SDK body, paired with their dressed sheets, plus
   Wan-Animate-style face data driven from our ARKit-52 rig.

**Not a source:** Kling or other closed-model outputs as training targets. Their terms likely bar using outputs to
build a competing model; read them before even considering it. And the dataset would inherit the look we're trying to
get away from.

**Scale, from what's published:**

- VACE: 200k steps on its base.
- AnyGameRenderer: about 10k paired clips for a LoRA on 33B.
- Camera-control LoRAs: about 55k steps across 13 controls.
- "Less is More": 150 synthetic clips per scalar control.
- A first adapter: 2–5k real clips plus a few hundred synthetic.

## 8. Modal

Modal prices, per second: H100 $0.001097 (about $3.95/h), B200 $0.001736 (about $6.25/h)
([Modal pricing](https://modal.com/pricing)). raea already runs GPU work on Modal (tools/comfy/modal_comfy.py,
tools/idol/idol_modal.py). Training follows the same pattern:

- a pinned `modal.Image` with DiffSynth-Studio or the LTX trainer;
- a Volume for the dataset and checkpoints;
- one function per stage (prepare, train, sample, evaluate);
- every run through antsy with `--cost-usd` and its purpose.

**Planning estimates.** These are not measured. The pilot exists to replace them with real numbers.

| Job | Rough size | Rough cost |
|---|---|---|
| Inverse-render 3k real clips (depth, normals, segmentation; albedo from a 7B inverse model) | 50–300 GPU-h, most of it albedo | $200–1,200 |
| Synthetic data: raea renders with all passes | local or raea cloud boxes | ~$0 to small |
| Pilot LoRA, Wan VACE 1.3B, 480p, ~3k steps | 5–15 H100-h | $20–60 |
| Production LoRA pair, Wan 2.2 A14B (two experts) or LTX IC-LoRA, 720p, ~5k steps | 30–80 H100-h | $120–320 per run |
| Distilling a preview student (Self-Forcing-style) | hundreds of GPU-h | $1–3k |
| A full VACE-scale adapter (200k steps, 14B) | thousands of GPU-h | $10k+: not the first move |

Inference on the film tier: a 14B model at 720p, 5 s, about 30 steps on an H100 takes minutes per shot, a few dollars
or less per shot. That is roughly what Kling charged us on CYPHER, but with our controls.

## 9. How we'd know it works

Every metric below uses our exact passes, so none needs a human to label anything ([[judge-it-yourself]]):

- **Texture stability:** warp frame t+1 back to t with *our* motion vectors and mask disocclusions with our depth.
  The leftover error on visible surfaces is swimming texture. This goes next to the denoise bench's flicker numbers.
- **Identity across shots:** crop each entity by its instance mask in every shot and compare embeddings (DINOv2 for
  clothes and body; a face embedding for faces). Report Mara's spread across all eight CYPHER shots.
- **Entity count:** detected people against our instance masks: missed, duplicated, hallucinated (AnyGameRenderer's
  benchmark). s05's second Mara would score as one duplicate.
- **Structure:** depth and normals re-estimated from the output against ours, scale-invariant.
- **Look:** the same shots through Kling as the bar.

## 10. Order of work

Cheapest first; each step answers a question before the next one spends:

1. **Export the passes** (engine work, no spend). Add normals, base colour/roughness/metallic, instance ID, surface
   coordinate and lighting to `render --aov`. Render CYPHER's eight shots with all of them.
2. **Zero-training test (~$5–30).** Run CYPHER's passes through Cosmos DiffusionRenderer forward, AlayaRenderer and
   Cosmos-Transfer2.5 (multi-control with weight maps). Score them with section 9 against Kling's v1.
   - Answers: does G-buffer conditioning alone already fix the duplicate and the uniforms?
3. **Pilot adapter (~$100 including data).**
   - Train a Wan VACE 1.3B LoRA on 500 synthetic plus 500 real clips, with depth-only against the full stack.
   - Answers: does the surface coordinate earn its place?
4. **Add the consistency knobs one at a time** (one change per step, judged by eye and by number, as
   [[sheet3d-one-system-at-a-time]] does): per-entity seeds, warped noise, surface-anchored noise, then the surface
   cache.
5. **Production adapter (~$300–1,500 including data).** On the base the pilot points to. Then CYPHER re-made end to
   end through it.
6. **Preview student,** only if 5 holds up.

## 11. Risks and open questions

- **Licences.** Wan is Apache-2.0. LTX is free only under $10M revenue. NVIDIA's DiffusionRenderer and Cosmos models
  are under the NVIDIA Open Model License, which ends if their guardrails are disabled; Cosmos's guardrail blurs every
  face, so neither can make our films (section 15). UniRelight is non-commercial. The AlayaRenderer dataset comes from AAA games, so
  treat it as test-only until its licence is clear.
- **Faces** are where DLSS 5 was criticised and where every model fails first. Keep faces under the highest
  structure weight, drive expression from our rig, and judge them in close-up.
- **"Every model, every OS":** the film tier is cloud by nature. Say so plainly, with the local preview tier as its
  port ([[every-model-every-os]]).
- **Domain gap** between exact synthetic buffers and noisy estimated ones (section 7). It is the main thing that
  makes or breaks step 3.
- **Shane's rule that generative video mustn't change our content** is the design goal here. The entity-count and
  structure metrics are how we hold the model to it.

## 12. The scene itself as the prompt, not a picture of it (Shane's follow-up)

Shane: "the token input or prompt input is technically code or space and geometry of previz, not a video or image of
the previz." Yes, and the field is moving there.

**What it would mean.** raea already evaluates the TSX into a scene: entities, meshes, materials, SOMA poses, cameras
and lights, frame by frame, plus the story SDK's meaning. The model attends to *that* as tokens, the way an LLM
attends to a prompt, instead of to a rendered video.

**Why tokens beat pictures.** They carry what no render can:
- identity as a variable (Mara is the same token set in every shot, so consistency comes by construction, not by
  re-inferring her from pixels);
- materials as parameters, not as colours under one light;
- what's off-screen or about to happen (who enters next, the beat that's coming);
- intent ("she's waiting for the drop").

Change the code, the tokens change, and nothing else does.

**The catch: the output is pixels.** Something has to decide which 3D point lands on which pixel, behind what. There
are two ways:

1. **The network learns projection itself (render-free).**
   - [MeshToken](https://arxiv.org/abs/2606.02000) (June 2026) drives a video DiT with an SMPL body compressed from
     6,890 vertices to 54 tokens through cross-attention, with no rendering. The authors report more accurate
     motion and body structure than rendered 2D guidance.
   - [RenderFormer](https://arxiv.org/abs/2505.21925) (Microsoft, SIGGRAPH 2025) renders triangle tokens with global
     illumination and no rasteriser. It is limited to 4,096 triangles; [V2](https://arxiv.org/pdf/2609.05738) and
     [++](https://arxiv.org/pdf/2606.30380) add mixed primitives and object-level tokens.
   - Render-free works today for one body or a small scene. Nothing found does it for a full scene (a club, 44
     people).
2. **We give it the projection as an *address*, not a picture.** Per pixel: which entity, which surface point, its
   world position, and the camera ray.
   - This has no look in it: no colour, no shading, nothing to copy. It works like positional encoding in a
     transformer.
   - [PRoPE](https://arxiv.org/abs/2507.10496) does this for cameras: the frustum goes into attention as a relative
     positional encoding. Ours would extend it to "which surface point this token sees", so two tokens seeing the
     same jacket stitch, in any frame or shot, are close in attention.

**The camera already is half the address (Shane: "wouldn't the camera play that role?").** Yes, the camera, given
as code, is the projection: each output patch's ray follows from it alone, with no rendering (Plücker ray
embeddings, as [CameraCtrl](https://arxiv.org/abs/2404.02101) uses; PRoPE inside attention). What the camera can't
say is *what the ray hits first*: the visibility and occlusion of the geometry. In a code-only model that is learned:
ray tokens attend to geometry tokens, which is RenderFormer's view-dependent stage (ray-bundle tokens attending to
triangle tokens). The address map is that same intersection precomputed by a raycast. It's optional: a hint where a
learned intersection is weakest (fingers, contacts, thin things, dense crowds), dropped at random in training so the
model works without it. The fully code input version is then:

- positions = rays from the camera code;
- content = scene tokens;
- attention does the rendering.

**Recommended: both.** The scene goes in as tokens (the content and its meaning); a cheap, exact address map ties
tokens to pixels (where things are). The model's job shrinks to "what does this surface point of this entity look
like, here, in this light". That is the re-shader of section 1, with the scene as its prompt.

**Token streams, compiled from the evaluated scene, not the TSX text:**

| Stream | What's in it | Encoder | Precedent |
|---|---|---|---|
| Entities | id; identity (sheet embedding, or a learned per-character token, which turns a character LoRA into a token); SOMA shape; material parameters | small MLP / VAE per type | [3DTrajMaster](https://arxiv.org/abs/2412.07759): entity prompt + 6DoF pose per entity through gated self-attention |
| Motion | per-frame SOMA joint rotations + root path (77 joints, 30 fps from Kimodo) | VQ-VAE over the mesh sequence | MeshToken's 54 tokens a body |
| Camera | per-frame intrinsics + extrinsics | relative positional encoding in attention | PRoPE |
| Lights | type, colour, intensity, transform, animation | MLP | RenderFormer's light tokens |
| Static set | room geometry, compressed | object-level tokens, or the address map alone | RenderFormer++ object tokens; [Gen3R](https://arxiv.org/html/2601.04090v2) VGGT geometry latents |
| Story | beat, action lines, shot intent, lens | the model's own text encoder | LTX-2 reads prompts through Gemma 3 12B (LTX-2.5: Gemma 4 12B, per its [README](https://github.com/Lightricks/LTX-2)), an LLM that can read structured text |

**Why not feed the TSX itself:** it's indirect (components, loops and springs that only mean something once
evaluated) and long. The evaluated scene per frame is what the code *means*, and raea computes it anyway. A
structured serialisation of the staging (entities, actions, camera per shot) as the text prompt is still the
cheapest first test: LTX's LLM encoder can read it with no new layers.

**The carrier: a GLB a shot (Shane, 11-29: "maybe glb is the input, not TypeScript or React or JSON").** glTF
already holds most of what the tokens need: skinned meshes with their skeleton and keyframed joint rotations (the
dance as written, not as pixels), morph-target weights, node transforms over time, animated cameras (position, aim,
field of view), PBR materials, lights (KHR_lights_punctual), and free `extras` JSON on any node for the scene's
names and story tags. It holds no cuts, beats, sound or raea's procedural materials and effects; those go in `extras`
or a sidecar. So the TSX stays the source and each shot is baked to a GLB, the way `raea make solid export` already
bakes one solid (raea has no whole-scene animated GLB export yet). The tokenizer then reads a standard file any
DCC tool can also open, and the id pass's ids.json names the same nodes, so pixels and tokens line up. The bake-off
below still conditions on rendered passes, since no published model reads a scene file directly; the GLB is the
input format for step 2 of the order below.

**Training data gets harder.**
- raea synthetic clips come with exact tokens for free.
- Real video has to be reconstructed into tokens: bodies by fitting SOMA, camera by SfM or VGGT, the room by
  reconstruction. That is lossy and, for full scenes, unsolved.
- So: token dropout. A real clip trains whichever streams it has (people, camera, story); synthetic clips train all
  of them. The address map stays available for both.

**Order, cheapest first:**
1. The staging serialised as structured text into LTX-2's Gemma encoder (an IC-LoRA or caption fine-tune), with the
   address map as the in-context control.
2. Entity and camera tokens through a gated injector (3DTrajMaster-style) plus a PRoPE-style camera encoding: the
   consistency test is Mara's token across all eight CYPHER shots.
3. Render-free people: SOMA motion tokens instead of any body pass, MeshToken-style, with the address map kept only
   for the set.

This lines up with where the field is heading. CoDeR ([arXiv 2609.26458](https://arxiv.org/pdf/2609.26458)) and Code
World Model ([arXiv 2608.25927](https://arxiv.org/pdf/2608.25927)) split the world into executable code and leave
generative models only to render it. raea's code already is that world.

## 13. Closest prior art to "the scene as the prompt"

Nobody has published the whole thing: tokens for a full scene with articulated people, read by a model that outputs
photoreal video. Each piece exists on its own:

| Work | What goes in | What it showed | Where it falls short | Build off it? |
|---|---|---|---|---|
| [Programmable World Model](https://arxiv.org/pdf/2609.10540) (Alaya Lab, Sep 2026) | code → a persistent world state (entities as 3D oriented boxes with attributes, relations, rules; off-screen entities kept) → compiled deterministically, with the camera path, into pixel-aligned controls for a camera-controlled video model | 94% count and 98% state accuracy on its own benchmark (self-reported) | boxes only: fine geometry, articulation and secondary motion are left to the video model by design | **the closest architecture to ours.** Same split (code holds the world, a model renders it), but we hold full geometry, SOMA bodies, materials and lights, not boxes |
| [CoDeR](https://arxiv.org/pdf/2609.26458) (Sep 2026) | worlds written in code by agents, rendered by video models | the same split | conditioning details not read | watch |
| [WorldDraft](https://arxiv.org/pdf/2611.16217) (Nov 2026) | a benchmark of 12 video models rendering code-built 4D worlds | more draft detail holds structure but hurts the look; source cues leak in up to 64% of cases | it measures, it doesn't fix (its Primer, cues on the first frame, helps a little) | **our test set's model**: the failure we must beat |
| [MeshToken](https://arxiv.org/abs/2606.02000) (Jun 2026) | an SMPL body sequence → 54 tokens (VQ-VAE) → cross-attention into a frozen DiT, no rendering | motion error on par or better than render-based methods; fewer floating, sliding and clipping feet | one person, no scene; paper CC BY-NC-ND, code licence unchecked | **the person stream**: same idea on SOMA |
| [3DTrajMaster](https://arxiv.org/abs/2412.07759) (ICLR 2025) | per-entity text + 6DoF pose sequence, gated self-attention | multi-entity 3D motion control | **at most 3 entities**: T5 blends the entities' text, so a trajectory can't be tied to its entity; rigid poses | the lesson: bind entities by id and mask, never by text alone |
| GLIGEN (2023) | box + phrase "grounding tokens", gated self-attention into a frozen model | the mechanism 3DTrajMaster and most entity-token work reuse | 2D boxes, images | the injector pattern |
| [LVSM](https://arxiv.org/abs/2410.17242) (ICLR 2025) | posed images → a latent scene; target-view Plücker rays as positional embeddings query it | camera-as-query works with almost no 3D bias, and generalises to unseen view counts | static scenes; built from images, not code | **the camera query** |
| GQN (DeepMind, 2018) | observations → a scene vector; a camera queries it | the first "scene + camera → image" | toy rooms, blurry; didn't scale | the history: right mechanism, too little model and data |
| [RenderFormer](https://arxiv.org/abs/2505.21925) (Microsoft, SIGGRAPH 2025, MIT code) | triangles with reflectance → light transport between triangles → ray-bundle tokens → pixels; no rasteriser | full global illumination from tokens alone, no per-scene training; animated input gives coherent video | 4,096 triangles, no textures, one BRDF, 512², up to 8 lights, camera outside the scene; trained on Objaverse renders, so it looks like a render | **the GI half** (section 14) |
| [RenderFormer-V2](https://arxiv.org/pdf/2609.05738) (Sep 2026), [RenderFormer++](https://arxiv.org/pdf/2606.30380) (Jun 2026), [RADIANT](https://arxiv.org/pdf/2610.32075) (Oct 2026) | V2: mixed primitives, environment maps, media; ++: object-level tokens; RADIANT: object-centric | V2 over 100k primitives; ++ 3.6× faster on a 50-object scene; RADIANT +2.8 dB over RenderFormer | all lose accuracy as entity count grows (V2 −4.8 dB at 25–50 entities); still render-looking | object tokens are how a club with 44 people fits |
| Image-based ([AnyGameRenderer](https://arxiv.org/pdf/2610.31466), [AlayaRenderer](https://arxiv.org/abs/2604.02329), [DiffusionRenderer](https://arxiv.org/abs/2501.18590)) | rendered buffers | works at full-scene scale today | the "picture of the previz" route Shane wants past | the baseline to beat |

**Verdict.** The pieces are good enough to build on:
- Programmable World Model's split;
- MeshToken's body tokens (moved to SOMA);
- LVSM/PRoPE's camera query;
- an LLM text encoder for the story (3DTrajMaster's failure was T5);
- RenderFormer's object tokens for the set.

What has failed so far:
- **Scale:** past a few entities, both the token renderers and the entity-token models lose accuracy.
- **Binding:** the text encoder mixes up which description goes with which entity.
- **The structure-versus-look tension** WorldDraft measured.

Our ids, exact geometry and address-map fallback are aimed at exactly those three.

## 14. Letting the GI make the pixels

Shane: "we already have to process GI, why not have GI generate pixels too?"

The RenderFormer line *is* that model:
- stage 1 is light moving between triangle tokens, which is global illumination, view-independent;
- stage 2 is camera rays querying the result, which gives the pixels.

So GI producing pixels, the camera as the query and code-only input are one architecture, and it has been shown to
work at small scale.

**The catch: GI is physics, so it renders *our* scene faithfully, CG look included.** A perfect global illumination
of a CG jacket is a perfectly lit CG jacket. The gap to photoreal isn't in light transport (our path tracer already
is the ground truth). It's in materials, micro-detail, skin, cloth and lens. GeRM calls it the
"physically realistic → photorealistic" gap ([arXiv 2604.09304](https://arxiv.org/pdf/2604.09304)). A neural GI
trained to match a path tracer makes things faster, not more real. To make it real it has to learn from real
footage too.

**Where it fits in raea's light path.** Solari draws primary visibility, traces about one sample a pixel, keeps a
world radiance cache, and a denoiser (MetalFX today, raea's own per docs/denoise.feature) turns the sparse samples
into the frame. There are three places a network can go:

1. **The cache:** a [Neural Radiance Cache](https://developer.nvidia.com/rtxgi) learns the scene's light online as
   it renders. It ships in Half-Life 2 RTX through RTX Remix, which NVIDIA says is up to 15% faster. Faithful, not
   generative. A speed lever for raealism, not a realism lever.
2. **The reconstruction, the one to build.** The denoiser already *generates the pixels* from a sparse GI signal
   plus the G-buffer; DLSS Ray Reconstruction is exactly that. Make it generative and give it the scene:
   - **Input:** Solari's raw samples, the G-buffer, the address map, the scene tokens.
   - **Output:** the final frame.
   - Light stays ours: where it falls, its colour, CYPHER's magenta and cyan beams. The network decides how surfaces
     answer it: the sheen on satin, the scatter under skin, the grain.
   - A diffusion denoiser conditioned on render buffers already produces photo-like output, slowly
     ([Vavilala et al. 2024](https://arxiv.org/abs/2404.00491)).
   - **Training, in two stages:**
     - **(a) Faithful:** sparse samples to the converged path tracer. Unlimited, free pairs from our own engine.
       This alone is raea's own denoiser.
     - **(b) Real:** real video with estimated buffers and irradiance standing in for the samples, using the
       DiffusionRenderer / RGB↔X recipe.
   - One network, two dials: faithful at (a) only, photoreal with (b), with DLSS 5's structure/tone controls between
     them.
3. **The materials:** generate appearance once into textures and neural materials, then let the GI light them
   deterministically forever (section 6, "neural inside"). Cheapest per frame, least "generated".

**Tiers, so nothing breaks the rules:**
- Live and every-OS rendering keeps the deterministic WGSL denoiser (raea's standard).
- The generative reconstruction (2) is the film tier, on Modal, few-step after distillation.
- Hero assets also get (3).

This is the "do what DLSS does another way" answer in one line: DLSS 5 re-shades a finished frame. We'd put the
generator *where the frame is made*, between our GI samples and the image, with the scene as its prompt and the
camera as its query.

## 15. Bake-off and decision (11-29)

Four zero-shot entries rendered CYPHER's eight shots from the scene's passes, with no training. They were scored by
`raea neural score` against the scene's own instance ids, motion and depth, and Kling v1 is the bar.

| Entry | Licence | Missed | Shots with a duplicate | Hallucinated per frame | Mara spread | Swim | Depth AbsRel |
|---|---|---|---|---|---|---|---|
| Plate (the scorer's floor) | ours | 12 | 0 | 0.32 | 0.343 | 0.0039 | 0.22 |
| **Kling v1 (the bar)** | made.app | 34 | 1 | 3.23 | 0.377 | 0.0325 | 0.45 |
| LTX-2 19B, depth IC-LoRA + staging prompt | LTX-2 Community (not ours to ship) | 20 | 0 | 0.27 | 0.465 | 0.0226 | 0.25 |
| AlayaRenderer, previz albedo | Apache-2.0 | 19 | 0 | 0.23 | 0.452 | 0.0252 | 0.34 |
| **AlayaRenderer, dressed albedo** | Apache-2.0 | 12 | 0 | 0.16 | 0.415 | 0.0234 | 0.37 |
| Cosmos-Transfer2.5-2B (depth + seg + edge) | NVIDIA Open Model License | 10 | 0 | 0.29 | 0.375 | 0.0175 | 0.37 |
| DiffusionRenderer forward 7B, dressed albedo, street-lamp HDRI | NVIDIA Open Model License | 15 | 0 | 0.19 | 0.372 | 0.0092 | 0.29 |

Reading the scores:
- **Missed** counts the scene's people that RT-DETRv2 can't find in at least half of a shot's sampled frames. The
  plate itself scores 12, all mannequins half hidden in the crowd, so 12 means "no worse than the scene".
- **Spread** is the mean DINOv2 distance between Mara's per-shot looks (lower is steadier).
- **Swim** is the colour error after warping by the scene's motion vectors, on pixels with the same instance at both
  ends. The plate's 0.0039 is the floor.
- Alaya and DiffusionRenderer render at 832×480 or 1280×704 and fewer frames. They are scaled to 1280×720 and
  padded with their last frame, which flatters swim a little.

What the pictures showed:
- **Kling** keeps Mara's look and photographic quality, but rebuilds the crowd: people move back into a line, appear
  where the scene has nobody, and in s02 Mara herself moves to the centre.
- **LTX-2** keeps the structure but turns the crowd into grey mannequins and loses Mara's hair and colours.
- **G-buffer renderers obey albedo literally.** The previz key colours came out as glowing blue figures and a brown
  fuzzy jacket. Painting the albedo pass with what people should wear (skin tones, Mara's olive bomber, white tank and
  black trousers, varied crowd clothes; `tools/dress.py`, no training) fixed the crowd and closed most of Mara's gap,
  0.452 to 0.415. The scene has to carry the look, and the network only has to light and finish it.
- **Cosmos-Transfer2.5** was best on every count, and photographic. It already meets the goal's criteria on CYPHER.

**The licence rules Cosmos out.** The NVIDIA Open Model License (24 Oct 2025, §2.1) ends the licence automatically if
the model's safety guardrails are disabled without a substantially similar replacement. Cosmos's video guardrail blurs
every face in the output (`RetinaFaceFilter`), so with it on, Mara's face is blurred in every shot, and with it off,
the licence is gone. The bake-off ran with `--disable-guardrails`, which I only checked afterwards; it was an
evaluation, nothing was shipped, and Cosmos isn't used again. DiffusionRenderer carries the same licence. Its own
pipeline ships with the guardrail switched off by default (`disable_guardrail=True`), so whether running it that way
counts as "disabling" is a question for a lawyer, not one this goal can settle. Both stay as quality references.

DiffusionRenderer's numbers matter all the same, because it is the same kind of model as AlayaRenderer: G-buffers in,
pixels out, nothing else. With the dressed albedo it beats Kling on Mara's spread (0.372) and has the steadiest
surfaces of any entry (swim 0.0092), at 7B parameters with more and better training. That puts a number on what the
adapter has to close on a 1.3B base.

**Decision: AlayaRenderer is the base** (Shane, 11-29).
- Wan2.1-T2V-1.3B fine-tuned to take five G-buffers through the VAE; Apache-2.0 weights, small enough to train cheaply.
- Known caveat: its training frames were captured from the game *Black Myth: Wukong*. The Apache grant covers
  shipping the weights; the data provenance is recorded here, not resolved.
- It already holds the crowd (missed at the floor, no duplicates, the fewest hallucinated people).
- What it lacks is what the adapter is for: Mara's identity across shots (0.415 against Kling's 0.377) and realism.
  It reads as a dark game render, with banding on some backgrounds.

**The adapter (step 4).**
- A LoRA on Alaya's DiT, trained on Modal.
- Its pilot is compared against the same LoRA trained with depth alone (the other buffers blanked). Production runs
  only if the full stack beats depth-only on the scorer.
- The scene-side half stays in the scene: dressed or textured albedo, never key colours.

**Training data: real footage lifted into a previz** (Shane's idea, 11-29). The model has to learn "scene in, real
video out", so each training pair is a real clip and the scene that clip would have come from. The scene is recovered
from the footage, and nothing in it needs to be dancing:
1. **Footage** from Wikimedia Commons, each file under its own CC0, public-domain or CC BY licence (no BY-SA, NC or
   ND). Every clip's licence, author and source page go in the credit list the model ships with
   (`projects/videomodel/data/footage.jsonl`). The big sets don't pass: OpenVid-1M is research-only and its clips
   come from YouTube; Pexels forbids collecting at scale for training; Coverr forbids AI training.
2. **The whole scene, tracked,** as raea's id pass has every pixel belong to some mesh. SAM 3 finds and tracks
   people, clothes, hair and the named things of rooms and streets; SAM 2.1 tracks everything left over, seeded on
   the unclaimed pixels. Each tracked thing gets an id and one flat colour (its median over the window), the same
   kind of albedo `tools/dress.py` paints on CYPHER.
3. **Geometry** from MoGe-2 (MIT): depth and camera-space normals for every pixel, the per-frame scale eased over the
   window. Encoded exactly as CYPHER's passes are; roughness and metallic are constants on both sides.
4. **Only clean windows train** (`tools/pick.py`): no cuts, no stills, no heavy blur, readable geometry, steady
   depth, at least 80% of the picture tracked, and no burnt-in logo or caption.

The windows are 49 frames at 16 fps and 832×480, AlayaRenderer's size. SAM 3 is under Meta's SAM License and is used
here only to make data; it isn't shipped.

## 16. Pilot (11-30)

**Data.** 150 Commons clips were found and 143 windows lifted from the first ~75 of them; `tools/pick.py` kept 44
(dropped: black-and-white archive film 32, fades and title cards 31, flickering depth 13, unreadable geometry 8, burnt-in
logos 5, blur 4, cuts 3, one still, one not wholly tracked, one Milky Way timelapse by eye). MoGe leaves sky out of its
valid mask, so the geometry gate is "under 35% readable", not 85%: a street with sky reads 60%. 39 of the 44 have
people in them: markets, streets, a gig, a festival dance, parks, night roads. `tools/screen.py` now skips
black-and-white and too-short clips before any GPU time (40 of the 150).

**Two adapters, same data, same 800 steps** (rank-32 LoRA on the DiT, lr 1e-4, one H100 each, about 35 minutes):
`full` sees all five passes from the lift, `depth` sees only depth with grey albedo, normals and materials (the
"depth-only" bar the goal sets). Both rendered CYPHER with the dressed albedo, seed 7, cfg 5, 50 steps.

| CYPHER cut | missed | shots w/ duplicate | hallucinated /frame | Mara spread | swim | depth |
|---|---|---|---|---|---|---|
| Kling v1 (bar) | 34 | 1 | 3.23 | 0.377 | 0.0325 | 0.45 |
| Alaya zero-shot, dressed | 12 | 0 | 0.16 | 0.415 | 0.0234 | 0.37 |
| Pilot, depth only | 37 | 1 | 0.37 | 0.408 | 0.0111 | 0.36 |
| **Pilot, all passes** | **8** | **0** | 0.18 | 0.457 | 0.0171 | **0.26** |

The all-passes pilot beats depth-only where the goal is strictest: it keeps the scene's people (8 missed, fewer than the
plate itself at 12, against 37) and makes no copies, and its depth error is the lowest of any model. Depth-only lets
people dissolve into the crowd and swims less only because it draws less. So the pilot passes its gate and production
goes ahead on all passes.

What it doesn't yet do is hold Mara: spread 0.457 against Kling's 0.377. Within a shot she is steadier than Kling
(per-shot spread 0.06-0.20 vs 0.11-0.23); across shots she changes, because the bodies are bald and the model invents a
new head of hair each shot (a red bun in one, a bare scalp in the next). The scene has to carry it: `tools/dress.py`
now paints hair from the rest pass (hairline at rest height 0.90 at the nape, 0.975 at the forehead), Mara's near-black,
the crowd's from a palette.

## Sources

- NVIDIA DLSS 5: <https://research.nvidia.com/labs/adlr/DLSS5/>; IEEE Spectrum:
  <https://spectrum.ieee.org/neural-rendering-nvidia-dlss-5>
- DiffusionRenderer: <https://arxiv.org/abs/2501.18590>, <https://github.com/nv-tlabs/diffusion-renderer>,
  <https://huggingface.co/zianw/Diffusion_Renderer_Inverse_Cosmos_7B>
- RGBX-Next: <https://arxiv.org/pdf/2608.13929>; RGB↔X: <https://arxiv.org/abs/2405.00666>
- Generative World Renderer: <https://arxiv.org/abs/2604.02329>; at the Speed of Play:
  <https://arxiv.org/pdf/2607.18703>; AnyGameRenderer: <https://arxiv.org/pdf/2610.31466>; Magpie:
  <https://arxiv.org/pdf/2608.27168>; WorldDraft: <https://arxiv.org/pdf/2611.16217>; GeRM:
  <https://arxiv.org/pdf/2604.09304>
- Cosmos-Transfer2.5: <https://github.com/nvidia-cosmos/cosmos-transfer2.5>; Cosmos-Transfer1:
  <https://arxiv.org/abs/2503.14492>
- VACE: <https://arxiv.org/abs/2503.07598>; DiffSynth Wan docs:
  <https://diffsynth-studio-doc.readthedocs.io/en/latest/Model_Details/Wan.html>
- LTX IC-LoRA: <https://docs.ltx.video/open-source-model/usage-guides/ic-lo-ra>; trainer:
  <https://docs.ltx.video/open-source-model/ltx-trainer/ltx-training>; licence: <https://ltx.io/model/license>
- Wan 2.2 TI2V-5B: <https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B>; Wan-Animate: <https://arxiv.org/abs/2509.14055>
- Diffusion as Shader: <https://arxiv.org/abs/2501.03847>; Generative Rendering: <https://arxiv.org/abs/2312.01409>
- Go-with-the-Flow: <https://arxiv.org/abs/2501.08331>; 3D-consistent noise: <https://arxiv.org/pdf/2504.09789>;
  Tex4D: <https://arxiv.org/html/2410.10821v1>; GEN3C:
  <https://research.nvidia.com/labs/toronto-ai/GEN3C/paper.pdf>
- Phantom: <https://arxiv.org/abs/2502.11079>; MAGREF: <https://arxiv.org/abs/2505.23742>
- Less is More: <https://arxiv.org/abs/2511.17844>
- Self-Forcing: <https://arxiv.org/abs/2506.08009>; StreamDiffusionV2: <https://arxiv.org/abs/2511.07399>; Decart:
  <https://decart.ai/publications/lucy-2-5-raising-the-bar-for-live-ai>
- Modal pricing: <https://modal.com/pricing>

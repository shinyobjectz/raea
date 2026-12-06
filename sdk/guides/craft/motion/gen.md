# Generated media: raea gen, flows, made.app, fal, OpenRouter, Replicate, Modal, ComfyUI

## What to do

- Generate a picture, a clip, music, an effect, a voice, a 3D model or words with `raea gen` when the piece needs
  something that isn't in the footage, the stock or the scene. A piece's music is always
  one instrumental bed from `raea gen music` (`motion/music`). `-o` is the folder; each command prints the files it wrote; use it like any
  other media (`<Img src>`, `<Video src>`, `<Audio src>`, `<Model src>`).
- Quote first. `raea gen plan FLOW` and `--plan` on a one-shot cost nothing and say where each step runs and what it
  costs in cents. A run past its cap is refused before anything is spent: `--max-cents N`, else
  `RAEA_GEN_MAX_CENTS`, else 100.
- One thing at a time: a one-shot verb.

  ```sh
  raea gen image "a paper kite over dunes at dawn, 35mm" --aspect 16:9 -o media/gen
  raea gen video "the kite climbs into the light" --image media/gen/<the still>.png --seconds 5 -o media/gen
  raea gen music "a light acoustic groove, warm and playful, instrumental, no vocals" --seconds 40 -o media/music
  raea gen sfx "paper flutter in wind, close, no music" --seconds 3 -o media/gen
  raea gen speech "Find your wind." -o media/gen
  raea gen mesh "a paper kite" --image media/gen/<the still>.png -o media/gen   # the GLB and its textures together
  raea gen text "five hooks for a kite shop ad" -o media/gen
  raea gen models --kind video --query kling                  # made's catalog, with prices
  ```

- Several steps that feed each other: a flow in TypeScript. Each maker returns its step's output, which the next step
  takes. A text step's words go straight into a prompt.

  ```ts
  import { flow } from "raea/gen";
  export default flow(({ image, video, text }) => {
    const line = text.generate({ prompt: "one vivid 15-word image prompt for a kite shop ad; the prompt only" });
    const still = image.generate({ prompt: line, aspect_ratio: "9:16" });
    return { clip: video.generate({ start_image: still, prompt: "slow push in, ribbons in the wind", seconds: 5 }) };
  });
  ```

  Then `raea gen plan kite.ts`, then `raea gen run kite.ts -o media/gen`. Each output is copied to its own name
  (`media/gen/clip.mp4`; a mesh and its textures as `media/gen/<name>/`), so the composition says
  `<Video src={staticFile("gen/clip.mp4")} />`. The steps' files sit beside them under their keys, with a
  `gen.jsonl` index. A step that is already there isn't run again, and a changed prompt reruns only what comes after
  it, so edit and rerun freely.
- Pick a model only when the piece needs one. Without one, each op goes to its default: made.app for pictures, video
  and audio, OpenRouter (Kimi) for words, Tripo for meshes (its own `tripo` CLI on your key when this Mac has both, else the same Tripo model on fal), this Mac's sao for effects, and made.app for speech. To name a
  model, use `{ model: "made:kling_3_pro" }`, `"fal:<endpoint>"`, `"replicate:owner/name"`, `"openrouter:<model>"`,
  `"modal:<name>"`, `"fish:<model>"` (Fish Audio, with your FISH_API_KEY), `"tripo:H3.1"` or `"tripo:P2"` (Tripo 3D through its CLI), `"comfy"` or `"local:sao"`. `raea gen models` lists made's ids. A made model's own setting goes in
  as `x_<name>`.
- Meshes on Tripo (`npm install -g tripo-cli`, then `TRIPO_API_KEY=tsk_…` in ~/.raea/env or `tripo login`; every user
  brings their own key). Feed it a picture rather than words: an image step making a clean product shot (one object,
  plain light background, three-quarter view) gives far better geometry than a prompt. Tripo's own settings go in as
  x_<name>, and raea sets the ones that matter when you don't: `face_limit` 30000 on H3.1 (a raw H3.1 model can be
  1.5 million triangles and 40 MB; 15000 for a background prop, 60000-150000 for a hero seen close), `orientation:
  align_image` for a picture (the model faces as the picture does, not Tripo's sideways +X), `auto_size` (real
  metres), `pbr`, and a seed from the step itself, geometry and texture alike, so a rerun gives the same model (set
  `seed` for another candidate). `x_texture_quality: "detailed"` costs more and is worth it for a hero. Then
  `raea gen check MODEL.glb --h 0.9` measures it and writes a fixed copy (`bevy/scenes`). `tripo:H3.1` costs
  20-50 credits a model, `tripo:P2` (Tripo's default, clean low topology) 100-130; a credit is 1¢, and `raea gen plan`
  quotes it with `tripo make --dry-run`. **Credits are the API wallet's:** buy them at
  https://developers.tripo3d.ai/en/billing, not on the tripo3d.ai dashboard, whose credits the key never sees (it
  answers "insufficient credits", exit 4). With no credits or no key, the step goes to fal's Tripo instead
  (RAEA_TRIPO_FALLBACK=0 stops that); `raea gen balance` shows both wallets.
- Crops, resizes and side-by-sides between steps are free and run here: `image.crop`, `image.scale` (width, height,
  factor or megapixels; fit stretch, cover or contain) and `image.stitch` (a list of images, right or down).
- ComfyUI: `raea gen comfy import workflow.json -o flow.json` turns a workflow into a flow. Sampler chains and
  partner nodes become steps, and anything else stays as ComfyUI nodes that run on the ComfyUI server
  (`RAEA_COMFY_URL`). `raea gen comfy export kite.ts -o kite.workflow.json` writes any flow as a workflow; the steps
  ComfyUI can't run itself become RaeaMade nodes (tools/comfy/raea_made).
- A workflow that needs node packs or model weights: `raea gen comfy needs workflow.json -o needs.json`, then
  `tools/comfy/setup.sh needs needs.json` (this Mac) or the Modal lines in tools/comfy/modal_comfy.py (hosted).

## Effects on real footage (a generated effect over a shot someone filmed)

A video model that edits a clip redraws every pixel of it. Faces, mouths and words on screen come back slightly
different and slightly late (measured on a street interview: one burned-in caption dropped, another 0.5 s late, the
lips off the sound). So choose the route by what the shot holds.

| The shot | Route |
|---|---|
| someone talks to camera, or it has captions or other words | **a layer:** generate the effect alone, cut it out, lay it over the untouched take |
| nobody talks and nothing is written (a street, a product, a pet, b-roll) | **an edit:** `video.edit` on the shot itself |
| someone talks and the effect has to pass behind them or touch the scene | an edit, then only the effect's own area laid back over the untouched take |

- **A layer.** Three steps, on the raw take, before captions.
  1. Generate the element alone on a flat key colour, one the element doesn't hold (magenta for most things):

     ```sh
     raea gen video "a smartphone floating upright, centred, on a perfectly flat, uniform, solid magenta (#FF00FF) \
       background with nothing else in frame; on its screen a vet in blue scrubs waves; the phone gently bobs; \
       no hands, no shadow, no text, static camera" --model gemini_omni_flash_1_2 --aspect 9:16 --resolution 720p \
       --seconds 4 -o media/gen --plan
     ```

     `gemini_omni_flash_1_2` gave a flat backdrop that keys; `seedance_2_0_mini` gave a studio floor with a gradient
     and a shadow, which doesn't. Say "no shadow" and "static camera", and keep the entrance out of the prompt: the
     composition moves the layer in.
  2. Cut it out as a transparent movie. Read the backdrop's real colour off a corner pixel (the model's magenta was
     #DC53B3, not #FF00FF), key in RGB, and crop to the element so its shadow falls outside:

     ```sh
     raea media ffmpeg -i media/gen/phone.mp4 -vf "crop=340:640:190:330,format=rgba,colorkey=0xDC53B3:0.13:0.06" \
       -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le -an media/gen/phone.mov
     ```

     `chromakey` (which keys on hue alone) removed the phone with the backdrop; `colorkey` kept it. A backdrop that
     won't key means another take of step 1, not a rescue: made's `bria_video_background_removal` ($0.05 a second)
     cut the element out cleanly but answered with it on black and no alpha, with `x_background_color: "Transparent"`
     too, and a dark element can't be keyed off black.
  3. Lay it over the take as its own `<Video muted>`, written after the take and before the captions, in a
     `<Sequence>` that starts on the word it pays off. Its place, size and entrance are yours: put it beside the
     speaker, never over the face or where the captions sit.

     ```tsx
     <Video src={staticFile("take.mp4")} />
     <Sequence from={16} layout="none">
       <Video muted src={staticFile("gen/phone.mov")} style={{ position: "absolute", left: x, top: 270, width: 310 }} />
     </Sequence>
     ```

  A doodle, an arrow, a counter or a card needs no model: draw it in the composition (`motion/graphics`). Generate
  only what would be hard to animate by hand.
- **An edit.** `raea gen video "PROMPT" --video SHOT.mp4 --model gemini_omni_flash_1_2_edit --resolution 720p`
  (a flow's `video.edit`). Open the prompt with what stays ("Keep this exact footage: same camera, same people, same
  light, photoreal and unchanged. Add one thing: ..."), then say how the effect starts, grows and ends, and what
  passes in front of it. It is priced by the input's seconds, so send the shot, not the cut.
  - `gemini_omni_flash_1_2_edit` (about $0.09 a second at 720p) and `wan_3_reference_edit` kept the plate and added
    the effect with people passing in front of it. `seedance_2_0_mini_video_reference` kept it too but adds less,
    and needs `aspect_ratio: "9:16"` on vertical footage or it answers in 16:9 with a scene of its own.
    `kling_4_flash_edit` redrew the whole frame in the effect's style.
  - The answer is 720p or 1080p at 24 fps, and small print in the shot (a sign, a banner) changes. Keep the take's
    own sound: `<Video muted>` for the edit, the take's audio under it.
- **An edit with the take put back.** When the effect must sit in the scene of a talking shot, make the edit, then
  take from it only the area the effect covers and lay that over the untouched take (a difference between the two,
  inside a feathered box, as the mask). It holds when the effect stays beside the speaker; an effect that crosses the
  speaker or the captions leaves ghosts, so prompt it to one side.

## Never

- Never run a paid step without its plan's number in front of you. Never raise the cap to get past a refusal without
  saying what it costs.
- Never generate what the footage, the brand kit or a built 3D scene already has. A generated face, product or logo
  stands in for the real one only when the brief says so.
- Never rely on a generated clip for words on screen. Set type in the composition.
- Never put a talking face or a captioned shot through a video model and use its frames: the mouth and the words
  drift off the sound. The effect goes over the untouched take ("Effects on real footage").

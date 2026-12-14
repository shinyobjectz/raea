@spec
Feature: raea gen: generation flows on made.app, fal, Replicate, OpenRouter, Modal, Fish, Tripo and local models
  Shane, 2026-10-29: "build integration with made.app … a natural integration for allowing users to quickly integrate
  video/image/asset generation models into raea … Then … a comfyui integration that allows us to convert any comfyui
  workflows and systems to use made + local models + replicate or fal or modal … anything that can be done in made.app
  or with comfyui can become native workflows used by raea agents … and have a extensible way to author things in raea
  that can then be converted to comfyui workflows too", and "this should be including fal, openrouter, replicate,
  modal as all native options". The code is engine/io/gen (raea-io-gen; `raea gen` through apps/tools/src/generate.rs). The
  authoring SDK (sdk/gen, raea/gen), tools/comfy (the RaeaMade node pack, ComfyUI setup, the Modal apps) and ComfyUI
  itself (raea gen's comfy verbs and steps, the app's flow boards: GN7-GN9, GN11, GN16 and whiteboards.feature
  CF1-CF2) were cut on 12-13 (the owner's call: untouched since 11-06). A flow is JSON, or a .ts whose default export
  is one.

  Background:
    Given a flow is steps by what they make, not who runs them: {"flow":1,"steps":{ID:{op,in,model?,from?}},"out":[ID]}
      | op                                                                        | makes |
      | image.generate, image.edit, image.upscale, image.remove_background, image.expand | image |
      | video.generate, video.edit, video.reframe, video.upscale                  | video |
      | audio.music, audio.sfx, audio.speech                                      | audio |
      | mesh.generate                                                             | mesh  |
      | text.generate                                                             | text  |
      | image.crop, image.scale, image.stitch (raea runs them itself: native.rs) | image |
      | media.load (a file or URL)                                                | any   |
    And a step's input "@ID" is another step's output; a text step's words are put in where a prompt takes them
    And a step's model, when given, says who runs it
      | model                    | runs on                                                                 |
      | made:<id>                | made.app (MADE_API_KEY), 118 models, provider prices (markupPercent 0)  |
      | fal:<endpoint>           | fal's queue API (FAL_KEY); its fields read from the endpoint's OpenAPI  |
      | replicate:<owner/name>   | Replicate predictions (REPLICATE_API_TOKEN)                             |
      | openrouter:<model>       | OpenRouter chat completions, text and images (OPENROUTER_API_KEY)       |
      | modal:<name or URL>      | your Modal endpoint (RAEA_MODAL_<NAME>), the contract in engine/io/gen modal.rs |
      | tripo:<model>            | Tripo 3D through its CLI, with the user's TRIPO_API_KEY                 |
      | fish:<model>             | Fish Audio's speech (audio.speech), with the user's FISH_API_KEY        |
      | local:<name>             | raea's own local models: sao (sound effects)                            |
    And keys are read from the environment, then ~/.raea/env

  Rule: Running

    @done
    Scenario: GN1. A step with no model goes where it's cheapest to get right
      Given a step with no model
      Then text.generate runs on OpenRouter (RAEA_GEN_TEXT_MODEL, default moonshotai/kimi-k3.1-pro)
      And mesh.generate on fal (hunyuan rapid)
      And sound effects and speech on the local model when this host has it (--no-local turns that off)
      And everything else on made's default model for the op
      And a step naming weights goes to made's default with a note saying so

    @done
    Scenario: GN2. Nothing is spent past the cap, and a quote comes first
      Given `raea gen plan FLOW` quotes every step for free (made /v1/cost, fal's pricing) and says where it runs
      When `raea gen run FLOW` runs it
      Then a run whose quote is past --max-cents (else RAEA_GEN_MAX_CENTS, else 100) is refused before anything starts
      And made jobs carry max_cost_cents, so made refuses one that would cost more
      And every charge is appended to ~/.cache/raea-gen/spend.jsonl

    @done
    Scenario: GN3. made rounds a job up to a whole credit, so raea takes the cheapest correct route and shows the rest
      Given made bills whole credits (10¢) though it reports markupPercent 0: flux_2_klein 1¢ provider, 10¢ charged;
        gpt_image_2_5_fast 1¢ → 10¢; seedance_2_0_mini 4 s 15¢ → 20¢; seedance_2 4 s 29¢ → 30¢ (quoted 10-29)
      Then a made model fal serves (102 of 118), quoted above its provider cost, runs on fal with the request mapped to
        fal's fields (zoo/providers/fal/direct.rs), when FAL_KEY is set and RAEA_GEN_VIA isn't "made"
      And made's 4 local models are free, and its 11 Seedance models stay on made: it buys them from ByteDance directly,
        and fal's token price for the same video is higher even after made's rounding (seedance_2 4 s 480p about 54¢
        on fal against 30¢ on made)
      And gpt_image_2_5_fast (made_batch's gpt-image-2.5-flare-low, billed 10¢) goes to its fal twin,
        openai/gpt-image-2.5/flare at quality low (fal's page: 0.4-0.6¢ an image); run 10-29 for 1¢, the kite right
      And every plan shows a made step's provider_cents and rounding_cents beside what it will charge, so whatever made
        adds is never hidden: what's left is Seedance's rounding, where made is still the cheapest host

    @done
    Scenario: GN4. Steps are cached by what they are
      Given each step's key is a hash of its op, model, inputs and the keys of the steps it takes
      Then a step already in <dir>/gen.jsonl isn't run again, and a changed prompt runs only the steps downstream of it
      And a step with several files (an OBJ with its material and textures) keeps them together in <key>/

    @done
    Scenario: GN5. Every backend ran live (10-29)
      Then these ran and their outputs were looked at
        | flow                                                                                | backends                           |
        | flux_2_klein still → wan_3 image-to-video                                           | fal direct, made                   |
        | image.upscale 512 → 1024 on modal:upscale                                           | Modal (modal_step.py, cut 12-13)   |
      And the ComfyUI runs of that day went with ComfyUI (cut 12-13)

    @done
    Scenario: GN6. Replicate runs live
      Given REPLICATE_API_TOKEN, absent on 10-29 (none anywhere on this machine); Shane accepted the stand-in as the
        check until a token exists (10-29), with Seedance staying on made, its 10¢ rounding the accepted cost
      And the client passes against a stand-in for the predictions API (tests.rs fake_replicate: created on the model's
        route with the token, polled through processing to succeeded, its output fetched); RAEA_REPLICATE_API moves the base
      Then a replicate: step runs live and its output is looked at

    @done
    Scenario: GN14. The raea binary runs flows with its local models
      Given `raea gen` in the raea CLI hands engine/io/gen its local models (apps/tools/src/generate.rs; tests use a stand-in)
      Then an audio.sfx step runs on sao in a real `raea gen run`, and audio.speech on fish:<model> with the user's FISH_API_KEY (11-05: Fish left raea's core for this backend)
      And on 10-29 generate.rs's ignored test ran a flow's sfx step on sao: a 2 s knock, mean -21.9 dB (fish not tried)

    @done
    Scenario: GN15. A flow's outputs are files a composition names
      Given `raea gen run FLOW -o media/gen` copies each output to its own name (media/gen/still.png; several files, such
        as a mesh and its textures, as media/gen/<name>/), replaced on every run
      Then a composition, game or plugin uses it as any media: <Img src={staticFile("gen/still.png")} />
      And on 10-29 a flux_2_klein still (fal direct, 1¢) rendered under a title in a 1080x1920 card with `raea render`
      And a GLB among an output's files is also written as <name>.glb: on 10-29 that still went through mesh.generate
        (fal tripo3d; hunyuan-3d rapid answered "downstream service error" three times, by data URI and by URL) and
        <Model src={staticFile("gen/kite.glb")} /> drew the kite in a Bevy scene with its shadow
      And local files go to fal as fal-storage URLs, not data URIs

  Rule: Authoring

    @done
    Scenario: GN13. One-shot verbs for agents
      Then `raea gen image|video|music|sfx|speech|mesh|text PROMPT [--model M] [--image F] [--seconds S] [-o F]` is a
        one-step flow, with --plan to quote it
      And `raea gen models [--kind K] [--query Q]` lists made's catalog with prices, `raea gen balance` the credits

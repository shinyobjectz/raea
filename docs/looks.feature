Feature: A look is an effect a piece writes; the docs teach only that

  Shane, 11-25: "we should be getting rid of looks generally and only focus on custom looks and custom shaders only. i
  notice when we pre-define looks it just over uses them." Then: "just make it so a look is a writable effect that can
  be created so we have backwards compatibility and we could author more. the big thing is removing the importance of
  it from skills and documentation so it's not something even mentioned other than writing your own and suggesting to
  write your own or build custom shaders."

  So nothing is deleted. The looks raea shipped keep rendering for the pieces made with them. A new look is written with
  defineLook in the piece's project, and the skill, the guides and the manual mention only that.

  Rule: The looks raea shipped stay, unmentioned

    Scenario: LK0. Kept for the pieces that use them
      Given the looks raea shipped:
        | look | where |
        | <Look mode="site" / "pixel" / "ink" / "paint" / "cartoon">, its cuts' styles | sdk/render/src/3d/look.tsx; systems/look |
        | PaintExtension; a Splat's, a light's `paint`; Grass in the look's wind | extensions.tsx, splat.tsx, lights.tsx, grass.tsx |
        | ToonMaterial, ToonExtension | extensions.tsx; systems/material/src/toon.rs |
        | Model's `look` (solid, pixel, site) | model.tsx |
        | GRADES / gradeLook (clean, cinematic, gritty, vintage) | sdk/render/src/3d/grades.ts |
        | the three.js host's ports | sdk/r3f/src/three/paint.ts, effects.ts |
      Then each keeps working as it does, so Swamp, Swamp-Side Mayor, corpo, the crew project, Stay and the meadow render
        as before
      And each one's docstring says it's kept for the pieces made with it and points to defineLook
      And no guide, router, skill page or manual page teaches or suggests one

  Rule: A look is written

    Scenario: LK1. defineLook
      Given `defineLook({ name, defaults, surface, frame, effects })` from raea/post_process (and raea/3d)
      Then it returns a component a project keeps in components/look/ and every shot places once in the Canvas3D
      And `surface` is a <SurfaceShader> over every lit standard surface (`fn surface`, `fn lit`), `frame` a list of
        <FramePass>es in order (`fn shade`, frame(uv), depth(uv), normal(uv)), `effects` the effects it sets beside them
      And each is a value or a function of the look's props and the frame (frame, fps, time, width, height)
      And status (11-25): built in sdk/render/src/3d/look.tsx, exported from @raea/render/3d and raea/post_process;
        bevy/looks.md's example ("print": bands in a `lit` hook, a line where the depth jumps, grain seeded by the
        frame) renders through it

    Scenario: LK2. The docs teach writing your own
      Given a request for a style ("make it painted", "a cartoon", "pixel art", "a cinematic grade")
      When an agent opens the skill or the guides
      Then bevy/looks.md shows how to name what a reference does (value, colour, edges, texture, what stays out), put
        each part on the surface or in a frame pass, and write it with defineLook
      And no other page names a shipped look
      And status (11-25): bevy/looks.md written; post, materials, assets, lights, limits, meshes, splats, characters,
        shots, solari, motion/3d, components, bevy.md and the skill's 3d.md cleared; the skill's copies follow on
        `tools/skills.sh gen`; Look's docstring points to defineLook (the other shipped looks' docstrings next)

    Scenario: LK3. A check keeps them out of the docs
      Given LK2 landed
      Then docs/skills.glossary.md retires ToonMaterial, ToonExtension, PaintExtension, `<Look mode` and gradeLook, so
        `tools/skills.sh check` fails a guide or skill page that names one
      And docs/manual/reference/sdk leaves them out (it is generated from the SDK: the shipped looks marked so)
      And status (11-25): held back until LK2 lands, since a lane with HEAD's guides fails on it

    Scenario: LK4. What a written look can't read becomes a general input
      Given a look that needs something a surface shader or a frame pass can't read (the suns' shadow maps in a pass, a
        composition pass mask, a world position in a pass)
      Then that becomes an input of FramePass or SurfaceShader, documented in bevy/looks.md, never a shipped look

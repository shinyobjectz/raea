@spec
Feature: A shipped game taken apart into a kit an ad is built from
  An ad for a game is best made from the game itself: its characters, skins, effects and upgrades as the game draws
  them, its art, its sounds and its numbers. raea-decompose reads them from the build a store ships, whatever engine
  made it, without the engine's editor and without running the game, into one engine-neutral kit.

  Rule: DC1. One kit, whatever the engine
    `raea-decompose INPUT -o KIT` finds the engine (Unity, Godot 4, Unreal) in an .apk, .xapk or .apkm (split
    packages merge into one tree), a .pck, a Paks folder or a Data folder, and writes kit.json (the game, its entities
    with a kind, the reason for the kind and tags, what was skipped and why) and models/*.glb.

    @done
    Scenario: DC1a. A kit's glb reads back in an independent glTF reader
      Given a skinned, morphing, animated triangle with an unlit textured material
      When it is written as a glb
      Then the gltf crate reads back its mesh, skin, morph target, clip and material

    @done
    Scenario: DC1b. Each entity says what it is to an ad
      Given entities named and tagged as a game names them
      When they are classified
      Then each has a kind (character, skin, effect, upgrade, prop...) and the words that decided it

  Rule: DC2. The engines' own data, read as the engine lays it out
    Unity through unity-rs (vendored): prefabs with geometry, with their textures, skins and clips; ScriptableObjects
    as data tables by script class, read through a schema made from the game's own assemblies when the build strips
    its TypeTrees. Godot 4 natively: the pack, binary resources, compressed textures, built-in primitive meshes and
    scripted Resources as tables. Unreal through ue-export (CUE4Parse): meshes, materials with their parameters,
    animations (borrowed from a compatible skeleton when a mesh has none), DataTables and CurveTables.

    @done
    Scenario: DC2a. Rotations and transforms survive each engine's conventions
      Given a transform in Unity's, Godot's and Unreal's axes and rotation orders
      When it is converted to glTF's and back
      Then it is the same transform

  Rule: DC3. A box makes a kit from a store page
    `raea-game-kit GAME` takes a package id or a Google Play link (fetched by `raea-game-fetch` through apkeep), or a
    build someone handed over, and makes kits/NAME: the 3D kit, the game's 2D art (Unity Sprites, or a non-Unity
    build's own pictures), its sounds as WAV, its launcher icon and a SUMMARY.md. A fetched game's kit is made once
    per box and linked into each project that asks for it. Encrypted bundles are skipped, never cracked; nothing
    fetched is installed or run. The box image builds raea-decompose from this folder at the last commit that changed
    it, with apkeep pinned by version and sha256.

    Scenario: DC3a. A decomposed-ads run starts from the game's own kit
      Given a box from the image
      When an agent runs raea-game-kit with a game's Play link
      Then kits/NAME holds its models, art, sounds and icon, and SUMMARY.md says what is in it

  Rule: DC4. A kit carries the game's scenes, rebuilt as the game draws them
    An ad rebuilt from a game stages the game's own levels and characters, not a screen capture with overlays. So a
    kit's scenes/ holds each scene the game ships, rebuilt: Unity's scene files and prefabs (hierarchy, transforms,
    SpriteRenderers and uGUI Images as textured quads with nine-slices, crops, tints, flips and CanvasGroup alpha, a
    material's own texture where its shader draws that instead of the sprite, sorting layers and orders, cameras,
    Animator clips; 3D prefabs stay in models/) and Godot's scenes (2D: Node2D
    transforms, Sprite2D and AnimatedSprite2D in z_index and tree order, Camera2D; 3D: the scene's glb and its
    Camera3D). Each is a glb with the game's hierarchy and clips plus scenes/ID.json naming its camera, its bounds,
    its marked points, its texts and effects, and every node by path with its place at rest; kit.json lists them by
    role (level, scene, character, prop, effect, screen), so a composition loads one with <Model>, hides or moves
    its nodes by name and films it with the game's own camera. Tile maps are not carried yet and say so.

    @done
    Scenario: DC4a. A 2D scene's pictures draw in the game's order in any glTF reader
      Given a level with a ground and a hero the game draws over it, though its own z puts the hero further away
      When the scene is staged and written as a glb
      Then the gltf crate reads back one shared picture, unlit blended double-sided materials, and the hero nearer
      the camera than the ground

    @done
    Scenario: DC4b. A UI part stands where its anchors put it
      Given a RectTransform anchored to its parent's top centre, and one stretched across it
      When its layout is read from the build's bytes and placed in its parent's rect
      Then it stands where Unity would put it, and bytes of another layout are refused rather than misread

    Scenario: DC4c. A shipped game's scenes come out filmable
      Given a Unity 2D game's Android build and a Godot 2D and 3D game's pack
      When each is decomposed
      Then kit.json lists their levels, characters and screens with a camera or bounds to film them by, and each
      glb rendered with that camera looks like the game

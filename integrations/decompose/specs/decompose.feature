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

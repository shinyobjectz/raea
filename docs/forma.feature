@spec
Feature: forma, a headless modeller for hard-surface parts, run as its own program
  Shane, 2026-12-03, on github.com/wrong-nebula/forma: "can we make this an external package and integration we can
  use or allow agents to download... its a gpl license so idk what that means for us". forma is a ~1 MB pure-Rust
  modeller built for agents: a few lines of its pipe language (`box(4, 2, 0.4) | bevel(vertical, 0.25) | cut(cyl(0.5,
  1))`) make a watertight mesh with exact sizes in milliseconds, with semantic edge and face selectors instead of vertex
  indices. On 12-03 ten parts (gears, a flange, a threaded bolt, a mug, an enclosure, a lathed pawn, a lofted bottle,
  a table, a desk lamp, a lettered plate) each built in about 0.2 s through its npm CLI, and loaded straight into raea
  with <Model>. Two faults showed under raea's light: every colour pale (forma writes the sRGB value it was given into
  baseColorFactor, which glTF reads as linear) and every curve faceted (one normal per face). Its text is a blocky
  capitals-only face, and it can't make anything organic.

  The licence: forma is GPL-3.0-or-later, raea is FSL-1.1, and the two can't be combined into one program. So raea
  never links forma's crates or bundles its WebAssembly into the SDK, the CLI or the apps. raea downloads forma's own
  release and runs it as a separate program, as it already does Blender (apps/tools/src/blender.rs), and works only
  on the files forma writes. The GPL covers forma, not what it makes, and running it on raea cloud isn't distributing
  it (GPLv3, not the AGPL).

  Where it sits beside raea's own modelling (docs/blender.feature's framing): TSX is the scene; solids, sdf and grow
  make what numbers or rules define inside raea; forma is a faster way to make a hard-surface part an agent can check
  by its numbers (watertight, volume, box) before anyone looks; Blender stays the workshop for assets that are already
  good; raea gen and CC0 libraries make what looks define.

  Background:
    Given raea pins one forma version (apps/forma VERSION, 0.4.4) with a hash for each download it makes
    And forma lives in ~/.raea/tools/forma, or wherever `git config --global raea.forma` points

  Rule: Getting forma

    @done
    Scenario: FM1. raea setup forma finds forma or downloads the pinned version
      Given `raea setup forma [--check] [--download]`
      When no forma is found (raea.forma, raea's download, a `forma` on PATH that says it is forma)
      Then on Linux (x86_64, aarch64) forma's static musl binary is downloaded from its GitHub release and checked
        against its pinned sha256: it needs no Node
      And elsewhere forma's npm package (forma-3d) is downloaded from the npm registry and checked against its pinned
        sha512, to be run by Node 18+ or Bun; with neither on PATH it says so before downloading anything
      And a download that doesn't match its hash installs nothing and says where it left the file
      And --check only says what would be used; --download replaces what is there
      And the report names forma's version, where it came from, and that forma is GPL and runs as its own program

  Rule: Making parts

    @done
    Scenario: FM2. raea forma makes a script's parts, strict by default
      Given `raea forma SCRIPT.forma -o OUT.glb|.stl|.obj|.3mf|.step [--unit U] [--render P.png] [--draw B.svg]`
      Then forma evaluates the script with --strict, and a .glb gets one node per named part (--scene)
      And forma's report (each part's vertices, watertight, volume, box) is printed as it wrote it
      And a part that isn't watertight is refused with forma's reason and nothing is written, unless --no-strict
      And a flag raea forma doesn't know is refused with the usage
      And `raea forma spec [--topic T] [--gbnf]` prints forma's own language reference

    @done
    Scenario: FM3. A .glb's colours are made linear, as glTF reads them
      Given a .glb forma wrote, its baseColorFactor typed as sRGB
      Then each material's colour is converted sRGB to linear (alpha kept), so terracotta reads terracotta under raea's
        light and not pink
      And the file is marked in asset.extras.raea_forma, and a marked file is never converted twice
      And `raea forma fix FILE.glb... [--smooth DEG] [--flat]` does FM3 and FM4 to a .glb forma wrote by itself (its
        MCP server's export), with no forma needed

    @done
    Scenario: FM4. A .glb's normals are smoothed where faces meet at under 40 degrees
      Given forma's one normal per face
      Then each corner takes the area-weighted mean of the faces at its position whose facing is within DEG of its own
        (--smooth DEG, 40 unless given), so a box keeps its edges and a cylinder's side turns round
      And positions, indices, UVs and the file's layout are kept byte for byte; only the normals' bytes change
      And --flat keeps forma's normals; a primitive with tangents, or one in a layout the fix doesn't read, is left alone

    Scenario: FM5. The fixed parts under raea's light match what the script asked for
      Given the 12-03 table (scratchpad forma-try): ten parts made by `raea forma`, loaded with <Model>, one still
      Then each part's lit colour is within a JND of its typed colour lit the same way in a raea <Cuboid>
      And no curved part shows facets in a 4x crop

  Rule: Agents

    @done
    Scenario: FM6. raea skills install adds forma's MCP server
      Given `raea skills install --agent claude|codex|kimi|gemini`
      Then beside `blender`, a `forma` MCP server is registered: `npx -y -p forma-3d@VERSION forma-3d-mcp` (through
        `cmd /c` on Windows), fetched by npx when the agent first starts it
      And a server the person already registered under the name is left as they set it; --no-mcp adds neither

    Scenario: FM7. The raea skill says when forma is the tool and when it isn't
      Given the raea skill (raea-skills, skills/raea/3d.md)
      Then it names forma for hard-surface parts numbers define (mechanical parts, props with exact sizes, a blockout's
        furniture) and `raea forma` over forma's own CLI, so the .glb comes out fixed
      And it names what forma is wrong for: anything organic (people, animals, cloth, plants), textures, lettering
        that has to look good, and the scene itself, which stays TSX
      And it says the MCP server's exports aren't fixed: a part meant for a render goes through `raea forma`, or
        `raea forma fix FILE.glb` after the server exported it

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

  forma 0.4.5 (12-04) fixed both in forma itself: its .glb writes colours linear (forma #101) and smooths normals where
  faces meet under 35 degrees by default (forma #137; a script's smooth(angle=) or flat() says otherwise). So raea pins
  0.4.5 and changes nothing in forma's files. The fix raea first wrote after forma (apps/forma/src/glb.rs and `raea
  forma fix`) was taken out on 12-06: it never checked forma's version, so with 0.4.5 it made colours linear twice and
  every part came out dark.

  The licence: forma is GPL-3.0-or-later, raea is FSL-1.1, and the two can't be combined into one program. So raea
  never links forma's crates or bundles its WebAssembly into the SDK, the CLI or the apps. raea downloads forma's own
  release and runs it as a separate program, as it already does Blender (apps/engines/src/blender.rs), and works only
  on the files forma writes. The GPL covers forma, not what it makes, and running it on raea cloud isn't distributing
  it (GPLv3, not the AGPL).

  Where it sits beside raea's own modelling (integrations/blender/specs/blender.feature's framing): TSX is the scene; solids, sdf and grow
  make what numbers or rules define inside raea; forma is a faster way to make a hard-surface part an agent can check
  by its numbers (watertight, volume, box) before anyone looks; Blender stays the workshop for assets that are already
  good; raea gen and CC0 libraries make what looks define.

  Background:
    Given raea pins one forma version (integrations/forma/crates/forma VERSION, 0.4.5) with a hash for each download it makes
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
    Scenario: FM3. A .glb's colours are forma's, linear as glTF reads them
      Given a .glb forma 0.4.5 or later wrote
      Then each material's baseColorFactor is the script's sRGB colour made linear by forma (alpha kept), so terracotta
        reads terracotta under raea's light and not pink
      And raea writes nothing into the file: the same .glb comes from `raea forma`, forma's own CLI and its MCP server

    @done
    Scenario: FM4. A .glb's curves are smooth and its edges sharp, by forma
      Given a .glb forma 0.4.5 or later wrote
      Then its normals are smoothed where faces meet under 35 degrees, so a box keeps its edges and a cylinder's side
        turns round; a script's smooth(angle=DEG) or flat() changes that part's
      And a forma other than the pinned one (raea.forma, or one on PATH) is named in `raea forma`'s report and in
        `raea setup forma`'s, which says that before 0.4.5 colours come out pale and curves faceted

    Scenario: FM5. forma's parts under raea's light match what the script asked for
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
        furniture), and `raea forma` as the checked way to run it: the pinned forma, strict, one node per part
      And it names what forma is wrong for: anything organic (people, animals, cloth, plants), textures, lettering
        that has to look good, and the scene itself, which stays TSX
      And it says forma's own output is right as written (colours linear, curves smooth), from the CLI or the MCP
        server alike, so an MCP export needs nothing done to it

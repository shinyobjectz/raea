Feature: one check (12-04, Shane: "fix how every agent checks its work ... all that exists is check as the overarching
  method")

  Round 26's agents met about nine ways to check their work (CK8 names them), two of them broken on the boxes, and 183
  findings on 10 cuts of which about 10 were real faults. Every agent, on raea cloud, in the desktop app or with the
  raea skill, now has one: `raea check`.

  Rule: every rule lives in one of three places, or nowhere (12-04, Shane)
    Built in: a component or an SDK default that can't produce the fault (captions from the words file, in the safe area;
      a Region that keeps text off faces and the app's buttons; raea cut, which cuts only in pauses). Its check is a
      backstop that shouldn't fire.
    A check, hard or soft: hard is an error (a fault in the deliverable), soft a warning (a note for the person, never a
      reason to render again).
    Context the agent retrieves while it makes the work: craft and taste (how captions read, pacing, a hook, a brand's
      look, the person's past notes) live in the skill, the guides and memory. Nothing grades the work against them.
    A rule that fits none of these isn't a rule: no ritual (the agent saying it looked: `seen`) and no model's opinion
      of the work (a taste score, or a model asked whether it is good).

  Scenario: CK0 one verb
    Given any project
    When an agent or a person runs `raea check [FILE...] [--at edit|render|publish|done]`
    Then it runs every rule the project's goal holds at that moment, and nothing else checks the work
    And the check under `raea goal`, its old name, still runs as `raea check`, for boxes and tools on an older raea
    And the verbs it replaced are refused with where they went (CK8)

  Scenario: CK1 run once, after the render
    Given a render that wrote OUT.mp4 (on this machine, or on raea cloud's farm and checked by the agent VM that sent it)
    When it ends
    Then `raea check OUT.mp4 --at render` runs once and keeps OUT.check.json beside it
    And publish and done read OUT.check.json while it's no older than OUT.mp4 or its manifest, and never run its rules again

  Scenario: CK2 only real faults, one line a rule
    Given a cut
    Then it is held to: a word clipped or missing, or a line cut off while its speaker runs on (words, sound), a face cut by the frame edge (frames), text over a face,
      a sign, the app's buttons or the edit's other text, word spans drawn run together (place, floor), captions over talking (captions), the brief's must-say, never-say and
      CTA (say, never, cta), its size, length and name (shape, sizes, naming), the brief's count and open items, dead air
      in the hook or between words and a hard audio jump at a join (hook, airgaps), and what the render itself found
      (render)
    And a 3D scene, kit or shot is held to its deliverables and what its render found: clipping, a part out of place or
      under its detail, light that jumps
    And each rule says at most one line a file: its first finding and how many more like it

  Scenario: CK3 our own text from the manifest
    Given a render manifest beside a video
    Then captions, placement and size read the texts raea drew from it, never by reading the frames
    And text in the source footage (a sign, a phone's screen) is never counted as the edit's

  Scenario: CK4 no model's opinion, no ritual in the loop
    Then no check asks a model what it thinks of the work, and no check waits for the agent to say it looked
    And a check that can't run on a machine (Mac, Linux, Windows, a raea cloud agent VM) is removed, not left waiting

  Scenario: CK5 a brief that can't break the check
    Given brief.ts with `goal: [steps, cut({...})]`, `goal: steps` or `goal: cut({...})`
    Then `raea check` reads every goal in it, and never crashes on what an agent wrote
    And a cut's beats are the agent's plan, never a rule it is checked against

  Scenario: CK6 one set of instructions
    Then raea's skill, its guides, `raea help`, the AGENTS.md raea writes, raea cloud's method, workflows and skills, and
      the desktop app all name `raea check` as the one way to check, and none names a way CK8 lists as gone

  Scenario: CK7 one orchestrator, its sources, one record
    Given `raea check` on any target
    Then sdk/check's run.ts runs it, and each of raea's Rust parts runs as a source through `raea check-source ID`, which
      never runs the check it is part of
    And what the check found is kept in the project's record through `raea check-source record`, beside the renders':
      the folder with .raea/project, else the one with brief.ts, and the check says where (or that none is kept)
    And one fault that two sources measure is one finding: a rendered cut's clipped title is the render's
      (`render.clipped`), not a floor one and a render one
    And raea cloud's farm measures a cut's floor with `raea check-source floor`
    And `raea check EDIT.tsx|NAME.story.ts` runs the world source (`world.ID`: taste lines, the notes' asks, a project's
      .ts checks) and then the newest render's file sources; `--only ID` takes a rule's id bare or as `world.ID`
    And the record source sets each entry against the one before of its kind (record::compare), so `raea check --json`
      marks each finding new or carried since which entry and lists what was fixed (`--since ENTRY`, `--open`,
      `--about NAME`)

  @history
  Scenario: CK8 the ways it replaced, refused with where they went
    Given the nine ways round 26's agents met: the check, seen and judge verbs under raea goal, raea ask, raea check's
      taste, the old frames command, a lines.txt words check, raea cloud's stop critic and run eval, and the render and
      publish tools' own copies
    Then `raea ask`, `raea goal judge`, `raea judge` and `raea goal seen` are gone: raea says so, and names `raea check`
      (apps/cli/src/goal.rs gone())
    And so is `raea fingerprint`, every verb of it (deleted 12-13: heads over encoders that scored the work against a
      person's taste; their notes are the notes source's)
    And `raea floor` (the floor source's old verb) and `raea findings` (which read the record back apart from the
      check) are refused with where they went
    And no instruction names ask, judge, seen, frames check or a lines.txt words check

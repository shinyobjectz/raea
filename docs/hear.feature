@spec
Feature: Hear: a game that listens to the microphone, and words judged by meaning
  Shane, 2026-11-28, asking for Death Pitch (Raea/death-pitch): "a mic based ... game that I talk to the board of
  people ... something like Parakeet ... that is listening ... and maybe there's a small Gemma model in there that's
  actually able to do some sort of intelligence". raea already heard (`raea voice`: Silero's turns, Parakeet's words,
  for Ideate) and already read meaning (EmbeddingGemma 2 for the fingerprint), but a game could do neither: its input
  was keys, the pointer, wheels, touches and gamepads, and its models were ONNX sessions with no tokenizer.

  The model this file sets:
    1. Heard words are input, as gamepads are: marked keys on the live wire ("Heard:WORDS", "Mic:speaking"), so they
       go into the play's input log and a render of the log hears the same. Nothing a game decides waits on a clock.
    2. The listener is `raea voice` itself, started beside a played game that imports raea/hear: one hearing stack in
       raea, models loaded before the clock starts, nothing sent anywhere.
    3. Meaning is a native call on EmbeddingGemma's CPU session: the same words give the same numbers, so a step may
       fold a similarity into its state.

  Rule: hearing (raea/hear)

    @done
    Scenario: HR1. A game that imports raea/hear is listened to when it plays live
      Given a composition whose bundle carries raea/hear's mark ("raea/hear:listen")
      When it plays live (raea play, the app's stage, an exported game: runtime/live's step)
      Then runtime/live/src/hear.rs starts `raea voice --duplex` beside it (RAEA_BIN, else this raea, else raea on
        the PATH) and reads its lines on a thread
      And each live frame takes what came since the last as marked keys: "Heard:WORDS" on the frame a turn's words
        arrive, "Mic:ready" once the models are loaded, "Mic:speaking" while the person speaks, "Mic:-37.5" the
        loudness as it last came, "Mic:off" when the listener ended
      And a render, a props pass and the opening step take none of it (only a live step listens)
      And RAEA_HEAR=0 never listens; RAEA_HEAR_FROM=FILE.wav puts a recording in the microphone's place, read at the
        pace it was spoken; RAEA_HEAR_PAUSE=MS is the silence that ends a turn

    @done
    Scenario: HR2. Heard words are input: logged, replayed, read in the step
      Given a frame's keys with "Heard:" and "Mic:" marks
      Then games.ts wireKeys makes them `heard` (string[]) and `mic` ({ready, speaking, level?, off?}) on the
        frame's FrameInput, as it makes "Pad0:South" a gamepad
      And `raea play --input-log` writes them with the frame's keys (played_keys), so `raea render --input LOG`
        gives the step the same phrases on the same frames
      And raea/hear's `heard(input)`, `mic(input)`, `said(input, "next slide")` and `words(text)` read them
      And a scripted entry gives the same without a microphone: {"120": {"keys": ["Heard:we sell blankets"]}}

    @done
    Scenario: HR3. Checked end to end through a spoken recording
      Given Death Pitch's tests/hear.sh: four lines said by Pocket ("Let's go." and three lines of a pitch) put in the
        microphone's place
      Then a 40 s offscreen play logged every line as a Heard: key on its frame (measured 2026-11-28: frames 154,
        430, 619 and 792 of 1200; the microphone ready from frame 22), "Let's go." said aloud started the pitch, and
        the log folded back through the game with EmbeddingGemma judged the other three

  Rule: meaning (raea/meaning)

    @done
    Scenario: HR4. Words' meaning as a native call, pure on the CPU
      Then `text.embed {texts, as?}` gives each text's EmbeddingGemma 2 vector (768, unit length) and
        `text.similar {a, b, as?}` the cosine of each a against each b (runtime/calls/src/text.rs on
        raea-sys-columns' gemma.rs, the q8 export the library already keeps in ~/.raea/models)
      And short words are read as queries ("task: search result | query: ..."), `as: "document"` a passage
      And each text's vector is kept for the process, so a fold that asks on every frame asks the model once
      And raea/meaning's `similar(a, b)`, `embed(texts)` and `canRead()` call them

    @done
    Scenario: HR5. EmbeddingGemma tells who a phrase is for
      Given Death Pitch's first board (sustainability; word of mouth and user numbers; community and the team)
      Then for six phrases a person might say, the member they were aimed at ranks first each time (tests/judge.sh,
        2026-11-28: cosine 0.76-0.86 to the member meant, 0.62-0.73 to the others)
      And off-topic talk ("I like turtles", "my car broke down") sits at 0.51-0.63 against a slide and 0.56-0.68
        against a member's wants, a phrase about the slide 0.70-0.97: a game maps its hits from these ranges, not 0-1
      And the same phrase asked twice gives the same number

  Rule: what's left

    Scenario: HR6. Talking over the game's own voice
      Given a game that speaks (raea/speech) through speakers while it listens
      Then the listener hears the game; Death Pitch drops what's heard while a board member talks. raea voice's
        `--over` (its own voice taken out of the microphone) would need the game's speech fed to it as its reference

    Scenario: HR7. A small generative model in a game
      Given raea/ml has sessions and seeded jobs but no tokenizer call and no decoding loop (sdk/raea/docs/ml.md)
      Then a game can't yet write lines at run time (a rival pitcher, a board member's question): Gemma 3 270M or 1B
        on ONNX, decoded as a job with fixed sampling so it stays pure on the CPU

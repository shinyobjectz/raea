# vision

`raea-sys-vision`: raea's perception of footage, reading it the way an editor does, before it is used: shots and how
each begins, framing, faces, the subject, on-screen text, speech, music and silence, camera motion, and the person's
performance over time. It writes a fact sheet (`facts.json`) beside the footage, and on request mattes and object tracks.

It reads frames with Apple Vision and Core ML models (face, hands, hair, depth, object, flow, textread, sound), the same
Vision trait on open models in its perceive module, and its layout module: a frame's layout, the framing coach,
legibility. A clip's sound and cuts are heard and seen through ONNX models in its song module (beats, stems, speech and
shot cuts); ingest, shots, cuts, performance and store read a clip once, by content hash. The
`raea-perceive` command ([`tools/perceive/`](../../../tools/perceive)) runs each part from a shell.

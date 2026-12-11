# media

`raea-io-media`: decoding and encoding behind one seam (`Backend`, in [`src/codec/`](src/codec)), so an edit's clips, voice and music never depend on
one tool. A decoder answers "the frame showing at time t", so frames come back the same in any order of requests.
Muxing is pure Rust everywhere (muxide, vendored in `vendor/muxide`).

| Backend (module) | What it uses |
|---|---|
| `apple` ([`src/apple/`](src/apple)) | AVFoundation and VideoToolbox: HEVC and H.264 decode, H.264, HEVC and AAC encode |
| `soft` ([`src/soft/`](src/soft)) | portable software: openh264, re_mp4, Symphonia, Opus |
| `av1` ([`src/av1.rs`](src/av1.rs)) | dav1d decode, rav1e encode |
| `ffmpeg` ([`src/ffmpeg/`](src/ffmpeg)) | the ffmpeg CLI, as a baseline for tests |

The `apple` module and feature are Apple targets' only: elsewhere the feature adds nothing. [`src/alpha/`](src/alpha)
(the `alpha` feature) writes transparent movies: ProRes 4444 and HEVC with alpha on Apple, QuickTime Animation and PNG
everywhere.

Audio is handled as columns: decoding, mixing, resampling and loudness are raea's own code.
[`docs/licences.feature`](docs/licences.feature) records what each backend links and under which licence.

Used by [`engine/runtime/render/`](../../runtime/render), [`sdk/react/`](../../../sdk/react) and [`engine/systems/footage/`](../../systems/footage).

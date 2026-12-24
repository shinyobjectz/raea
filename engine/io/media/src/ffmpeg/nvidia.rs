//! NVIDIA's video hardware in ffmpeg's place (RAEA_NV=1)
use super::cli;

/// RAEA_NV=1 (the render farm sets it on a GPU's runs of a piece with 3D in it): NVIDIA's
/// encoder (`enc`, NVENC) or decoder (NVDEC, through CUDA) in place of libx264 and ffmpeg's own, each only once a
/// one-frame try of it worked on this machine (a GPU without the driver's video libraries keeps libx264, said once).
pub(super) fn nv(enc: bool) -> bool {
    std::env::var("RAEA_NV").as_deref() == Ok("1") && nv_works(enc)
}

/// Whether NVENC (`enc`) or NVDEC worked on this machine, tried once on one frame
pub(super) fn nv_works(enc: bool) -> bool {
    static ENC: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    static DEC: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    let tried = |args: &[&str]| cli("ffmpeg", false).ok().and_then(|mut c| c.args(["-v", "error"]).args(args).args(["-f", "null", "-"]).output().ok()).is_some_and(|o| o.status.success());
    let (cell, what, args): (_, _, &[&str]) = if enc {
        (&ENC, "NVENC", &["-f", "lavfi", "-i", "color=s=256x256:d=0.1", "-c:v", "h264_nvenc"])
    } else {
        (&DEC, "NVDEC", &["-init_hw_device", "cuda=gpu", "-f", "lavfi", "-i", "nullsrc=s=256x256:d=0.04"])
    };
    // the answer kept for the machine's later runs too (a farm container's runs after its first): a try starts CUDA,
    // and on the farm it doubled the timed run's frames (8 frames, 232 to 498 ms a frame on a T4, 11-30)
    let kept = std::env::temp_dir().join(format!("raea-{}.tried", what.to_lowercase()));
    *cell.get_or_init(|| {
        if let Ok(said) = std::fs::read_to_string(&kept) {
            return said == "1";
        }
        let ok = tried(args);
        let _ = std::fs::write(&kept, if ok { "1" } else { "0" });
        if !ok {
            eprintln!("raea: RAEA_NV=1 but {what} didn't work on this machine, so ffmpeg's own is used");
        }
        ok
    })
}

/// NVENC's arguments in libx264's place: at a CRF, constant QP at its number (on 300 frames of a 1080x1920 ad on a T4,
/// SSIM 0.9925 against libx264's 0.9924 at 11% more bytes, 11-30); else its average bitrate
pub(super) const NVENC: [&str; 14] = ["-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-bf", "2", "-g", "60", "-spatial-aq", "1", "-temporal-aq", "1"];

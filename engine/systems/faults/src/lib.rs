//! A 3D scene's faults, found from its parts' geometry and its frames, the checks scene.faults (`raea check --only scene.faults`) and a render's end
//! checks run: where the parts meet and the ones that float, sink or clip (contact), the stage checks on a render's
//! frames (stage), whether a viewer would notice a fault and where (notice), a part shown closer than its planned detail
//! (lod_plan), a render's end checks, which run them on its frames as they come (endchecks), and a character's clip held
//! to what a body does, the faults only motion shows (motion).

pub mod contact;
pub mod stage;
pub mod notice;
pub mod lod_plan;
pub mod endchecks;
pub mod motion;


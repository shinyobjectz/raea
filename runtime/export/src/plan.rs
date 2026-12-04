//! `render --plan -o PLAN.json`: what a render would show and play, frame by frame, with nothing drawn. React is stepped
//! through every frame as a render steps it, the page made to match each frame's tree and laid out (styles, fonts,
//! layout: Blitz's main world, never its render world), and each frame's sounds gathered as a render gathers them, but
//! no video's frame is decoded (the page syncs as `render --keys` does), nothing is painted and nothing is encoded.
//!
//! PLAN.json is the render manifest (`render --manifest`): width, height, fps, length, a frame entry for every frame of
//! the composition (its videos' sources, times and boxes, its text's words, boxes and sizes, its pictures), the sounds
//! heard (each clip's source, in point and frames), with "plan": true and whether a frame holds 3D. What a render's
//! manifest says that only drawing finds isn't in it: its exposure, its 3D's clipping and its layers (null).
//!
//! It is the edit moment's input (`raea goal check --at edit --manifest PLAN.json`): a cut's text in a UI zone, a
//! clip's in point inside a word, a caption over a face are known from it before any frame is drawn. A 32 s cut (952
//! frames at 1080x1920, 5 clips of one interview, a caption a line) is planned in 4 s on a raea cloud box's 8 CPUs (8 s
//! with nothing cached), where its render took 130 s on the same box and 152 s on the farm's 32 CPU containers; the
//! plan's frames and sounds are the render's own manifest's, box for box (12-04, on three projects' cuts).

use super::*;

/// Why `--plan` can't be taken with the other flags in `args`, or None. A plan is every frame of the composition, has
/// no picture, and is written where -o says.
pub fn plan_refused(args: &[String]) -> Option<String> {
    if !args.iter().any(|a| a == "--plan") {
        return None;
    }
    for f in ["--frame", "--at", "--keys", "--review", "--hold", "--aov", "--alpha", "--layers", "--audio", "--bundle"] {
        if args.iter().any(|a| a == f) {
            return Some(format!("--plan lays out every frame of the composition and draws none, so it doesn't take {f}"));
        }
    }
    let out = flag(args, "-o");
    if !out.as_deref().is_some_and(|o| o.to_lowercase().ends_with(".json")) {
        return Some("--plan writes the render manifest of every frame: -o PLAN.json".into());
    }
    if flag(args, "--manifest").is_some_and(|m| Some(&m) != out.as_ref()) {
        return Some("--plan writes its manifest where -o says (PLAN.json): leave --manifest out".into());
    }
    None
}

pub(crate) fn write(app: &mut App, page: &mut raea_runtime_page::BevyPage, cx: &mut Ctx, (w, h, fps, total): (u32, u32, f64, i64)) -> R<String> {
    let t0 = std::time::Instant::now();
    // a keyed sync places no video's frame: nothing decoded (bevy_page.rs)
    page.keyed = Some(0);
    let (mut frames, mut tones) = (Vec::with_capacity(total.max(0) as usize), Vec::new());
    let mut has3d = false;
    // RAEA_TIMES: where the plan's time goes, totals in ms
    let times = raea_io_trace::stat("RAEA_TIMES");
    let (mut t_react, mut t_sync, mut t_lay) = (0f64, 0f64, 0f64);
    for f in 0..total {
        let a = std::time::Instant::now();
        step_react(app, page, cx, (f, fps), true)?;
        let b = std::time::Instant::now();
        page.at_frame(f, fps);
        bevy_page_sync(app.world_mut(), page, cx)?;
        let c = std::time::Instant::now();
        page.lay_out();
        if let Some(m) = cx.manifest.as_mut() {
            m.push(page.manifest_frame(f));
        }
        has3d |= !cx.scene.is_empty();
        tones.push(raea_runtime_sound::tone_at(app.world_mut(), f, fps, cx.dir, media_path, true));
        frames.push((f, Frame { mix: cx.mix, page: None, sounds: cx.sounds.clone(), scene: Vec::new(), clear: None, same: false, screens: Vec::new() }));
        if times {
            t_react += (b - a).as_secs_f64() * 1e3;
            t_sync += (c - b).as_secs_f64() * 1e3;
            t_lay += c.elapsed().as_secs_f64() * 1e3;
        }
    }
    if times {
        eprintln!("raea times: react {t_react:.0} ms, page synced {t_sync:.0} ms, laid out and read {t_lay:.0} ms over {total} frames");
    }
    let to = MANIFEST.lock().unwrap().clone().ok_or("--plan: no -o PLAN.json")?;
    write_manifest_with(cx, (w, h, fps, total), Vec::new(), |cx| heard(&frames, &tones, cx, fps), |v| mark(v, has3d))?;
    Ok(format!("APPLIED  {total} frames planned in {} (laid out with nothing drawn, {:.1} s)", to.display(), t0.elapsed().as_secs_f64()))
}

/// A manifest made a plan: "plan": true, and whether any frame holds 3D (the plan draws none, so the manifest's own
/// "has3d", the drawn 3D's, would say no). Its other keys stay as a render's manifest has them.
fn mark(v: &mut Value, has3d: bool) {
    if let Some(o) = v.as_object_mut() {
        o.insert("plan".into(), json!(true));
        o.insert("has3d".into(), json!(has3d));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn a(s: &[&str]) -> Vec<String> {
        s.iter().map(|a| a.to_string()).collect()
    }

    #[test]
    fn a_plan_is_every_frame_written_where_o_says() {
        assert_eq!(plan_refused(&a(&["render", "e.tsx", "--composition", "c", "--plan", "-o", "out/c.plan.json"])), None);
        assert_eq!(plan_refused(&a(&["render", "e.tsx", "--plan", "-o", "p.json", "--manifest", "p.json", "--props", "{}"])), None);
        // not a plan: nothing to refuse
        assert_eq!(plan_refused(&a(&["render", "e.tsx", "--at", "3", "-o", "d/"])), None);
        assert!(plan_refused(&a(&["render", "e.tsx", "--plan", "-o", "c.mp4"])).unwrap().contains("-o PLAN.json"));
        assert!(plan_refused(&a(&["render", "e.tsx", "--plan"])).unwrap().contains("-o PLAN.json"));
        assert!(plan_refused(&a(&["render", "e.tsx", "--plan", "--at", "0,30", "-o", "p.json"])).unwrap().contains("--at"));
        assert!(plan_refused(&a(&["render", "e.tsx", "--plan", "--keys", "k.json", "-o", "p.json"])).unwrap().contains("--keys"));
        assert!(plan_refused(&a(&["render", "e.tsx", "--plan", "-o", "p.json", "--manifest", "m.json"])).unwrap().contains("--manifest"));
    }

    #[test]
    fn a_plan_says_so_in_the_manifests_own_shape() {
        let mut v = json!({"width": 1080, "height": 1920, "fps": 30.0, "length": 2, "frames": [{"frame": 0}, {"frame": 1}], "has3d": false, "layers": null, "sounds": {"clips": []}});
        mark(&mut v, true);
        assert_eq!(v["plan"], true);
        assert_eq!(v["has3d"], true);
        // every key a render's manifest has stays, so a reader of one reads the other
        for k in ["width", "height", "fps", "length", "frames", "layers", "sounds"] {
            assert!(v.get(k).is_some(), "{k}");
        }
        assert_eq!(v["frames"].as_array().unwrap().len(), 2);
    }
}

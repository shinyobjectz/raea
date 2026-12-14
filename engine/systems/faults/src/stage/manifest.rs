//! The render manifest and the stage checks: each frame's page read from it (what SG11 and SG14 hold the parts to),
//! and what the checks write into it of the parts (what SG9 names and samples).

use std::collections::{BTreeMap, BTreeSet, HashMap};

use glam::Mat4;
use raea_core_scene::{Item, base_ident, spawn_sig};
use serde_json::{Value, json};

use crate::stage::{Page, Words};

/// A render of at most this many frames is stills (`--frame`, `--at`): its manifest names each frame's parts on screen
const STILLS: usize = 16;
/// More than this many parts mounting or unmounting between two frames is a remount
const REMOUNT: usize = 20;
/// A model's world transform changing by more than this (any entry of its matrix) from one frame to the next is a move
const MOVED: f32 = 1e-4;

/// What each frame (`nums`) of the manifest's frames draws in its page: its words (what they say, their ink's box,
/// whether they may sit on a part), its videos' boxes and its pictures', the nearly invisible left out, and a CSS
/// background (a colour or a gradient) over half the w x h frame or more: the page's ground, under the 3D or alone, not
/// something shown (an <img> or an svg is). The film's blank cream frame at 6:04 read as full while its background
/// counted (SG14).
pub fn pages(frames: &[Value], nums: &[i64], w: u32, h: u32) -> Vec<Page> {
    let by: HashMap<i64, &Value> = frames.iter().filter_map(|e| Some((e["frame"].as_i64()?, e))).collect();
    // an entry's box as [x0, y0, x1, y1], when it shows
    let shown = |e: &Value, key: &str| {
        let b: Vec<f32> = e.get(key)?.as_array()?.iter().filter_map(|v| Some(v.as_f64()? as f32)).collect();
        let [x, y, bw, bh]: [f32; 4] = b.try_into().ok()?;
        (bw > 0.0 && bh > 0.0 && e["opacity"].as_f64().unwrap_or(1.0) >= 0.1).then_some([x, y, x + bw, y + bh])
    };
    fn list<'a>(e: Option<&&'a Value>, key: &str) -> impl Iterator<Item = &'a Value> {
        e.and_then(|e| e[key].as_array()).into_iter().flatten()
    }
    let words = |t: &Value| {
        let text = Some(t["text"].as_str()?.trim()).filter(|s| !s.is_empty())?.into();
        let points = serde_json::from_value::<[f32; 3]>(t["points"].clone()).ok();
        Some(Words { text, bx: shown(t, "ink").or_else(|| shown(t, "box"))?, allow_overlap: t["allowOverlap"] == true, points })
    };
    nums.iter()
        .map(|f| Page {
            words: list(by.get(f), "text").filter_map(words).collect(),
            videos: list(by.get(f), "videos").filter_map(|v| shown(v, "box")).collect(),
            pictures: list(by.get(f), "pictures").filter_map(|v| shown(v, "box").filter(|b| !matches!(v["kind"].as_str(), Some("fill" | "background")) || (b[2] - b[0]) * (b[3] - b[1]) < 0.5 * (w * h) as f32)).collect(),
        })
        .collect()
}

/// What the manifest says of a render's parts: for stills, each frame's parts on screen and their boxes (`parts`); for
/// a longer render, the frames where more than REMOUNT parts mount or unmount (`remounts`). SG9 re-renders the frame
/// after each remount alone and names the parts under a patch that differs.
pub fn seen(all: &[Vec<Item>], nums: &[i64], w: u32, h: u32) -> Value {
    let mut m = Mounts::new(w, h);
    for (its, f) in all.iter().zip(nums) {
        m.push(*f, its);
    }
    m.value()
}

/// seen as a render's frames come: each frame's count against the one before, one count held at a time (a film's
/// 13,175 at once were a GB), and each frame's parts on screen while it may still be stills.
pub struct Mounts {
    w: u32,
    h: u32,
    n: usize,
    stills: Vec<Value>,
    before: Option<Counted>,
    remounts: Vec<i64>,
    models: BTreeMap<(String, String), Shown>,
    last: Option<i64>,
}

/// A model as a render shows it (by what it draws, its `src`): the frames it's on, whether it moved in the world (its
/// own transform, the camera's left out), the clips it played (`animation`), and the runs of frames where it did
/// either. The rebuilt pack (raea sdk/check) holds a game's ad to its scenes staged, not stood still under a moving
/// camera (B140: a decomposed round's cuts moved only the camera over its characters)
#[derive(Default)]
struct Shown {
    first: i64,
    last: i64,
    moved: bool,
    clips: BTreeSet<String>,
    worlds: Vec<Mat4>,
    active: Vec<[i64; 2]>,
}

impl Mounts {
    pub fn new(w: u32, h: u32) -> Mounts {
        Mounts { w, h, n: 0, stills: Vec::new(), before: None, remounts: Vec::new(), models: BTreeMap::new(), last: None }
    }

    /// The next frame (its number, `frame`) and its parts.
    pub fn push(&mut self, frame: i64, its: &[Item]) {
        if self.n < STILLS {
            self.stills.push(json!({"frame": frame, "parts": crate::stage::on_screen(its, self.w, self.h)}));
        } else {
            self.stills.clear();
        }
        let now = counted(its);
        if self.before.as_ref().is_some_and(|b| changed(&now, b) > REMOUNT) {
            self.remounts.push(frame);
        }
        self.before = Some(now);
        self.shown(frame, its);
        self.n += 1;
    }

    /// Track instances by source and name. A name distinguishes copies of the same file even when their draw order changes.
    fn shown(&mut self, frame: i64, its: &[Item]) {
        let mut now: BTreeMap<(&str, &str), Vec<&Item>> = BTreeMap::new();
        for it in its.iter().filter(|it| it.kind == "model") {
            if let Some(src) = it.props.get("src").and_then(Value::as_str) {
                now.entry((src, base_ident(it))).or_default().push(it);
            }
        }
        let before = self.last;
        for ((src, name), all) in now {
            let s = self.models.entry((src.to_owned(), name.to_owned())).or_insert_with(|| Shown { first: frame, ..Default::default() });
            let worlds: Vec<Mat4> = all.iter().map(|it| it.world).collect();
            let shown_before = before.is_some_and(|b| s.last == b) && s.worlds.len() == worlds.len();
            let moved = shown_before && worlds.iter().zip(&s.worlds).any(|(a, b)| !a.abs_diff_eq(*b, MOVED));
            let clips: Vec<String> = all.iter().filter_map(|it| it.props.get("animation")).map(|c| c.as_str().map_or_else(|| c.to_string(), str::to_string)).collect();
            s.moved |= moved;
            s.clips.extend(clips.iter().cloned());
            if moved || !clips.is_empty() {
                match s.active.last_mut() {
                    Some(r) if before == Some(r[1]) => r[1] = frame,
                    _ => s.active.push([frame, frame]),
                }
            }
            (s.last, s.worlds) = (frame, worlds);
        }
        self.last = Some(frame);
    }

    /// What the manifest says: stills' parts on screen, a longer render's remounts.
    pub fn value(self) -> Value {
        let mut v = if self.n <= STILLS { json!({"parts": self.stills}) } else { json!({"remounts": self.remounts}) };
        if !self.models.is_empty() {
            v["models"] = self.models.into_iter().map(|((src, _), s)| json!({"src": src, "first": s.first, "last": s.last, "moved": s.moved, "clips": s.clips, "active": s.active})).collect();
        }
        v
    }
}

type Counted = HashMap<(&'static str, String, u64), i64>;

/// A frame's parts as a count by what they are: kind, name, what they draw.
fn counted(its: &[Item]) -> Counted {
    let mut m = Counted::new();
    for it in its {
        *m.entry((it.kind, base_ident(it).to_string(), spawn_sig(it, false))).or_default() += 1;
    }
    m
}

/// How many parts mount or unmount from one frame's count to the next's.
fn changed(a: &Counted, b: &Counted) -> usize {
    let off = |x: &Counted, y: &Counted| x.iter().map(|(k, n)| (n - y.get(k).copied().unwrap_or(0)).max(0) as usize).sum::<usize>();
    off(a, b) + off(b, a)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use glam::{Mat4, Vec3};
    use raea_core_scene::Item;
    use serde_json::json;

    fn model(src: &str, at: f32, animation: Option<&str>) -> Item {
        let mut props = serde_json::Map::new();
        props.insert("src".into(), json!(src));
        animation.into_iter().for_each(|a| _ = props.insert("animation".into(), json!(a)));
        Item { kind: "model", props: Arc::new(props), shape: None, at: None, material: None, world: Mat4::from_translation(Vec3::new(at, 0.0, 0.0)) }
    }

    #[test]
    fn named_models_keep_their_source_and_track_motion_separately() {
        let named = |name: &str, x| {
            let mut it = model("media/hero.glb", x, None);
            Arc::make_mut(&mut it.props).insert("name".into(), json!(name));
            it
        };
        let mut m = super::Mounts::new(1080, 1920);
        m.push(0, &[named("near", 0.0), named("far", 5.0)]);
        m.push(1, &[named("far", 5.0), named("near", 0.0)]);
        m.push(2, &[named("near", 1.0)]);
        let v = m.value();
        let models = v["models"].as_array().unwrap();
        assert_eq!(models.len(), 2);
        assert!(models.iter().all(|s| s["src"] == "media/hero.glb"));
        assert_eq!(models.iter().filter(|s| s["moved"] == true).count(), 1);
        assert_eq!(
            models.iter().find(|s| s["moved"] == true).unwrap()["active"],
            json!([[2, 2]])
        );
    }

    #[test]
    fn the_manifest_says_which_models_moved_or_played_a_clip_and_when() {
        let mut m = super::Mounts::new(1080, 1920);
        // a level stood still for 4 frames, a hero walking in on frames 1-2 and standing on 3, a coin spinning from frame 2
        for f in 0..4 {
            let mut its = vec![model("media/level.glb", 0.0, None), model("media/hero.glb", f.min(2) as f32, None)];
            if f >= 2 {
                its.push(model("media/coin.glb", 5.0, Some("Spin")));
            }
            m.push(f, &its);
        }
        let v = m.value();
        let by = |src: &str| v["models"].as_array().unwrap().iter().find(|x| x["src"] == src).unwrap().clone();
        assert_eq!(by("media/level.glb"), json!({"src": "media/level.glb", "first": 0, "last": 3, "moved": false, "clips": [], "active": []}));
        assert_eq!((by("media/hero.glb")["moved"].clone(), by("media/hero.glb")["active"].clone()), (json!(true), json!([[1, 2]])));
        assert_eq!((by("media/coin.glb")["clips"].clone(), by("media/coin.glb")["active"].clone(), by("media/coin.glb")["first"].clone()), (json!(["Spin"]), json!([[2, 3]]), json!(2)));
    }

    #[test]
    fn a_frames_page_is_its_words_videos_and_pictures() {
        let frames = vec![json!({"frame": 7, "text": [
            {"text": "Hello", "box": [0, 0, 400, 40], "ink": [10, 0, 100, 40], "opacity": 1.0},
            {"text": "faded", "box": [0, 50, 400, 40], "opacity": 0.05},
            {"text": "on it", "box": [0, 100, 400, 40], "allowOverlap": true}
        ], "videos": [{"box": [0, 0, 1920, 1080], "opacity": 1.0}], "pictures": [{"box": [5, 5, 10, 10]}]})];
        let p = super::pages(&frames, &[7, 8], 1920, 1080);
        assert_eq!(p.len(), 2);
        assert_eq!(p[0].words.len(), 2, "{:?}", p[0].words);
        assert_eq!((p[0].words[0].bx, p[0].words[1].allow_overlap), ([10.0, 0.0, 110.0, 40.0], true));
        assert_eq!((p[0].videos.len(), p[0].pictures[0]), (1, [5.0, 5.0, 15.0, 15.0]));
        assert!(p[1].words.is_empty() && p[1].videos.is_empty());
    }

    #[test]
    fn the_pages_background_fill_is_ground_not_shown() {
        // the film's 6:04: its cream background, twice, full frame, and a gradient; a lower third's bar and a photo stay
        let frames = vec![json!({"frame": 1, "pictures": [
            {"kind": "fill", "box": [0, 0, 1920, 1080], "opacity": 1.0},
            {"kind": "fill", "box": [0, 0, 1920, 1080], "opacity": 1.0},
            {"kind": "fill", "box": [52, 862, 645, 44], "opacity": 1.0},
            {"kind": "background", "box": [0, 0, 1920, 1080], "opacity": 1.0},
            {"kind": "img", "box": [0, 0, 1920, 1080], "opacity": 1.0}
        ]})];
        let p = super::pages(&frames, &[1], 1920, 1080);
        assert_eq!(p[0].pictures, vec![[52.0, 862.0, 697.0, 906.0], [0.0, 0.0, 1920.0, 1080.0]]);
    }
}

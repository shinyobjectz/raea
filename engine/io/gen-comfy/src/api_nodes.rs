//! ComfyUI's partner API nodes as flow steps: the node's class finds its vendor's model in the zoo's table
//! (raea_zoo::comfy_nodes: made.app's for pictures, video and sound, fal's for meshes, OpenRouter's for the chat
//! nodes), and its `model` setting, when it has one, picks the version. Luma, Pixverse, Vidu and Runway stay ComfyUI.

use serde_json::{Map, Value as J, json};

use raea_io_gen_core::flow::Step;
use raea_zoo::comfy_nodes::{TABLE, VERSIONS};

/// ComfyUI input names and the flow input each becomes.
const NAMES: &[(&str, &str)] = &[
    ("prompt", "prompt"), ("text", "prompt"), ("negative_prompt", "negative"), ("seed", "seed"), ("aspect_ratio", "aspect_ratio"),
    ("duration", "seconds"), ("resolution", "resolution"), ("generate_audio", "audio"),
    ("first_frame", "start_image"), ("start_frame", "start_image"), ("start_image", "start_image"),
    ("end_frame", "end_image"), ("last_frame", "end_image"), ("end_image", "end_image"),
    ("image", "image"), ("images", "image"), ("input_image", "image"), ("reference_images", "refs"), ("reference_image", "refs"),
    ("video", "video"), ("audio", "x_audio"),
];

/// A partner node as a step (its links still `[id, slot]`, for the lifter to point at steps), or None.
pub fn api_step(class: &str, inputs: &Map<String, J>) -> Option<Step> {
    let (row, does, model) = TABLE.iter().find(|(prefix, _, _)| class.starts_with(prefix))?;
    let setting = inputs.get("model").and_then(|m| m.as_str()).unwrap_or("").to_ascii_lowercase();
    let made = VERSIONS.iter().find(|(r, text, _)| r == row && setting.contains(text)).map_or(*model, |v| v.2);
    let mut i = Map::new();
    for (k, v) in inputs {
        // a dynamic combo's settings (`model.resolution`) are the chosen version's own
        let base = k.rsplit('.').next().unwrap_or(k);
        if let Some((_, to)) = NAMES.iter().find(|(from, _)| *from == base) {
            i.entry(to.to_string()).or_insert(v.clone());
        }
    }
    let (has_image, has_video) = (i.contains_key("image") || i.contains_key("refs"), i.contains_key("video"));
    let op = match *does {
        "image" if has_image => "image.edit",
        "image" => "image.generate",
        "video" if has_video => "video.edit",
        "video" => {
            if let Some(img) = i.remove("image") {
                i.entry("start_image".to_string()).or_insert(img);
            }
            "video.generate"
        }
        "upscale" => "image.upscale",
        "rembg" => "image.remove_background",
        "vupscale" => "video.upscale",
        "speech" => {
            if let Some(p) = i.remove("prompt") {
                i.insert("text".into(), p);
            }
            "audio.speech"
        }
        "sfx" => "audio.sfx",
        "music" => "audio.music",
        "mesh" => "mesh.generate",
        "text" => "text.generate",
        // lip sync: a video (or a still) and the audio it's synced to
        _ => {
            let media = i.remove("video").or_else(|| i.remove("image")).or_else(|| i.remove("start_image"));
            i.insert("video".into(), media.unwrap_or(J::Null));
            i.entry("prompt".to_string()).or_insert(json!(""));
            "video.edit"
        }
    };
    if op == "image.edit" && !i.contains_key("image") {
        if let Some(r) = i.remove("refs") {
            i.insert("image".into(), r);
        }
    }
    if op == "image.edit" || op == "video.edit" || op == "video.generate" {
        i.entry("prompt".to_string()).or_insert(json!(""));
    }
    // inputs an op doesn't take are carried as the model's own (x_…)
    let known = raea_io_gen_core::flow::op(op).map(|o| [o.2, o.3].concat()).unwrap_or_default();
    let i: Map<String, J> = i.into_iter().map(|(k, v)| if known.contains(&k.as_str()) || k.starts_with("x_") { (k, v) } else { (format!("x_{k}"), v) }).collect();
    let mut s = Step::new(op, J::Object(i));
    s.model = Some(match (*does, made.contains('/')) { ("text", _) => format!("openrouter:{made}"), (_, true) => format!("fal:{made}"), _ => format!("made:{made}") });
    s.from = Some(format!("comfy {class} ({})", if setting.is_empty() { "-" } else { &setting }));
    Some(s)
}

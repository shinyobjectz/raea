use serde_json::json;

use raea_zoo::raea::{elevenlabs_sfx_v2, kling_3_pro, nano_banana_2};
use crate::flow::{Flow, Step};
use crate::route::{Backend, Policy, route};
use crate::run::Local;

#[test]
fn weights_route_to_made_standing_in_for_them() {
    let st = Step::new("image.generate", json!({"prompt": "a lighthouse in fog", "weights": "sd_xl_base_1.0.safetensors", "loras": [{"name": "ink.safetensors"}]}));
    let (b, note) = route(&st, &Policy::default()).unwrap();
    assert_eq!(b, Backend::Made(nano_banana_2::MADE.into()));
    let note = note.unwrap();
    assert!(note.contains("sd_xl_base") && note.contains("LoRAs"), "{note}");
}

#[test]
fn image_utilities_run_here() {
    let dir = std::env::temp_dir().join(format!("raea-gen-native-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    image::RgbImage::from_pixel(64, 32, image::Rgb([200, 30, 30])).save(dir.join("red.png")).unwrap();
    image::RgbImage::from_pixel(16, 16, image::Rgb([30, 30, 200])).save(dir.join("blue.png")).unwrap();
    let mut f = Flow::default();
    f.steps.insert("red".into(), Step::new("media.load", json!({"path": "red.png"})));
    f.steps.insert("blue".into(), Step::new("media.load", json!({"path": "blue.png"})));
    f.steps.insert("crop".into(), Step::new("image.crop", json!({"image": "@red", "width": 32, "height": 32, "x": 16, "y": 0})));
    f.steps.insert("scale".into(), Step::new("image.scale", json!({"image": "@blue", "height": 32})));
    f.steps.insert("both".into(), Step::new("image.stitch", json!({"images": ["@crop", "@scale"], "direction": "right"})));
    f.out = vec!["both".into()];
    f.check().unwrap();
    // no model, no server: raea runs them
    let r = crate::run::Run::new(dir.clone(), dir.clone());
    let out = r.run(&f).unwrap();
    let file = out["out"]["both"][0].as_str().unwrap().to_string();
    let pic = image::open(&file).unwrap().to_rgb8();
    assert_eq!(pic.dimensions(), (64, 32));
    assert_eq!(pic.get_pixel(5, 5).0, [200, 30, 30]);
    assert_eq!(pic.get_pixel(50, 5).0, [30, 30, 200]);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn keys_change_with_what_a_step_reads() {
    let mut f = Flow::default();
    f.steps.insert("a".into(), Step::new("image.generate", json!({"prompt": "one"})));
    f.steps.insert("b".into(), Step::new("image.upscale", json!({"image": "@a"})));
    f.out = vec!["b".into()];
    let k1 = f.keys().unwrap();
    f.steps.get_mut("a").unwrap().inputs.insert("prompt".into(), json!("two"));
    let k2 = f.keys().unwrap();
    assert_ne!(k1["a"], k2["a"]);
    assert_ne!(k1["b"], k2["b"]);
    assert_eq!(Flow::parse(&f.to_json()).unwrap(), f);
}

#[test]
fn a_loaded_file_changed_in_place_is_a_new_input() {
    let dir = std::env::temp_dir().join(format!("raea-gen-keys-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("front.jpeg"), b"one face").unwrap();
    let mut f = Flow::default();
    f.steps.insert("ref".into(), Step::new("media.load", json!({"path": "front.jpeg"})));
    f.steps.insert("bald".into(), Step::new("image.edit", json!({"image": "@ref", "prompt": "shaved"})));
    f.out = vec!["bald".into()];
    let k1 = f.keys_in(Some(&dir)).unwrap();
    std::fs::write(dir.join("front.jpeg"), b"another face").unwrap();
    let k2 = f.keys_in(Some(&dir)).unwrap();
    assert_ne!(k1["ref"], k2["ref"]);
    assert_ne!(k1["bald"], k2["bald"]);
    // without a base (or with the file gone) the key is the path's, as before
    assert_eq!(f.keys().unwrap(), f.keys_in(None).unwrap());
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn made_bodies_fit_the_model() {
    let model = json!({"id": kling_3_pro::MADE_I2V, "durations": [3, 4, 5, 10], "mediaRoles": {"start_image": "x", "end_image": "y"}, "allowedParams": ["negative_prompt"], "inputMap": {"audio": {}}});
    let s = Step::new("video.generate", json!({"prompt": "push in", "seconds": 6.2, "start_image": "@a", "seed": 3, "negative": "blur"}));
    let (b, notes) = crate::route::made_body(&s, &model, &|_| Ok("job_1".into())).unwrap();
    assert_eq!(b["duration"], 5);
    assert_eq!(b["medias"], json!([{"value": "job_1", "role": "start_image"}]));
    assert_eq!(b["negative_prompt"], "blur");
    assert!(b.get("seed").is_none() && notes.iter().any(|n| n.contains("seed")));
}

struct FakeLocal;

impl crate::run::Local for FakeLocal {
    fn names(&self) -> Vec<String> {
        vec!["sao".into()]
    }
    fn make(&self, name: &str, step: &Step, dir: &std::path::Path, key: &str) -> Result<std::path::PathBuf, String> {
        let f = dir.join(format!("{key}.wav"));
        std::fs::write(&f, format!("{name}:{}", step.inputs["prompt"].as_str().unwrap_or(""))).map_err(|e| e.to_string())?;
        Ok(f)
    }
}

#[test]
fn local_models_run_and_cache() {
    let dir = std::env::temp_dir().join(format!("raea-gen-test-{}", std::process::id()));
    let mut f = Flow::default();
    f.steps.insert("rain".into(), Step::new("audio.sfx", json!({"prompt": "rain on a tin roof", "seconds": 3})));
    f.out = vec!["rain".into()];
    let local = FakeLocal;
    let mut r = crate::run::Run::new(dir.clone(), dir.clone());
    r.policy.local = local.names();
    r.local = Some(&local);
    let out = r.run(&f).unwrap();
    assert_eq!(out["steps"][0]["runs_on"], "local:sao");
    let file = out["out"]["rain"][0].as_str().unwrap().to_string();
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "sao:rain on a tin roof");
    // the second run finds it by key
    assert_eq!(r.run(&f).unwrap()["steps"][0]["cached"], true);
    // without the host's sao, effects go to made
    assert_eq!(route(&f.steps["rain"], &Policy::default()).unwrap().0, Backend::Made(elevenlabs_sfx_v2::MADE.into()));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn text_steps_feed_prompts_by_reference() {
    let mut f = Flow::default();
    f.steps.insert("idea".into(), Step::new("text.generate", json!({"prompt": "write a prompt"})));
    f.steps.insert("pic".into(), Step::new("image.generate", json!({"prompt": "@idea"})));
    f.out = vec!["pic".into()];
    f.check().unwrap();
    assert_eq!(f.order().unwrap(), vec!["idea", "pic"]);
    assert!(matches!(route(&f.steps["idea"], &Policy::default()).unwrap().0, Backend::OpenRouter(_)));
}

/// A stand-in for Replicate's predictions API on 127.0.0.1: a model's POST starts a prediction, its urls.get answers
/// "processing" once and then "succeeded" with an output URL, which serves a PNG. Every request is kept for asserts.
fn fake_replicate() -> (String, std::sync::Arc<std::sync::Mutex<Vec<String>>>) {
    use std::io::{BufRead, BufReader, Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let (b, s) = (base.clone(), seen.clone());
    let mut png = Vec::new();
    image::RgbImage::from_pixel(8, 8, image::Rgb([10, 200, 10])).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
    std::thread::spawn(move || {
        let mut polls = 0;
        for c in l.incoming().flatten() {
            let mut r = BufReader::new(c.try_clone().unwrap());
            let (mut head, mut line, mut len) = (String::new(), String::new(), 0);
            while r.read_line(&mut line).unwrap_or(0) > 2 {
                if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") { len = n.trim().parse().unwrap_or(0); }
                head += &line;
                line.clear();
            }
            let mut body = vec![0; len];
            r.read_exact(&mut body).unwrap();
            let first = head.lines().next().unwrap_or("").to_string();
            s.lock().unwrap().push(format!("{first} {} {}", head.contains("Bearer r8_test"), String::from_utf8_lossy(&body)));
            let (mime, out): (&str, Vec<u8>) = if first.starts_with("POST /v1/models/") {
                ("application/json", json!({"id": "p1", "status": "starting", "urls": {"get": format!("{b}/v1/predictions/p1")}}).to_string().into_bytes())
            } else if first.starts_with("GET /v1/predictions/p1") {
                polls += 1;
                let st = if polls < 2 { json!({"status": "processing", "logs": "50%", "urls": {"get": format!("{b}/v1/predictions/p1")}}) } else { json!({"status": "succeeded", "output": [format!("{b}/out.png")], "urls": {"get": format!("{b}/v1/predictions/p1")}}) };
                ("application/json", st.to_string().into_bytes())
            } else {
                ("image/png", png.clone())
            };
            let mut c = c;
            let _ = write!(c, "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", out.len());
            let _ = c.write_all(&out);
        }
    });
    (base, seen)
}

#[test]
fn replicate_steps_run_through_the_predictions_api() {
    let (base, seen) = fake_replicate();
    // SAFETY: only this test reads these two settings
    unsafe {
        std::env::set_var(raea_zoo::env::REPLICATE, "r8_test");
        std::env::set_var("RAEA_REPLICATE_API", format!("{base}/v1"));
    }
    let dir = std::env::temp_dir().join(format!("raea-gen-replicate-{}", std::process::id()));
    let mut f = Flow::default();
    let mut s = Step::new("image.generate", json!({"prompt": "a green square", "x_num_outputs": 1}));
    s.model = Some("replicate:someone/square-maker".into());
    f.steps.insert("sq".into(), s);
    f.out = vec!["sq".into()];
    let out = crate::run::Run::new(dir.clone(), dir.clone()).run(&f).unwrap();
    assert_eq!(out["steps"][0]["runs_on"], "replicate:someone/square-maker");
    let pic = image::open(out["out"]["sq"][0].as_str().unwrap()).unwrap().to_rgb8();
    assert_eq!(pic.get_pixel(0, 0).0, [10, 200, 10]);
    let seen = seen.lock().unwrap();
    // created on the model's own route with the token, its input as the step said; polled until it succeeded
    assert!(seen[0].starts_with("POST /v1/models/someone/square-maker/predictions HTTP/1.1 true"), "{seen:?}");
    assert!(seen[0].contains(r#""prompt":"a green square""#) && seen[0].contains(r#""num_outputs":1"#), "{seen:?}");
    assert_eq!(seen.iter().filter(|r| r.starts_with("GET /v1/predictions/p1")).count(), 2);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_batch_reaches_a_model_as_each_of_its_pictures() {
    use std::collections::BTreeMap;
    let mut done = BTreeMap::new();
    done.insert("batch".to_string(), crate::run::Made1 { files: vec!["a.png".into(), "b.png".into()], ..Default::default() });
    done.insert("mesh".to_string(), crate::run::Made1 { files: vec!["m.glb".into(), "t.png".into()], ..Default::default() });
    let s = Step::new("image.edit", json!({"image": "@batch", "refs": ["@mesh", "@batch.1"], "prompt": "x"}));
    let out = crate::run::spread_batches(&s, &done);
    assert_eq!(out.inputs["image"], json!(["@batch.0", "@batch.1"]));
    // a mesh with its textures stays whole; an indexed reference stays as it is
    assert_eq!(out.inputs["refs"], json!(["@mesh", "@batch.1"]));
    assert_eq!(crate::run::file_of(&done, &json!("@batch.1")).unwrap().to_str(), Some("b.png"));
}

#[test]
fn a_word_aspect_fits_what_made_offers() {
    let model = json!({"id": "nano_banana_pro", "aspectRatios": ["match_input_image", "1:1", "16:9", "9:16"], "mediaRoles": {"image": "image_urls[]"}});
    let s = Step::new("image.edit", json!({"image": "@a", "prompt": "x", "aspect_ratio": "auto"}));
    let (b, notes) = crate::route::made_body(&s, &model, &|_| Ok("https://x/a.png".into())).unwrap();
    assert_eq!(b["aspect_ratio"], "match_input_image");
    assert!(notes.iter().any(|n| n.contains("auto")));
    let s = Step::new("image.generate", json!({"prompt": "x", "aspect_ratio": "17:9"}));
    assert_eq!(crate::route::made_body(&s, &model, &|_| Ok(String::new())).unwrap().0["aspect_ratio"], "16:9");
}

/// fish:<model> against a stand-in for Fish's /v1/tts: the key, the model header and the step's words, voice and speed
/// as Fish reads them, an MP3 kept, its bytes' price quoted in the plan and charged in the run.
#[test]
fn fish_speech_steps_send_the_users_key_and_words() {
    use std::io::{BufRead, BufReader, Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let seen = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let s2 = seen.clone();
    std::thread::spawn(move || {
        for c in l.incoming().flatten() {
            let mut r = BufReader::new(c.try_clone().unwrap());
            let (mut head, mut line, mut len) = (String::new(), String::new(), 0);
            while r.read_line(&mut line).unwrap_or(0) > 2 {
                if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") { len = n.trim().parse().unwrap_or(0); }
                head += &line;
                line.clear();
            }
            let mut body = vec![0; len];
            r.read_exact(&mut body).unwrap();
            *s2.lock().unwrap() = format!("{head}{}", String::from_utf8_lossy(&body));
            let mp3 = b"ID3fake-mp3";
            let mut c = c;
            let _ = write!(c, "HTTP/1.1 200 OK\r\nContent-Type: audio/mpeg\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", mp3.len());
            let _ = c.write_all(mp3);
        }
    });
    // SAFETY: only this test reads these two settings
    unsafe {
        std::env::set_var(raea_zoo::env::FISH, "fish_test");
        std::env::set_var("RAEA_FISH_API", &base);
    }
    let dir = std::env::temp_dir().join(format!("raea-gen-fish-{}", std::process::id()));
    let mut f = Flow::default();
    let mut s = Step::new("audio.speech", json!({"text": "Three drops, every morning.", "voice": "abc", "speed": 0.9}));
    s.model = Some("fish:".into());
    f.steps.insert("vo".into(), s);
    f.out = vec!["vo".into()];
    let run = crate::run::Run::new(dir.clone(), dir.clone());
    let plan = run.plan(&f).unwrap();
    assert_eq!((plan["steps"][0]["runs_on"].as_str(), plan["steps"][0]["cents"].as_u64()), (Some(format!("fish:{}", raea_zoo::fish::DEFAULT_MODEL).as_str()), Some(1)), "{plan}");
    let out = run.run(&f).unwrap();
    assert_eq!(std::fs::read(out["out"]["vo"][0].as_str().unwrap()).unwrap(), b"ID3fake-mp3");
    assert_eq!(out["cents"], 1);
    let seen = seen.lock().unwrap().to_ascii_lowercase();
    assert!(seen.starts_with("post /v1/tts ") && seen.contains("authorization: bearer fish_test") && seen.contains("model: s2.1-pro"), "{seen}");
    assert!(seen.contains(r#""text":"three drops, every morning.""#) && seen.contains(r#""reference_id":"abc""#) && seen.contains(r#""prosody":{"speed":0.9}"#), "{seen}");
    let _ = std::fs::remove_dir_all(dir);
}

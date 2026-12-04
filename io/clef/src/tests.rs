use std::cell::RefCell;

use raea_core_ask::Question;
use serde_json::{Value, json};

use crate::client::{Call, Media, Transport};
use crate::route::{self, Route};

/// Canned replies by URL ending, and every URL asked.
struct Fake {
    replies: Vec<(&'static str, u16, Value)>,
    seen: RefCell<Vec<String>>,
}

impl Transport for Fake {
    fn post(&self, url: &str, _bearer: Option<&str>, _body: &Value) -> Result<(u16, Value), String> {
        self.seen.borrow_mut().push(url.to_string());
        self.replies.iter().find(|(end, ..)| url.ends_with(end)).map(|(_, c, j)| (*c, j.clone())).ok_or_else(|| format!("{url}: connection refused"))
    }
}

fn setup() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    // SAFETY: set once, before any test reads it, to the same value for every test
    ONCE.call_once(|| unsafe { std::env::set_var("RAEA_ASK_DIR", std::env::temp_dir().join(format!("raea-clef-test-{}", std::process::id()))) });
}

/// A call unique to its test (the cache is shared), with one question and a little media.
fn call(test: &str) -> Call {
    setup();
    Call { state: format!("a test piece: {test}"), questions: vec![Question::plain("q", "Is it loud?")], media: Media { sounds: vec![vec![1, 2, 3]], ..Default::default() } }
}

fn routes() -> Vec<Route> {
    vec![Route::App("http://127.0.0.1:9".into()), Route::Agent { api: "https://api.test".into(), key: "k".into() }, Route::Own { account: "a".into(), token: "t".into() }]
}

const ANSWER: &str = r#"{"success": true, "result": {"answers": {"q": {"noul": 0.7}}, "usage": {"input_tokens": 10000}}}"#;

#[test]
fn each_route_that_cant_answer_hands_on_to_the_next() {
    let f = Fake {
        replies: vec![
            ("/host/ask", 402, json!({"error": "plan_required", "message": "checks come with Pro and Studio"})),
            ("/v1/clef/ask", 403, json!({"error": "agent_scope", "message": "this key can't ask"})),
            ("/clef-omni", 200, serde_json::from_str(ANSWER).unwrap()),
        ],
        seen: RefCell::default(),
    };
    let a = route::ask(&f, &call("hand-on"), &routes()).unwrap();
    assert_eq!((a.route.as_str(), a.answers["q"]["noul"].as_f64()), ("your Cloudflare account", Some(0.7)));
    assert!((a.cost - 0.0015).abs() < 1e-9, "{}", a.cost);
    assert_eq!(f.seen.borrow().len(), 3);
}

#[test]
fn a_spent_pool_stops_unless_the_person_has_their_own_keys() {
    let spent = || Fake { replies: vec![("/host/ask", 402, json!({"error": "pool_spent", "message": "this month's checks are used up"}))], seen: RefCell::default() };
    let e = route::ask(&spent(), &call("spent"), &routes()[..1]).unwrap_err();
    assert!(matches!(&e, crate::Fail::Spent(m) if m.contains("used up")), "{e:?}");
    let mut f = spent();
    f.replies.push(("/clef-omni", 200, serde_json::from_str(ANSWER).unwrap()));
    let a = route::ask(&f, &call("spent-own"), &[routes()[0].clone(), routes()[2].clone()]).unwrap();
    assert_eq!(a.route, "your Cloudflare account");
}

#[test]
fn the_plan_answers_with_whats_left_and_a_second_ask_costs_nothing() {
    let f = Fake { replies: vec![("/host/ask", 200, json!({"answers": {"q": {"noul": 0.2}}, "cost_usd": 0.004, "cached": false, "pool_left_usd": 1.62}))], seen: RefCell::default() };
    let c = call("plan");
    let a = route::ask(&f, &c, &routes()).unwrap();
    assert_eq!((a.route.as_str(), a.cost, a.pool_left), ("your raea plan, through the app", 0.004, Some(1.62)));
    let again = route::ask(&f, &c, &routes()).unwrap();
    assert!(again.cached && again.cost == 0.0);
    assert_eq!(f.seen.borrow().len(), 1, "the second came from the cache");
}

#[test]
fn with_nothing_open_it_says_how_to_get_one() {
    let f = Fake { replies: vec![], seen: RefCell::default() };
    let e = route::ask(&f, &call("none"), &[]).unwrap_err().to_string();
    assert!(e.contains("RAEA_AGENT_KEY") && e.contains("CLOUDFLARE_API_TOKEN"), "{e}");
    let e = route::ask(&f, &call("refused"), &routes()[..1]).unwrap_err().to_string();
    assert!(e.contains("connection refused") && e.contains("Pro or Studio"), "{e}");
}

#[test]
fn a_call_that_breaks_the_limits_is_refused_before_anything_is_sent() {
    let f = Fake { replies: vec![], seen: RefCell::default() };
    let mut c = call("limits");
    c.media = Media::default();
    assert!(route::ask(&f, &c, &routes()).unwrap_err().to_string().contains("look at or listen to"));
    let mut c = call("too-many");
    c.questions = (0..65).map(|i| Question::plain(&format!("q{i}"), "Is it loud?")).collect();
    assert!(route::ask(&f, &c, &routes()).unwrap_err().to_string().contains("1 to 64"));
    assert!(f.seen.borrow().is_empty());
}

#[test]
fn workers_ai_gets_data_urls_and_raea_api_bare_base64() {
    let c = Call { state: "s".into(), questions: vec![Question::plain("q", "Is it loud?")], media: Media { stills: vec![vec![0xff]], videos: vec![], sounds: vec![vec![1]] } };
    let clef = c.clef_body();
    assert_eq!(clef["images"][0], "data:image/jpeg;base64,/w==");
    assert_eq!(clef["audio"][0], "data:audio/mpeg;base64,AQ==");
    assert!(clef.get("videos").is_none());
    assert_eq!(c.api_body()["audio"][0], "AQ==");
    assert_eq!(clef["questions"]["q"]["type"], "noul");
}

// ---- asking by reference (by_reference.rs): a video kept on raea-api once, each window asked by its hash

use crate::by_reference::{self, ByReference, Source};

/// Canned replies by URL ending, every URL asked (a file sent as "PUT url") and every body sent.
struct Api {
    replies: Vec<(&'static str, u16, Value)>,
    seen: RefCell<Vec<String>>,
    bodies: RefCell<Vec<Value>>,
}

impl Api {
    fn new(replies: Vec<(&'static str, u16, Value)>) -> Api {
        Api { replies, seen: RefCell::default(), bodies: RefCell::default() }
    }
}

impl Transport for Api {
    fn post(&self, url: &str, _bearer: Option<&str>, body: &Value) -> Result<(u16, Value), String> {
        self.seen.borrow_mut().push(url.to_string());
        self.bodies.borrow_mut().push(body.clone());
        self.replies.iter().find(|(end, ..)| url.ends_with(end)).map(|(_, c, j)| (*c, j.clone())).ok_or_else(|| format!("{url}: connection refused"))
    }
    fn put_file(&self, url: &str, file: &std::path::Path) -> Result<u16, String> {
        self.seen.borrow_mut().push(format!("PUT {url}"));
        std::fs::metadata(file).map(|_| 200).map_err(|e| e.to_string())
    }
}

/// A "video" unique to its test (the files kept are remembered by path), and an agent key's route to its own raea-api
/// (a raea-api that turns asking by reference off does so for itself alone).
fn video(test: &str) -> (std::path::PathBuf, Vec<Route>) {
    setup();
    let f = std::env::temp_dir().join(format!("raea-clef-ref-{}-{test}.mp4", std::process::id()));
    std::fs::write(&f, format!("not really a video: {test}")).unwrap();
    (f, vec![Route::Agent { api: format!("https://{test}.api.test"), key: "k".into() }])
}

fn by_ref(file: &std::path::Path, from: f64, to: Option<f64>) -> ByReference {
    let source = Source { file: file.to_path_buf(), from, to, sound: true };
    ByReference { state: format!("a test piece: {}", file.display()), questions: vec![Question::plain("q", "Is the product on screen?")], source }
}

const BY_REF: &str = r#"{"answers": {"q": {"noul": 0.4}}, "cost_usd": 0.001, "cached": false, "pool_left_usd": 1.5}"#;

#[test]
fn a_video_goes_up_once_and_each_window_is_asked_by_its_hash() {
    let (file, routes) = video("once");
    let api = Api::new(vec![("/v1/clef/media", 200, json!({"kept": false, "url": "https://r2.test/put"})), ("/v1/clef/ask", 200, serde_json::from_str(BY_REF).unwrap())]);
    let a = by_reference::ask(&api, &by_ref(&file, 1.0, Some(3.5)), &routes).unwrap();
    assert_eq!((a.answers["q"]["noul"].as_f64(), a.route.as_str()), (Some(0.4), "your raea plan, with an agent key (cut on raea-api)"));
    by_reference::ask(&api, &by_ref(&file, 3.5, None), &routes).unwrap();
    let seen = api.seen.borrow();
    assert_eq!(seen.iter().map(|u| u.rsplit('/').next().unwrap()).collect::<Vec<_>>(), ["media", "put", "ask", "ask"], "{seen:?}");
    let (sha, size) = by_reference::hashed(&file).unwrap();
    let bodies = api.bodies.borrow();
    assert_eq!(bodies[0], json!({"sha256": sha, "size": size}));
    assert_eq!(bodies[1]["source"], json!({"sha256": sha, "from": 1.0, "to": 3.5, "sound": true}));
    assert_eq!(bodies[2]["source"], json!({"sha256": sha, "from": 3.5, "sound": true}), "a window to the end names no end");
    assert!(bodies[1].get("videos").is_none() && bodies[1]["questions"]["q"]["type"] == "noul");
    // the same call again comes from the cache
    let again = by_reference::ask(&api, &by_ref(&file, 1.0, Some(3.5)), &routes).unwrap();
    assert!(again.cached && api.seen.borrow().len() == 4);
}

#[test]
fn a_video_already_there_isnt_sent() {
    let (file, routes) = video("there");
    let api = Api::new(vec![("/v1/clef/media", 200, json!({"kept": true})), ("/v1/clef/ask", 200, serde_json::from_str(BY_REF).unwrap())]);
    by_reference::ask(&api, &by_ref(&file, 0.0, Some(2.0)), &routes).unwrap();
    assert!(!api.seen.borrow().iter().any(|u| u.starts_with("PUT")), "{:?}", api.seen.borrow());
}

#[test]
fn an_older_raea_api_turns_it_off_and_the_clips_are_cut_here() {
    let (file, routes) = video("older");
    let api = Api::new(vec![("/v1/clef/media", 403, json!({"error": "agent_scope", "message": "an agent key reaches ..."}))]);
    assert!(by_reference::api(&routes).is_some());
    assert!(matches!(by_reference::ask(&api, &by_ref(&file, 0.0, Some(2.0)), &routes), Err(crate::Fail::Next(_))));
    assert!(by_reference::off(&routes), "the rest of the run cuts its own clips");
    // one that keeps videos but reads no source (bad_media) or can't cut (501) does the same
    for (test, code, error) in [("no-source", 400, "bad_media"), ("no-cutter", 501, "cut_unavailable")] {
        let (file, routes) = video(test);
        let api = Api::new(vec![("/v1/clef/media", 200, json!({"kept": true})), ("/v1/clef/ask", code, json!({"error": error, "message": "no"}))]);
        assert!(matches!(by_reference::ask(&api, &by_ref(&file, 0.0, Some(2.0)), &routes), Err(crate::Fail::Next(_))), "{test}");
        assert!(by_reference::off(&routes), "{test}");
    }
}

#[test]
fn a_window_raea_api_cant_cut_is_cut_here_and_the_rest_still_go_by_reference() {
    let (file, routes) = video("too-large");
    let api = Api::new(vec![("/v1/clef/media", 200, json!({"kept": true})), ("/v1/clef/ask", 413, json!({"error": "media_too_large", "message": "over 16 MB"}))]);
    assert!(matches!(by_reference::ask(&api, &by_ref(&file, 0.0, Some(60.0)), &routes), Err(crate::Fail::Next(m)) if m.contains("16 MB")));
    assert!(!by_reference::off(&routes));
}

#[test]
fn a_spent_pool_stops_and_only_an_agent_key_asks_by_reference() {
    let (file, routes) = video("spent");
    let api = Api::new(vec![("/v1/clef/media", 200, json!({"kept": true})), ("/v1/clef/ask", 402, json!({"error": "pool_spent", "message": "used up"}))]);
    assert!(matches!(by_reference::ask(&api, &by_ref(&file, 0.0, Some(2.0)), &routes), Err(crate::Fail::Spent(_))));
    let app_first = [Route::App("http://127.0.0.1:9".into()), routes[0].clone()];
    let none = Api::new(vec![]);
    assert!(matches!(by_reference::ask(&none, &by_ref(&file, 0.0, Some(2.0)), &app_first), Err(crate::Fail::Next(_))));
    assert!(none.seen.borrow().is_empty(), "the app's route cuts its own clips");
}

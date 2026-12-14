//! The render manifest's `apart`: how near two words set in boxes of their own come on one line, as drawn

/// 12-14, a street round's captions: three word spans, 16 px apart at 72 px, the word being said scaled to 1.1, read
/// "yourdog's" and "What'sher" on the frame, while the manifest's text said "your dog's best"
#[test]
fn word_spans_scaled_into_the_space_between_are_near_and_spans_with_no_space_touch() {
    let d = std::env::temp_dir().join(format!("raea-manifest-apart-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    let f = d.join("apart.html");
    let span = |w: &str, scale: f64| format!(r#"<span style="display:inline-block;margin-right:16px;transform:scale({scale})">{w}</span>"#);
    let row = |top: u32, words: String| format!(r#"<div style="position:absolute;top:{top}px;left:90px;width:900px;text-align:center;font-size:72px;font-weight:800;color:#fff">{words}</div>"#);
    let html = format!(
        r#"<html><body style="margin:0;background:#000">{}{}{}</body></html>"#,
        row(100, [span("plain", 1.0), span("words", 1.0), span("apart", 1.0)].concat()),
        row(400, [span("your", 1.3), span("dog's", 1.0), span("best", 1.0)].concat()),
        row(700, r#"<span>no</span><span>space</span>"#.to_string()),
    );
    std::fs::write(&f, html).unwrap();
    let mut page = raea_runtime_blitz::motion::BlitzPage::new_on(1080, 1920, None, None).unwrap();
    page.open_html(&f, None).unwrap();
    page.draw();
    let (_, text, _) = page.manifest();
    std::fs::remove_dir_all(&d).unwrap();
    let of = |w: &str| text.iter().find(|t| t["text"].as_str().is_some_and(|s| s.starts_with(w))).cloned().unwrap_or_else(|| panic!("no {w:?} in {text:?}"));
    let apart = |w: &str| of(w)["apart"].as_f64().unwrap_or_else(|| panic!("no apart for {w:?}: {}", of(w)));
    // the margin between, as laid out
    assert!((apart("plain") - 16.0).abs() < 1.5, "{}", of("plain"));
    // "your" at 1.3 grows 15% of its width each side, past the 16 px
    assert!(apart("your") < 0.0, "{}", of("your"));
    // the text still reads as words
    assert_eq!(of("your")["text"].as_str(), Some("your dog's best"));
    // inline spans with nothing between them touch
    assert!(apart("no").abs() < 1.0, "{}", of("no"));
}

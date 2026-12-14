//! The render manifest's text style, read from a drawn page

/// 12-08, round 94: a hook in a pill (an inline-block span at 64 px, weight 900) inside an unstyled div read as the
/// div's 16 px, and raea check held it as too small to read
#[test]
fn words_in_a_pill_inside_a_plain_block_carry_the_pill_s_size() {
    let d = std::env::temp_dir().join(format!("raea-manifest-pill-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    let f = d.join("pill.html");
    std::fs::write(&f, r#"<html><body style="margin:0"><div style="text-align:center"><span style="display:inline-block;font-size:64px;font-weight:900;color:#000;background:#fff100">What do dogs think? 🐶</span></div><p style="font-size:30px;color:#fff">own <b>words</b></p></body></html>"#).unwrap();
    let mut page = raea_runtime_blitz::motion::BlitzPage::new_on(1080, 1920, None, None).unwrap();
    page.open_html(&f, None).unwrap();
    page.draw();
    let (_, text, _) = page.manifest();
    let _ = std::fs::remove_dir_all(&d);
    let of = |w: &str| text.iter().find(|t| t["text"].as_str().is_some_and(|s| s.starts_with(w))).cloned().unwrap_or_else(|| panic!("no {w:?} in {text:?}"));
    let hook = of("What do dogs");
    assert_eq!(hook["size"].as_f64(), Some(64.0), "{hook}");
    assert_eq!(hook["weight"].as_f64(), Some(900.0), "{hook}");
    // a line with words of its own keeps its own style, a bold word in it notwithstanding
    let own = of("own");
    assert_eq!(own["size"].as_f64(), Some(30.0), "{own}");
    assert_eq!(own["color"].as_str(), Some("rgb(255, 255, 255)"), "{own}");
}

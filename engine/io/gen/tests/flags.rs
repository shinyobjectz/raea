//! The spending verbs refuse a flag they don't take and a cap that doesn't read, before any flow is read or run.

use raea_io_gen::cli::command;

fn run(args: &[&str]) -> Result<String, String> {
    command(&args.iter().map(|a| a.to_string()).collect::<Vec<_>>(), None)
}

#[test]
fn a_cap_in_dollars_is_refused_not_read_as_the_default() {
    let e = run(&["image", "a lighthouse", "--max-cents", "2.50", "--plan"]).unwrap_err();
    assert!(e.contains("--max-cents takes whole cents"), "{e}");
}

#[test]
fn a_misspelt_flag_is_refused() {
    for args in [&["image", "a lighthouse", "--no-tripoo", "--plan"][..], &["run", "flow.json", "--no-tripoo"], &["plan", "flow.json", "--exactly"]] {
        let e = run(args).unwrap_err();
        assert!(e.contains("isn't one of its flags"), "{args:?}: {e}");
    }
    let e = run(&["image", "a lighthouse", "--max-cents"]).unwrap_err();
    assert!(e.contains("--max-cents takes a value"), "{e}");
}

#[test]
fn every_flag_the_usage_names_for_them_is_taken() {
    // reaches the flow file (missing here), so every flag before it was accepted
    let e = run(&["run", "/nonexistent/flow.json", "-o", "out", "--max-cents", "250", "--exact", "--comfy-on-replicate", "--no-local", "--no-tripo"]).unwrap_err();
    assert!(e.contains("/nonexistent/flow.json"), "{e}");
}

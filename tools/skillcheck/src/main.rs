//! `raea-tool-skillcheck [--skills DIR] [--strict]`
//!
//! Exit 0 when the library passes, 1 when it does not. `--strict` also fails on warnings.

use std::path::PathBuf;
use std::process::ExitCode;

fn main() -> ExitCode {
    let mut skills = PathBuf::from("skills");
    let mut strict = false;

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--skills" => skills = args.next().map(PathBuf::from).unwrap_or(skills),
            "--strict" => strict = true,
            "-h" | "--help" => {
                println!("raea-tool-skillcheck [--skills DIR] [--strict]");
                return ExitCode::SUCCESS;
            }
            other => {
                eprintln!("raea-tool-skillcheck: unknown argument `{other}`");
                return ExitCode::from(2);
            }
        }
    }

    let report = match raea_tool_skillcheck::check_repo(&skills) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("raea-tool-skillcheck: {e:#}");
            return ExitCode::from(2);
        }
    };

    for f in &report.findings {
        println!("{f}");
    }
    let errors = report.count(raea_tool_skillcheck::Level::Error, "");
    let warnings = report.count(raea_tool_skillcheck::Level::Warn, "");
    println!(
        "\n{} skill(s) checked: {errors} error(s), {warnings} warning(s)",
        report.skills_checked
    );

    if report.passed(strict) {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

//! `raea neural score` without the whole raea binary: the same entry point, for a machine where only this crate is
//! built (cargo run --release -p raea-neural --example score -- CUT.mp4 --aov DIR ...).
fn main() {
    let mut args: Vec<String> = vec!["score".into()];
    args.extend(std::env::args().skip(1));
    match raea_neural::neural(&args) {
        Ok(s) => println!("{s}"),
        Err(e) => {
            eprintln!("raea neural score: {e}");
            std::process::exit(1);
        }
    }
}

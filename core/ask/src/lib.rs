//! Questions for the decision model (clef-omni), as every caller of apps/ask writes them (docs/ask.feature AK1): the
//! question and how its answer reads, the sets that come standard, and the model's limits.

pub mod ident;
pub mod library;
pub mod limits;
pub mod question;

pub use question::{Calibration, Facts, Kind, LEVELS, Picks, Question, Reading, Sees, When, Window};

#[cfg(test)]
mod tests;

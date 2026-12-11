//! Questions about a piece's picture and sound (docs/ask.feature AK2-AK3), asked for the fingerprint's double-check
//! (`raea fingerprint score --ask`, double.rs). `prepare` reads what raea knows of the piece and keeps the questions
//! that apply; `runner` plans the calls, cuts each clip once and asks in parallel; `record` keeps every call and answer;
//! `labels` reads the person's notes and approvals into labels, and `calibrate` holds each question to them (AK6-AK7).

pub mod calibrate;
/// the fingerprint's flags asked again of the decision model (docs/ask.feature AK8)
pub mod double;
pub mod labels;
pub mod prepare;
pub mod record;
pub mod runner;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod labels_tests;

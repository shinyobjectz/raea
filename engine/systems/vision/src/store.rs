//! Where ingest keeps a clip's tracks: the store, and the content hash a clip's folder is named by (on every platform: a
//! song's beats and speech spans are kept there too).

use std::path::Path;

/// The default store: $RAEA_INGEST, else ~/.cache/raea-ingest.
pub fn store() -> std::path::PathBuf {
    raea_io_home::env_path("RAEA_INGEST", ".cache/raea-ingest")
}

pub fn content_hash(path: &Path) -> Result<String, String> {
    raea_io_home::sha_file(path, 256)
}

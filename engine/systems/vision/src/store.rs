//! Where ingest keeps a clip's tracks: the store, and the content hash a clip's folder is named by (on every platform: a
//! song's beats and speech spans are kept there too).

/// The default store: $RAEA_INGEST, else ~/.cache/raea-ingest.
pub fn store() -> std::path::PathBuf {
    raea_io_home::env_path("RAEA_INGEST", ".cache/raea-ingest")
}

/// A file's content hash (its SHA-256 with 256), which names its folder in the store.
pub use raea_io_home::sha_file;

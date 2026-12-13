//! The app's log, kept to a size. The host and everything it starts write to it for as long as the app is open, and
//! one repeating line once filled a disk: a failing ALSA device printed the same error 520 million times, and app.log
//! reached 40 GB in two days (raea #239). The host's output comes through here; when app.log passes its limit it
//! becomes app.log.1 (the one before it is dropped) and a new one starts, so the two never hold more than twice the
//! limit: 32 MB each, or RAEA_LOG_MAX_MB.
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::{Arc, Mutex};

pub struct Capped {
    path: PathBuf,
    file: File,
    size: u64,
    max: u64,
}

fn open(path: &Path) -> std::io::Result<(File, u64)> {
    let file = OpenOptions::new().create(true).append(true).open(path)?;
    let size = file.metadata()?.len();
    Ok((file, size))
}

impl Capped {
    pub fn open(dir: &Path, max: u64) -> std::io::Result<Capped> {
        let path = dir.join("app.log");
        let (file, size) = open(&path)?;
        Ok(Capped { path, file, size, max: max.max(1) })
    }

    /// The limit from RAEA_LOG_MAX_MB, else 32 MB.
    pub fn limit() -> u64 {
        std::env::var("RAEA_LOG_MAX_MB").ok().and_then(|v| v.parse::<u64>().ok()).filter(|m| *m > 0).unwrap_or(32) * 1024 * 1024
    }

    pub fn write(&mut self, bytes: &[u8]) {
        if self.size + bytes.len() as u64 > self.max && self.size > 0 {
            let old = self.path.with_extension("log.1");
            // Windows won't rename onto a file that's there
            let _ = std::fs::remove_file(&old);
            let _ = std::fs::rename(&self.path, &old);
            match open(&self.path) {
                Ok((file, size)) => (self.file, self.size) = (file, size),
                // the folder is gone or full: the old handle stays, and nothing more is counted against it
                Err(_) => return,
            }
        }
        if self.file.write_all(bytes).is_ok() {
            self.size += bytes.len() as u64;
        }
    }
}

/// The child's output and errors, read as they come and written to the log (the child was started with both piped).
pub fn pump(child: &mut Child, log: Arc<Mutex<Capped>>) {
    fn follow(mut from: impl Read + Send + 'static, log: Arc<Mutex<Capped>>) {
        std::thread::spawn(move || {
            let mut buf = [0u8; 16 * 1024];
            while let Ok(n) = from.read(&mut buf) {
                if n == 0 {
                    break;
                }
                if let Ok(mut l) = log.lock() {
                    l.write(&buf[..n]);
                }
            }
        });
    }
    if let Some(o) = child.stdout.take() {
        follow(o, log.clone());
    }
    if let Some(e) = child.stderr.take() {
        follow(e, log);
    }
}

#[cfg(test)]
mod tests {
    use super::Capped;

    #[test]
    fn a_log_past_its_limit_starts_again_and_keeps_one_before() {
        let dir = std::env::temp_dir().join(format!("raea-log-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let line = b"raea mixer: A backend-specific error has occurred: alsa::poll() returned POLLERR\n";
        let mut log = Capped::open(&dir, 4096).unwrap();
        for _ in 0..10_000 {
            log.write(line);
        }
        let (now, before) = (std::fs::metadata(dir.join("app.log")).unwrap().len(), std::fs::metadata(dir.join("app.log.1")).unwrap().len());
        assert!(now <= 4096 && before <= 4096, "app.log {now} bytes, app.log.1 {before}");
        assert!(now > 0, "the newest lines are kept");
        // an app that starts on a log already past its limit starts a new one at its first line
        let mut log = Capped::open(&dir, 16).unwrap();
        log.write(line);
        assert_eq!(std::fs::metadata(dir.join("app.log")).unwrap().len(), line.len() as u64);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

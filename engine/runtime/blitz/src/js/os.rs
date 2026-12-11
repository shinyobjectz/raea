//! The system's host calls (os.open, net.clipboard.*, fs.*, dialog.message; docs/targets.feature T2d), which every
//! root has unless the app registers its own under the same names. raea-io-host's os answers them, as it does for the native
//! target; a headless host (raea app check) calls raea_io_host::os::set_headless first, so nothing reaches the system.

use raea_io_host::os::CALLS;

use crate::js::calls::HostCalls;

/// The calls, onto `calls` (HostCalls's default has them).
pub fn install(calls: &mut HostCalls) {
    for name in CALLS {
        calls.on(name, move |_w, args, answer| {
            raea_io_host::os::call(name, args, Box::new(move |r| match r {
                Ok(v) => answer.ok(v),
                Err(e) => answer.err(e),
            }));
        });
    }
}

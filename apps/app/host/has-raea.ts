// The raea a test starts: RAEA_BIN, else this checkout's own build (target/release/raea), never the one installed on
// PATH, which is an older release or a build of some other tree. A test that starts raea skips without one.
import { existsSync } from "node:fs"
const built = new URL("../../../target/release/raea", import.meta.url).pathname
export const raeaBin = process.env.RAEA_BIN ?? (existsSync(built) ? built : "")
if (raeaBin) process.env.RAEA_BIN = raeaBin
export const hasRaea = raeaBin !== ""

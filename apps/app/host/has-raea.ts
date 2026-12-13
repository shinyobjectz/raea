// Whether this computer has a raea to run (RAEA_BIN, else the one on PATH): a test that starts one skips without it.
import { spawnSync } from "node:child_process"
export const hasRaea = spawnSync(process.env.RAEA_BIN ?? "raea", ["--version"], { encoding: "utf8" }).status === 0

// Media raea keeps in its own folders (a posted render in the feed's renders, a library's blob, a flow's inputs) as
// a clone of the file it came from, not a second copy. On 11-12 the feed's renders folder held 61 GB, almost all of
// it copies of renders still sitting in their projects' out/. On a Mac, `cp -c` makes an APFS clone: the two files
// share their blocks until one of them changes, so keeping one costs no space. Node can't clone there itself
// (copyFile's COPYFILE_FICLONE_FORCE answers ENOSYS on macOS, and COPYFILE_FICLONE quietly copies), so it goes through
// cp. Where cp -c can't clone (another volume, a disk that isn't APFS, another OS) it's an ordinary copy.

import { execFile, execFileSync } from "node:child_process"
import { closeSync, constants, copyFileSync, openSync, readSync, statSync } from "node:fs"
import { copyFile } from "node:fs/promises"

const CP = ["/bin/cp", "-c"] as const

/** `to` as a clone of `from`, or a copy where a clone can't be made; an existing `to` is replaced, as copyFile does. */
export function cloneFile(from: string, to: string): void {
  if (process.platform === "darwin") {
    try {
      execFileSync(CP[0], [CP[1], from, to], { stdio: "ignore" })
      return
    } catch {
      // not clonable here: copied below
    }
  }
  copyFileSync(from, to, constants.COPYFILE_FICLONE)
}

/** Whether two files hold the same bytes, read a megabyte at a time from each and stopped at the first difference.
 *  Reading both whole (readFileSync) throws ERR_FS_FILE_TOO_LARGE past 2 GiB, which a camera clip often is, and holds
 *  both in memory. */
export function sameBytes(a: string, b: string): boolean {
  if (statSync(a).size !== statSync(b).size) return false
  const fa = openSync(a, "r")
  const fb = openSync(b, "r")
  try {
    const ba = Buffer.allocUnsafe(1 << 20)
    const bb = Buffer.allocUnsafe(1 << 20)
    for (let at = 0; ; ) {
      const na = readSync(fa, ba, 0, ba.length, at)
      const nb = readSync(fb, bb, 0, bb.length, at)
      if (na !== nb) return false
      if (na === 0) return true
      if (!ba.subarray(0, na).equals(bb.subarray(0, nb))) return false
      at += na
    }
  } finally {
    closeSync(fa)
    closeSync(fb)
  }
}

/** cloneFile without blocking: a copy of a long render can take seconds. */
export async function cloneFileAsync(from: string, to: string): Promise<void> {
  if (process.platform === "darwin") {
    const cloned = await new Promise<boolean>((done) => execFile(CP[0], [CP[1], from, to], (e) => done(!e)))
    if (cloned) return
  }
  await copyFile(from, to, constants.COPYFILE_FICLONE)
}

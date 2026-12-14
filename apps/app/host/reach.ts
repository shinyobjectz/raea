import { readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { API, readAccount } from "./auth.ts"
import { keep, onPosted } from "./keep.ts"
import { link, nodeId, type Link } from "./link.ts"

// "Reach from the web" (raea-platform docs/nodes.feature ND3): the desktop's switch for linking this machine to raea's relay, so the
// web app and the person's other devices can work on it. On, it registers the machine once and keeps the link
// (link.ts); the choice is kept in the node file (~/.raea/node.json, RAEA_NODE_FILE) and comes back on with the host.
// POST /host/node {op: "status" | "on" | "off"} -> {on, linked}. While on, what's posted to the feed is kept in the
// person's storage (keep.ts).

const FILE = () => process.env.RAEA_NODE_FILE ?? path.join(homedir(), ".raea/node.json")
const read = () => readFile(FILE(), "utf8").then((s) => JSON.parse(s) as { id?: string; api?: string; on?: boolean }, () => ({}) as { on?: boolean })

/** Keeps what's posted to the feed in storage as this node's media (keep.ts), until the returned function is called.
 *  A linked desktop does it while linked; a raea cloud node, whose disk goes when it sleeps, always (server.ts). */
export const keepPosted = (api: string, token: string, node: string) =>
  onPosted((media, file) =>
    void keep({ api, token, node }, media, file).then(
      (sha) => console.log(`kept ${media} in storage (${sha.slice(0, 12)})`),
      (e: Error) => console.warn(`keeping ${media} in storage: ${e.message}`),
    ),
  )

export interface Reach {
  ask(op: string): Promise<{ on: boolean; linked: boolean }>
  /** links again if it was on, once the host knows its own address */
  resume(): Promise<void>
  close(): void
}

export function reach(token: () => Promise<string | null>, local: () => string | undefined): Reach {
  let linked: Link | undefined
  let up = false
  let unkeep: (() => void) | undefined

  async function on() {
    if (linked) return
    const t = await token()
    if (!t) throw new Error("sign in to raea first (Settings → Account)")
    const at = local()
    if (!at) throw new Error("the host isn't listening yet")
    const api = API()
    const node = await nodeId(api, t, undefined, (await readAccount())?.device)
    up = false
    linked = link({ api, token: t, node, local: at, log: (s) => console.log(s) })
    void linked.ready.then(() => (up = true))
    unkeep = keepPosted(api, t, node)
  }

  const remember = async (v: boolean) => writeFile(FILE(), JSON.stringify({ ...(await read()), on: v }, null, 2) + "\n")

  return {
    async ask(op) {
      if (op === "on") await on().then(() => remember(true))
      if (op === "off") {
        linked?.close()
        linked = undefined
        unkeep?.()
        await remember(false)
      }
      return { on: !!linked, linked: !!linked && up }
    },
    async resume() {
      // RAEA_REACH=off: another host on this machine holds its link (a dev server beside the node: blitz/dev.mjs)
      if (process.env.RAEA_REACH === "off") return
      if ((await read()).on) await on().catch((e: Error) => console.warn(`reach from the web: ${e.message}`))
    },
    close: () => (unkeep?.(), linked?.close()),
  }
}

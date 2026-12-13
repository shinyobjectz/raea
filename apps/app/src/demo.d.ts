/** Whether this build has the fixtures' world (vite.config.ts fixtures()): the dev server, tests and e2e builds, never a
 *  shipped app. */
declare const __RAEA_FIXTURES__: boolean
/** Whether the sample's recorded chats stay chats (the dev server and the window's e2e build), not just authors */
declare const __RAEA_SAMPLE_SESSIONS__: boolean

// The demo world a RAEA_DEMO folder serves (vite.config.ts demo()), or null on the fixtures.
declare module "virtual:raea-demo" {
  const demo: {
    world: unknown
    /** the demo's clock: what "now" is when it says how long ago */
    now?: string
    /** the default workspace's name and mark, as the demo shows it */
    workspace?: { name: string; mark?: import("@/model/types").Mark }
    /** project id → its .brief */
    briefs: Record<string, string>
  } | null
  export default demo
}

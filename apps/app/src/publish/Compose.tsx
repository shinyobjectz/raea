// A new post's second step: the video on the left, three short questions on the right. Where to: each connected
// account a tile with its network's mark, pressed on (a check pops in) or off. Say something: one caption for all,
// with each chosen network's characters left as a chip; a destination can have its own. When: now or a time. Under
// the tiles, each chosen account's own fields (a YouTube title, a Slack channel) and how it does against its
// network's guidelines (guidelines.ts: shape, crop and safe zone from the frames, length, size, caption, hashtags).
// "Mark ready" keeps it all as content ready to post, waiting at the top of Publish; nothing is sent until the person presses
// Publish or Schedule.

export interface Draft {
  caption?: string
  targets?: string[]
  /** networks whose accounts start picked (the Export window's Post to), once the accounts are known */
  networks?: string[]
  /** a copy of the film to post in its place (publish/handoff.ts) */
  file?: { path: string; aspect?: number }
}

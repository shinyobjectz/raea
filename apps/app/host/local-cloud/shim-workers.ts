// cloudflare:workers for raea cloud's Worker run on the Mac (run.ts): a Durable Object is a plain object holding the
// state and env it was made with.
export class DurableObject<E = unknown> {
  protected ctx: unknown
  protected env: E
  constructor(ctx: unknown, env: E) {
    this.ctx = ctx
    this.env = env
  }
}
export class WorkerEntrypoint<E = unknown> {
  protected ctx: unknown
  protected env: E
  constructor(ctx: unknown, env: E) {
    this.ctx = ctx
    this.env = env
  }
}
export const env = {}

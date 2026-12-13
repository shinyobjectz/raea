// The Agents SDK (Cloudflare's) that raea cloud's Bot is built on, as much of it as the Bot uses, for its Worker run on
// the Mac (run.ts): a request is its onRequest, `sql` a tagged query on its own SQLite, its name the object's, and
// keepAliveWhile just the work (nothing here evicts an object), destroy its storage emptied.
type Ctx = { id: { name?: string; toString(): string }; storage: { sql: { exec(q: string, ...v: unknown[]): { toArray(): unknown[] } }; deleteAll(): Promise<void> } }
export class Agent<E = unknown> {
  protected ctx: Ctx
  protected env: E
  constructor(ctx: unknown, env: E) {
    this.ctx = ctx as Ctx
    this.env = env
  }
  get name(): string {
    return this.ctx.id.name ?? this.ctx.id.toString()
  }
  sql<T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]): T[] {
    return this.ctx.storage.sql.exec(strings.join("?"), ...values).toArray() as T[]
  }
  keepAliveWhile<T>(work: () => Promise<T>): Promise<T> {
    return work()
  }
  /** the SDK's destroy (a bot deleted from its account, bot.ts wipe): every table and key it kept, and its alarm, go */
  async destroy(): Promise<void> {
    await this.ctx.storage.deleteAll()
  }
  fetch(req: Request): Promise<Response> {
    return (this as unknown as { onRequest(r: Request): Promise<Response> }).onRequest(req)
  }
}
/** the bot by its name: env.BOT's stub (run.ts) */
export async function getAgentByName(ns: { get(id: unknown): unknown; idFromName(n: string): unknown }, name: string) {
  return ns.get(ns.idFromName(name))
}

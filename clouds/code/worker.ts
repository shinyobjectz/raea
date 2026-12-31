// A key to one client's repo, for an hour. Only raea's door asks for one, once it knows who somebody is and that they build for that client.
type Repo = Disposable & {
  info(): Promise<{ remote: string }>;
  createToken(scope: "read" | "write", seconds: number): Promise<{ plaintext: string }>;
};
type Env = {
  KEY: string;
  CODE: {
    get(name: string): Promise<Repo>;
    create(name: string, o: { setDefaultBranch: string }): Promise<unknown>;
  };
};

const mark = async (s: string) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function same(a: string, b: string) {
  const [x, y] = [await mark(a), await mark(b)];
  return x.reduce((off, n, i) => off | (n ^ y[i]), 0) === 0;
}

export default {
  async fetch(req: Request, env: Env) {
    if (!env.KEY || !(await same(req.headers.get("authorization") ?? "", `Bearer ${env.KEY}`)))
      return Response.json({ error: "this is only for raea" }, { status: 401 });
    const { of, make } = (await req.json().catch(() => ({}))) as { of?: string; make?: boolean };
    if (!/^[a-z][a-z0-9]*$/.test(of ?? ""))
      return Response.json({ error: "whose code?" }, { status: 400 });
    try {
      // if it's there already this says so, and it's left as it is
      if (make) await env.CODE.create(of!, { setDefaultBranch: "main" }).catch(() => {});
      using repo = await env.CODE.get(of!);
      const [{ remote }, { plaintext }] = [
        await repo.info(),
        await repo.createToken("write", 3600),
      ];
      return Response.json({ remote, key: plaintext });
    } catch (e: any) {
      console.error(e);
      return Response.json({ error: `${of} has no code of its own yet` }, { status: 404 });
    }
  },
};

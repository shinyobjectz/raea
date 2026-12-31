// The workspace's sign-ins: each agent keeps its own, wherever it runs, and everyone here works on the same ones. Its own
// program signs it in, with no terminal: it gives a page to open, and either wants the code that page shows or gives one
// to type there.
import { spawn } from "node:child_process";
import { Refused } from "./edit/project.ts";
import { found } from "./path.ts";

const HOW: Record<
  string,
  {
    asks: string[];
    link: RegExp;
    code?: RegExp;
    status: string[];
    /** what its status says of somebody signed in, where it doesn't fail for nobody */
    is?: RegExp;
    who: (said: string) => string;
    out: string[];
  }
> = {
  claude: {
    asks: ["claude", "auth", "login"],
    link: /https:\/\/claude\.(?:ai|com)\/[^\s\x07\x1b]*oauth\/authorize\?[^\s\x07\x1b]+/,
    status: ["claude", "auth", "status"],
    who: (said) => JSON.parse(said).email ?? "",
    out: ["claude", "auth", "logout"],
  },
  codex: {
    asks: ["codex", "login", "--device-auth"],
    link: /https:\/\/auth\.openai\.com\/[^\s\x07\x1b]*device[^\s\x07\x1b]*/,
    code: /\b[A-Z0-9]{4}-[A-Z0-9]{4,8}\b/,
    status: ["codex", "login", "status"],
    who: () => "",
    out: ["codex", "logout"],
  },
  gemini: {
    asks: ["agy", "login", "--no-browser"],
    link: /https:\/\/accounts\.google\.com\/[^\s\x07\x1b]+/,
    status: ["agy", "login", "--status"],
    who: (said) => /[^\s<(]+@[^\s>)]+/.exec(said)?.[0] ?? "",
    out: ["agy", "logout"],
  },
  kimi: {
    asks: ["kimi", "login"],
    link: /https:\/\/www\.kimi\.(?:com|ai)\/[^\s\x07\x1b]*authorize_device[^\s\x07\x1b]*/,
    code: /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/,
    status: ["kimi", "provider", "list"],
    is: /source=/,
    who: () => "",
    out: ["kimi", "provider", "remove", "managed:kimi-code"],
  },
};
/** Its line, as it's started here: on Windows a script needs something to run it. */
export function line([program, ...rest]: string[]) {
  const at = found(program) ?? program;
  return [...(/\.cmd$/i.test(at) ? ["cmd.exe", "/d", "/c"] : []), at, ...rest];
}
/** Runs one of its lines to the end, which nobody waits long for. Nothing, if it failed. */
async function ran(l: string[]): Promise<string | undefined> {
  const p = Bun.spawn(line(l), { env: { ...process.env }, stderr: "ignore", timeout: 20e3 }),
    said = await new Response(p.stdout).text();
  return (await p.exited) ? undefined : said;
}
/** Who an agent is signed in as, "" if it doesn't say or needs no sign-in, or nothing if it isn't signed in. */
export async function signedIn(agent: string): Promise<string | undefined> {
  if (!Object.hasOwn(HOW, agent)) return "";
  const { status, is, who } = HOW[agent],
    said = await ran(status);
  if (said === undefined || (is && !is.test(said))) return;
  try {
    return who(said);
  } catch {
    return "";
  }
}

/** Signs an agent out, for everyone here. */
export async function signOut(agent: string) {
  if (!Object.hasOwn(HOW, agent)) throw new Refused(`there's no signing out of ${agent}`);
  if ((await ran(HOW[agent].out)) === undefined) throw new Refused(`${agent} didn't sign out`);
}
type SignIn = { link: string; code?: string };
const open = new Map<string, { say: (code: string) => void; stop: () => void }>();
/** Starts signing an agent in. `ended` is called when it's over, with what went wrong if it did. */
export function signIn(agent: string, ended: (wrong?: string) => void): Promise<SignIn> {
  if (!Object.hasOwn(HOW, agent)) throw new Refused(`there's no signing in to ${agent}`);
  open.get(agent)?.stop();
  const { asks, link, code } = HOW[agent],
    [program, ...rest] = line(asks),
    child = spawn(program, rest, {
      // the page is opened by whoever is signing in, on their own computer
      env: { ...process.env, BROWSER: "true", NO_COLOR: "1" },
      timeout: 15 * 60e3,
    });
  let said = "";
  const mine = {
    say: (c: string) => child.stdin.write(`${c}\n`),
    stop: () => {
      open.delete(agent);
      child.kill();
    },
  };
  open.set(agent, mine);
  return new Promise((yes, no) => {
    const hear = (d: Buffer) => {
      said = `${said}${d}`.replace(/\x1b\[[\d;]*m/g, "");
      const at = link.exec(said)?.[0],
        c = code?.exec(said)?.[0];
      if (at && (c || !code)) yes({ link: at, code: c });
    };
    child.stdout.on("data", hear);
    child.stderr.on("data", hear);
    child.on("error", (e) => no(new Refused(`${agent} can't sign in here: ${e.message}`)));
    child.on("close", (wrong) => {
      no(new Refused(`${agent} gave no page to sign in on`));
      if (open.get(agent) !== mine) return; // it was stopped, or started over
      open.delete(agent);
      ended(wrong === 0 ? undefined : said.trim().split("\n").at(-1) || "It didn’t sign in");
    });
  });
}
/** Gives the sign-in that's waiting the code its page showed. */
export function signInCode(agent: string, code: string) {
  const s = open.get(agent);
  if (!s) throw new Refused("that sign-in has ended: start again");
  // Google's may be the address its page ends on
  if (!/^[\w#.~/:?&=%+-]{10,2000}$/.test(code))
    throw new Refused("that isn't the code the page shows");
  s.say(code);
}
export const stopSignIns = () => {
  for (const s of open.values()) s.stop();
};

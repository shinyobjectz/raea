// Chrome with no window, to try the player in: a profile of its own that goes when it's done, driven by its own protocol.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const CHROME = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p) => p && existsSync(p));
const nap = (ms: number) => new Promise((go) => setTimeout(go, ms));

export async function chrome(url: string, flags: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "raea-player-")),
    program = spawn(
      CHROME!,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${dir}`,
        "--no-first-run",
        "--mute-audio",
        "--autoplay-policy=no-user-gesture-required",
        ...flags,
        ...(process.env.CHROME_FLAGS?.trim().split(" ") ?? []),
        "about:blank",
      ],
      { stdio: "ignore" },
    ),
    gone = new Promise((go) => program.once("exit", go));
  const said: string[] = [],
    waiting = new Map<number, (v: any) => void>();
  let n = 0,
    line: WebSocket;
  const send = (method: string, params = {}, sessionId?: string) =>
    new Promise<any>((go) => {
      waiting.set(++n, go);
      line.send(JSON.stringify({ id: n, method, params, sessionId }));
    });
  const close = async () => {
    program.kill("SIGKILL");
    await gone;
    await nap(200);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    const at = join(dir, "DevToolsActivePort");
    for (let i = 0; i < 150 && !existsSync(at); i++) await nap(100);
    await nap(100);
    const port = readFileSync(at, "utf8").split("\n")[0];
    // The DevTools port can be listening before the first page exists on a busy Mac.
    let page: string | undefined;
    for (let i = 0; i < 100 && !page; i++) {
      const tabs: any[] = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      page = tabs.find((t) => t.type === "page")?.webSocketDebuggerUrl;
      if (!page) await nap(50);
    }
    if (!page) throw new Error("Chrome started without a page to test");
    line = new WebSocket(page);
    await new Promise((go) => (line.onopen = go));
  } catch (e) {
    await close();
    throw e;
  }
  line.onmessage = ({ data }) => {
    const d = JSON.parse(data as string);
    if (d.id) {
      waiting.get(d.id)?.(d.result ?? { failed: d.error });
      waiting.delete(d.id);
    } else if (d.method === "Target.attachedToTarget") {
      // a frame with an origin of its own is a page of its own to Chrome
      void send("Runtime.enable", {}, d.params.sessionId);
      void send("Log.enable", {}, d.params.sessionId);
    } else if (d.method === "Runtime.exceptionThrown") {
      const x = d.params.exceptionDetails;
      said.push(x.exception?.description ?? x.text);
    } else if (d.method === "Runtime.consoleAPICalled")
      said.push(d.params.args.map((a: any) => a.value ?? a.description).join(" "));
    else if (d.method === "Log.entryAdded") said.push(d.params.entry.text);
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: true,
  });
  await send("Page.navigate", { url });
  return {
    said,
    send,
    close,
    /** What a page's script comes to. */
    async run(script: string) {
      const r = await send("Runtime.evaluate", {
        expression: script,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.exceptionDetails)
        throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result?.value;
    },
  };
}

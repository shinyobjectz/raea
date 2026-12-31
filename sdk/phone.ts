// An Android phone of a workspace's own, on raea's server: raea phone. It's always the same one, so somebody signs it in to
// Google Play once, on its screen in Settings, and it stays signed in. It's started when it's needed and shut down properly
// when it isn't, which is what keeps that. Agents have only the app they were sent to: whatever else is on the screen, the
// store, a sign-in or a payment, isn't theirs to touch.
import { type ChildProcess, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "./path.ts";
import { Refused } from "./edit/project.ts";
import { outside } from "./outside.ts";

const SDK = process.env.ANDROID_HOME ?? "/opt/android",
  IMAGE = "system-images;android-36.1;google_apis_playstore;x86_64",
  /** Google's offer of a games profile, which most games bring up over themselves. Nothing here needs one, so it's turned down. */
  OFFER = ".gms.games.ui.signinflow",
  STORE = "com.android.vending",
  /** how long it's left on with nobody using it */
  IDLE = 15 * 60e3,
  /** how long somebody who's looking at it has it to themselves */
  HELD = 20e3,
  /** the longest film */
  LONGEST = 600,
  PATH = [
    `${SDK}/platform-tools`,
    `${SDK}/emulator`,
    `${SDK}/cmdline-tools/latest/bin`,
    "/opt/scrcpy",
    process.env.PATH,
  ].join(":"),
  nap = (ms: number) => new Promise((f) => setTimeout(f, ms));
const [WIDE, TALL] = [1080, 1920];
export type Touch =
  | [at: number, what: "tap", x: number, y: number]
  | [at: number, what: "swipe", x: number, y: number, x2: number, y2: number, ms: number];

/** A touch, as the phone's own shell has it. */
export function touch([, what, ...n]: Touch): string {
  if (!["tap", "swipe"].includes(what) || n.length !== (what === "tap" ? 2 : 5))
    throw new Error('a touch is [0, "tap", 540, 960] or [0, "swipe", 540, 1400, 540, 600, 300]');
  // an app may lie on its side
  if (!n.every((v, i) => Number.isInteger(v) && v >= 0 && v <= (i === 4 ? 3000 : TALL)))
    throw new Error(`the screen is ${WIDE} by ${TALL}, or ${TALL} by ${WIDE} on its side`);
  return `input ${what} ${n.join(" ")}`;
}
/** Words, as somebody would type them there. */
export const typed = (text: string) =>
  text
    .split(/( )/)
    .filter(Boolean)
    .map((t) =>
      t === " "
        ? "input keyevent 62"
        : `input text '${t.replace(/'/g, "'\\''").replace(/%s/g, "%''s")}'`,
    )
    .join("; ");
/** The app that's in front, by what the phone says of its windows. */
export const front = (said: string) => /\s([a-zA-Z][\w.]+)\/[\w.$]+\}?/.exec(said)?.[1];
/** Where a button that says one of these is, on the screen the phone describes. */
export function button(screen: string, says: string[]): [number, number] | undefined {
  for (const [node] of screen.matchAll(/<node [^>]*>/g)) {
    const is = (k: string) => new RegExp(` ${k}="([^"]*)"`).exec(node)?.[1] ?? "",
      b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(is("bounds"));
    if (b && says.some((s) => [is("text"), is("content-desc")].includes(s)))
      return [(+b[1] + +b[3]) >> 1, (+b[2] + +b[4]) >> 1];
  }
}

/** Keeps one phone, and answers for it at a socket. */
export function keep(name: string, unix: string) {
  if (!/^[a-z0-9][\w-]*$/.test(name)) throw new Error(`${name} isn't a workspace`);
  const home = join(homedir(), name);
  mkdirSync(join(home, "avd"), { recursive: true, mode: 0o700 });
  // each has a number of its own, for good
  const said = (n: string) => {
    const f = join(homedir(), n, "port");
    return existsSync(f) ? +readFileSync(f, "utf8") : 0;
  };
  if (!said(name))
    writeFileSync(join(home, "port"), `${Math.max(5552, ...readdirSync(homedir()).map(said)) + 2}`);
  const port = said(name),
    serial = `emulator-${port}`,
    env = {
      ...process.env,
      PATH,
      ANDROID_HOME: SDK,
      ANDROID_USER_HOME: home,
      ANDROID_AVD_HOME: join(home, "avd"),
      XDG_RUNTIME_DIR: home,
      ANDROID_ADB_SERVER_PORT: `${port + 3000}`,
    } as Record<string, string>,
    film = join(home, "film.mp4");
  let up: Promise<void> | undefined,
    booted = false,
    children: ChildProcess[] = [],
    used = 0,
    looked = 0,
    app: string | undefined,
    filming: { p: ChildProcess; ended: Promise<unknown> } | undefined;
  const run = (line: string[], log: string) => {
      const p = spawn(line[0], line.slice(1), {
        env,
        stdio: ["ignore", "pipe", "pipe"],
        cwd: home,
      });
      for (const s of [p.stdout, p.stderr]) s.on("data", (d) => appendFileSync(join(home, log), d));
      children.push(p);
      return p;
    },
    adb = async (args: string[], stdin?: string, ms = 20e3) => {
      const p = Bun.spawn(["adb", "-s", serial, ...args], {
          env,
          stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
          stdout: "pipe",
          stderr: "pipe",
          timeout: ms,
        }),
        out = new Uint8Array(await new Response(p.stdout).arrayBuffer());
      if (await p.exited) throw new Error("the phone didn't answer");
      return out;
    },
    // by its own standard input, so what somebody types is in no list of what's running
    sh = async (line: string, ms?: number) =>
      new TextDecoder().decode(await adb(["shell", "sh"], `${line}\nexit 0\n`, ms)).trim();

  async function boot() {
    const config = join(home, "avd", `${name}.avd`, "config.ini");
    for (const f of ["x.log", "phone.log"]) rmSync(join(home, f), { force: true });
    if (!existsSync(config)) {
      const made = Bun.spawnSync(
        ["avdmanager", "create", "avd", "-n", name, "-k", IMAGE, "-d", "pixel_7"],
        { env, stdin: new Blob(["no\n"]) },
      );
      if (made.exitCode) throw new Error(`there's no phone: ${made.stderr}`);
      appendFileSync(
        config,
        `hw.lcd.width=${WIDE}\nhw.lcd.height=${TALL}\nhw.lcd.density=420\nhw.keyboard=yes\nhw.audioInput=no\nhw.audioOutput=yes\ndisk.dataPartition.size=16G\n`,
      );
    }
    // a desktop nobody sees, since the phone draws with the graphics chip only where there's one
    mkdirSync("/tmp/.X11-unix", { recursive: true, mode: 0o1777 });
    const desk = join(home, "x.log");
    run(
      `weston --backend=headless --renderer=gl --width=${WIDE} --height=${TALL} --xwayland --socket=phone --idle-time=0 --no-config`.split(
        " ",
      ),
      "x.log",
    );
    let display: string | undefined;
    for (let i = 0; !display && i < 50; i++) {
      await nap(200);
      display = existsSync(desk)
        ? /display (:\d+)/.exec(readFileSync(desk, "utf8"))?.[1]
        : undefined;
    }
    if (display) env.DISPLAY = display;
    const p = run(
      `emulator -avd ${name} -port ${port} -no-window -no-snapshot -no-boot-anim -gpu ${display ? "host" : "swiftshader"} -cores 6 -memory 6144 -no-metrics -audio none`.split(
        " ",
      ),
      "phone.log",
    );
    for (let i = 0; i < 180; i++) {
      if (p.exitCode !== null) throw new Error("the phone didn't start");
      if ((await sh("getprop sys.boot_completed", 5e3).catch(() => "")) === "1") {
        await sh(
          "settings put system screen_off_timeout 1800000; settings put system accelerometer_rotation 0; settings put secure immersive_mode_confirmations confirmed; svc power stayon true",
        );
        booted = true;
        return;
      }
      await nap(1000);
    }
    throw new Error("the phone didn't start");
  }
  /** Shut down as somebody would: what it was told last is on its disk by then. */
  async function off() {
    if (!up) return;
    booted = false;
    filming?.p.kill("SIGINT");
    const gone = Promise.all(
      children.slice(1).map((c) => c.exitCode ?? new Promise((f) => c.once("exit", f))),
    );
    // what it was told a moment ago is written only as it goes off, so pulling the plug is the last thing to try
    await sh("svc power shutdown").catch(() => {});
    if (!(await Promise.race([gone, nap(40e3)]))) await adb(["emu", "kill"]).catch(() => {});
    await Promise.race([gone, nap(10e3)]);
    for (const c of children) c.kill();
    [children, up, filming] = [[], undefined, undefined];
  }
  const on = () => {
    used = Date.now();
    up ??= boot().catch(async (e) => {
      await off();
      throw e;
    });
    return up;
  };
  const focus = () => sh("dumpsys window | grep mCurrentFocus=W | tail -1"),
    inFront = async () => {
      const is = await focus();
      if (!is.includes(OFFER)) return front(is);
      await sh("input keyevent 4");
      await nap(1500);
      return front(await focus());
    },
    /** whether somebody has signed it in to Google. Who, it doesn't say */
    signed = async () =>
      /type=com\.google\}/.test(await sh("dumpsys account | grep -m3 'Account {'")),
    /** what an agent may touch */
    mine = async () => {
      const is = await inFront();
      if (!app || is !== app)
        throw new Error(
          is === STORE
            ? "Google Play is in front, which isn't yours to touch: raea phone open the app again"
            : "the app isn't in front: raea phone open it again. If it asks for an account, a payment or a licence, that's for a person",
        );
    },
    screen = async (small: boolean) => {
      const png = await adb(["exec-out", "screencap", "-p"]);
      if (!small) return png;
      const p = Bun.spawn(
        "ffmpeg -v error -i - -vf scale=960:960:force_original_aspect_ratio=decrease -q:v 5 -f mjpeg -".split(
          " ",
        ),
        {
          stdin: new Blob([png]),
          stdout: "pipe",
        },
      );
      return new Uint8Array(await new Response(p.stdout).arrayBuffer());
    };
  const does: Record<string, (body: any, agent: boolean) => Promise<unknown>> = {
    /** how it stands, without starting it */
    state: async () => ({
      on: booted,
      starting: !!up && !booted,
      ...(booted && { signed: await signed(), app: await inFront() }),
    }),
    see: async (_, agent) => {
      await on();
      if (agent) await mine();
      const bytes = await screen(!agent);
      return new Response(bytes, {
        headers: { "content-type": agent ? "image/png" : "image/jpeg" },
      });
    },
    /** Puts an app on it, if it isn't there, and in front. */
    open: async ({ id }) => {
      if (!/^[a-zA-Z]\w*(\.\w+)+$/.test(id ?? ""))
        throw new Error("which app? Its link on Google Play");
      await on();
      const there = () => sh(`pm path ${id} | head -1`).catch(() => "");
      if (!(await there())) {
        if (!(await signed()))
          throw new Error(
            "the phone isn't signed in to Google Play: whoever runs the workspace does that once, in Settings",
          );
        await sh(
          `am start -a android.intent.action.VIEW -d 'market://details?id=${id}' -p ${STORE}`,
        );
        let pressed = false;
        for (let i = 0; !(await there()); i++) {
          if (i > 150)
            throw new Error(
              pressed
                ? "it's still being installed: open it again in a while"
                : "Google Play has no Install button for it here",
            );
          if (!pressed && i > 1) {
            const shows = await sh(
                "uiautomator dump /sdcard/s.xml >/dev/null; cat /sdcard/s.xml; rm /sdcard/s.xml",
              ).catch(() => ""),
              at = button(shows, ["Install", "Update"]);
            if (at) await sh(`input tap ${at.join(" ")}`);
            // one that's on its way already can only be cancelled
            pressed = !!at || !!button(shows, ["Cancel"]);
            if (!pressed && i > 15)
              throw new Error(
                "Google Play has no Install button for it here: somebody should look at the phone, in Settings",
              );
          }
          await nap(2000);
        }
      }
      app = id;
      // nobody films notifications, so it has its answer before it asks
      await sh(
        `pm set-permission-flags ${id} android.permission.POST_NOTIFICATIONS user-set user-fixed`,
      ).catch(() => {});
      let is: string | undefined;
      // some close as they're turned on their side the first time, and stay up the next
      for (let go = 0; go < 3 && is !== id && is !== STORE; go++) {
        await sh(`monkey -p ${id} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
        for (let i = 0; is !== id && i < 20; i++) {
          await nap(1000);
          is = await inFront();
        }
        await nap(6000);
        is = await inFront();
      }
      if (is !== id)
        throw new Error(
          `${is === STORE ? "Google Play" : "something else"} came up instead of it: somebody should look at the phone, in Settings`,
        );
      const v = /versionName=(\S+)/.exec(
        await sh(`dumpsys package ${id} | grep -m1 versionName`),
      )?.[1];
      const [, wide, tall] =
        /cur=(\d+)x(\d+)/.exec(await sh("dumpsys window displays | grep -m1 cur=")) ?? [];
      return { app: id, version: v, screen: `${wide ?? WIDE} by ${tall ?? TALL}` };
    },
    /** Touches, each at its moment, in thousandths of a second. */
    play: async ({ touches }) => {
      if (!Array.isArray(touches) || !touches.length || touches.length > 200)
        throw new Error("which touches?");
      const lines = (touches as Touch[]).map((t) => [+t[0], touch(t)] as const);
      if (
        lines.some(([at], i) => !(at >= 0 && at <= LONGEST * 1000) || (i && at < lines[i - 1][0]))
      )
        throw new Error("touches come one after another");
      await on();
      const since = Date.now();
      for (const [at, line] of lines) {
        await nap(Math.max(0, at - (Date.now() - since)));
        await mine();
        await sh(line);
      }
      return { played: lines.length };
    },
    film: async () => {
      await on();
      await mine();
      if (filming) throw new Error("it's being filmed already: raea phone done OUT.mp4");
      rmSync(film, { force: true });
      const p = run(
        `scrcpy --serial=${serial} --force-adb-forward --audio-source=output --audio-codec=aac --video-codec=h264 --video-bit-rate=20M --max-fps=60 --time-limit=${LONGEST} --record=${film} --no-playback --no-window --no-control`.split(
          " ",
        ),
        "phone.log",
      );
      const ended = new Promise((f) => p.once("exit", f));
      filming = { p, ended };
      for (let i = 0; !existsSync(film) || !Bun.file(film).size; i++) {
        if (i > 100 || p.exitCode !== null) {
          p.kill();
          filming = undefined;
          throw new Error("it couldn't be filmed");
        }
        await nap(100);
      }
      return { filming: `for up to ${LONGEST / 60} minutes` };
    },
    done: async () => {
      if (!filming) throw new Error("nothing is being filmed: raea phone film");
      const { p, ended } = filming;
      filming = undefined;
      p.kill("SIGINT");
      await Promise.race([ended, nap(15e3)]);
      await mine();
      return new Response(Bun.file(film));
    },
    // the rest is for people
    touch: async ({ at }) => {
      await on();
      await sh(touch([0, ...at] as unknown as Touch));
    },
    type: async ({ text }) => {
      await on();
      if (!/^[\x20-\x7e]{1,200}$/.test(text)) throw new Error("only letters, numbers and signs");
      await sh(typed(text));
    },
    key: async ({ key }) => {
      const is = { back: 4, home: 3, enter: 66, delete: 67, tab: 61 }[key as string];
      await on();
      if (is) await sh(`input keyevent ${is}`);
    },
    store: async () => {
      await on();
      await sh(
        `am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p ${STORE}`,
      );
    },
    off,
  };
  const AGENTS = ["state", "see", "open", "play", "film", "done"];
  rmSync(unix, { force: true });
  const server = Bun.serve({
    unix,
    idleTimeout: 0,
    async fetch(req: Request) {
      const what = new URL(req.url).pathname.slice(1),
        agent = req.headers.get("x-raea-agent") === "yes";
      if (!Object.hasOwn(does, what) || (agent && !AGENTS.includes(what)))
        return Response.json({ error: "the phone can't do that" }, { status: 404 });
      try {
        if (agent && what !== "state" && Date.now() - looked < HELD)
          throw new Error("somebody is using the phone just now: try again in a minute");
        if (!agent && what !== "state") looked = Date.now();
        if (what !== "state") used = Date.now();
        const is = await does[what](req.method === "POST" ? await req.json() : {}, agent);
        return is instanceof Response ? is : Response.json(is ?? {});
      } catch (e: any) {
        return Response.json({ error: e.message }, { status: 400 });
      }
    },
  } as any);
  setInterval(() => {
    if (up && booted && !filming && Date.now() - used > IDLE) void off();
  }, 30e3);
  for (const how of ["SIGTERM", "SIGINT"] as const)
    process.once(how, () => void off().finally(() => (server.stop(true), process.exit(0))));
}

/** What an agent says to it. What it gets back is a file of the project's own. */
export async function fromAgent(what: string, args: string[], own: (file: string) => string) {
  const says = (o: object) => phone(what, o, true);
  if (what === "open") {
    const id = /[?&]id=([\w.]+)/.exec(args[0] ?? "")?.[1] ?? args[0];
    return (await says({ id })).json();
  }
  if (what === "play") {
    let touches: unknown;
    try {
      touches = JSON.parse(args[0]);
    } catch {
      throw new Refused(`touches are a list: raea phone play '[[0, "tap", 540, 960]]'`);
    }
    return (await says({ touches })).json();
  }
  if (what === "film") return (await says({})).json();
  if (what !== "see" && what !== "done")
    throw new Refused("raea phone open, see, play, film or done");
  const [name = what === "see" ? "screen.png" : ""] = args,
    kind = what === "see" ? ".png" : ".mp4";
  if (!name.endsWith(kind)) throw new Refused(`raea phone ${what} NAME${kind}`);
  const file = own(name);
  await Bun.write(file, await says({}));
  return { file: basename(file) };
}
/** Asks something of this workspace's phone. */
export async function phone(what: string, body?: object, agent = false): Promise<Response> {
  const r = await outside(`phone/${what}`, {
    method: body ? "POST" : "GET",
    headers: agent ? { "x-raea-agent": "yes" } : {},
    body: body && JSON.stringify(body),
  });
  if (!r.ok) throw new Refused(((await r.json().catch(() => ({}))) as any).error ?? `${r.status}`);
  return r;
}

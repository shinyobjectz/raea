// Applications: screens made for one workspace, which its people find in their sidebar. Each version is one page, with all of its own in it.
// raea's own people put them there (the door says who that is), and which version is live, if any. A screen is shown walled off: it can't
// read raea, or be read by it, and has only what ui/screens.tsx hands it.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { Refused } from "./edit/project.ts";
import { join } from "./path.ts";

export type Version = { n: number; at: number; by: string; says: string; commit?: string };
export type Screen = {
  id: string;
  title: string;
  icon: string;
  /** the version its people see, if they see one */
  live?: number;
  /** the newest first */
  versions: Version[];
  /** whether only who's named may open it. Otherwise everybody who works in the workspace may, but never a client who isn't named */
  some?: boolean;
  /** by the name of their page: who may open it, and who may change it too */
  people?: Record<string, "open" | "edit">;
};
/** What's asked of them. `n` is a version, and 0 is none. */
export type Ask =
  | {
      do: "put";
      of: string;
      id: string;
      title?: string;
      icon?: string;
      says?: string;
      commit?: string;
      page: string;
    }
  | { do: "live"; of: string; id: string; n: number }
  | { do: "allow"; of: string; id: string; some: boolean; people: Record<string, string> }
  | { do: "remove"; of: string; id: string };
/** Whether somebody may open an application, or change it. */
export function may(is: Screen, who: { name: string; client?: boolean }, what: "open" | "edit") {
  const has = Object.hasOwn(is.people ?? {}, who.name) ? is.people![who.name] : undefined;
  if (what === "edit") return has === "edit" && !who.client;
  return !!has || (!is.some && !who.client);
}

const ID = /^[a-z][a-z0-9-]{0,40}$/,
  /** as much as a page may be, so a video left in one is noticed */
  MOST = 20e6;

export function screens(root: string) {
  const at = (of: string, id = "") => join(root, of, id),
    file = (of: string, id: string) => join(at(of, id), "screen.json"),
    read = (of: string, id: string): Screen | undefined =>
      ID.test(id) && existsSync(file(of, id))
        ? JSON.parse(readFileSync(file(of, id), "utf8"))
        : undefined,
    write = (of: string, is: Screen) => {
      const to = file(of, is.id);
      writeFileSync(`${to}.new`, JSON.stringify(is));
      renameSync(`${to}.new`, to);
    },
    list = (of: string) =>
      (existsSync(at(of)) ? readdirSync(at(of)) : [])
        .map((id) => read(of, id))
        .filter((s) => !!s)
        .sort((a, b) => a.title.localeCompare(b.title));
  return {
    list,
    read,
    /** A version's page: the live one, unless another is asked for. */
    page(of: string, id: string, n?: number) {
      const is = read(of, id),
        v = is?.versions.find((v) => v.n === (n ?? is.live));
      return v && readFileSync(join(at(of, id), `${v.n}.html`));
    },
    do(ask: Ask, by: string): Screen | undefined {
      const { of, id } = ask,
        is = read(of, id);
      if (ask.do === "put") {
        if (!ID.test(id))
          throw new Refused("its folder's name is small letters, numbers and dashes");
        if (typeof ask.page !== "string" || !/<html|<!doctype|<body|<script/i.test(ask.page))
          throw new Refused("that isn't a page");
        if (Buffer.byteLength(ask.page) > MOST)
          throw new Refused(
            "it's over 20 MB: put pictures and videos in a space's assets, not in the page",
          );
        const n = (is?.versions[0]?.n ?? 0) + 1,
          next: Screen = {
            ...is,
            id,
            title: ask.title?.trim().slice(0, 40) || is?.title || id,
            icon: ask.icon || is?.icon || "layers",
            versions: [
              {
                n,
                at: Date.now(),
                by,
                says: ask.says?.trim().slice(0, 300) ?? "",
                commit: ask.commit,
              },
              ...(is?.versions ?? []),
            ],
          };
        mkdirSync(at(of, id), { recursive: true, mode: 0o700 });
        writeFileSync(join(at(of, id), `${n}.html`), ask.page);
        write(of, next);
        return next;
      }
      if (!is) throw new Refused(`${of} has no application called ${id}`);
      if (ask.do === "remove") {
        // only once nobody sees it, so it can't go from under them
        if (is.live) throw new Refused("take it down first");
        rmSync(at(of, id), { recursive: true });
        return;
      }
      if (ask.do === "allow") {
        const people = Object.entries(ask.people ?? {});
        if (people.some(([, may]) => may !== "open" && may !== "edit"))
          throw new Refused("somebody may open it, or edit it");
        const next = { ...is, some: !!ask.some, people: Object.fromEntries(people) } as Screen;
        write(of, next);
        return next;
      }
      if (ask.do !== "live") throw new Refused("there's nothing called that to do");
      if (ask.n && !is.versions.some((v) => v.n === ask.n))
        throw new Refused(`there's no version ${ask.n}`);
      const next = { ...is, live: ask.n || undefined };
      write(of, next);
      return next;
    },
  };
}

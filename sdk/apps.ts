// The apps files come from and go to: Google Drive, Dropbox and Frame.io, each by a link somebody copied out of it.
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "./path.ts";
import { Refused } from "./edit/project.ts";
import { app as ask } from "./outside.ts";

export const APPS: Record<string, string> = {
  googledrive: "Google Drive",
  dropbox: "Dropbox",
  frame_io_v4: "Frame.io",
  slack: "Slack",
  clickup: "ClickUp",
};
/** One file in an app, and where a part of it can be had. */
type There = {
  name: string;
  size: number;
  /** the folder it's in, inside the one that was linked */
  folder: string;
  part: (from: number, to: number) => Promise<Response>;
};
export type Linked = { app: string; name: string; files: There[] };
type Place = {
  app: string;
  is: RegExp;
  find: (m: RegExpMatchArray) => Promise<Omit<Linked, "app">>;
  /** Puts something at an address into the folder that's linked, in folders of its own there. */
  put: (m: RegExpMatchArray, url: string, name: string, folders: string[]) => Promise<unknown>;
};

const FOLDER = "application/vnd.google-apps.folder",
  MEDIA =
    /\.(mp4|mov|m4v|webm|mkv|mxf|avi|mts|wav|mp3|m4a|aac|ogg|flac|aiff?|png|jpe?g|webp|gif|heic|svg|pdf|srt|cube|zip)$/i,
  /** what raea can hear or watch */
  FILM = /\.(mp4|mov|m4v|webm|mkv|mxf|avi|mts|wav|mp3|m4a|aac|ogg|flac|aiff?)$/i;
const run = (app: string, tool: string, args: object) => ask(`run/${tool}`, { app, args }),
  range = (url: string) => (from: number, to: number) =>
    fetch(url, {
      headers: { range: `bytes=${from}-${to - 1}` },
      signal: AbortSignal.timeout(600e3),
    }),
  /** wherever in an answer it is */
  list = (x: any, key: string): any[] =>
    Array.isArray(x?.[key])
      ? x[key]
      : Array.isArray(x?.data)
        ? x.data
        : Array.isArray(x?.response_data?.[key])
          ? x.response_data[key]
          : [];

const driveAll = async (q: string) => {
    const out: any[] = [];
    let pageToken: string | undefined;
    do {
      const page = await run("googledrive", "GOOGLEDRIVE_FIND_FILE", {
        q: `${q} and trashed = false`,
        fields: "nextPageToken,files(id,name,size,mimeType)",
        pageSize: 1000,
        ...(pageToken && { pageToken }),
      });
      out.push(...list(page, "files"));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return out;
  },
  about = (id: string) =>
    run("googledrive", "GOOGLEDRIVE_GET_FILE_METADATA", {
      fileId: id,
      fields: "id,name,size,mimeType",
      supportsAllDrives: true,
    }),
  quoted = (s: string) => `'${s.replace(/[\\']/g, "\\$&")}'`,
  uuid = "[0-9a-f]{8}-[0-9a-f-]{27}";
const PLACES: Place[] = [
  {
    app: "googledrive",
    is: /^https:\/\/(?:drive|docs)\.google\.com\/(?:.*\/(folders|d)\/|.*[?&]id=)([\w-]{10,})/,
    async find([, , id]) {
      const top = await about(id),
        files: There[] = [];
      const one = (f: any, folder: string) =>
        files.push({
          name: f.name,
          size: +f.size,
          folder,
          part: async (from, to) =>
            fetch(
              (
                await ask("part", {
                  app: "googledrive",
                  url: `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`,
                  from,
                  to,
                })
              ).url,
              { signal: AbortSignal.timeout(600e3) },
            ),
        });
      if (top.mimeType !== FOLDER) one(top, "");
      else {
        const seen = new Set<string>();
        for (const left = [{ id, folder: "" }]; left.length; ) {
          const at = left.shift()!;
          if (seen.has(at.id)) continue;
          seen.add(at.id);
          for (const f of await driveAll(`${quoted(at.id)} in parents`))
            if (f.mimeType === FOLDER) left.push({ id: f.id, folder: f.name });
            else one(f, at.folder);
        }
      }
      return { name: top.name, files };
    },
    async put([, kind, id], url, name, folders) {
      if (kind !== "folders")
        throw new Refused("a file goes in a folder, and that's a link to a file");
      let into = id;
      for (const f of folders) {
        const [had] = await driveAll(
          `${quoted(into)} in parents and name = ${quoted(f)} and mimeType = '${FOLDER}'`,
        );
        const is =
          had ??
          (await run("googledrive", "GOOGLEDRIVE_CREATE_FOLDER", {
            folder_name: f,
            parent_id: into,
          }));
        into = is.id ?? is.response_data?.id;
        if (!into) throw new Error(`the folder ${f} couldn't be made`);
      }
      return run("googledrive", "GOOGLEDRIVE_UPLOAD_FROM_URL", {
        source_url: url,
        name,
        parent_folder_id: into,
        supports_all_drives: true,
      });
    },
  },
  {
    app: "dropbox",
    is: /^https:\/\/(?:www\.)?dropbox\.com\/home(\/[^?#]*)/,
    async find([, path]) {
      const at = decodeURIComponent(path).replace(/\/$/, ""),
        film = (f: any) => ({
          name: f.name,
          size: +f.size,
          folder: basename(dirname(f.path_display ?? "")),
          part: async (from: number, to: number) => {
            const is = await run("dropbox", "DROPBOX_GET_TEMPORARY_LINK", {
              path: f.id ?? f.path_display,
            });
            return range(is.link)(from, to);
          },
        });
      const is = await run("dropbox", "DROPBOX_LIST_FILES_IN_FOLDER", {
        path: at,
        recursive: true,
      });
      if (is.has_more) throw new Refused("there's too much in there: link a folder inside it");
      return {
        name: basename(at),
        files: list(is, "entries")
          .filter((f) => f[".tag"] === "file")
          .map(film),
      };
    },
    put: ([, path], url, name, folders) =>
      run("dropbox", "DROPBOX_SAVE_URL", {
        path: [decodeURIComponent(path).replace(/\/$/, ""), ...folders, name].join("/"),
        url,
        wait: true,
      }),
  },
  {
    app: "frame_io_v4",
    is: new RegExp(`^https://next\\.frame\\.io/project/(${uuid})(?:/(view/)?(${uuid}))?`, "i"),
    async find([, project, view, id]) {
      const { account, root, name } = await frame(project),
        files: There[] = [],
        one = (f: any, folder: string) =>
          files.push({
            name: f.name,
            size: +f.file_size,
            folder,
            // its own link doesn't last, so it's asked for again with each part
            part: async (from, to) => {
              const is = await run("frame_io_v4", "FRAME_IO_V4_GET_FILE", {
                account_id: account,
                file_id: f.id,
                include: "media_links.original",
              });
              return range((is.data ?? is).media_links.original.download_url)(from, to);
            },
          });
      if (view) {
        const is = await run("frame_io_v4", "FRAME_IO_V4_GET_FILE", {
          account_id: account,
          file_id: id,
        });
        one(is.data ?? is, "");
        return { name: (is.data ?? is).name, files };
      }
      for (const left = [{ id: id ?? root, folder: "" }]; left.length; ) {
        const at = left.shift()!;
        let next: string | undefined;
        do {
          const page = await run("frame_io_v4", "FRAME_IO_V4_LIST_FOLDER_CHILDREN", {
            account_id: account,
            folder_id: at.id,
            page_size: 100,
            ...(next && { next_cursor: next }),
          });
          for (const f of list(page, "items"))
            if (f.type === "folder") left.push({ id: f.id, folder: f.name });
            else if (f.type === "file") one(f, at.folder);
          next = page.has_more === false ? undefined : page.next_cursor;
        } while (next);
      }
      return { name, files };
    },
    async put([, project, view, id], url, name) {
      if (view) throw new Refused("a file goes in a folder, and that's a link to a file");
      const { account, root } = await frame(project);
      return run("frame_io_v4", "FRAME_IO_V4_CREATE_REMOTE_UPLOAD", {
        account_id: account,
        folder_id: id ?? root,
        name,
        source_url: url,
      });
    },
  },
];
/** Which of somebody's Frame.io accounts a project is in, and the folder that's all of it. */
async function frame(project: string) {
  for (const a of list(
    await run("frame_io_v4", "FRAME_IO_V4_LIST_ACCOUNTS", { page_size: 50 }),
    "items",
  )) {
    const is = await run("frame_io_v4", "FRAME_IO_V4_GET_PROJECT", {
        account_id: a.id,
        project_id: project,
      }).catch(() => undefined),
      p = is?.data ?? is;
    if (p?.root_folder_id) return { account: a.id, root: p.root_folder_id, name: p.name };
  }
  throw new Refused("that Frame.io project isn't one the connected account can see");
}
const placeOf = (link: string) => {
  for (const p of PLACES) {
    const m = link.match(p.is);
    if (m) return { p, m };
  }
};
/** Whether what a link leads to is somewhere raea can have files from. */
export const reaches = (link: string) => !!placeOf(link);
/** Whether something is a link to files in an app, and not a file here. */
export const isLink = (s: string) => /^https:\/\//.test(s);
const plainly = (app: string, e: any) =>
  e instanceof Refused
    ? e
    : new Refused(
        /isn't connected|expired|revoked/i.test(e.message)
          ? `${APPS[app]} isn't connected: somebody who runs the workspace connects it in Settings`
          : /not found|404/i.test(e.message)
            ? `the ${APPS[app]} account that's connected can't see that: share it with them first`
            : `${APPS[app]} said no: ${e.message}`,
      );
/** What a link leads to. */
export async function look(link: string): Promise<Linked> {
  const at = placeOf(link);
  if (!at)
    throw new Refused(
      "that isn't a link raea can open: a folder or a file in Google Drive, Dropbox (from your own files there) or Frame.io",
    );
  try {
    const { name, files } = await at.p.find(at.m);
    return { app: at.p.app, name, files: files.filter((f) => MEDIA.test(f.name) && f.size > 0) };
  } catch (e) {
    throw plainly(at.p.app, e);
  }
}
/** Puts a file somebody can get at by its address into a linked folder, in folders of its own there. */
export async function put(link: string, url: string, name: string, folders: string[]) {
  const at = placeOf(link);
  if (!at) throw new Refused(`${link} isn't a folder raea can put things in`);
  try {
    await at.p.put(at.m, url, name, folders);
  } catch (e) {
    throw plainly(at.p.app, e);
  }
}

const PART = 64e6;
/** Has a file here, in parts, four at a time: phone footage runs to gigabytes. */
async function have(f: There, to: string, tell: (share: number) => void) {
  const half = join(dirname(to), `.${basename(to)}.coming`),
    out = openSync(half, "w"),
    left = Array.from({ length: Math.ceil(f.size / PART) }, (_, i) => i * PART);
  let got = 0;
  const all = await Promise.allSettled(
      Array.from({ length: 4 }, async () => {
        for (let at = left.shift(); at !== undefined; at = left.shift())
          for (let tries = 1; ; tries++)
            try {
              const end = Math.min(f.size, at + PART),
                r = await f.part(at, end),
                is = new Uint8Array(await r.arrayBuffer());
              if (!r.ok || is.length !== end - at)
                throw new Error(`${f.name} came with a piece missing (${r.status})`);
              writeSync(out, is, 0, is.length, at);
              tell((got += is.length) / f.size);
              break;
            } catch (e) {
              if (tries === 4) {
                left.length = 0; // nor do the others go on
                throw e;
              }
              await new Promise((go) => setTimeout(go, 1000 * 2 ** tries));
            }
      }),
    ),
    wrong = all.find((x) => x.status === "rejected");
  // only when nobody writes in it any more
  closeSync(out);
  if (!wrong) return renameSync(half, to);
  rmSync(half, { force: true });
  throw wrong.reason;
}
/** What each file of a link is called in a space: its own name, with its folder's when two have the same one. */
export const placed = (files: { name: string; folder: string }[]) =>
  files.map((f) => {
    const clean = (s: string) => s.replace(/[/\\:]+/g, "-").replace(/^\.+/, ""),
      twice = files.filter((x) => x.name === f.name).length > 1;
    return `${FILM.test(f.name) ? "clips" : "files"}/${twice && f.folder ? `${clean(f.folder)} ` : ""}${clean(f.name)}`;
  });
/** A folder in an app that a space keeps up with, `folders: [LINK]` in its space.md, as it was when it was last looked at. */
export type Folder = {
  app: string;
  name: string;
  /** where its files are in the space */
  files: string[];
  when: number;
  wrong?: string;
};
export const folders = (space: string): Record<string, Folder> => {
  const at = join(space, "folders.json");
  return existsSync(at) ? JSON.parse(readFileSync(at, "utf8")) : {};
};
/** Where each file of a link goes in a space. One that would go over something else that's there is told apart by its folder. */
function places(space: string, link: string, { name, files }: Linked) {
  const mine = folders(space)[link]?.files ?? [];
  return placed(files).map((to, i) => {
    const at = join(space, to);
    return !existsSync(at) || mine.includes(to) || statSync(at).size === files[i].size
      ? to
      : join(dirname(to), `${name.replace(/[/\\:]+/g, "-")} ${basename(to)}`);
  });
}
/** Looks at a folder again, and says whether there's anything in it that isn't here yet. Nothing is ever taken out here
 *  because it went from there. */
export async function again(space: string, link: string): Promise<boolean> {
  const was = folders(space)[link];
  let now: Folder,
    fresh = false;
  try {
    const is = await look(link),
      files = places(space, link, is);
    fresh = files.some((f, i) => {
      const at = join(space, f);
      return !existsSync(at) || statSync(at).size !== is.files[i].size;
    });
    now = { app: is.app, name: is.name, files, when: Date.now() };
  } catch (e: any) {
    now = {
      ...(was ?? { app: placeOf(link)?.p.app ?? "", name: "", files: [] }),
      when: Date.now(),
      wrong: e.message,
    };
  }
  const all = { ...folders(space), [link]: now },
    to = join(space, "folders.json");
  writeFileSync(`${to}.new`, JSON.stringify(all, null, 1));
  renameSync(`${to}.new`, to);
  return fresh;
}
/** Brings what's behind a link into a space, and gives back what raea has yet to hear or watch. One that's here stays as
 *  it is. */
export async function bring(
  space: string,
  link: string,
  tell: (what: string) => void,
  read = new Set<string>(),
) {
  const is = await look(link),
    { app, files } = is,
    names = places(space, link, is),
    fresh = new Set<string>(),
    size = files.reduce((n, f) => n + f.size, 0),
    { bavail, bsize } = statfsSync(space);
  if (!files.length) throw new Refused("there's no footage or pictures behind that link");
  if (size > bavail * bsize - 5e9)
    throw new Refused(`there's no room for ${(size / 1e9).toFixed(1)} GB here`);
  for (const [i, f] of files.entries()) {
    const to = join(space, names[i]);
    if (existsSync(to) && statSync(to).size === f.size) continue;
    fresh.add(names[i]);
    mkdirSync(dirname(to), { recursive: true });
    let last = -1;
    await have(f, to, (share) => {
      const now = Math.floor(share * 10);
      if (now === last) return;
      last = now;
      tell(`Bringing ${f.name} from ${APPS[app]}: ${i + 1} of ${files.length}, ${now * 10}%`);
    }).catch((e) => {
      throw plainly(app, e);
    });
  }
  return names
    .filter((n) => FILM.test(n) && (fresh.has(n) || !read.has(n)))
    .map((n) => join(space, n));
}

// Native library discovery shared by score playback and Foley direction.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "../path";
import type { SoundLibrary } from "../audio/library";
const types = /\.(?:wav|wave|aiff?|mp3|m4a|ogg|opus|flac|aac|caf|wma|webm|mp4|mov)$/i;

function directory(root: string, dir = root): SoundLibrary {
  const sounds: SoundLibrary = Object.create(null);
  for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    const file = join(dir, item.name);
    if (item.isDirectory()) Object.assign(sounds, directory(root, file));
    if (item.isFile() && types.test(item.name)) {
      const name = relative(root, file);
      sounds[name.slice(0, -extname(name).length).replace(/[/_-]+/g, " ")] = name;
    }
  }
  return sounds;
}

function entries(file: string): [string, SoundLibrary] {
  if (statSync(file).isDirectory()) {
    const index = join(file, "library.json");
    return [file, existsSync(index) ? JSON.parse(readFileSync(index, "utf8")) : directory(file)];
  }
  if (/\.json$/i.test(file)) return [dirname(file), JSON.parse(readFileSync(file, "utf8"))];
  return [dirname(file), { [basename(file, extname(file))]: basename(file) }];
}

export function* librarySounds(libraries: string[]) {
  for (const [bank, source] of libraries.entries()) {
    const [root, map] = entries(resolve(source));
    const credits = join(root, "CREDITS.txt");
    const credit = existsSync(credits) ? readFileSync(credits, "utf8").trim() : undefined;
    for (const [name, value] of Object.entries(map)) {
      if (!value || (typeof value !== "string" && typeof value !== "object"))
        throw Error("Expected an audio file or files for " + name + " in " + source);
      const sound =
        typeof value === "string"
          ? { files: [value] }
          : "files" in value
            ? value
            : { files: value };
      if (
        !Array.isArray(sound.files) ||
        !sound.files.length ||
        sound.files.some((f) => typeof f !== "string")
      )
        throw Error("Expected a list of audio files for " + name + " in " + source);
      yield {
        ...sound,
        name,
        credit: sound.credit ?? credit,
        files: sound.files.map((path) => ({
          file: resolve(root, path),
          key: JSON.stringify([bank, name, path]),
        })),
      };
    }
  }
}

// Who and what a prompt goes by: --with @mara brings the pictures and the voice in identities/mara, as many as the model
// takes, and says which is which. What it's told of them is in skills/raea/cast.md.
import { existsSync, readFileSync } from "node:fs";
import { type Identity, identity, type KIND, kindOf, Refused } from "./edit/project.ts";
import type { Asked, One, Role } from "./makers.ts";
import { basename, extname, join, real, sep } from "./path.ts";

const SAYS = Object.fromEntries(
  readFileSync(new URL("../skills/raea/cast.md", import.meta.url), "utf8")
    .split("\n")
    .flatMap((l) => {
      const [, k, says] = /^(\w+): (.+)$/.exec(l) ?? [];
      return k ? [[k, says]] : [];
    }),
) as Record<(typeof KIND)[number] | "voice" | "about" | "never", string>;
const told = (what: keyof typeof SAYS, given: Record<string, string>) =>
  SAYS[what].replace(/\{(\w+)\}/g, (_, k) => given[k]);

export type Cast = { name: string; is: Identity; pictures: string[]; voice?: string };
/** An identity to go by, with its files. Somebody real is only ever gone by once they've agreed to it. */
export function cast(root: string, said: string): Cast {
  const name = said.replace(/^@/, ""),
    is = identity(root, name);
  if (!is) throw new Refused(`there's no identity ${name}`);
  const kind = kindOf(is),
    of = join(root, "identities", name),
    files = (v?: string | string[]) =>
      [v ?? []]
        .flat()
        .filter(
          (f) => f.startsWith(`${of}${sep}`) && existsSync(f) && real(f).startsWith(real(of) + sep),
        ),
    pictures = files(is.pictures);
  if (kind === "person" && !is.agreed && is.made !== "yes")
    throw new Refused(
      `${is.title} can't be gone by yet: somebody has to say on their page that they were made up, or that they agreed to it`,
    );
  return {
    name,
    is,
    pictures: pictures.length ? pictures : files(is.logo),
    voice: files(is.voice)[0],
  };
}
/** Shares out what a model takes between them, the first of each before the second of any, and says it in the prompt. */
export function share(one: One, l: Cast[], own: Asked["files"], prompt: string) {
  const files = [...own],
    has = (role: Role) => files.filter((f) => f.role === role).length,
    room = (role: Role) => (one.takes[role]?.most ?? 0) - has(role),
    at = new Map<string, string>(),
    without: string[] = [],
    put = (role: Role, f: string, word: string) => {
      files.push({ role, at: f });
      at.set(f, `${word}${has(role)}`);
    },
    picture = one.calls ?? "image ",
    // one that has no place for several is given the only one it may start from
    role: Role = one.takes.picture || !one.takes.first ? "picture" : "first";
  for (const c of l)
    if (!c.pictures.length && !c.voice)
      throw new Refused(`${c.is.title} has no pictures yet: they're added on their page`);
  for (let i = 0; l.some((c) => c.pictures[i]); i++)
    for (const c of l) {
      const f = c.pictures[i];
      if (!f) continue;
      if (room(role) > 0) put(role, f, picture);
      else if (i) without.push(`${c.name}/${basename(f)}`);
      else
        throw new Refused(
          one.takes[role]
            ? `${one.name} goes by ${one.takes[role].most} at most, which leaves none for ${c.is.title}`
            : `${one.name} doesn't go by pictures`,
        );
    }
  for (const c of l)
    if (c.voice) {
      if (room("sound") > 0)
        put("sound", c.voice, one.calls?.replace("Image", "Audio") ?? "audio ");
      else without.push(`${c.name}'s voice`);
    }
  let says = prompt;
  const lines = l.flatMap((c) => {
    says = says.replaceAll(new RegExp(`@${RegExp.escape(c.name)}(?![\\w-])`, "g"), c.is.title);
    const shown = c.pictures.filter((f) => at.has(f)),
      given = {
        name: c.is.title,
        about: c.is.about.replace(/^- /gm, "").replace(/\s*\n+\s*/g, " "),
        pictures: shown
          // what a picture is called says what it's of: face, sheet, back
          .map((f) => `${at.get(f)} (${basename(f, extname(f)).replace(/[-_]+/g, " ")})`)
          .join(" and "),
        sounds: at.get(c.voice!) ?? "",
      };
    return [
      shown.length && told(kindOf(c.is), given),
      given.sounds && told("voice", given),
      given.about && told("about", given),
    ].filter((x) => !!x) as string[];
  });
  if (role === "picture" && one.makes === "video" && l.length) lines.push(SAYS.never);
  return { files, without, prompt: [...lines, says].join("\n") };
}

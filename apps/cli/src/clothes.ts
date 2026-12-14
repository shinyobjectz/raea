// `raea make clothes`: clothes for SOMA's body. make sews a garment: a pattern from
// words (the garment model's first guess) or from the plain base, any setting changed by path, cut to SOMA, draped
// and baked; cover makes one by procedure on the skin; wear puts garments on a body. The work is the host's (op
// "clothes": apps/cli/src/wardrobe.ts and sewn.ts on the native raea); this file reads the words and says what
// was done.
import { say } from "../../../zoo/prompts.ts";

type Ask = (op: string, args: Record<string, unknown>) => any;

/** the body's parts a garment made by procedure covers (integrations/character/tools/clothes/garment.py's PARTS) */
export const PARTS = ["chest", "foot", "foreArm", "hand", "head", "hips", "neck", "shin", "thigh", "toes", "torso", "upperArm", "waist"];

/** make clothes's usage: its line in raea help (zoo/prompts/cli.md, cli.make.clothes) */
export const CLOTHES_USAGE = say("cli.make.clothes");

const flagOf = (args: string[], name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
/** the flags that take no value */
const BARE = new Set(["--plain", "--hard"]);
/** the words that aren't flags or a flag's value */
const plain = (args: string[]) => args.filter((a, i) => !a.startsWith("--") && (!args[i - 1]?.startsWith("--") || BARE.has(args[i - 1])));
const NAME = /^[a-z0-9][a-z0-9_-]*$/i;

export function clothesVerb(ask: Ask, args: string[]): string {
  const q = (op: string, a: Record<string, unknown> = {}) => ask("clothes", { op, ...a });
  const [sub, ...rest] = args;
  switch (sub) {
    case undefined:
    case "list": {
      const gs: { name: string; layer: number; vertices?: number; over?: string; sewn?: string }[] = q("list").garments;
      if (!gs.length) return 'No garments yet. raea make clothes make NAME "what it is" sews one.\n';
      return gs.map((g) => (g.sewn !== undefined ? `${g.name}  sewn: ${g.sewn}` : `${g.name}  layer ${g.layer}, ${g.vertices} of SOMA's vertices${g.over ? `, over ${g.over}` : ""}`)).join("\n") + "\n";
    }
    case "make": {
      const plainBase = rest.includes("--plain"), [name, words, ...more] = plain(rest.filter((x) => x !== "--plain"));
      if (!name || more.length) throw new Error(CLOTHES_USAGE);
      if (!NAME.test(name)) throw new Error(say("err.cli.clothes.garment_name_letters_digits", { name }));
      const set = flagOf(rest, "--set")?.split(",").map((x) => x.trim()).filter(Boolean) ?? [], colour = flagOf(rest, "--colour");
      for (const x of set) if (!/^[a-z][a-z0-9_.-]*=[^=]+$/i.test(x)) throw new Error(say("err.cli.clothes.set_setting_path_value_sleeve", { x }));
      if (colour !== undefined && !/^#?[0-9a-f]{6}$/i.test(colour)) throw new Error(say("err.cli.clothes.colour_colour_rrggbb", { colour }));
      if (!words && !plainBase && !set.length) throw new Error(say("err.cli.clothes.say_what_make_from_plain", { name, clothes_usage: CLOTHES_USAGE }));
      return q("make", { name, words: plainBase ? undefined : words, set, plain: plainBase || !words, colour: colour === undefined ? undefined : colour.startsWith("#") ? colour : `#${colour}` }).said;
    }
    case "settings":
      if (rest.length) throw new Error(say("err.cli.clothes.make_clothes_settings_takes_nothing", { clothes_usage: CLOTHES_USAGE }));
      return q("settings").said;
    case "cover": {
      const [name, ...more] = plain(rest);
      const parts = flagOf(rest, "--parts"), colour = flagOf(rest, "--colour"), over = flagOf(rest, "--over"), mm = Number(flagOf(rest, "--stand") ?? 6);
      if (!name || more.length || !parts || !colour) throw new Error(CLOTHES_USAGE);
      if (!NAME.test(name)) throw new Error(say("err.cli.clothes.garment_name_letters_digits", { name }));
      for (const p of parts.split(",")) {
        const [part, share] = p.trim().split(":");
        if (!PARTS.includes(part)) throw new Error(say("err.cli.clothes.parts_no_part_parts_are", { part, parts: String(PARTS.join(", ")) }));
        if (share !== undefined && !(Number(share) > 0 && Number(share) <= 1)) throw new Error(say("err.cli.clothes.parts_share_how_far_along", { p }));
      }
      if (!/^#?[0-9a-f]{6}$/i.test(colour)) throw new Error(say("err.cli.clothes.colour_colour_rrggbb", { colour }));
      if (!(mm > 0 && mm <= 80)) throw new Error(say("err.cli.clothes.stand_takes_how_far_cloth"));
      if (over !== undefined && !NAME.test(over)) throw new Error(say("err.cli.clothes.over_name_garment_already_made", { over }));
      // a hard piece (footwear): its own shape on a last round the foot, a sole under it, panels in their colours
      const hard = rest.includes("--hard"), sole = flagOf(rest, "--sole"), soleColour = flagOf(rest, "--sole-colour"), panels = flagOf(rest, "--panels");
      if (!hard && (sole ?? soleColour ?? panels) !== undefined) throw new Error(say("err.cli.clothes.sole_sole_colour_panels_are"));
      if (sole !== undefined && !(Number(sole) >= 0 && Number(sole) <= 60)) throw new Error(say("err.cli.clothes.sole_takes_sole_thickness"));
      for (const c of [soleColour, ...(panels?.split(",") ?? [])]) if (c !== undefined && !/^#?[0-9a-f]{6}$/i.test(c.trim())) throw new Error(say("err.cli.clothes.colour_rrggbb", { c }));
      const hex = (c: string) => (c.trim().startsWith("#") ? c.trim() : `#${c.trim()}`);
      return q("cover", { name, parts: parts.replace(/\s+/g, ""), colour: colour.startsWith("#") ? colour : `#${colour}`, stand: mm / 1000, over,
        ...(hard ? { hard: { sole: sole === undefined ? undefined : Number(sole), soleColour: soleColour && hex(soleColour), panels: panels?.split(",").map(hex) } } : {}) }).said;
    }
    case "wear": {
      const [out, ...garments] = plain(rest);
      if (!out || !garments.length) throw new Error(CLOTHES_USAGE);
      return q("wear", { out, garments, body: flagOf(rest, "--body"), head: flagOf(rest, "--head") }).said;
    }
    default:
      throw new Error(CLOTHES_USAGE);
  }
}

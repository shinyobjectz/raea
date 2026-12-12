// A setting from TypeScript, read as raea_io_home::setting reads it from Rust: the environment, then raea's settings
// file ($RAEA_ENV_FILE, else ~/.raea/env, KEY=value lines). The zoo's one key reader for its TypeScript clients.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The setting's value, or undefined when neither the environment nor the settings file has it. */
export function setting(name: string): string | undefined {
  const own = process.env[name]?.trim();
  if (own) return own;
  const file = process.env.RAEA_ENV_FILE || join(homedir(), ".raea/env");
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const t = line.trim();
    if (t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0 && t.slice(0, i).trim() === name) return t.slice(i + 1).trim().replace(/^"|"$/g, "") || undefined;
  }
  return undefined;
}

/** The setting's value, or a thrown error that says where it was looked for. */
export function needSetting(name: string, why: string): string {
  const v = setting(name);
  if (!v) throw new Error(`no ${name} in the environment or ~/.raea/env: ${why}`);
  return v;
}

/** One line of a page in Settings. A client's part says what there is, and the app draws it with its own switches and buttons,
 *  so it always looks like the rest and never needs changing when the rest does. */
export type Row = { name: string; says?: string } & (
  | { kind: "switch"; is: boolean }
  /** one of a few */
  | { kind: "one"; of: string[]; is: string }
  | { kind: "words"; is: string; needed?: boolean }
  /** how something stands, to read */
  | { kind: "state"; is: string; tone?: "good" | "soon" | "bad" }
  /** something to press */
  | { kind: "do" }
);
/** A page in Settings, as the app gets it. `icon` is one of the app's own: ui/icons.ts. */
export type Page = { at: string; title: string; says: string; icon: string; rows: Row[] };
/** A project as a part is told of it. A video that's made again has the same file and another `version`. */
export type Its = {
  space: string;
  project: string;
  title: string;
  videos: { file: string; version: number; factors: Record<string, string>; approved: boolean }[];
};
/** What's about to go out: `to` is each place as the step says it ("instagram", "email the client"). */
export type Going = Its & { to: string[] };
/** Who uses a tool, and the project it's used in, if it's in one. */
export type By = { who: string; its?: Its };
/** Something raea is to ask for a part, with its own keys and this client's accounts: { to: "apps/run/NOTION_FETCH_DATA",
 *  with: { app: "notion", args } }. `to` starts with apps/, monid/ or mail/. */
export type Ask = { to: string; with?: object };
/** What came back: `is` if it went well, and `error` if it didn't. */
export type Had = { is?: any; error?: string };
/** Something raea's agents can do with a client's part. What it's given is words, by name, and a name that ends in ? may be left out. */
export type Tool = { name: string; says: string; takes: Record<string, string> };

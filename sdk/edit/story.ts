// A physical event can fall inside several tellings of a story. Each keeps its
// own times, speaker and interpretation. There is no preferred reading.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { basename } from "../path.ts";
import { RATE } from "./cut.ts";

type Beat = {
  start?: number;
  stop?: number;
  n?: number;
  shift_from?: string;
  shift_to?: string;
  says?: string;
  links?: { to: number; how: string }[];
};
type View = {
  work?: string;
  kind?: string;
  who?: string;
  line?: string;
  beats: Beat[];
};

function readings(file: string, work?: string): View[] {
  if (!/\.(db|sqlite3?)$/i.test(file)) {
    const { id, work, kind, who, line, beats, moments } = JSON.parse(readFileSync(file, "utf8"));
    const spans = beats ?? moments ?? [];
    if (!Array.isArray(spans) || (!line && !spans.length))
      throw new Error("No line, beats or moments found.");
    return [{ work: work ?? id, kind, who: who ?? basename(file), line, beats: spans }];
  }
  if (!work) throw new Error("Use --work ID to pick a work in StoryDB.");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const views = db
      .prepare("SELECT id, kind, who, line FROM view WHERE work=? ORDER BY id")
      .all(work);
    if (!views.length) throw new Error(`No views for ${work}.`);
    const beats = db.prepare("SELECT * FROM beat WHERE view=? ORDER BY n"),
      links = db.prepare(
        'SELECT b.n AS "to", l.how FROM link l JOIN beat b ON b.id=l.serves WHERE l.beat=? ORDER BY b.n',
      );
    return views.map(({ id, kind, who, line }) => ({
      work,
      kind,
      who,
      line,
      beats: beats.all(id).map(({ id, view, ...beat }) => ({ ...beat, links: links.all(id) })),
    })) as View[];
  } finally {
    db.close();
  }
}

// StoryDB speaks seconds. Round the boundaries once, leaving exact cue samples
// untouched. Keep beats with no cues, including stretches intended to be quiet.
export function storyAt(file: string, work: string | undefined, events: { at: number }[]) {
  return readings(file, work).map(({ beats, ...view }) => ({
    ...view,
    beats: beats.map((b, i) => {
      const start = Math.round((b.start ?? NaN) * RATE),
        stop = Math.round((b.stop ?? NaN) * RATE);
      return {
        ...b,
        n: b.n ?? i + 1,
        cues: events.filter(({ at }) => start <= at && at < stop).map(({ at }) => at),
      };
    }),
  }));
}

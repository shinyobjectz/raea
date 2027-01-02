// What in a folder was made for 0.2 or earlier, which 0.3 can't run: raea migrate. Said for whoever is moving it, or the
// agent that is. Nothing here is changed. Each thing is where it is, what it is, and what 0.3 has instead; what only 0.2
// has is said apart, with the way back to it. 0.3 is written again from the start, so no file moves across as it is: the
// timing and the drawing carry over, and the rest is written again.
import { readdirSync, readFileSync, statSync } from "node:fs";
import ts from "typescript";
import config from "../tsconfig.json";
import { Refused } from "./edit/read.ts";
import { join, relative } from "./path.ts";

/** What was found: where, the name as it was written, what 0.3 has for it, and whether nothing does. */
export type Finding = {
  file: string;
  line?: number;
  /** a name taken from raea, a subpath, React, a file, a feature or a command */
  kind: "name" | "subpath" | "react" | "file" | "feature" | "verb";
  name: string;
  now: string;
  /** only in 0.2: nothing in 0.3 does it */
  only: boolean;
};

/** What 0.2 gave a scene from `raea` that 0.3 doesn't, and what 0.3 has for it instead: null where nothing does. */
const THEN: Record<string, string | null> = {
  registerRoot:
    "a file's default export is its film in 0.3: export default film({ width, height, view })",
  Composition:
    "the film itself has the size and the length in 0.3: film({ width, height, frames, view })",
  getCompositions: null,
  useCurrentFrame:
    "In 0.3, use const frame = useFrame() and read frame() wherever the value changes",
  useVideoConfig:
    'the film says its width and height in 0.3, and useFactors().size is its size, as "1080x1080"',
  interpolate: "ramp(x, from, to) and mix(a, b, t) are 0.3's interpolate",
  Easing: "easeIn, easeOut and easeInOut are 0.3's",
  measureSpring: null,
  AbsoluteFill: '0.3 fills the frame with <div style={{ position: "absolute", inset: 0 }}>',
  Sequence: "<Part from={0} frames={45}> is 0.3's Sequence",
  Freeze: null,
  Loop: null,
  Series: null,
  Video: "footage in 0.3 is cut by its words: raea add reads it in, and <Cut> plays it",
  Audio: "footage in 0.3 is cut by its words: raea add reads it in, and <Cut> plays it",
  OffthreadVideo: "footage in 0.3 is cut by its words: raea add reads it in, and <Cut> plays it",
  Img: 'a picture in 0.3 is imported and shown: import dog from "./dog.png", and <img src={dog} />',
  staticFile: 'a file beside the scene is imported in 0.3: import clip from "./clip.mp4"',
  word: '0.3 ties things to a cut\'s words with <During of="230-240">, and <Captions> follows them',
  useWords:
    '0.3 ties things to a cut\'s words with <During of="230-240">, and <Captions> follows them',
  findPhrase: null,
  groupWords: null,
  captionAt: null,
  takes: "a cut in 0.3 is made with raea add and raea keep, and played with <Cut>",
  Clip: "a cut in 0.3 is made with raea add and raea keep, and played with <Cut>",
  random: null,
  interpolateColors: null,
  song: "beats(file) is 0.3's song: where it starts, its bars, and how full it is",
  songAt: "beats(file) is 0.3's song: where it starts, its bars, and how full it is",
  useSong: "beats(file) is 0.3's song: where it starts, its bars, and how full it is",
  SongPlot: "beats(file) is 0.3's song: where it starts, its bars, and how full it is",
  useControl: "a factor is 0.3's input: useFactors().opening",
  getInputProps: "a factor is 0.3's input: useFactors().opening",
  Effect: null,
  effectAt: null,
  EFFECTS: null,
  effectFilter: null,
  effectPartsError: null,
  partsFilter: null,
  Nudge: null,
  speedLength: null,
  speedPoints: null,
  Transition: null,
  Region: null,
  useRegion: null,
  proofBoxes: null,
  InputRegion: null,
  HugText: "words in 0.3 are a <div> over the picture",
  EmojiText: "words in 0.3 are a <div> over the picture",
  sao: null,
  isGeneratedAsset: null,
  useInput: "a game in 0.3 is game({ view }) with useKey, usePointer and onKey",
  useGameState: "a game in 0.3 is game({ view }) with useKey, usePointer and onKey",
  useGameEvents: "a game in 0.3 is game({ view }) with useKey, usePointer and onKey",
  stepAll: null,
  keyEdges: null,
  actionsIn: null,
  ACTION_KEY: null,
  machine: null,
  firstDecider: null,
  replayDecider: null,
  stateOf: null,
  inState: null,
  transitionOf: null,
  Overlay: null,
  overlays: null,
  Mix: null,
  delayRender: null,
  continueRender: null,
  cancelRender: null,
  HOLD_TIMEOUT_MS: null,
  Animate: "0.3 has no Animate: move by the frame with ramp, easeInOut and mix",
  Stagger: "0.3 has no Stagger: move by the frame with ramp, easeInOut and mix",
  propsFingerprint: null,
  track: null,
  move: null,
  reverse: null,
  curve: null,
  curveFn: null,
  timeline: null,
  sequence: null,
  parallel: null,
  stagger: null,
  gridDelay: null,
  sampleAnimation: null,
  rise: null,
  pop: null,
  slam: null,
  slide: null,
  wipe: null,
  fill: null,
  tick: null,
  strike: null,
  pushIn: null,
  fade: null,
  moves: null,
};

/** 0.2's own files: `is` a file's name in its project's folder, `ends` is what a name ends in. */
const FILES = [
  { is: "brief.ts", now: "a 0.3 project is a folder with a brief.md", only: false },
  {
    is: "taste.ts",
    now: "0.3 has no taste files: what holds for every piece goes in brief.md",
    only: false,
  },
  {
    ends: ".script.ts",
    now: "0.3 has no storyboard file: the moments are in brief.md",
    only: false,
  },
  { ends: ".parts.ts", now: "moving parts of a 3D scene by hand is only in 0.2", only: true },
  {
    ends: ".raea/workspace",
    now: "a space in 0.3 is a folder with a raea.db and a space.md",
    only: false,
  },
];

/** What React wrote in a scene, and what Solid has for it. */
const SOLID: Record<string, string> = {
  useState: "0.3's scenes are Solid: createSignal, read where it's used",
  useEffect:
    "0.3's scenes are Solid: createMemo for what follows from the frame, and nothing runs after a render",
  useLayoutEffect:
    "0.3's scenes are Solid: createMemo for what follows from the frame, and nothing runs after a render",
  useMemo: "0.3's scenes are Solid: createMemo, read where it's used",
  useCallback: "0.3's scenes are Solid: a function is a function, and nothing is kept by hand",
  useRef: "0.3's scenes are Solid: a signal is a ref, read where it's used",
  createRef: "0.3's scenes are Solid: ref={fn} gives the element to fn",
  forwardRef:
    "0.3's scenes are Solid: props reach a component as they are, and ref={fn} gives the element",
  useReducer: "0.3's scenes are Solid: createSignal and the frame",
  className: "Solid's is class=",
  dangerouslySetInnerHTML: "Solid's is innerHTML=",
};
const paths = Object.keys(config.compilerOptions.paths).filter((p) => p.startsWith("raea/")),
  /** The ones that were 0.2's 3D, which was Bevy's; 0.3's is Three.js. */
  WAS_3D = /^raea\/(3d|prelude|camera|mesh|light|color|transform|pbr)$/,
  /** The verbs 0.2 had and 0.3 doesn't, in a script, a workflow or a README. */
  VERBS =
    /\braea (init|doctor|workspace|project|goal|make|spec|guide|skills|library|setup|gen|context|brand|scene|blender|run|song)\b(?![-\w])/g,
  FRAME = /\braea render\b[^\n]*--frame\b/g,
  /** What only 0.2 had, by the files it left. */
  BLEND = /\.blend\d?$/i,
  BEVY = /\bbevy\b/,
  /** Folders nothing of a project is written in. */
  PAST = new Set([
    "node_modules",
    ".git",
    ".cache",
    ".pieces",
    "__pycache__",
    "dist",
    "build",
    "out",
    "target",
    "vendor",
  ]),
  CODE = /\.(ts|tsx|js|jsx|mjs)$/,
  SCRIPTS = /(package\.json|Makefile|\.sh|\.md|\.yml|\.yaml)$/,
  /** What's read at most: a scene is a few kilobytes, and a bundle is nobody's to look through. */
  MOST = 1024 * 1024;

/** The line a place in the text is on. */
const lineAt = (text: string, at: number) => text.slice(0, at).split("\n").length;
/** Each match of a pattern, as the line it's on and what it matched. */
const each = (text: string, re: RegExp) =>
  [...text.matchAll(re)].map((m) => ({ line: lineAt(text, m.index ?? 0), match: m[0] }));
/** The file's text, or "" where it isn't text or is too much to read. */
const read = (file: string) => (statSync(file).size > MOST ? "" : readFileSync(file, "utf8"));
/** A finding at a line of a file. */
const at = (
  file: string,
  line: number,
  kind: Finding["kind"],
  name: string,
  now: string,
): Finding => ({
  file,
  line,
  kind,
  name,
  now,
  only: false,
});
/** A finding on a whole file. */
const whole = (file: string, kind: Finding["kind"], now: string, only: boolean): Finding => ({
  file,
  kind,
  name: file.split("/").pop() ?? file,
  now,
  only,
});

/** What in one scene is from 0.2: the names it takes from raea that 0.3 doesn't give, a subpath 0.3 doesn't have, and the
 *  React it's written in. */
function scene(file: string, text: string): Finding[] {
  const found: Finding[] = [];
  if (!text.includes("raea")) return found;
  // Parsing without resolving modules keeps type-only imports and source positions,
  // and never treats comments, quoted code or JSX text as imports.
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false),
    namespaces = new Set<string>(),
    line = (n: ts.Node) => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
  let ours = false,
    react = false;
  function legacy(n: ts.Node, name: string) {
    if (!Object.hasOwn(THEN, name)) return;
    const now = THEN[name];
    found.push({ ...at(file, line(n), "name", name, now ?? "only in 0.2"), only: now === null });
  }
  for (const stmt of source.statements) {
    if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) continue;
    const mod = stmt.moduleSpecifier;
    if (!mod || !ts.isStringLiteral(mod)) continue;
    const sub = mod.text;
    if (sub === "react") {
      react = true;
      found.push(
        at(
          file,
          line(mod),
          "react",
          sub,
          "0.2 used React. 0.3 scenes use Solid and import from raea",
        ),
      );
    }
    if (sub !== "raea" && !sub.startsWith("raea/")) continue;
    ours = true;
    if (sub !== "raea") {
      if (!paths.includes(sub))
        found.push(
          at(
            file,
            line(mod),
            "subpath",
            sub,
            WAS_3D.test(sub)
              ? "0.2's 3D was Bevy's; 0.3's is Three.js, and raea help 3d is a scene in it"
              : "0.3 supports " + paths.join(", "),
          ),
        );
      continue;
    }
    const bindings = ts.isImportDeclaration(stmt)
      ? stmt.importClause?.namedBindings
      : stmt.exportClause;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (ts.isNamedImports(bindings) || ts.isNamedExports(bindings))
      for (const spec of bindings.elements) {
        const key = spec.propertyName ?? spec.name;
        legacy(key, key.text);
      }
  }
  if (!ours) return [];
  function visit(n: ts.Node) {
    if (
      ts.isPropertyAccessExpression(n) &&
      ts.isIdentifier(n.expression) &&
      namespaces.has(n.expression.text)
    )
      legacy(n.name, n.name.text);
    if (react && ts.isIdentifier(n) && Object.hasOwn(SOLID, n.text))
      found.push(at(file, line(n), "react", n.text, SOLID[n.text]));
    ts.forEachChild(n, visit);
  }
  if (react || namespaces.size) visit(source);
  return found;
}

/** Every file under a folder, less what no project is written in. A link is a link, and isn't followed. */
function filesIn(root: string): string[] {
  const files: string[] = [];
  for (const e of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, e.name);
    if (e.isFile()) files.push(path);
    else if (e.isDirectory() && !PAST.has(e.name)) files.push(...filesIn(path));
  }
  return files;
}

/** What in a folder is from 0.2, in the order a person meets it. Nothing is written. */
export function scan(root: string): Finding[] {
  let files: string[];
  try {
    files = filesIn(root);
  } catch (e: any) {
    throw new Refused(`there's no folder ${root} (${e.message})`);
  }
  const found: Finding[] = [];
  for (const file of files) {
    const here = relative(root, file),
      name = here.split("/").pop() ?? here,
      text =
        CODE.test(name) || SCRIPTS.test(name) || name === "Cargo.toml" || name.endsWith(".rs")
          ? read(file)
          : "";
    // a scene: what it takes from raea, and the React in it
    if (CODE.test(name)) found.push(...scene(here, text));
    // 0.2's own files
    for (const f of FILES)
      if ("is" in f ? f.is === name : here.endsWith(f.ends))
        found.push(whole(here, "file", f.now, f.only));
    // what only 0.2 had
    if (BLEND.test(name)) found.push(whole(here, "feature", "Blender is only in 0.2", true));
    if ((name === "Cargo.toml" || /\.rs$/.test(name)) && BEVY.test(text))
      found.push(whole(here, "feature", "Bevy plugins are only in 0.2", true));
    // the verbs of 0.2, wherever a command is written down
    if (SCRIPTS.test(name)) {
      for (const { line, match } of each(text, VERBS))
        found.push(
          at(here, line, "verb", match, "0.3 has no such command; raea help lists the ones it has"),
        );
      for (const { line } of each(text, FRAME))
        found.push(
          at(here, line, "verb", "raea render … --frame", "0.3 takes the moment as --at 0:14.5"),
        );
    }
  }
  // by file as it's written, then by line, so a person meets each thing where it is
  return found.sort(
    (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || (a.line ?? 0) - (b.line ?? 0),
  );
}

/** The findings in words, for whoever typed the command. */
export function said(found: Finding[]): string {
  if (!found.length) return "nothing here is from 0.2";
  const place = (f: Finding) => `${f.file}${f.line === undefined ? "" : `:${f.line}`}`,
    wide = Math.min(56, Math.max(...found.map((f) => place(f).length))),
    only = found.filter((f) => f.only).length,
    rewrite = found.length - only,
    back = [
      "What's only in 0.2 is on the raea-0.2 branch, https://github.com/shinyobjectz/raea/tree/raea-0.2. To go back to it:",
      "  curl -fsSL https://raea.io/install | RAEA_VERSION=0.2.0 sh",
    ];
  return [
    ...found.map(
      (f) =>
        `${place(f).padEnd(wide)}  ${f.kind === "file" || f.kind === "feature" ? "" : `${f.name}: `}${f.now}`,
    ),
    "",
    `${rewrite} to rewrite for 0.3, ${only} only in 0.2`,
    "How 0.3 differs: https://github.com/shinyobjectz/raea#coming-from-02",
    "",
    ...back,
  ].join("\n");
}

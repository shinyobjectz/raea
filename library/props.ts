// What each part takes, read from its own types and comments, so it's written once. What it falls back on is read from
// the code: `p.kind ?? "solid"`.
import { dirname, join } from "node:path";
import ts from "typescript";
import { needs } from "./needs.ts";

export type Prop = {
  name: string;
  type: string;
  says: string;
  needed: boolean;
  /** what it is when it's left out */
  or?: string;
  /** the values there are, if they're a few */
  options?: string[];
};
export type Table = {
  name: string;
  says: string;
  /** a part, something to call, or the shape of something a part takes */
  is: "part" | "call" | "shape";
  props: Prop[];
  /** the element or the part that takes everything else it's given */
  rest?: string;
  /** how it's called, or what a shape without props is */
  type?: string;
};

const flat = (t: string) =>
    t
      .replace(/\/\*\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ")
      .replace(/; }/g, " }")
      .replace(/^\| /, ""),
  sentence = (t: string) => t.replace(/\s+/g, " ").trim(),
  made = new Map<string, ts.Program>();
/** One reading of all the parts of a framework: it's slow, so it's done once. */
const program = (folder: string, files: string[]) => {
  if (!made.has(folder))
    made.set(
      folder,
      ts.createProgram(files, {
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.Preserve,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
        jsx: ts.JsxEmit.Preserve,
        types: [],
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        allowImportingTsExtensions: true,
      }),
    );
  return made.get(folder)!;
};

export function props(file: string, all: string[]): Table[] {
  const p = program(dirname(file), all),
    see = p.getTypeChecker(),
    source = p.getSourceFile(file)!,
    ours = new Map<string, ts.TypeAliasDeclaration>();
  // its own types count before those of what it's made of
  for (const f of needs(file).filter((f) => /\.tsx?$/.test(f)))
    p.getSourceFile(f)?.forEachChild((n) => {
      if (ts.isTypeAliasDeclaration(n) && (n.getSourceFile() === source || isOut(n)))
        ours.set(n.name.text, n);
    });
  const says = (n: ts.Node) =>
      sentence(
        ts
          .getJSDocCommentsAndTags(n)
          .filter(ts.isJSDoc)
          .map((d) => ts.getTextOfJSDocComment(d.comment) ?? "")
          .join(" "),
      ),
    /** the few words a type may be, and whether it's nothing else */
    words = (n: ts.TypeNode, only = true): string[] | undefined => {
      const is = see.getTypeFromTypeNode(n),
        l = is.isUnion() ? is.types : [is],
        few = l.filter((t) => t.isStringLiteral()).map((t) => t.value);
      return few.length && few.length < 9 && (!only || few.length === l.length) ? few : undefined;
    },
    /** a type as it's written, but for the names nobody can look up here: a few words, and the T of a list */
    written = (n: ts.TypeNode, of: ts.TypeAliasDeclaration) => {
      let t = flat(n.getText());
      for (const [name, a] of ours) {
        const few = !a.typeParameters && new RegExp(`\\b${name}\\b`).test(t) && words(a.type);
        if (few)
          t = t.replace(new RegExp(`\\b${name}\\b`, "g"), few.map((w) => `"${w}"`).join(" | "));
      }
      for (const x of of.typeParameters ?? [])
        t = t.replace(
          new RegExp(`\\b${x.name.text}\\b`, "g"),
          flat(x.constraint?.getText() ?? "unknown"),
        );
      return t;
    };
  function its(n: ts.TypeNode, of: ts.TypeAliasDeclaration): Pick<Table, "props" | "rest"> {
    if (ts.isIntersectionTypeNode(n)) {
      const l = n.types.map((t) => its(t, of));
      return {
        props: l
          .flatMap((x) => x.props)
          .filter((x, i, all) => all.findIndex((y) => y.name === x.name) === i),
        rest: l.map((x) => x.rest).find(Boolean),
      };
    }
    // JSX.IntrinsicElements["div"], or React's ComponentProps<"div">
    const element = /^(?:\w+\.)?(?:IntrinsicElements\["(\w+)"\]|ComponentProps\w*<"(\w+)">)$/.exec(
      n.getText(),
    );
    if (element) return { props: [], rest: `<${element[1] ?? element[2]}>` };
    if (ts.isTypeReferenceNode(n)) {
      const name = n.typeName.getText();
      if (name === "Omit") {
        const [from, less] = n.typeArguments!,
          is = its(from, of),
          gone: string[] = less.getText().match(/(?<=")\w+(?=")/g) ?? [];
        return { ...is, props: is.props.filter((x) => !gone.includes(x.name)) };
      }
      const a = ours.get(name);
      if (a && a.getSourceFile() === source) return its(a.type, of);
      if (a) return { props: [], rest: name.replace(/Props$/, "") };
    }
    return {
      props: see.getPropertiesOfType(see.getTypeFromTypeNode(n)).flatMap((s) => {
        const d = s.declarations?.[0];
        // one of a Record has no line of its own
        if (!d || !ts.isPropertySignature(d) || !d.type)
          return [
            {
              name: s.name,
              type: "string",
              says: "",
              needed: !(s.flags & ts.SymbolFlags.Optional),
            },
          ];
        return [
          {
            name: s.name,
            type: written(d.type, of),
            says: says(d),
            needed: !d.questionToken,
            options: words(d.type, false),
          },
        ];
      }),
    };
  }
  /** What each falls back on, by its name: from `p.kind ?? "solid"`, or `{ kind = "solid" }` in React. */
  const falls = (n: ts.Node, had: Record<string, string> = {}) => {
    const put = (name: string | undefined, r: ts.Expression) => {
      if (!name) return;
      if (ts.isNumericLiteral(r)) had[name] = r.text;
      if (ts.isStringLiteralLike(r) && r.text) had[name] = `"${r.text}"`;
      if (name.startsWith("words.") && ts.isTemplateExpression(r))
        had[name] = `"${r.head.text}${r.templateSpans.map((x) => `…${x.literal.text}`).join("")}"`;
    };
    if (ts.isBindingElement(n) && n.initializer) put(n.name.getText(), n.initializer);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
      const [, own, name] = /^(p\.)?([\w?.]+?)(?:\?\.)?(?:\(.*\))?$/s.exec(n.left.getText()) ?? [];
      if (own || name?.startsWith("words")) put(name.replace("?", ""), n.right);
    }
    n.forEachChild((c) => void falls(c, had));
    return had;
  };
  const out: Table[] = [];
  source.forEachChild((n) => {
    if (!isOut(n)) return;
    const d = ts.isVariableStatement(n) ? n.declarationList.declarations[0] : n,
      f = ts.isVariableDeclaration(d) ? d.initializer : d;
    if (!f || !(ts.isArrowFunction(f) || ts.isFunctionDeclaration(f))) return;
    const name = (d as ts.VariableDeclaration).name.getText(),
      [first] = f.parameters,
      about = { name, says: says(n) };
    if (!/^[A-Z]/.test(name)) {
      const t = `${name}(${f.parameters.map((x) => flat(`${x.name.getText()}${x.questionToken || x.initializer ? "?" : ""}: ${x.type!.getText()}`)).join(", ")})`;
      return void out.push({ ...about, is: "call", props: [], type: t });
    }
    if (!first) return void out.push({ ...about, is: "part", props: [] });
    const a = ts.isTypeReferenceNode(first.type!) && ours.get(first.type.typeName.getText()),
      or = falls(f),
      // a word may be said by a part this one is made of
      spoken = falls(source),
      is = its(a ? a.type : first.type!, a || ({} as ts.TypeAliasDeclaration)),
      wordsOf = a && see.getPropertyOfType(see.getTypeAtLocation(a.name), "words");
    out.push({
      ...about,
      is: "part",
      rest: is.rest,
      props: is.props.flatMap((x): Prop[] => {
        if (x.name !== "words" || !wordsOf) return [{ ...x, or: or[x.name] }];
        // the words it says, each with what it says by itself
        const said = see.getPropertiesOfType(see.getNonNullableType(see.getTypeOfSymbol(wordsOf)));
        return said.map((s) => {
          const at = s.declarations?.[0],
            own = at && ts.isPropertySignature(at) ? at : undefined;
          return {
            name: `words.${s.name}`,
            type: own?.type ? written(own.type, a) : "string",
            says: own ? says(own) : "",
            needed: false,
            or: spoken[`words.${s.name}`],
          };
        });
      }),
    });
  });
  // the shapes they name, and those that these name
  const had = new Set(["IconName"]);
  for (let i = 0; i < out.length; i++)
    for (const t of [out[i].type ?? "", ...out[i].props.map((x) => x.type)])
      for (const [name] of t.replace(/"[^"]*"/g, "").matchAll(/\b[A-Z]\w+/g)) {
        const a = ours.get(name);
        if (!a || had.has(name) || name.endsWith("Props")) continue;
        had.add(name);
        const plain = !ts.isTypeLiteralNode(a.type) && !ts.isIntersectionTypeNode(a.type);
        out.push({
          name,
          says: says(a),
          is: "shape",
          ...(plain ? { props: [], type: written(a.type, a) } : { props: its(a.type, a).props }),
        });
      }
  return out;
}
const isOut = (n: ts.Node) =>
  ts.canHaveModifiers(n) &&
  !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** The same, in Markdown. */
export const listed = (tables: Table[]) =>
  tables
    .map((t) =>
      [
        `### ${t.is === "part" ? `\`<${t.name}>\`` : `\`${t.name}\``}`,
        t.says,
        t.type && `\`\`\`ts\n${t.is === "call" ? t.type : `type ${t.name} = ${t.type}`}\n\`\`\``,
        t.props
          .map(
            (p) =>
              `- \`${p.name}${p.needed ? "" : "?"}: ${p.type}\`${p.or ? `, or \`${p.or}\`` : ""}${p.says ? `: ${p.says}` : ""}`,
          )
          .join("\n"),
        t.rest &&
          (t.rest.startsWith("<")
            ? `Everything else goes to its \`${t.rest}\`.`
            : `It takes all that \`<${t.rest}>\` takes too.`),
      ]
        .filter(Boolean)
        .join("\n\n"),
    )
    .join("\n\n");

if (import.meta.main) {
  const file = join(process.cwd(), process.argv[2]);
  console.log(listed(props(file, [file])));
}

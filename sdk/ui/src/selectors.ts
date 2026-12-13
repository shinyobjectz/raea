// CSS selectors over any tree of elements: parsing and matching. A tree answers for its own elements (Tree): the
// page's DOM is one (dom/selectors.ts), the tree on a composition's refs another (sdk/raea dom-tree.ts).

/** What matching asks of a tree. */
export type Tree<E> = {
  /** the element's name (matched without case) */
  tag(e: E): string;
  attr(e: E, name: string): string | null;
  /** the parent element, null at the top of the tree */
  parent(e: E): E | null;
  /** the element among its parent's element children, in order */
  siblings(e: E): E[];
  /** whether a descendant of `e` matches `sel`, with `e` as its scope (:has) */
  within(e: E, sel: Complex[]): boolean;
  /** a pseudo-class the tree's shape doesn't answer (:focus, :checked, :root): a tree with none of its own leaves this
   *  out and parses strictly */
  pseudo?(e: E, name: string, arg: unknown): boolean;
};

type Compound = { tag?: string; id?: string; classes: string[]; attrs: [string, string, string, boolean][]; pseudos: [string, any][] };

export type Complex = { parts: Compound[]; combs: string[] };

const IDENT = /^-?(?:[_a-zA-Z\u00a0-\uffff]|\\.)(?:[-_a-zA-Z0-9\u00a0-\uffff]|\\.)*/;
const NTH = /^(?:odd|even|[+-]?\d+|[+-]?\d*n(?:[+-]\d+)?)$/;
/** pseudo-classes that take a selector list */
const LISTS = ["not", "is", "where", "has", "matches"];
/** parsed selectors, loosely and strictly */
const selCache = [new Map<string, Complex[]>(), new Map<string, Complex[]>()];

/** A selector list, parsed. `strict` refuses what a tree with no pseudo-classes of its own can't answer (a pseudo-class
 *  past the tree's shape, a pseudo-element, a bad :nth-child() argument) as a SyntaxError, where a page's DOM matches
 *  nothing with it, as a stylesheet rule does. */
export function parseSelector(src: string, strict = false): Complex[] {
  const cache = selCache[+strict];
  const hit_ = cache.get(src);
  if (hit_) return hit_;
  let i = 0;
  const s = src;
  const bad = (): never => {
    throw new SyntaxError(`'${src}' is not a valid selector`);
  };
  const take = (re: RegExp) => {
    const m = re.exec(s.slice(i));
    if (!m) return bad();
    i += m[0].length;
    return m[0].replace(/\\(.)/g, "$1");
  };
  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };
  const list = (end: string): Complex[] => {
    const out: Complex[] = [];
    for (;;) {
      ws();
      out.push(complex(end));
      ws();
      if (s[i] === ",") {
        i++;
        continue;
      }
      return out;
    }
  };
  const complex = (end: string): Complex => {
    const parts: Compound[] = [];
    const combs: string[] = [];
    // a leading combinator (relative, as in :has(> x) or a :scope-less querySelector) is a descendant of scope
    ws();
    if (s[i] === ">" || s[i] === "+" || s[i] === "~") {
      parts.push({ classes: [], attrs: [], pseudos: [["scope", null]] });
      combs.push(s[i++]);
      ws();
    }
    parts.push(compound());
    for (;;) {
      const save = i;
      ws();
      if (i >= s.length || s[i] === "," || s[i] === end) {
        i = save;
        ws();
        return { parts, combs };
      }
      let c = " ";
      if (s[i] === ">" || s[i] === "+" || s[i] === "~") {
        c = s[i++];
        ws();
      } else if (i === save) bad();
      combs.push(c);
      parts.push(compound());
    }
  };
  const compound = (): Compound => {
    const c: Compound = { classes: [], attrs: [], pseudos: [] };
    const from = i;
    if (s[i] === "*") i++;
    else if (IDENT.test(s.slice(i))) c.tag = take(IDENT).toLowerCase();
    for (;;) {
      const ch = s[i];
      if (ch === "#") {
        i++;
        c.id = take(IDENT);
      } else if (ch === ".") {
        i++;
        c.classes.push(take(IDENT));
      } else if (ch === "[") {
        i++;
        ws();
        // the name as written: the tree says whether its attributes' names have case
        const name = take(/^(?:[-_a-zA-Z0-9:\u00a0-\uffff]|\\.)+/);
        ws();
        let op = "";
        let val = "";
        let ci = false;
        if (s[i] !== "]") {
          op = take(/^[~|^$*]?=/);
          ws();
          if (s[i] === '"' || s[i] === "'") {
            const q = s[i++];
            const j = s.indexOf(q, i);
            val = s.slice(i, j);
            i = j + 1;
          } else val = take(/^(?:[^\]\s\\]|\\.)+/);
          ws();
          if (s[i] === "i" || s[i] === "I") {
            ci = true;
            i++;
            ws();
          } else if (s[i] === "s") {
            i++;
            ws();
          }
        }
        if (s[i] !== "]") bad();
        i++;
        c.attrs.push([name, op, val, ci]);
      } else if (ch === ":") {
        i++;
        const element = s[i] === ":";
        if (element) i++;
        const name = take(IDENT).toLowerCase();
        let arg: any = null;
        if (s[i] === "(") {
          i++;
          if (LISTS.includes(name)) arg = list(")");
          else {
            const j = s.indexOf(")", i);
            arg = s.slice(i, j).trim();
            i = j;
          }
          ws();
          if (s[i] !== ")") bad();
          i++;
        } else if (LISTS.includes(name)) bad();
        const counted = name.startsWith("nth-");
        if (strict && (element || !shape(name) || (counted ? !NTH.test(String(arg).replace(/\s+/g, "").toLowerCase()) : arg !== null && !LISTS.includes(name)))) bad();
        c.pseudos.push([name, arg]);
      } else break;
    }
    // nothing read is no selector (an empty one, a stray character): reading on from here would never end
    if (i === from) bad();
    return c;
  };
  const out = list("");
  ws();
  if (i < s.length) bad();
  cache.set(src, out);
  return out;
}

function nth(expr: string, idx: number): boolean {
  const e = expr.replace(/\s+/g, "").toLowerCase();
  if (e === "odd") return idx % 2 === 1;
  if (e === "even") return idx % 2 === 0;
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(e);
  if (!m) return idx === Number(e);
  const a = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : Number(m[1]);
  const b = Number(m[2] ?? 0);
  if (a === 0) return idx === b;
  const n = (idx - b) / a;
  return Number.isInteger(n) && n >= 0;
}

const ofType = <E>(t: Tree<E>, el: E) => t.siblings(el).filter((s) => t.tag(s) === t.tag(el));
/** The pseudo-classes a tree's shape answers, each from (the tree, the element, its argument, the scope). */
const SHAPE: Record<string, <E>(t: Tree<E>, el: E, arg: any, scope: unknown) => boolean> = {
  not: (t, el, arg, scope) => !matches(t, el, arg, scope),
  is: (t, el, arg, scope) => matches(t, el, arg, scope),
  where: (t, el, arg, scope) => matches(t, el, arg, scope),
  matches: (t, el, arg, scope) => matches(t, el, arg, scope),
  has: (t, el, arg) => t.within(el, arg),
  scope: (_t, el, _arg, scope) => el === scope,
  "first-child": (t, el) => t.siblings(el)[0] === el,
  "last-child": (t, el) => t.siblings(el).at(-1) === el,
  "only-child": (t, el) => t.siblings(el).length === 1,
  "nth-child": (t, el, arg) => nth(String(arg), t.siblings(el).indexOf(el) + 1),
  "nth-last-child": (t, el, arg) => {
    const sibs = t.siblings(el);
    return nth(String(arg), sibs.length - sibs.indexOf(el));
  },
  "first-of-type": (t, el) => ofType(t, el)[0] === el,
  "last-of-type": (t, el) => ofType(t, el).at(-1) === el,
};
/** `name`'s own entry: `constructor` is no pseudo-class */
const shape = (name: string) => (Object.hasOwn(SHAPE, name) ? SHAPE[name] : undefined);

function matchCompound<E>(t: Tree<E>, el: E, c: Compound, scope: unknown): boolean {
  if (c.tag && t.tag(el).toLowerCase() !== c.tag) return false;
  if (c.id !== undefined && t.attr(el, "id") !== c.id) return false;
  if (c.classes.length) {
    const cl = (t.attr(el, "class") ?? "").split(/\s+/);
    if (!c.classes.every((x) => cl.includes(x))) return false;
  }
  for (const [name, op, val, ci] of c.attrs) {
    let v = t.attr(el, name);
    if (v === null) return false;
    let want = val;
    if (ci) {
      v = v.toLowerCase();
      want = want.toLowerCase();
    }
    if (op === "=" && v !== want) return false;
    if (op === "~=" && !v.split(/\s+/).includes(want)) return false;
    if (op === "|=" && v !== want && !v.startsWith(`${want}-`)) return false;
    if (op === "^=" && (!want || !v.startsWith(want))) return false;
    if (op === "$=" && (!want || !v.endsWith(want))) return false;
    if (op === "*=" && (!want || !v.includes(want))) return false;
  }
  return c.pseudos.every(([name, arg]) => (shape(name)?.(t, el, arg, scope) ?? !!t.pseudo?.(el, name, arg)));
}

function matchComplex<E>(t: Tree<E>, el: E, x: Complex, scope: unknown): boolean {
  const go = (n: E, k: number): boolean => {
    if (!matchCompound(t, n, x.parts[k], scope)) return false;
    if (k === 0) return true;
    const comb = x.combs[k - 1];
    if (comb === ">" || comb === " ") {
      for (let p = t.parent(n); p; p = comb === " " ? t.parent(p) : null) if (go(p, k - 1)) return true;
      return false;
    }
    const sibs = t.siblings(n);
    for (let j = sibs.indexOf(n) - 1; j >= 0; j = comb === "~" ? j - 1 : -1) if (go(sibs[j], k - 1)) return true;
    return false;
  };
  return go(el, x.parts.length - 1);
}

/** Whether `el` matches one of a parsed list's selectors; `scope` is what :scope names. */
export function matches<E>(t: Tree<E>, el: E, sel: Complex[], scope: unknown): boolean {
  return sel.some((x) => matchComplex(t, el, x, scope));
}

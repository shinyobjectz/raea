// The tree on a composition's refs (docs/layout-reads.feature LR4): what a web component reads off an element to walk
// and query what it rendered. Answered in JS from bevy-react's instances (raea's patch keeps the tree React last
// committed on them), with no call to Rust. Installed from the entry with dom-reads.ts.
// Selectors are @raea/ui's, the page's own: tag, *, #id, .class, [attr] and its operators, the four combinators, comma
// lists, and the pseudo-classes a tree's shape answers (:first-child, :last-child, :only-child, :nth-child(),
// :nth-last-child(), :first-of-type, :last-of-type, :not(), :is(), :where(), :has(), :scope). Anything else (an
// element's state, as :hover) throws a SyntaxError, as Chrome's does for a selector it doesn't know.
import { matches as match, parseSelector, type Tree } from "@raea/ui/selectors";
import { camel } from "./dom-style";

type Props = Record<string, unknown>;
export type Node = { nodeId: number; parentNode: El | null };
export type El = Node & { type: string; kind?: string; props: Props; childNodes: Node[] };
type Text = Node & { data: string };

const isEl = (n: unknown): n is El => !!n && Array.isArray((n as El).childNodes);
/** The root a tree is mounted in (bevy-react's container): not an element a component sees. */
const isRoot = (n: Node | null): boolean => !n || (isEl(n) && n.type === "root" && n.kind === "root");

/** Chrome's NodeList and HTMLCollection: an array with item(). */
function list<T>(a: T[]): T[] & { item(i: number): T | null } {
  return Object.assign(a, { item: (i: number) => a[i] ?? null });
}

const kids = (n: El) => n.childNodes.filter(isEl);
const siblings = (n: Node) => (n.parentNode ? n.parentNode.childNodes : [n]);

/** An attribute's value as the DOM has it from React's props (class from className, for from htmlFor). */
export function attr(el: El, name: string): string | null {
  const p = el.props;
  const key = name === "class" ? "className" : name === "for" ? "htmlFor" : name;
  let v = p[key] ?? (key !== name ? p[name] : undefined);
  if (name === "style" && v && typeof v === "object") v = Object.entries(v as Props).map(([k, x]) => `${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}: ${x}`).join("; ");
  if (v === undefined || v === null || v === false || typeof v === "function" || name === "children" || name === "key" || name === "ref") return null;
  return v === true ? "" : String(v);
}

function textOf(n: Node): string {
  if (!isEl(n)) return (n as Text).data ?? "";
  if (n.childNodes.length === 0 && (typeof n.props.children === "string" || typeof n.props.children === "number")) return String(n.props.children);
  return n.childNodes.map(textOf).join("");
}

// ---- selectors: @raea/ui's, over this tree

const descendants = (e: El, out: El[] = []): El[] => {
  for (const c of e.childNodes) if (isEl(c)) out.push(c), descendants(c, out);
  return out;
};
const tree: Tree<El> = {
  tag: (e) => e.type,
  attr,
  parent: (e) => (isRoot(e.parentNode) ? null : e.parentNode),
  siblings: (e) => (e.parentNode ? kids(e.parentNode) : [e]),
  within: (e, sel) => descendants(e).some((d) => match(tree, d, sel, e)),
};

export function matches(e: El, sel: string): boolean {
  return match(tree, e, parseSelector(sel, true), e);
}

export function querySelectorAll(e: El, sel: string): El[] {
  const c = parseSelector(sel, true);
  return list(descendants(e).filter((d) => match(tree, d, c, e)));
}

/** LR4's tree on the element and text classes (bevy-react's BevyElement and BevyTextNode). */
export function domTree(Element: { prototype: object } | undefined, Text: { prototype: object } | undefined): void {
  if (!Element || (Element.prototype as any).__domTree) return;
  Object.defineProperty(Element.prototype, "__domTree", { value: true });
  const nodes = [Element.prototype, Text?.prototype].filter(Boolean) as object[];
  const get = (protos: object[], name: string, f: (this: any) => unknown) => protos.forEach((p) => Object.defineProperty(p, name, { get: f, configurable: true }));
  const method = (name: string, f: (this: any, ...a: any[]) => unknown) => Object.defineProperty(Element.prototype, name, { value: f, writable: true, configurable: true });
  const at = (n: Node, d: number, elements: boolean) => {
    const s = elements ? siblings(n).filter(isEl) : siblings(n);
    return s[s.indexOf(n as El) + d] ?? null;
  };
  // every node
  get(nodes, "parentElement", function () {
    return isRoot(this.parentNode) ? null : this.parentNode;
  });
  get(nodes, "nextSibling", function () {
    return at(this, 1, false);
  });
  get(nodes, "previousSibling", function () {
    return at(this, -1, false);
  });
  get(nodes, "nextElementSibling", function () {
    return at(this, 1, true);
  });
  get(nodes, "previousElementSibling", function () {
    return at(this, -1, true);
  });
  get(nodes, "ownerDocument", () => (globalThis as any).document ?? null);
  if (Text) {
    get([Text.prototype], "nodeType", () => 3);
    get([Text.prototype], "nodeName", () => "#text");
    get([Text.prototype], "textContent", function () {
      return this.data;
    });
    get([Text.prototype], "nodeValue", function () {
      return this.data;
    });
  }
  // elements
  const E = [Element.prototype];
  get(E, "nodeType", () => 1);
  get(E, "tagName", function () {
    return String(this.type).toUpperCase();
  });
  get(E, "nodeName", function () {
    return String(this.type).toUpperCase();
  });
  get(E, "localName", function () {
    return String(this.type);
  });
  get(E, "children", function () {
    return list(kids(this));
  });
  get(E, "childElementCount", function () {
    return kids(this).length;
  });
  get(E, "firstChild", function () {
    return this.childNodes[0] ?? null;
  });
  get(E, "lastChild", function () {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  });
  get(E, "firstElementChild", function () {
    return kids(this)[0] ?? null;
  });
  get(E, "lastElementChild", function () {
    const k = kids(this);
    return k[k.length - 1] ?? null;
  });
  get(E, "id", function () {
    return attr(this, "id") ?? "";
  });
  get(E, "className", function () {
    return attr(this, "class") ?? "";
  });
  get(E, "classList", function () {
    const all = (attr(this, "class") ?? "").split(/\s+/).filter(Boolean);
    return Object.assign(list([...all]), { value: all.join(" "), contains: (c: string) => all.includes(c), toString: () => all.join(" ") });
  });
  get(E, "dataset", function () {
    const out: Record<string, string> = {};
    for (const k of Object.keys(this.props)) if (k.startsWith("data-")) out[camel(k.slice(5))] = attr(this, k) ?? "";
    return out;
  });
  get(E, "textContent", function () {
    return textOf(this);
  });
  get(E, "innerText", function () {
    return textOf(this);
  });
  method("getAttribute", function (name: string) {
    return attr(this, name);
  });
  method("hasAttribute", function (name: string) {
    return attr(this, name) !== null;
  });
  method("hasChildNodes", function () {
    return this.childNodes.length > 0;
  });
  method("contains", function (other: Node | null) {
    for (let n = other; n; n = n.parentNode) if (n === this) return true;
    return false;
  });
  method("matches", function (sel: string) {
    return matches(this, sel);
  });
  method("closest", function (sel: string) {
    for (let n: El | null = this; n && !isRoot(n); n = n.parentNode) if (matches(n, sel)) return n;
    return null;
  });
  method("querySelector", function (sel: string) {
    return querySelectorAll(this, sel)[0] ?? null;
  });
  method("querySelectorAll", function (sel: string) {
    return querySelectorAll(this, sel);
  });
  method("getElementsByTagName", function (tag: string) {
    return querySelectorAll(this, tag === "*" ? "*" : tag);
  });
  method("getElementsByClassName", function (names: string) {
    return querySelectorAll(this, names.trim().split(/\s+/).map((c) => "." + c).join(""));
  });
}

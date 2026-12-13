// The tree on a composition's refs (docs/layout-reads.feature LR4) answers selectors with @raea/ui's engine, over
// React's committed props: an attribute's name as written, class from className, the mount's root no ancestor.
import { expect, test } from "bun:test";
import { matches, querySelectorAll, type El } from "../src/dom-tree";

let ids = 0;
function el(type: string, props: Record<string, unknown> = {}, ...kids: El[]): El {
  const e: El = { nodeId: ++ids, type, props, childNodes: kids, parentNode: null };
  for (const k of kids) k.parentNode = e;
  return e;
}
const two = el("li", { id: "two", className: "item sel", tabIndex: 0 }, el("span", { className: "word", "data-w": "b" }));
const list = el("ul", { id: "u" }, el("li", { id: "one", className: "item" }), two, el("li", { id: "three", className: "item off", htmlFor: "q" }));
const root = Object.assign(el("root", {}, list), { kind: "root" });
const found = (sel: string, from = list) => querySelectorAll(from, sel).map((e) => e.props.id ?? e.type).join(" ");

test("selectors over committed props", () => {
  expect(found("li")).toBe("one two three");
  expect(found(".item:not(.off)")).toBe("one two");
  expect(found("li:nth-child(odd)")).toBe("one three");
  expect(found("li:last-child, .word[data-w='b']")).toBe("span three");
  expect(found("[tabIndex='0'] > span")).toBe("span");
  expect(found("[tabindex]")).toBe("");
  expect(found("[for=q]")).toBe("three");
  expect(found("#one + li ~ li")).toBe("three");
  expect(found("li:has(.word)")).toBe("two");
  expect(matches(two, "ul > li.item")).toBe(true);
  expect(matches(list, "root > ul")).toBe(false);
  expect(found("ul:first-child", root)).toBe("u");
});

test("what the tree can't answer is a SyntaxError", () => {
  for (const bad of ["li[", "", "li:hover", "li::before", "li:nth-child(foo)", "li:first-child(2)", "li)"]) {
    expect(() => querySelectorAll(list, bad)).toThrow(SyntaxError);
  }
});

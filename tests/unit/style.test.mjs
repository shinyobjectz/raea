// The page's looks are one system, its own and those of the library's parts it's made of. What's written here is what
// library/css/base.css says at its top, so a new size, weight, corner or gap has to be decided on, and can't creep in.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { needs } from "../../library/needs.ts";

const ui = new URL("../../ui/", import.meta.url),
  parts = needs(fileURLToPath(new URL("main.tsx", ui))).filter((f) => /[\\/]library[\\/]/.test(f)),
  css = [...parts.filter((f) => f.endsWith(".css")), new URL("app.css", ui)]
    .map((f) => readFileSync(f, "utf8"))
    .join("\n"),
  views = readdirSync(ui)
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => [f, readFileSync(new URL(f, ui), "utf8")]),
  // how a property is given, wherever it is, less what the tokens themselves say
  given = (...names) =>
    [...css.replace(/@font-face \{[^}]*\}/g, "").matchAll(/^\s+([a-z-]+): ([^;]+);/gm)]
      .filter(([, name]) => names.includes(name))
      .map(([, , value]) => value.replace(" !important", ""));
const strays = (l, ok) => [...new Set(l.filter((v) => !ok(v)))];

test("five kinds of words, and three weights", () => {
  assert.deepEqual(
    strays(given("font"), (v) => /^(inherit|var\(--(title|head|text|note|figure)\))$/.test(v)),
    [],
  );
  assert.deepEqual(
    strays(given("font-size"), (v) => /^calc\(var\(--size\)/.test(v)),
    [],
    "a size comes with its kind of words; only a logo's letter goes by the logo",
  );
  assert.deepEqual(
    strays(given("font-weight"), (v) => ["400", "500", "600"].includes(v)),
    [],
  );
});

test("one scale of space and one set of corners", () => {
  const steps = [0, 1, 2, 4, 6, 8, 12, 16, 24, 32, 48];
  assert.deepEqual(
    strays(
      given("gap").flatMap((v) => v.split(" ")),
      (v) => steps.includes(Number.parseFloat(v)),
    ),
    [],
  );
  const corners = [...new Set(given("border-radius").filter((v) => /^\d/.test(v) && v !== "0"))];
  assert.deepEqual(
    corners.sort(),
    ["3px", "4px", "8px"],
    "a corner within a corner, and no others",
  );
});

/** A page to write in, whose title is an input; what somebody chooses from under a name, which isn't one input; and a name
 *  that's words of the label itself. */
const LEFT = ["library.tsx ask", "people.tsx field", "share.tsx field"];
test("nothing is built twice", () => {
  for (const [file, text] of views) {
    if (file === "parts.tsx") continue;
    for (const [, kind] of text.matchAll(/<[a-z]+\b[^>]*?class="[^"]*\braea raea-([a-z]+)/g))
      assert.ok(
        LEFT.includes(`${file} ${kind}`),
        `${file} makes its own .raea-${kind}: the library has one`,
      );
  }
});

test("no style is left over from something that's gone", () => {
  const all = [
      ...views.map(([, t]) => t),
      ...parts.filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(f, "utf8")),
    ].join("\n"),
    used = (c) => new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(all),
    named = [
      ...css
        .replace(/\/\*.*?\*\/|url\([^)]*\)/gs, "")
        .matchAll(/\.([a-z][a-z0-9-]*)(?=[\s:.,){>\[])/g),
    ].map((m) => m[1]);
  assert.deepEqual(
    // a factor's place, where a video stands and how a post did are worked out
    strays(named, (c) => used(c) || /^(unmade|review|badly)$/.test(c)),
    [],
  );
});

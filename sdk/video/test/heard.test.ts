import { expect, test } from "bun:test";
import { wordsOf } from "../src/heard";

test("tokens join into words: a leading space starts one, and so does a digit after a letter", () => {
  const tokens = [
    { text: " ju", start: 0, end: 0.1 },
    { text: "st", start: 0.1, end: 0.2 },
    { text: "2%", start: 0.2, end: 0.4 },
    { text: " ", start: 0.4, end: 0.5 },
    { text: " more", start: 0.5, end: 0.8 },
  ];
  expect(wordsOf(tokens)).toEqual([
    { text: "just", start: 0, end: 0.2 },
    { text: "2%", start: 0.2, end: 0.4 },
    { text: "more", start: 0.5, end: 0.8 },
  ]);
});

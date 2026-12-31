// "Um", "uh" and the like.
import { automation, remove } from "raea/automation";
export default automation(({ words }, { also = "" }) => {
  const out = new Set([
    "um",
    "umm",
    "uh",
    "uhh",
    "uhm",
    "er",
    "erm",
    "hmm",
    "mm",
    ...`${also}`.toLowerCase().split(",").filter(Boolean),
  ]);
  return words
    .filter((w) => out.has(w.text.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "")))
    .map((w) => remove(w, { why: "a filler" }));
});

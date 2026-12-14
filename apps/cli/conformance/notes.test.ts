// raea init's AGENTS.md (zoo/prompts/init.md through notes()): one text a variant, its render line the local raea's or
// raea cloud's render tool's, and the brand's tokens in each.
import { expect, test } from "bun:test";
import { notes } from "../src/index";

test("each variant of the notes is whole: its header, the brand's tokens, one render line", () => {
  for (const code of [false, true])
    for (const farm of [false, true]) {
      const n = notes({ code, farm });
      expect(n.startsWith("# This project\n\n")).toBe(true);
      expect(n).not.toContain("{{");
      expect(n).toContain("brand/brand.css");
      expect(n.includes("The render tool renders, on the GPU farm")).toBe(farm);
      expect(n.includes("`raea render edit.tsx -o final.mp4")).toBe(!farm);
      expect(n.includes("## raea (everything there is")).toBe(!code);
    }
  // raea cloud swaps the local render line for its own until it asks for --farm (computer.ts): it starts and ends so
  expect(/- `raea render edit\.tsx -o final\.mp4.*?lists the rest\./s.test(notes())).toBe(true);
});

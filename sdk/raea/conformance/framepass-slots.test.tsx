// <FramePass at> (renderer plan step 2, G1): the slots a project's pass takes among raea's built-in passes.
import { expect, test } from "bun:test";
import type { ReactElement } from "react";
import { FramePass } from "raea/post_process";

const wesl = "fn shade(in: FullscreenVertexOutput) -> vec4<f32> { return frame(in.uv); }";
/** the slot the pass's node carries (its data-props, as node3d serialises them) */
const at = (el: unknown) => JSON.parse((el as ReactElement<{ "data-props": string }>).props["data-props"]).shader.at;

test("after-main, before-tonemap and after-tonemap are slots; the default is after-tonemap; anything else is refused", () => {
  for (const slot of ["after-main", "before-tonemap", "after-tonemap"] as const) expect(at(FramePass({ wesl, at: slot }))).toBe(slot);
  expect(at(FramePass({ wesl }))).toBeUndefined();
  expect(() => FramePass({ wesl, at: "before-main" as never })).toThrow(/after-main/);
});

// bevy_feathers' colour plane (color_plane.rs, color_plane.wesl; docs/control.feature FC0a): two channels of a colour
// across and up a box, the third fixed. Bevy draws the plane with a UiMaterial running color_plane.wesl per pixel;
// raea has no UiMaterial yet (FC2), so here the same formulas fill a bitmap (a PNG data URL) that the inner node
// stretches over itself. The thumb is placed as update_plane_thumb_position places it after layout.
import { useContext, useMemo, type ReactNode } from "react";
import { pngUrl } from "@raea/ui/bytes";
import { InUi, Node, UiScaleCx, boxOf, nodeCss, type NodeProps } from "../ui";
import { Srgba } from "../colors";
import { Hsla } from "../colorspaces";
import { Okhsla } from "../okhsla";
import { BorderRadius, UiRect, percent, px } from "../ui-val";
import { UiTransform, Val2 } from "../ui-transform";
import { useThemeColor } from "./theme";
import { tokens } from "./tokens";

/** which two channels a plane spans, x then y: FeathersColorPlane's variants */
type ColorPlane = "RedGreen" | "RedBlue" | "GreenBlue" | "HueSaturation" | "HueLightness" | "OkhslHueSaturation" | "OkhslHueLightness";
const PLANES: readonly ColorPlane[] = ["RedGreen", "RedBlue", "GreenBlue", "HueSaturation", "HueLightness", "OkhslHueSaturation", "OkhslHueLightness"];

/** color_plane.wesl: the sRGB colour at (u, v), v down from the top, `z` the fixed channel (a hue in turns) */
function planeColor(plane: ColorPlane, u: number, v: number, z: number): Srgba {
  const up = 1 - v;
  switch (plane) {
    case "RedGreen": return new Srgba(u, up, z);
    case "RedBlue": return new Srgba(u, z, up);
    case "GreenBlue": return new Srgba(z, u, up);
    case "HueSaturation": return new Hsla(u * 360, up, z).to_srgba();
    case "HueLightness": return new Hsla(u * 360, z, up).to_srgba();
    case "OkhslHueSaturation": return okhsl(u, up, z);
    case "OkhslHueLightness": return okhsl(u, z, up);
  }
}

/** okhsl_to_linear_rgb, as an sRGB colour: white at full lightness, black at none, as the shader's early returns */
function okhsl(h: number, s: number, l: number): Srgba {
  if (l >= 1) return new Srgba(1, 1, 1);
  if (l <= 0) return new Srgba(0, 0, 0);
  return new Okhsla(h * 360, s, l).to_srgba();
}

const W = 384;
const H = 96;

/** the plane's pixels, each sampled at its centre */
function planeUrl(plane: ColorPlane, z: number): string {
  const rgba = new Uint8Array(W * H * 4);
  const byte = (c: number) => Math.round(Math.max(0, Math.min(1, c)) * 255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = planeColor(plane, (x + 0.5) / W, (y + 0.5) / H, z);
      rgba.set([byte(c.red), byte(c.green), byte(c.blue), 255], (y * W + x) * 4);
    }
  }
  return pngUrl(W, H, rgba);
}

/** the inner node: the plane's bitmap stretched over it, as the MaterialNode fills it */
function PlaneFill({ url, children, ...p }: NodeProps & { url: string; children?: ReactNode }) {
  const ui = useContext(InUi);
  const n = nodeCss("FeathersColorPlane", p, ui?.back, useContext(UiScaleCx));
  return boxOf({ ...n.css, backgroundImage: `url("${url}")`, backgroundSize: "100% 100%", backgroundRepeat: "no-repeat" }, undefined, children, ui === null, undefined, n.attrs);
}

export interface FeathersColorPlaneProps extends NodeProps {
  /** the two channels it spans, x then y (the FeathersColorPlane variant): RedGreen, RedBlue, GreenBlue, HueSaturation,
   *  HueLightness, OkhslHueSaturation or OkhslHueLightness */
  plane?: ColorPlane;
  /** ColorPlaneValue: x and y the channels across and up (0 to 1, a hue in turns), z the fixed one */
  value?: [number, number, number];
}

/** A colour plane: at least 100 px high, 4 px padding, 5 px corners on COLOR_PLANE_BG, the plane filling its inside and
 *  a 10 px ringed thumb at the value. @bevy bevy_feathers::controls::FeathersColorPlane */
export function FeathersColorPlane({ plane = "RedGreen", value = [0, 0, 0], ...node }: FeathersColorPlaneProps) {
  if (!PLANES.includes(plane)) throw new TypeError(`FeathersColorPlane: plane is one of ${PLANES.join(", ")}, got ${JSON.stringify(plane)}`);
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) throw new TypeError(`FeathersColorPlane: value is [x, y, z], got ${JSON.stringify(value)}`);
  const [x, y, z] = value;
  const url = useMemo(() => planeUrl(plane, z), [plane, z]);
  return (
    <Node display="Flex" min_height={px(100)} align_self="Stretch" padding={UiRect.all(px(4))} border_radius={BorderRadius.all(px(5))} background_color={useThemeColor(tokens.COLOR_PLANE_BG)} {...node}>
      <PlaneFill url={url} align_self="Stretch" flex_grow={1}>
        <Node position_type="Absolute" left={percent(x * 100)} top={percent((1 - y) * 100)} width={px(10)} height={px(10)} border={UiRect.all(px(1))} border_radius={BorderRadius.MAX} border_color={new Srgba(1, 1, 1, 1)} outline={{ width: px(1), offset: px(0), color: new Srgba(0, 0, 0, 1) }} ui_transform={UiTransform.from_translation(Val2.px(-5, -5))} />
      </PlaneFill>
    </Node>
  );
}

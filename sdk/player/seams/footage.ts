// Footage as textures for Three.js.
import * as THREE from "three/webgpu";
import { texture, uniform, uv, vec2 } from "three/tsl";
import { type Clip as Native, lit } from "../../footage.ts";
import type { Style, VideoProps } from "../../scene";
import { nodes, type Picture } from "../../shader";
import { type Clip as Read, current, living } from "./clips";
import { blank, copy, give, type Shot } from "./gpu";

export { info, openWhole, plan } from "./clips";
export { lit };
export type Clip = Read & Pick<Native, "part" | "values" | "show"> & { picture?: Shot };

export const clip = (props: VideoProps, box?: Style): Clip => ({
  props,
  box,
  part: uniform(new THREE.Vector4(0, 0, 1, 1)),
  from: 0,
  parts: [],
});
/** Shows the frame of a clip that's on now, held where it's held now. */
export async function advance(c: Clip) {
  const { shot, held } = await current(c);
  if (!c.values) {
    const front = (c.picture = blank(c.reader!.of.size)),
      t = new THREE.ExternalTexture(front as any),
      film = (on: any) => texture(t, on.mul(c.part.zw).add(c.part.xy)).rgb,
      here = vec2(uv().x, uv().y.oneMinus()),
      picture: Picture = { uv: here, sample: film, rgb: film(here) };
    living.set(c, () => give(front));
    c.values = nodes(c.props.values);
    c.show!(c.props.shader ? c.props.shader(picture, c.values.all) : picture.rgb);
  }
  c.values.set(c.props.values);
  if (shot) copy(shot, c.picture!);
  c.part.value.set(...held);
}

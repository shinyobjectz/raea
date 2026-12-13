// Ray-traced light on the camera it's inside: <Pathtracer>, raea's reference path tracer (docs/raytracing.feature RT3),
// and <SolariLighting>, kept as a name for the traced preset (Bevy's Solari was deleted: renderer plan R9).
import { BevyComponent } from "../3d";

/** what <SolariLighting> takes: nothing of Solari's any more (its props are ignored, and raea says so once) */
export type SolariLightingProps = Record<string, unknown>;

/** The traced preset on the <Camera3d> it's inside, the same as `<Camera3d traced>`: raea GI, light bounced off every
 * surface from the sun, the sky, emissive surfaces and point and spot lights. It was Bevy's Solari until renderer plan
 * R9; projects written for that keep working, and the props they pass are ignored. Prefer `<Camera3d traced>`. */
export function SolariLighting(_p: SolariLightingProps = {}) {
  return <BevyComponent type="raea_sys_rt::gi::Traced" />;
}

export interface PathtracerProps {
  /** start the accumulation again */
  reset?: boolean;
  /** how many times a render draws each frame, each draw one more sample a pixel, the last kept (1 by default): 256 or
   * more converges a reference still. Its accumulation starts afresh each frame, so a moved part isn't smeared */
  samples?: number;
  /** whether its rays walk the fog volumes, scattering in the air (true by default); false for a frame without the
   * air */
  media?: boolean;
}

/** raea's reference path tracer for the <Camera3d> it's inside: slow and exact, accumulating over frames while the
 * view holds still. For stills to check a look against, not for motion. Hardware rays where the GPU has them, raea's
 * soft rays elsewhere. */
export function Pathtracer(p: PathtracerProps = {}) {
  if (p.samples !== undefined && !(Number.isInteger(p.samples) && p.samples >= 1)) throw new RangeError(`Pathtracer: samples must be a whole number from 1, got ${p.samples}`);
  const settings = p.samples !== undefined || p.media !== undefined;
  return (
    <>
      <BevyComponent type="raea_sys_rt::pathtracer::Pathtracer" value={{ reset: p.reset ?? false }} />
      {settings && <BevyComponent type="raea_sys_rt::pathtracer::PathtracerSettings" value={{ samples: p.samples ?? 1, media: p.media ?? true }} />}
    </>
  );
}

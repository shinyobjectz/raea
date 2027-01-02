// A film or a game on its stage, one frame at a time. A render and a live window step it the same way, so they show the same.
import { explain, inspect, type Problem, water } from "./rays/support";
import { care } from "./care";
import { seeded } from "./dice";
import { createSignal, flush } from "solid-js";
import * as THREE from "three/webgpu";
import {
  convertToTexture,
  float,
  neutralToneMapping,
  pass,
  screenUV,
  sRGBTransferOETF,
  texture,
  vec4,
} from "three/tsl";
import { asLight, onPage } from "./model";
import { advance, type Clip, info, openWhole, type Planned, plan } from "./footage";
import { canvas, device, straight } from "./gpu";
import { Clock, type Film } from "./index";
import { type Chip, chips, type Event, forget, take } from "./input";
import { loadModel } from "./model";
import { fonts } from "./paint";
import { written } from "./letters";
import { look, pieces } from "./pieces";
import type { Picture } from "./shader";
import { createComponent, listen, place, render, repaint, sharp, world } from "./scene";

export function start(film: Film, dry: boolean) {
  Object.assign(world, {
    W: film.width,
    H: film.height,
    fps: film.fps ?? 30,
    dry,
    frame: 0,
    depth: !film.frames,
  });
  for (const s of [
    world.surfaces,
    world.clips,
    world.sounds,
    world.effects,
    world.models,
    world.looks,
  ])
    s.clear();
  world.heard = [];
  world.filmed = [];
  world.ties = [];
  forget();
  const scene = new THREE.Scene(),
    [frame, setFrame] = createSignal(0),
    dice = seeded();
  // while the film's own code runs, chance and the clock are the frame's
  const own = <T>(f: number, run: () => T): T => {
    const { random } = Math,
      { now } = Date,
      clock = performance.now;
    Math.random = dice;
    Date.now = () => (f * 1000) / world.fps;
    performance.now = Date.now;
    const back = () => {
      Math.random = random;
      Date.now = now;
      performance.now = clock;
    };
    let ran: any;
    try {
      ran = run();
    } finally {
      if (!ran?.then) back();
    }
    // what waits for the chip is the film's own until it's done
    return ran?.then ? ran.finally(back) : ran;
  };
  const end = own(0, () => {
    const e = render(
      () =>
        createComponent(Clock as any, {
          value: frame,
          get children() {
            return createComponent(film.view as any, {});
          },
        }),
      scene,
    );
    flush();
    return e;
  });
  return {
    scene,
    end,
    own,
    go: (f: number, events: Event[] = []) => {
      world.frame = f;
      own(f, () => {
        setFrame(f);
        flush();
        take(f, events, scene);
        flush();
      });
      listen();
    },
  };
}
/** What has to be there before the first frame: its fonts and models. */
export const prepare = (film: Film, models: string[]) =>
  Promise.all([fonts(film.fonts), ...models.map(loadModel)]);

/** Something in the scene is tied to what has been cut. */
export class Lost extends Error {
  name = "Lost";
}
/** A film has footage after all, so it has to be rehearsed. */
export class Footage extends Error {}
/** Whether a film can be drawn with no rehearsal: it has 3D from its first frame, and no footage in that. */
export function alone(film: Film) {
  const dry = start(film.dry ?? film, true);
  dry.go(0);
  const is = world.depth && !world.filmed.length && !world.ties.length;
  dry.end();
  return is;
}
/** Runs a film once with nothing painted, for its cuts, its sounds and its pieces. */
export async function rehearse(
  film: Film,
  each?: () => Promise<void>,
  problem?: (f: number, p: Problem) => void,
) {
  const dry = start(film.dry ?? film, true),
    looks: Awaited<ReturnType<typeof look>>[] = [];
  try {
    for (let f = 0; f < film.frames!; f++) {
      dry.go(f);
      if (film.rays) {
        const report = (p: Problem) => {
          if (problem) problem(f, p);
          else throw new Error(`frame ${f}: ${explain(p)}`);
        };
        if (chips.draw.size) report({ node: "scene", reason: water });
        inspect(dry.scene, report);
      }
      for (const { props, parts } of world.clips) {
        parts.push({ position: props.position, zoom: props.zoom, origin: props.origin } as any);
        // what the file is gets asked meanwhile, and what's wrong with it is said by `plan`
        info(props.src).catch(() => {});
      }
      await written();
      looks.push(await look(dry.scene));
      await each?.();
    }
    const lost = world.ties.filter((t) => t.lost);
    if (lost.length) throw new Lost(lost.map((t) => t.lost).join("\n"));
    const heard = world.heard,
      cuts = await plan(world.filmed),
      depth = world.depth;
    return { cuts, heard, depth, pieces: pieces(film, looks, cuts, depth, straight(film)) };
  } finally {
    dry.end();
  }
}

/** Three.js finds how large a thing is when it might first draw it, and keeps to that however it moves its points later. */
const measure = (o: any) => {
  const of = o.boundingSphere === undefined ? o.geometry : o;
  if (o.frustumCulled && of?.boundingSphere === null) of.computeBoundingSphere();
};
/** What Three.js looks a flat lamp's light up in. */
let tables: Promise<void> | undefined;
const panels = () =>
  (tables ??= import("three/addons/lights/RectAreaLightTexturesLib.js").then(
    ({ RectAreaLightTexturesLib }) => {
      (THREE as any).RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());
    },
  ));
/** `cuts` are a film's clips as it was rehearsed, `runs` the frames that will be drawn of it, from one up to another, and `unseen`
 *  is a film that wasn't rehearsed. */
export async function stage(
  film: Film,
  cuts?: Planned[],
  depth = true,
  runs: { from: number; to: number }[] = [{ from: 0, to: Infinity }],
  unseen = false,
) {
  const { width: W, height: H } = film,
    fps = film.fps ?? 30,
    target = canvas(W, H),
    { scene, go, own, end } = start(film, false);
  const gl = new THREE.WebGPURenderer({ canvas: target, device, antialias: depth } as any);
  await gl.init();
  const light = film.rays
    ? await (await import("./rays")).rays(
        W,
        H,
        film.rays === true ? undefined : film.rays,
        !film.frames,
        film.blur === true ? 0.5 : film.blur || 0,
      )
    : undefined;
  if (film.blur && !(light && film.frames))
    throw new Error("blur is for a film that follows its light: put rays: true beside it");
  if (light) scene.add(light.laid);
  const cared = care(scene);
  // a frame is a film's own, and not whenever the chip next draws
  (gl as any).frameAutoUpdate = false;
  gl.setPixelRatio(1);
  gl.setSize(W, H, false);
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  gl.setClearColor(0, 1);
  gl.shadowMap.enabled = !light;
  const plain = new THREE.PerspectiveCamera(45, W / H, 0.1, 100);
  plain.position.z = 5;
  // every stretch of a clip that will be shown, and how many frames are drawn before it
  let drawn = 0;
  const reads = runs
    .reduce<{ from: number; to: number }[]>((l, { from, to }) => {
      if (l.at(-1)?.to === from) l.at(-1)!.to = to;
      else l.push({ from, to });
      return l;
    }, [])
    .flatMap((r) => {
      const before = drawn - r.from;
      drawn += r.to - r.from;
      return (cuts ?? []).flatMap((c, clip) => {
        const from = Math.max(r.from, c.from),
          to = Math.min(r.to, c.from + c.shown.length);
        return from < to ? [{ clip, from, to, after: before + from }] : [];
      });
    });
  reads.sort((a, b) => a.after - b.after);
  /** readers of clips, before they're on, by the clip and the frame they start at */
  const open = new Map<string, ReturnType<Planned["open"]>>(),
    /** those that are on, and which of the film's they are */
    clips = new Map<Clip, number>();
  drawn = 0;
  let seen = 0,
    /** the last frame whose light was followed */
    followed = -1,
    pipeline: any,
    effects = "",
    named = 0,
    whole: THREE.RenderTarget | undefined,
    drawn3d: any;
  const run = (f: number, events?: Event[]) => {
    go(f, events);
    if (unseen && world.clips.size) throw new Footage();
    for (const c of world.clips) if (!clips.has(c)) clips.set(c, seen++);
    for (const c of clips.keys())
      if (!world.clips.has(c)) {
        c.reader?.stop();
        clips.delete(c);
      }
    const camera = (world.camera = (scene.children.find((o: any) => o.isPerspectiveCamera) ??
      plain) as THREE.PerspectiveCamera);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    return camera;
  };
  const now = (f: number) => {
    (gl as any).updateFrame(1 / fps);
    (gl as any)._nodes.nodeFrame.time = f / fps;
  };
  const chip = (frame: number): Chip => ({
    renderer: gl,
    scene,
    camera: world.camera!,
    frame,
    dt: 1 / fps,
  });
  /** What the film works out on the chip for this frame. */
  const work = async (f: number) => {
    if (!chips.work.size) return;
    now(f);
    for (const fn of [...chips.work]) await own(f, () => fn(chip(f)));
    flush();
  };
  /** A frame that's gone through as code alone, so every frame after it is as it would have been. */
  const skip = async (f: number) => {
    run(f);
    await work(f);
    scene.updateMatrixWorld();
    scene.traverseVisible(measure);
    world.surfaces.forEach(sharp);
    for (const c of clips.keys()) {
      c.reader?.stop();
      c.reader = undefined;
    }
  };
  /** Everything a frame needs but the drawing: the scene moved, clips on their picture, pages painted and in place. */
  const step = async (f: number, events?: Event[]) => {
    world.anew = 0;
    if (light && film.blur && f && followed < f - 1) {
      // what's gone through as code alone is as it was a frame ago
      scene.updateMatrixWorld();
      world.camera!.updateMatrixWorld();
      light.before(scene, world.camera!);
    }
    followed = f;
    const camera = run(f, events);
    // opened early enough to be there when it's on, and no more than a few at once: each has its file's frames in memory
    while (reads[0]?.after <= drawn + (open.size < 6 ? fps * 4 : 0)) {
      const { clip, from, to } = reads.shift()!;
      open.set(`${clip} ${from}`, cuts![clip].open(from - cuts![clip].from, to - from));
    }
    drawn++;
    for (const [c, n] of clips)
      if (!c.reader) {
        const its = `${n} ${f}`;
        c.reader = cuts ? open.get(its) : await openWhole(c);
        open.delete(its);
      }
    await Promise.all([...world.clips].map(advance));
    await work(f);
    cared.made(world.anew);
    await repaint();
    place(scene, camera);
    scene.updateMatrixWorld();
    if (world.panels && !light) await panels();
    await light?.trace(scene, camera);
  };
  /** Draws, with what's behind everything in a page's colours too. A picture there is a thing of Three.js's own, which is only
   *  there once it's been drawn. */
  const paint = (draw: () => void, plain: boolean) => {
    const { background } = scene as any;
    if (plain && background?.isColor)
      scene.background = new THREE.Color().copyLinearToSRGB(background);
    draw();
    scene.background = background;
    const its = plain && (gl as any)._background.get(scene).backgroundMesh?.material;
    if (!its || its.outputNode) return;
    its.outputNode = onPage;
    its.needsUpdate = true;
    draw();
  };
  const show = (f: number) => {
    const camera = world.camera!,
      on = [...world.effects],
      [draws] = [...chips.draw].slice(-1);
    now(f);
    let after = () => {};
    if (film.rays && chips.draw.size) throw new Error(explain({ node: "scene", reason: water }));
    if (draws) {
      // what's written goes over what was drawn, and isn't bent by it
      const pages = [...world.surfaces]
          .map((s) => s.mesh)
          .filter((m) => m.visible && !(m.material as any).depthTest),
        { background, backgroundNode } = scene as any;
      if (!whole) {
        whole = new THREE.RenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
        // colours stay as they were given, and only what's brighter than a screen is brought back
        drawn3d = vec4(
          (sRGBTransferOETF as any)(
            (neutralToneMapping as any)(texture(whole.texture, screenUV).rgb, float(1)),
          ),
          1,
        );
      }
      for (const m of pages) m.visible = false;
      asLight.value = 1;
      gl.setRenderTarget(whole);
      // with chance as it is: Three.js names what it makes by it, and two names the same would be one thing
      draws(chip(f));
      gl.setRenderTarget(null);
      asLight.value = 0;
      for (const m of pages) m.visible = true;
      const rest = scene.children.filter((o) => o.visible && !pages.includes(o as any));
      for (const o of rest) o.visible = false;
      Object.assign(scene, { background: null, backgroundNode: drawn3d });
      after = () => {
        Object.assign(scene, { background, backgroundNode });
        for (const o of rest) o.visible = true;
      };
    }
    if (!on.length) {
      paint(() => gl.render(scene, camera), !draws);
      return after();
    }
    if (effects !== (effects = on.map((l: any) => (l.n ??= ++named)).join())) {
      pipeline = new (THREE as any).RenderPipeline(gl);
      pipeline.outputColorTransform = false;
      const seen = (t: any): Picture => ({
        uv: screenUV,
        rgb: t.rgb,
        sample: (p) => t.sample(p).rgb,
      });
      pipeline.outputNode = on.reduce((t: any, l) => {
        const c = vec4(l.props.shader!(seen(t), l.values!.all), 1);
        return l === on.at(-1) ? c : convertToTexture(c);
      }, pass(scene, camera, { samples: depth ? 4 : 0 }).getTextureNode());
    }
    paint(() => pipeline.render(), !draws);
    after();
  };
  /** Footage's frames are the chip's own while they're drawn, and its video part's again after. */
  const draw = (f: number) => {
    const lent = [...world.clips].flatMap((c) => c.lent ?? []);
    for (const l of lent) l.enter();
    if (light) light.draw(scene, () => show(f));
    else {
      cared.before(gl.info, world.camera!);
      show(f);
      cared.after(gl.info, f, world.camera, H);
    }
    for (const l of lent) l.leave();
  };
  return {
    target,
    skip,
    step,
    draw,
    end: () => {
      whole?.dispose();
      light?.end();
      end();
    },
    by: light?.by,
    heavy: () => cared.said(fps),
  };
}

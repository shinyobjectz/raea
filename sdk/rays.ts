// A film whose 3D is drawn by following its light: `rays: true`. rays/rays.slang does it. raea asks what the chip can do: its
// own ray tracing finds what the light meets, and where it has none WebGPU does. Then it's made
// clean, and it's laid in the film's own scene, so pages, footage and effects go over it as ever.
import * as THREE from "three/webgpu";
import {
  cameraFar,
  cameraNear,
  positionGeometry,
  screenCoordinate,
  sRGBTransferOETF,
  texture,
  vec4,
  viewZToPerspectiveDepth,
} from "three/tsl";
import { device } from "./gpu";
import { chip } from "./rays/chip";
import { cleaner } from "./rays/clean";
import { entries } from "./rays/entries";
import { backend } from "./rays/support";
import { packer } from "./rays/pack";
import { world } from "./scene";
import code from "./rays/rays.wgsl" with { type: "text" };

/** Rounds of smoothing, and how far apart the neighbours are in each. */
const ROUNDS = [1, 2, 4, 8, 16],
  JOB = 56;
/** `open` is how much of a frame the shutter's open for. `tried` is how many ways light could have come are tried for each dot, or as many as it takes. `live` keeps what a game showed a frame ago. */
export async function rays(
  W: number,
  H: number,
  tried: number | undefined,
  live: boolean,
  open = 0,
) {
  const APART = live ? ROUNDS.slice(0, 4) : ROUNDS,
    way = chip(),
    own = typeof way === "string" ? undefined : way,
    { pack, before } = packer(
      !own,
      () =>
        `${(globalThis as any).raea?.scene ?? "scene"} frame ${world.frame} (${backend(way)}): `,
    ),
    pipes = Object.fromEntries(
      await Promise.all(
        Object.entries(entries(code))
          .filter(([name]) => name !== "trace" || !own)
          .map(async ([name, code]) => [
            name,
            await device.createComputePipelineAsync({
              layout: "auto",
              compute: { module: device.createShaderModule({ code }) },
            }),
          ]),
      ),
    ) as Record<string, GPUComputePipeline>;
  const store = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    buffers = new Map<number, GPUBuffer>();
  const put = (which: number, what: Float32Array | Uint32Array) => {
    if (own) return own.put(which, what);
    let b = buffers.get(which);
    if (!b || b.size < what.byteLength) {
      b?.destroy();
      b = device.createBuffer({ size: what.byteLength, usage: store });
      buffers.set(which, b);
    }
    device.queue.writeBuffer(b, 0, what as Float32Array<ArrayBuffer>);
  };
  // a network makes a film's light clean. A game has no time for that, and is smoothed
  const made = live ? undefined : own?.whole(device, W, H);
  const size = made ? 1 : W * H,
    of = (bytes: number) => device.createBuffer({ size: size * bytes, usage: store }),
    // for a film there's no frame before: a buffer's only there to be asked for
    none = () => device.createBuffer({ size: 32, usage: store }),
    dots = live ? [of(32), of(32)] : [of(32), none()],
    kept = live ? [of(8), of(8)] : [of(8), none()],
    [a, b] = [of(8), of(8)],
    clean = live || made ? undefined : await cleaner(W, H, dots[0], kept[0]),
    paths = tried ?? (live ? 1 : 8),
    // one for what's traced, and one for each round after
    jobs = [0, ...APART].map(() =>
      device.createBuffer({
        size: JOB * 4,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
    ),
    drawn = (["rgba16float", "r32float"] as const).map((format) =>
      device.createTexture({
        size: [W, H],
        format,
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      }),
    );
  const group = (pipe: string, all: Record<number, GPUBuffer | GPUTexture>) =>
    device.createBindGroup({
      layout: pipes[pipe].getBindGroupLayout(0),
      entries: Object.entries(all).map(([binding, r]) => ({
        binding: +binding,
        resource: r instanceof GPUBuffer ? { buffer: r } : r.createView(),
      })),
    });
  // the picture, as far off as it is, in the film's scene
  const pictures = (made?.pictures ?? [drawn]).map((all) =>
      all.map((t, i) => {
        const its = new THREE.ExternalTexture(t) as unknown as THREE.Texture;
        its.minFilter = its.magFilter = THREE.NearestFilter;
        its.generateMipmaps = false;
        its.type = i && !made ? THREE.FloatType : THREE.HalfFloatType;
        return its;
      }),
    ),
    [picture, far] = pictures[0].map((t) => texture(t)) as any[],
    at = screenCoordinate.xy.toVar() as any,
    seen: any = picture.load(at),
    material: any = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    } as any);
  material.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
  material.outputNode = vec4((sRGBTransferOETF as any)(seen.rgb).mul(seen.a), seen.a);
  const off = far.load(at);
  material.depthNode = (viewZToPerspectiveDepth as any)(
    off.r.add(off.g).negate(), // in two parts where it's in halves
    cameraNear,
    cameraFar,
  );
  const laid = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  laid.frustumCulled = false;
  laid.userData.rays = true;
  /** When WebGPU is done with each of the pictures. */
  const done: Promise<unknown>[] = [];
  let n = 0,
    now = 0,
    was: number[] | undefined,
    rows = 32;
  const eye = (c: THREE.PerspectiveCamera) => {
    const e = c.matrixWorld.elements,
      h = Math.tan((c.fov * Math.PI) / 360) / c.zoom;
    return [
      ...e.slice(0, 3),
      h * c.aspect,
      ...e.slice(4, 7),
      h,
      ...e.slice(8, 11),
      0,
      ...e.slice(12, 15),
      0,
    ];
  };
  /** Where the middle of a thing is in the picture, from -1 to 1, and how far two are from each other. */
  const on = (e: number[], r: number[]) => {
      const [x, y, z] = [r[3] - e[12], r[7] - e[13], r[11] - e[14]],
        along = (k: number) => x * e[k] + y * e[k + 1] + z * e[k + 2],
        deep = -along(8);
      return deep > 0 ? [along(0) / deep / e[3], along(4) / deep / e[7]] : undefined;
    },
    apart = (a?: number[], b?: number[]) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0);
  return {
    /** Everything's as it was a frame before the first that's followed: what moves then has to have come from somewhere. */
    before(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      before(scene);
      was = eye(camera);
    },
    /** Which way it's done here. */
    by: own ? `${own.name}'s own ray tracing${made?.with ?? ""}` : `WebGPU (${way})`,
    laid,
    /** Follows the light of a frame, once everything in it is in its place. */
    async trace(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      const sees = eye(camera),
        then = was,
        p = pack(
          scene,
          open && then
            ? { open, jumps: (r, w) => apart(on(sees, r), on(then, w)) > 1.5 }
            : undefined,
        ),
        job = new Float32Array(JOB),
        whole = new Uint32Array(job.buffer);
      job.set([...sees, ...(was ?? sees), ...p.sky, 0, ...p.ground, p.lets ? 1 : 0, ...p.up, 0]);
      // a film's dice fall the same in every frame, so what stands still is still
      whole.set(
        [
          W,
          H,
          paths,
          live ? n : 0,
          p.lamps[19] ? p.lamps.length / 20 : 0,
          6,
          0,
          was && live ? 0 : 1,
          p.moments,
          p.many,
        ],
        44,
      );
      if (then && !p.cut) job[54] = open;
      was = sees;
      if (p.points) put(2, p.points);
      if (p.triangles) put(3, p.triangles);
      if (p.points && own && !p.none) own.shapes(p.shapes);
      if (p.pictures) put(7, p.pictures);
      // with nothing in 3D there's no light to follow
      laid.visible = !p.none;
      if (p.none) return;
      if (!own) put(1, p.boxes);
      put(4, p.things);
      put(5, p.stuffs);
      put(6, p.lamps);
      if (made) {
        now = n++ % pictures.length;
        await done[now];
        await made.trace(whole, now);
        [picture.value, far.value] = pictures[now];
        return;
      }
      const i = live ? n % 2 : 0,
        to = dots[i];
      if (own) device.queue.writeBuffer(to, 0, await own.trace(whole, W, H));
      else {
        const its = group("trace", {
          0: jobs[0],
          ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((k) => [k, buffers.get(k)!])),
          8: to,
        });
        for (let y = 0; y < H; ) {
          whole[50] = y;
          device.queue.writeBuffer(jobs[0], 0, job);
          const e = device.createCommandEncoder(),
            c = e.beginComputePass(),
            many = Math.min(rows, H - y),
            began = performance.now();
          c.setPipeline(pipes.trace);
          c.setBindGroup(0, its);
          c.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(many / 8));
          c.end();
          device.queue.submit([e.finish()]);
          y += many;
          if (live && rows >= H) break;
          await device.queue.onSubmittedWorkDone();
          // about a tenth of a second at a time
          const took = performance.now() - began;
          rows = Math.max(8, Math.min(H + 7, rows * Math.min(4, 100 / took)) & ~7);
        }
      }
      APART.forEach((step, k) => {
        whole[50] = step;
        device.queue.writeBuffer(jobs[k + 1], 0, job);
      });
      const e = device.createCommandEncoder(),
        c = e.beginComputePass(),
        go = (pipe: string, all: Record<number, GPUBuffer | GPUTexture>) => {
          c.setPipeline(pipes[pipe]);
          c.setBindGroup(0, group(pipe, all));
          c.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8));
        };
      let from = kept[i];
      if (clean) clean.clean();
      else {
        go("keep", { 0: jobs[1], 8: to, 9: dots[1 - i], 10: kept[1 - i], 11: from });
        APART.forEach((_, k) => {
          const next = k % 2 ? b : a;
          go("share", { 0: jobs[k + 1], 8: to, 10: from, 11: next });
          from = next;
        });
      }
      go("show", { 0: jobs[1], 8: to, 10: from, 12: drawn[0], 13: drawn[1] });
      c.end();
      device.queue.submit([e.finish()]);
      n++;
    },
    /** While the rest of the scene is drawn, what's been traced isn't. */
    draw(scene: THREE.Scene, show: () => void) {
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o: any) => {
        if (
          !(o.isMesh || o.isLine || o.isLight) ||
          o === laid ||
          o.userData.surface ||
          !o.layers.isEnabled(0)
        )
          return;
        o.layers.disable(0);
        hidden.push(o);
      });
      // over the pages written before any 3D, and under those that say how far off they are, which it can be in front of
      const written: any[] = scene.userData.kids ?? [];
      const first = written.findIndex((o) => o.isObject3D && !o.isLight && !o.isCamera);
      laid.renderOrder = first - 0.5;
      for (const s of world.surfaces)
        if (s.el.props.depth !== undefined)
          s.mesh.renderOrder = Math.max(s.mesh.renderOrder, first);
      const lent = made && laid.visible;
      if (lent) made.lend(now);
      show();
      if (lent) {
        made.back(now);
        done[now] = device.queue.onSubmittedWorkDone();
      }
      for (const o of hidden) o.layers.enable(0);
    },
    end() {
      laid.removeFromParent();
      clean?.end();
      made?.end();
      for (const x of [...buffers.values(), ...dots, ...kept, ...jobs, ...drawn, a, b]) x.destroy();
    },
  };
}

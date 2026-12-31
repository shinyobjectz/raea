// What a 3D scene needs and is easily forgotten, seen to before each frame is drawn, so nobody has to know of it: metal and
// glass have the sky to reflect, a sun's shadows reach everything that casts one, and things alike are drawn together. All of
// it comes from the frame alone, as the frame itself does. The ray tracer has all this by its nature.
import * as THREE from "three/webgpu";
import { onPage } from "./model";

/** Meshes before it's worth drawing any together. */
const MANY = 200;
const kept = <K extends object, V>(make: (k: K) => V) => {
  const all = new WeakMap<K, V>();
  return (k: K): V => {
    if (!all.has(k)) all.set(k, make(k));
    return all.get(k)!;
  };
};
let last = 0;
const number = kept((_: object) => ++last);
/** Two shapes made the same way are one. One with points of its own is only itself. */
const points = new WeakMap<object, string>(),
  shape = (g: any) => {
    const by = g.attributes.position ?? g;
    if (!points.has(by)) points.set(by, made(g));
    return points.get(by)!;
  };
const made = (g: any) =>
  g.parameters && !g.parameters.shapes && !g.parameters.path && !g.attributes.position?.version
    ? `${g.type} ${JSON.stringify(g.parameters)}`
    : `${number(g)}`;
const CHANGES = ["roughness", "metalness", "emissiveIntensity", "opacity", "envMap"];
/** All a material is but its colour, or nothing for one that's drawn in a way of its own. */
const looks = kept((m: any): string | undefined => {
  const all: unknown[] = [m.type];
  for (const [k, v] of Object.entries(m)) {
    if (/^(_|uuid$|id$|name$|color$|userData$|version$|outputNode$)/.test(k) || CHANGES.includes(k))
      continue;
    if (/Node$/.test(k) && v) return;
    if (v && typeof v === "object")
      all.push(k, (v as any).toArray && !(v as any).isTexture ? (v as any).toArray() : number(v));
    else if (typeof v !== "function") all.push(k, v);
  }
  return JSON.stringify(all);
});
const look = (m: any) => {
  const all = looks(m);
  return (
    all &&
    `${all}${CHANGES.map((k) => (m[k]?.isTexture ? number(m[k]) : m[k]))}${m.emissive?.getHex()}`
  );
};

/** Three.js begins to remember what a shape was as it's drawn a second time, so one that changed after the first was taken for
 *  unchanged, and its new points never reached the graphics chip. Here it remembers from the first. */
let minds = false;
function mind() {
  if (minds) return;
  minds = true;
  const its = (THREE as any).NodeMaterialObserver.prototype,
    { needsRefresh } = its;
  its.needsRefresh = function (drawn: any, frame: any) {
    this.getGeometryData(drawn.geometry);
    return needsRefresh.call(this, drawn, frame);
  };
}

export function care(scene: THREE.Scene) {
  mind();
  const at = new THREE.Vector3(),
    to = new THREE.Vector3(),
    view = new THREE.Matrix4(),
    ball = new THREE.Sphere(),
    lens = new THREE.Frustum(),
    seen = new THREE.Matrix4(),
    white = new THREE.Color(1, 1, 1);

  // what's above and below, as the ray tracer has it: a small picture of the light that comes from everywhere
  const HIGH = 32,
    sky = new THREE.DataTexture(
      new Uint16Array(HIGH * 2 * HIGH * 4),
      HIGH * 2,
      HIGH,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.minFilter = sky.magFilter = THREE.LinearFilter;
  let was = "";
  const reflect = (lights: any[], meshes: THREE.Mesh[]) => {
    if (scene.environment) return;
    const shiny = new Set<any>();
    for (const { material } of meshes)
      for (const m of [material].flat() as any[])
        if (m.isMeshStandardMaterial && (!m.envMap || m.envMap === sky))
          if (m.metalness >= 0.5 || m.transmission > 0 || m.clearcoat > 0) shiny.add(m);
    if (!shiny.size) return;
    const [up, down] = [new THREE.Color(0, 0, 0), new THREE.Color(0, 0, 0)],
      add = (to: THREE.Color, c: THREE.Color, by: number) =>
        to.add(c.clone().multiplyScalar(by / Math.PI));
    for (const l of lights)
      if (l.isAmbientLight || l.isHemisphereLight) {
        add(up, l.color, l.intensity);
        add(down, l.groundColor ?? l.color, l.intensity);
      }
    const now = `${up.toArray()} ${down.toArray()}`;
    if (now !== was) {
      was = now;
      const half = THREE.DataUtils.toHalfFloat,
        data = sky.image.data as Uint16Array,
        c = new THREE.Color();
      for (let y = 0, i = 0; y < HIGH; y++) {
        c.lerpColors(down, up, Math.sin(((y + 0.5) / HIGH - 0.5) * Math.PI) / 2 + 0.5);
        for (let x = 0; x < HIGH * 2; x++)
          for (const v of [c.r, c.g, c.b, 1]) data[i++] = half(Math.min(v, 65000));
      }
      sky.needsUpdate = true;
      (sky as any).needsPMREMUpdate = true;
    }
    for (const m of shiny)
      if (!m.envMap) {
        m.envMap = sky;
        m.needsUpdate = true;
      }
  };

  /** Whether a sun's shadow is as Three.js makes one: 10 across, about the middle of the world. */
  const left = kept(
      ({ shadow: { camera: c } }: any) =>
        [c.left, c.right, c.top, c.bottom, c.near, c.far].join() === "-5,5,5,-5,0.5,500",
    ),
    plain = kept(({ shadow: s }: any) => ({
      size: s.mapSize.x === 512 && s.mapSize.y === 512,
      bias: !s.bias && !s.normalBias,
    }));
  const shade = (lights: any[], meshes: THREE.Mesh[], camera: THREE.PerspectiveCamera) => {
    const suns = lights.filter((l) => l.isDirectionalLight && l.castShadow && left(l));
    if (!suns.length) return;
    const balls: THREE.Sphere[] = [],
      under: THREE.Sphere[] = [];
    let far = 0;
    lens.setFromProjectionMatrix(
      seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    camera.getWorldPosition(at);
    for (const m of meshes) {
      if (!m.castShadow && !m.receiveShadow) continue;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      ball.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
      if (m.receiveShadow) under.push(ball.clone());
      if (!m.castShadow) continue;
      balls.push(ball.clone());
      if (lens.intersectsSphere(ball))
        far = Math.max(far, ball.center.distanceTo(at) + ball.radius);
    }
    // what's further off than all that's seen casts nothing that is, unless it's only shadows that are seen
    const near = far ? balls.filter((b) => b.center.distanceTo(at) <= far) : balls;
    if (!near.length) return;
    for (const l of suns) {
      const { shadow } = l,
        c = shadow.camera;
      view.lookAt(
        at.setFromMatrixPosition(l.matrixWorld),
        to.setFromMatrixPosition(l.target.matrixWorld),
        c.up,
      );
      view.setPosition(at).invert();
      const low = new THREE.Vector3(Infinity, Infinity, Infinity),
        high = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      for (const b of near) {
        to.copy(b.center).applyMatrix4(view);
        low.min(to.clone().subScalar(b.radius));
        high.max(to.addScalar(b.radius));
      }
      const floor = Math.min(
        ...under.map((b) => to.copy(b.center).applyMatrix4(view).z - b.radius),
        low.z,
      );
      // it grows by steps and moves by whole dots, or its edges would crawl
      const wide =
        2 ** (Math.ceil(Math.log2(Math.max(high.x - low.x, high.y - low.y, 0.1) * 1.05) * 2) / 2);
      if (plain(l).size) shadow.mapSize.setScalar(wide > 16 ? 4096 : 2048);
      const dot = wide / shadow.mapSize.x,
        mid = (a: number, b: number) => Math.round((a + b) / 2 / dot) * dot,
        [x, y] = [mid(low.x, high.x), mid(low.y, high.y)];
      Object.assign(c, {
        left: x - wide / 2,
        right: x + wide / 2,
        bottom: y - wide / 2,
        top: y + wide / 2,
        near: -high.z - dot,
        far: dot - floor, // as far as what it falls on
      });
      if (plain(l).bias) shadow.normalBias = dot * 1.5;
      c.updateProjectionMatrix();
    }
  };

  /** What's drawn for all that are alike, by what they are. */
  const crowds = new Map<string, THREE.InstancedMesh>(),
    away: THREE.Mesh[] = [];
  const together = (meshes: any[]) => {
    for (const c of crowds.values()) c.count = 0;
    if (meshes.length < MANY) return;
    const alike = new Map<string, any[]>();
    for (const m of meshes) {
      const { material: is, geometry: g } = m;
      if (Array.isArray(is) || is.transparent || is.transmission > 0 || m.renderOrder) continue;
      if (m.isSkinnedMesh || m.isInstancedMesh || m.isBatchedMesh || m.morphTargetInfluences)
        continue;
      if (m.layers.mask !== 1 || m.customDepthMaterial || m.matrixWorld.determinant() < 0) continue;
      if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) continue;
      const l = look(is);
      if (!l) continue;
      const key = `${shape(g)} ${l} ${m.castShadow} ${m.receiveShadow}`;
      alike.has(key) ? alike.get(key)!.push(m) : alike.set(key, [m]);
    }
    for (const [key, all] of alike) {
      if (all.length < 8) continue;
      let c = crowds.get(key);
      if (!c || c.instanceMatrix.count < all.length) {
        c?.removeFromParent();
        c?.dispose();
        const is = all[0].material.clone();
        is.color?.copy(white);
        c = new THREE.InstancedMesh(all[0].geometry.clone(), is, Math.ceil(all.length * 1.5));
        Object.assign(c, {
          castShadow: all[0].castShadow,
          receiveShadow: all[0].receiveShadow,
          frustumCulled: false,
          matrixAutoUpdate: false,
        });
        c.userData.crowd = true;
        crowds.set(key, c);
        scene.add(c);
      }
      c.count = all.length;
      all.forEach((m, i) => {
        c.setMatrixAt(i, m.matrixWorld);
        if (m.material.color) c.setColorAt(i, m.material.color);
        m.layers.mask = 0;
        away.push(m);
      });
      c.instanceMatrix.needsUpdate = true;
      if (c.instanceColor) c.instanceColor.needsUpdate = true;
    }
  };

  // the most that were made anew in a frame, and in how many frames there were about as many
  let anew = 0,
    anewAt = 0;
  // the heaviest frame there was, and what made it so
  let worst = { calls: 0, triangles: 0, clear: 0, frame: 0, top: "" };
  const count = (n: number) =>
      n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : Math.round(n).toLocaleString("en"),
    triangles = (g: THREE.BufferGeometry) =>
      (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;
  let there: THREE.Mesh[] = [];
  /** The shape most of the triangles are in, and how large it's seen. */
  const heaviest = (camera: THREE.PerspectiveCamera, high: number) => {
    const by = new Map<string, { m: THREE.Mesh; n: number; dots: number }>();
    for (const m of there) {
      const key = shape(m.geometry),
        b = by.get(key) ?? { m, n: 0, dots: 0 };
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      ball.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
      const far = Math.max(
        ball.center.distanceTo(at.setFromMatrixPosition(camera.matrixWorld)),
        1e-3,
      );
      b.n++;
      b.dots = Math.max(
        b.dots,
        (ball.radius / far / Math.tan((camera.fov * Math.PI) / 360)) * high,
      );
      by.set(key, b);
    }
    const all = [...by.values()],
      size = (b: (typeof all)[0]) => triangles(b.m.geometry) * b.n,
      { m, n, dots } = all.reduce((a, b) => (size(b) > size(a) ? b : a)),
      g = m.geometry as any,
      name = m.name || g.name || `<${g.type[0].toLowerCase()}${g.type.slice(1)}>`,
      args =
        g.parameters && !g.parameters.shapes && !g.parameters.path
          ? ` args={[${Object.values(g.parameters)
              .filter((v) => typeof v === "number")
              .slice(0, 4)
              .join(", ")}, …]}`
          : "";
    return `most are in ${name}${args}: ${count(triangles(g))} each, ${n} of them, ${count(dots)} dots across at the largest`;
  };

  return {
    /** What to do about a scene that's heavy, for who wrote it. Nothing, for one that isn't. */
    said(fps: number) {
      const { calls, triangles, clear, frame, top } = worst,
        when = `the heaviest frame, at ${(frame / fps).toFixed(2)} s,`;
      return [
        anew > 40 &&
          `${count(anew)} shapes and materials are made anew in ${anewAt > 1 ? "each of many frames" : "a frame"}: geometry={make()} beside a position that moves is made each time it moves. Make each once, outside what moves: const its = make()`,
        calls > 400 &&
          `${when} is ${count(calls)} separate draws${clear > calls / 4 ? `, ${count(clear)} of things that are see-through, which can't be drawn together` : ""}. Things with one shape and one material, whatever their colours, are drawn at once`,
        triangles > 3e6 && `${when} has ${count(triangles)} triangles. ${top.replace(/^m/, "M")}`,
      ].filter((s) => s !== false);
    },
    /** What was made anew as a frame was worked out. */
    made(n: number) {
      if (n > anew * 2) anewAt = 0;
      if (n > anew / 2) anewAt++;
      anew = Math.max(anew, n);
    },
    /** Once everything's in its place, before the frame is drawn. */
    before(info: THREE.WebGPURenderer["info"], camera: THREE.PerspectiveCamera) {
      info.reset();
      const lights: any[] = [],
        meshes: any[] = [];
      scene.traverseVisible((o: any) => {
        // a material a film makes itself is lit and mixed as one that's a tag
        for (const m of [o.material ?? []].flat())
          if (!m.outputNode) {
            m.outputNode = onPage;
            m.needsUpdate = true;
          }
        if (o.isLight) lights.push(o);
        else if (o.isMesh && !o.userData.surface && !o.userData.crowd) meshes.push(o);
      });
      there = meshes;
      if (!meshes.length) return;
      reflect(lights, meshes);
      shade(lights, meshes, camera);
      together(meshes);
      for (const c of crowds.values()) c.visible = c.count > 0;
    },
    /** Each thing is itself again, for what's pressed and what moves. */
    after({ render }: THREE.WebGPURenderer["info"], frame: number, camera: any, high: number) {
      for (const m of away.splice(0)) m.layers.mask = 1;
      if (render.drawCalls > worst.calls || render.triangles > worst.triangles * 1.1)
        worst = {
          calls: render.drawCalls,
          triangles: render.triangles,
          clear: there.filter((m: any) => m.material.transparent).length,
          frame,
          top: render.triangles > 3e6 ? heaviest(camera, high) : "",
        };
    },
  };
}

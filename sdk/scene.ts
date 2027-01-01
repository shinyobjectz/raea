// One Three.js scene for the whole film, written in Solid. A tag is a Three.js class, a page element (the outermost one
// becomes a surface in the scene), or <video>, <sound> and <effect>.
import { createRenderer } from "@solidjs/universal";
import * as THREE from "three/webgpu";
import { texture, uniform, vec4 } from "three/tsl";
import type { Controls, Foley } from "./foley";
import { type Clip, clip, lit } from "./footage";
import { isLetters, letters, written } from "./letters";
import { model, onPage } from "./model";
import type { Music } from "./music";
import { paint } from "./paint";
import { nodes, type Shaded } from "./shader";

export type Style = Record<string, string | number | undefined>;
/** Seconds into the file, how loud (every voice comes to one level first; footage is one unless `voice` is false), and for a surface where the picture is held: `position` in its overflow, `zoom` about `origin`. */
export type VideoProps = {
  src: string;
  start?: number;
  volume?: number;
  voice?: boolean;
  position?: [number, number];
  zoom?: number;
  origin?: [number, number];
  size?: [number, number];
  depth?: number;
  style?: Style;
} & Shaded;
/** A file, music() or foley(). `voice` brings it to the level of the other voices; <music> goes under them. */
export type SoundProps = Controls & {
  src: string | Music | Foley;
  start?: number;
  /** Place a point in the sound (after start) at a point since mounting.
   *  Both are samples at 48 kHz, as in raea cues. Omit accent for the first sample. */
  align?: { at: number; accent?: number };
  volume?: number;
  voice?: boolean;
  loop?: boolean /** for <Cut>: samples of the source from its first to its last, at a sample of the finished video, brought to a voice's level by how loud `whole` of it is */;
  stretch?: { at: number; from: number; to: number; whole: [number, number] };
};

export type El = {
  el: string;
  text?: string;
  props: any;
  children: El[];
  surface?: Surface;
  box?: number[];
};
export type Surface = {
  el: El;
  mesh: THREE.Mesh;
  opacity: any;
  stale: boolean;
  scale: number;
  box: number[];
  at: number[];
  clip?: Clip;
  texture?: THREE.DataTexture;
};
export type Heard = {
  props: SoundProps;
  from: number;
  volume: number[];
  controls?: Controls[];
  /** Frames already discarded in live playback. The original mount time stays fixed. */
  consumed?: number;
  kind: "voice" | "music" | "sound";
  ended?: boolean;
  sound?: Float32Array;
  even?: number;
};
/** A shader on the whole picture. */
export type Effect = { props: Shaded; effect: true; values?: ReturnType<typeof nodes>; n?: number };

/** The film being drawn. `dry` runs it for its cuts and sounds, painting nothing. */
export const world = {
  W: 0,
  H: 0,
  fps: 30,
  dry: false,
  frame: 0,
  depth: false,
  /** how many shapes and materials took another's place */
  anew: 0,
  /** whether a flat lamp has been in it, which Three.js needs tables for */
  panels: false,
  camera: undefined as THREE.PerspectiveCamera | undefined,
  surfaces: new Set<Surface>(),
  clips: new Set<Clip>(),
  sounds: new Set<Heard>(),
  effects: new Set<Effect>(),
  models: new Set<any>(),
  /** what looks at a place, and goes on looking as it's moved */
  looks: new Map<THREE.Object3D, any[]>(),
  ties: [] as {
    of: string;
    shown: { from: number; frames: number; text: string }[];
    lost?: string;
  }[],
  heard: [] as Heard[],
  filmed: [] as Clip[],
};
/** A length as CSS has it, in pixels: 540, "540px" or "50%" of all there is. */
export const pixels = (v: unknown, all: number) =>
  v === undefined || v === "auto"
    ? all
    : `${v}`.endsWith("%")
      ? (parseFloat(`${v}`) / 100) * all
      : parseFloat(`${v}`);
/** Hands a thing to what a film does with it, once there's room in it for as many as there are to be. */
export const ref: typeof refer = (fn, node) => {
  const held = holds.get(node),
    call = () => refer(fn, held ? held.object : node);
  if (held ? !held.object : node.isInstancedMesh && node.count === undefined) waits.set(node, call);
  else call();
};
/** What a surface does itself, so nothing is painted again for it. */
const own = new Set(["opacity", "scale", "rotate", "translate"]);
/** The surface an element is painted on: its outermost element's. */
const on = (el: El): Surface | undefined =>
  el.surface ?? (under.get(el)?.el ? on(under.get(el)) : undefined);
const changed = (el: El) => {
  const s = on(el);
  if (s) s.stale = true;
};
function surface(el: El): THREE.Object3D {
  const opacity = uniform(1),
    blend = {
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    };
  const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicNodeMaterial(blend as any),
    ),
    s: Surface = { el, mesh, opacity, stale: true, scale: 1, box: [], at: [] };
  mesh.visible = false;
  mesh.userData.surface = s;
  if (el.el === "video") {
    s.clip = clip(el.props, el.props.style ?? {});
    s.clip.show = (rgb) => {
      (mesh.material as any).outputNode = vec4(rgb, 1).mul(opacity);
      (mesh.material as any).needsUpdate = true;
    };
  }
  el.surface = s;
  world.surfaces.add(s);
  return mesh;
}
/** CSS names as CSS writes them, or as a script does. */
const styled = (s: any) =>
  s && Object.keys(s).some((k) => /^-?[a-z]+-/.test(k))
    ? Object.fromEntries(
        Object.entries(s).map(([k, v]) => [
          k.startsWith("--") ? k : k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()),
          v,
        ]),
      )
    : s;
/** What something in 3D was last made with. */
const begun = new WeakMap<object, any[]>();
/** What a `ref` does with things there isn't room for yet: how many there are is worked out just after. */
const waits = new WeakMap<object, () => void>();
/** Whether two lists say the same. A thing that's in both may have changed since, so that isn't known to be. */
const alike = (a: any, b: any): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((x, i) => alike(x, b[i]))
    : a && typeof a === "object"
      ? a !== b && a.constructor === b?.constructor && a.equals?.(b) === true
      : typeof a !== "function" && Object.is(a, b);
/** What a <primitive> puts in the scene: something a film made itself, with the tag's own properties. */
type Held = { object?: any; props: Record<string, any> };
const holds = new WeakMap<object, Held>();
function hold(node: any, held: Held, name: string, value: any) {
  if (name !== "object") {
    held.props[name] = value;
    if (held.object) set(held.object, name, value);
    return;
  }
  if (held.object?.isObject3D) node.remove(held.object);
  held.object = value;
  if (!value) return;
  for (const k in held.props) set(value, k, held.props[k]);
  if (value.isObject3D) node.add(value);
  else if (under.has(node)) put(under.get(node), value);
  ready(node);
}
/** There's now what a `ref` waited for. */
function ready(node: any) {
  waits.get(node)?.();
  waits.delete(node);
}
function set(node: any, name: string, value: any, was?: any) {
  const held = holds.get(node);
  if (held) return hold(node, held, name, value);
  if (name === "style") {
    value = styled(value);
    was = styled(was);
  }
  if (node.el) {
    node.props[name] = value;
    const same = (k: string) => value[k] === was?.[k] || (node.surface && own.has(k));
    if (/^on[A-Z]/.test(name)) return;
    if (name !== "style" ? !node.surface : !Object.keys({ ...was, ...value }).every(same))
      changed(node);
    return;
  }
  if (node.props) {
    node.props[name] = value;
    return;
  }
  if (node.posed && (name === "play" || name === "at")) {
    node.posed[name] = value;
    return;
  }
  if (name === "onClick" || name === "attach") {
    node.userData = { ...node.userData, [name]: value };
    return;
  }
  // what a component says is all worked out again when any of it moves, so a shape's `args` come again as they were
  if (name === "args" && was && alike(value, was)) return;
  if ((name === "geometry" || name === "material") && was && value !== was) world.anew++;
  // one of a part's own, as Three.js people write it: shadow-mapSize
  const [part, ...rest] = name.split("-");
  if (rest.length && node[part] && typeof node[part] === "object")
    return set(node[part], rest.join("-"), value);
  // a shape that's made another way is made again
  if (name === "args" && isLetters(node)) {
    letters(value, node);
    return;
  }
  if (name === "args" && node.isBufferGeometry) {
    node.dispose();
    node.copy(built(node.constructor, value));
    return;
  }
  // what else is made otherwise takes what that changes: a camera's angle, a light's strength, a mesh's shape and what it's of.
  // `args` with anything to work out in them come here too, just after it's made
  if (name === "args" && node.isColor) {
    node.set(...value);
    return;
  }
  if (name === "args" && (node.isObject3D || node.isFog || node.isFogExp2)) {
    const [old, made] = [begun.get(node) ?? [], value].map(
      (a: any[]) => new node.constructor(...a),
    );
    for (const k of ["geometry", "material"])
      if (value[k === "geometry" ? 0 : 1] && made[k] !== old[k]) node[k] = made[k];
    // how many there's room for is a mesh's own, with where each of them is
    if (node.isInstancedMesh && value[2] !== begun.get(node)?.[2]) {
      node.instanceMatrix = made.instanceMatrix;
      node.instanceColor = null;
    }
    for (const k of Object.keys(made))
      if (typeof made[k] === "number" && made[k] !== old[k] && k !== "id") node[k] = made[k];
      else if (made[k]?.isColor && !made[k].equals(old[k])) node[k].copy(made[k]);
    begun.set(node, value);
    node.updateProjectionMatrix?.();
    ready(node);
    return;
  }
  const now = node[name],
    // a texture's type is a number
    tag = `<${typeof node.type === "string" ? node.type : node.constructor.name}>`;
  if (now?.isColor) now.set(value);
  else if (name === "lookAt") world.looks.set(node, [value].flat());
  else if (typeof now === "function") now.apply(node, [value].flat());
  else if (now?.set && Array.isArray(value)) now.set(...value);
  else if (
    now?.copy &&
    ["isVector3", "isEuler", "isQuaternion"].some((k) => now[k] && (value as any)?.[k])
  )
    now.copy(value);
  else if (now?.setScalar && typeof value === "number") now.setScalar(value);
  else if (now === undefined && node.isLine) (node.drawn ??= {})[name] = value;
  // what can only be set, as needsUpdate, has nothing to read
  else if (now === undefined && !(name in node))
    throw new Error(
      `${tag} ${name === "args" ? "takes args only as they are at first: set a property" : `has no "${name}"`}`,
    );
  else if (now?.isVector3 || now?.isEuler || now?.isQuaternion)
    throw new Error(`${tag} ${name} is numbers, as [0, 1, 0], not ${JSON.stringify(value)}`);
  else node[name] = value;
}

const plans = new Map<any, Map<string, THREE.BufferGeometry>>();
/** A shape by what it's made with. A film may make its things again in every frame, and working a ball out takes far longer
 *  than a copy of the one there was. */
function built(Class: any, args: any[]) {
  if (args.some((a) => typeof a === "object" || typeof a === "function")) return new Class(...args);
  const its = plans.get(Class) ?? plans.set(Class, new Map()).get(Class)!,
    key = args.map((a) => `${typeof a} ${a}`).join();
  let plan = its.get(key);
  if (!plan) {
    if (its.size > 100) its.clear();
    its.set(key, (plan = new Class(...args) as THREE.BufferGeometry));
  }
  const copy = Object.setPrototypeOf(new THREE.BufferGeometry(), Class.prototype);
  copy.type = plan.type;
  return copy.copy(plan);
}

/** Drawings, which have some names in common with Three.js: a <path> is always one, and a <line> is once it's in an <svg>. */
const DRAWN = /^(svg|path)$/;
/** What's written as a class of Three.js's would be, or needs a browser, and so is no part of a page here. */
const NEITHER =
  /^(canvas|iframe|script|object|embed|(?!linearGradient|radialGradient|clipPath|textPath|fe[A-Z])[a-z]+[A-Z]\w*)$/;
const under = new WeakMap<any, any>();
const all = new WeakMap<any, any[]>();
const kids = (n: any): any[] =>
  n.el ? (all.get(n) ?? all.set(n, []).get(n)!) : ((n.userData ??= {}).kids ??= []);
/** What an element has to draw: not a <music> or a <sound> that's in it. */
const draws = (n: any) => {
  if (n.el) n.children = kids(n).filter((c) => c.el);
};
/** Puts what isn't a thing of its own where it belongs in what it's in, and says whether it was one. */
function put(parent: any, node: any) {
  const to = holds.get(parent)?.object ?? parent,
    // where it's told to go, as in react-three-fiber: background, attributes-position, material-1
    way = node.userData?.attach?.split("-") ?? (node.isFog || node.isFogExp2 ? ["fog"] : []),
    last = way.pop();
  if (last) {
    if (way[0] === "material" && !Array.isArray(to.material)) to.material = [];
    way.reduce((at: any, k: string) => at[k], to)[last] = node;
  } else if (node.isBufferGeometry) to.geometry = node;
  else if (node.isMaterial) to.material = node;
  else return false;
  return true;
}
/** Enters the film with everything it holds, from this frame. */
function enter(node: any) {
  if (node.clip) {
    world.clips.add(node.clip);
    node.clip.from = world.frame;
    if (world.dry) world.filmed.push(node.clip);
    node = { props: node.clip.props, sound: true };
  }
  if (node.pose) {
    node.since = world.frame;
    world.models.add(node);
  }
  if (node.effect) world.effects.add(node);
  if ((node.sound && (node.props.volume ?? 1) !== 0) || node.volume) {
    const h: Heard = {
      props: node.props,
      from: world.frame,
      volume: [],
      kind: (node.props.voice ?? !!node.sound) ? "voice" : node.music ? "music" : "sound",
    };
    node.heard = h;
    world.sounds.add(h);
    world.heard.push(h);
  }
}
const quiet = (h: Heard) => {
  h.ended = true;
  world.sounds.delete(h);
};
function leave(node: any) {
  for (const k of kids(node)) leave(k);
  const c: Clip | undefined = node.clip ?? node.surface?.clip;
  if (c) {
    world.clips.delete(c);
    for (const h of world.sounds) if (h.props === c.props) quiet(h);
  }
  if (node.pose) {
    world.models.delete(node);
    return;
  }
  if (node.effect) world.effects.delete(node);
  world.looks.delete(node);
  if (node.heard) quiet(node.heard);
  if (node.surface) {
    world.surfaces.delete(node.surface);
    node.surface.texture?.dispose();
    node.surface.mesh.material.dispose();
  } else if (node.isMaterial || node.isBufferGeometry) node.dispose();
}

export const {
  render,
  effect,
  memo,
  createComponent,
  createElement,
  createTextNode,
  insertNode,
  insert,
  spread,
  setProp,
  mergeProps,
  applyRef,
  ref: refer,
} = createRenderer<any>({
  createElement(tag, { args = [], children, ...props }: any = {}) {
    if (tag === "sound" || tag === "music") return { props, volume: true, music: tag === "music" };
    if (tag === "effect") return { props, effect: true };
    if (tag === "model") {
      const { src, play, at, ...rest } = props,
        node = model({ src });
      node.posed = { play, at };
      for (const k in rest) set(node, k, rest[k]);
      return node;
    }
    if (tag === "textGeometry") {
      const node = letters(args);
      for (const k in props) set(node, k, props[k]);
      return node;
    }
    if (tag === "primitive") {
      const node = new THREE.Group();
      holds.set(node, { props: {} });
      for (const k in props) set(node, k, props[k]);
      return node;
    }
    const name = tag[0].toUpperCase() + tag.slice(1),
      Class =
        tag !== "video" &&
        !DRAWN.test(tag) &&
        ((THREE as any)[name.replace(/Material$/, "NodeMaterial")] ?? (THREE as any)[name]);
    if (!Class && NEITHER.test(tag))
      throw new Error(
        `there's no <${tag}>: a tag is a page element, or a class of Three.js with a small first letter. Anything else that's made in code goes in as <primitive object={it} />`,
      );
    if (!Class)
      return {
        el: tag,
        props: { ...props, ...(props.style && { style: styled(props.style) }) },
        children: [],
      };
    const node =
      Class.prototype.isBufferGeometry || Class.prototype instanceof THREE.BufferGeometry
        ? built(Class, args)
        : new Class(...args);
    begun.set(node, args);
    if (node.isMaterial) node.outputNode = onPage;
    for (const k in props) set(node, k, props[k]);
    return node;
  },
  createTextNode: (t) => ({ el: "#", text: `${t}`, props: {}, children: [] }),
  replaceText(n, t) {
    n.text = `${t}`;
    changed(n);
  },
  isTextNode: (n) => n.text !== undefined,
  setProperty: set,
  insertNode(parent, node, before) {
    const list = kids(parent);
    list.splice(before ? list.indexOf(before) : list.length, 0, node);
    under.set(node, parent);
    if (parent.el && node.isLine)
      Object.assign(node, { el: "line", props: node.drawn ?? {}, children: [] });
    if (parent.el && node.el === "video")
      throw new Error(
        `footage is in a <${parent.el}>: <Cut> and <video> go beside page elements, and not in them, as in <><Cut /><${parent.el}>…</${parent.el}></>`,
      );
    draws(parent);
    if (node.props && !node.el) return enter(node);
    const its = holds.get(node)?.object;
    if (its && !its.isObject3D) put(parent, its);
    else if (put(parent, node)) return;
    else if (node.el === "video" && parent.isMaterial) {
      node.clip = clip(node.props);
      node.clip.show = (rgb: any) => {
        parent.colorNode = lit(rgb);
        parent.needsUpdate = true;
      };
      enter(node);
    } else if (!node.el) {
      if (parent.el)
        throw new Error(
          `<${node.type}> is in a <${parent.el}>: 3D goes beside page elements, and not in them`,
        );
      parent.add(node);
      world.depth ||= !!node.isObject3D;
      world.panels ||= !!node.isRectAreaLight;
      if (node.pose) enter(node);
    } else if (!parent.el) {
      if (node.text?.trim() === "") return;
      parent.add(surface(node));
      if (node.surface.clip) enter({ clip: node.surface.clip });
    } else changed(parent);
  },
  removeNode(parent, node) {
    kids(parent).splice(kids(parent).indexOf(node), 1);
    draws(parent);
    under.delete(node);
    leave(node);
    if (node.surface) parent.remove(node.surface.mesh);
    else if (node.isObject3D) parent.remove(node);
    else if (parent.el) changed(parent);
  },
  getParentNode: (n) => under.get(n),
  getFirstChild: (n) => kids(n)[0],
  getNextSibling: (n) => {
    const l = under.has(n) ? kids(under.get(n)) : [];
    return l[l.indexOf(n) + 1];
  },
});

/** What the frame hears and what its effects are at. */
export function listen() {
  for (const h of world.sounds) {
    const { drive, space, volume } = h.props;
    if (drive || space)
      (h.controls ??= [])[h.volume.length] = {
        drive: drive && { ...drive },
        space: space && { ...space },
      };
    h.volume.push(volume ?? 1);
  }
  for (const l of world.effects) (l.values ??= nodes(l.props.values)).set(l.props.values);
  for (const m of world.models) m.pose(m.posed, (world.frame - m.since) / world.fps);
  for (const [o, at] of world.looks) (o.lookAt as any)(...at);
}

const pair = (v: any, or: number): [number, number] => {
  const [a, b = a] = `${v ?? or}`.split(" ").map(parseFloat);
  return [a, b];
};
/** How large a surface is painted, to be sharp at the largest it has been shown. One that has grown is painted again. */
export function sharp(s: Surface) {
  const zoom = s.clip ? 1 : Math.ceil(Math.max(...pair(s.el.props.style?.scale, 1)) * 2) / 2;
  if (Math.min(zoom, 4) <= s.scale) return;
  s.scale = Math.min(zoom, 4);
  s.stale = true;
}
/** Paints what changed. */
export const repaint = () =>
  Promise.all([
    written(),
    ...[...world.surfaces].map(async (s) => {
      sharp(s);
      if (!s.stale) return;
      s.stale = false;
      const { box, at, pixels, width, height } = await paint(s.el, s.scale, !s.clip);
      s.box = box;
      s.at = at;
      if (!pixels) return;
      if (s.texture?.image.width === width && s.texture!.image.height === height)
        (s.texture!.image as any).data = pixels;
      else {
        s.texture?.dispose();
        s.texture = new THREE.DataTexture(pixels, width, height);
        s.texture.minFilter = s.texture.magFilter = THREE.LinearFilter;
        s.texture.flipY = true;
        const material = s.mesh.material as any;
        material.outputNode = texture(s.texture).mul(s.opacity);
        material.needsUpdate = true;
      }
      s.texture!.needsUpdate = true;
    }),
  ]);
/** Puts every surface before the camera, as many pixels large as its page says and `depth` away. One without a depth is in
 *  front of the 3D written before it and behind the 3D written after it. */
export function place(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  camera.updateMatrixWorld();
  const { W, H } = world,
    written = kids(scene),
    first = written.findIndex((n) => n.isObject3D && !n.isLight && !n.isCamera);
  for (const s of world.surfaces) {
    const st: Style = s.el.props.style ?? {},
      [sx, sy] = pair(st.scale, 1),
      [dx, dy] = st.translate ? pair(st.translate, 0) : [0, 0],
      turn = (parseFloat(`${st.rotate ?? 0}`) * Math.PI) / 180;
    const material = s.mesh.material as any;
    const alpha = Number(st.opacity ?? 1);
    s.opacity.value = alpha;
    if (!(s.mesh.visible = alpha > 0 && s.at.length > 0)) continue;
    // about the middle of the element, not of its ink
    const at = written.indexOf(s.el),
      over = s.el.props.depth === undefined && (first < 0 || at > first),
      [bx, by, bw, bh] = s.box,
      [x, y, w, h] = s.at;
    const cx = bx + bw / 2 + dx,
      cy = by + bh / 2 + dy,
      ox = (x + w / 2 - bx - bw / 2) * sx,
      oy = (y + h / 2 - by - bh / 2) * sy;
    const px = cx + ox * Math.cos(turn) - oy * Math.sin(turn),
      py = cy + ox * Math.sin(turn) + oy * Math.cos(turn);
    const d = s.el.props.depth ?? (over ? camera.near * 2 : camera.far * 0.99),
      k = (2 * d * Math.tan((camera.fov * Math.PI) / 360)) / H;
    s.mesh.position.set((px - W / 2) * k, (H / 2 - py) * k, -d).applyMatrix4(camera.matrixWorld);
    s.mesh.quaternion
      .setFromRotationMatrix(camera.matrixWorld)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -turn));
    s.mesh.scale.set(w * sx * k, h * sy * k, 1);
    s.mesh.renderOrder = at;
    material.depthTest = !over;
  }
}

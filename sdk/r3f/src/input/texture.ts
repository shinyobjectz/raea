// A three.js texture as the picture raea loads: its src (an <img>'s, a loader's url) when it came from a file, a PNG
// data URL when its pixels were made in code (a DataTexture, a canvas). raea's engine loads pictures itself, so in a
// native render, where there's no DOM to load an <img> into, three's ImageLoader is stood in for by one that hands
// back the url (with the picture's size unknown) and the engine loads that file.
import * as THREE from "three";
import { fromBase64, pngUrl } from "@raea/ui/bytes";
import { gpuTargetOf, imageOf, onGpu, targetPixels } from "./targets";

const urls = new WeakMap<object, string>();

// a picture three loads from an http(s) URL (drei's <Clouds> fetches its cloud.png from a CDN): raea's engine reads paths,
// so the URL is fetched once through raea's cache and the cached file is the source (docs/r3f.feature R3F16). With no host
// to fetch with (a test, a browser) the URL itself.
const remote = new Map<string, string | undefined>();
function fetched(src: string): string | undefined {
  if (!/^https?:\/\//i.test(src) || typeof (globalThis as { __raea_call?: unknown }).__raea_call !== "function") return src;
  if (!remote.has(src)) {
    let path: string | undefined;
    try {
      path = native<{ path: string }>("asset.load", { path: src })?.path;
    } catch (e) {
      console.warn(`raea/r3f: texture ${src} couldn't be fetched (${(e as Error).message ?? e}): drawn without it`);
    }
    remote.set(src, path);
  }
  return remote.get(src);
}

/** three's ImageLoader without a DOM: the image is a stand-in carrying its url (raea loads the file) */
export function standInImages() {
  const doc = (globalThis as { document?: { createElementNS?: unknown } }).document;
  if (doc && typeof doc.createElementNS === "function") return;
  const load = function (this: THREE.ImageLoader, url: string, onLoad?: (img: HTMLImageElement) => void) {
    const src = this.manager.resolveURL((this.path ?? "") + url);
    const img = { src: fetched(src) ?? src, width: 1, height: 1, naturalWidth: 1, naturalHeight: 1, complete: true } as unknown as HTMLImageElement;
    urls.set(img, fetched(src) ?? src);
    this.manager.itemStart(src);
    // at once: raea reads a frame's scene in the same turn its components render, so a picture handed over later
    // is missing from the frame (lettra's atlas, any TextureLoader.load). A callback that reads the variable its own
    // load is assigned to can't run yet: it runs once the load has returned.
    try {
      onLoad?.(img);
      this.manager.itemEnd(src);
    } catch (e) {
      if (!(e instanceof ReferenceError)) throw e;
      queueMicrotask(() => {
        onLoad?.(img);
        this.manager.itemEnd(src);
      });
    }
    return img;
  };
  THREE.ImageLoader.prototype.load = load as unknown as THREE.ImageLoader["load"];
  standInFiles();
}

/** a raea native call, where the host has them (a render, a play) */
function native<T>(name: string, args: unknown): T | undefined {
  const call = (globalThis as { __raea_call?: (n: string, a: string) => string | undefined }).__raea_call;
  if (typeof call !== "function") return undefined;
  const out = call(name, JSON.stringify(args));
  if (typeof out !== "string") return undefined;
  const v = JSON.parse(out) as T | { error: string };
  if (v && typeof v === "object" && "error" in v && typeof (v as { error: unknown }).error === "string") throw new Error((v as { error: string }).error);
  return v as T;
}

/** onLoad now (raea reads the frame's scene in this turn), or once the load has returned when it reads that load */
function settle(run: () => void) {
  try {
    run();
  } catch (e) {
    if (!(e instanceof ReferenceError)) throw e;
    queueMicrotask(run);
  }
}

/**
 * three's file loads where the engine has no fetch (a native render's JS thread): FileLoader reads the file (a path,
 * or an http(s) URL through raea's cache) by the host's `asset.read`, so a glTF (useGLTF), a font or a JSON is parsed
 * in this turn; a DataTextureLoader's (HDR, EXR: drei's <Environment>) texture is a stand-in carrying the cached
 * file's path, which raea's engine loads itself (lights.ts reads it as <Environment src>).
 */
function standInFiles() {
  if (typeof (globalThis as { Request?: unknown }).Request === "function") return;
  if (typeof (globalThis as { __raea_call?: unknown }).__raea_call !== "function") return;
  const fileLoad = function (this: THREE.FileLoader, url: string, onLoad?: (data: unknown) => void, _onProgress?: unknown, onError?: (e: unknown) => void) {
    const src = this.manager.resolveURL((this.path ?? "") + url);
    this.manager.itemStart(src);
    let data: unknown;
    try {
      if (src.startsWith("data:")) {
        const [head, body] = [src.slice(5, src.indexOf(",")), src.slice(src.indexOf(",") + 1)];
        const raw = head.endsWith(";base64") ? fromBase64(body) : new TextEncoder().encode(decodeURIComponent(body));
        data = raw;
      } else {
        const got = native<{ base64: string }>("asset.read", { path: src });
        if (!got) throw new Error(`${src}: the host can't read files`);
        data = fromBase64(got.base64);
      }
      const bytes = data as Uint8Array;
      const type = this.responseType;
      if (type === "arraybuffer") data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      else if (type === "json") data = JSON.parse(new TextDecoder().decode(bytes));
      else if (type === "blob") data = new Blob([bytes as BlobPart]);
      else data = new TextDecoder().decode(bytes);
    } catch (e) {
      settle(() => {
        onError?.(e);
        this.manager.itemError(src);
        this.manager.itemEnd(src);
      });
      return;
    }
    settle(() => {
      onLoad?.(data);
      this.manager.itemEnd(src);
    });
  };
  THREE.FileLoader.prototype.load = fileLoad as unknown as THREE.FileLoader["load"];

  const dataLoad = function (this: THREE.DataTextureLoader, url: string, onLoad?: (t: THREE.DataTexture, d: unknown) => void, _onProgress?: unknown, onError?: (e: unknown) => void) {
    const src = this.manager.resolveURL((this.path ?? "") + url);
    const texture = new THREE.DataTexture(new Float32Array([0.5, 0.5, 0.5, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    this.manager.itemStart(src);
    try {
      // the cached file when it's a URL (raea's engine reads paths); the file as found when it's a path
      const got = native<{ path: string }>("asset.load", { path: src });
      texture.userData.src = got?.path ?? src;
    } catch (e) {
      settle(() => {
        onError?.(e);
        this.manager.itemError(src);
        this.manager.itemEnd(src);
      });
      return texture;
    }
    texture.colorSpace = THREE.LinearSRGBColorSpace;
    texture.needsUpdate = true;
    settle(() => {
      onLoad?.(texture, { width: 1, height: 1 });
      this.manager.itemEnd(src);
    });
    return texture;
  };
  THREE.DataTextureLoader.prototype.load = dataLoad as unknown as THREE.DataTextureLoader["load"];
}

/** a DataTexture's pixels as RGBA bytes in its own row order: its first row is the image's top, where Bevy's v 0 is,
 *  as three's v 0 is its first row unflipped; a flipY one is read with v turned over (flipsY), as three turns it over */
function bytesOf(t: THREE.DataTexture): Uint8Array | undefined {
  const { data, width, height } = t.image as { data: ArrayLike<number> | null; width: number; height: number };
  if (!data || !width || !height) return undefined;
  const per = t.format === THREE.RGBAFormat ? 4 : t.format === THREE.RGFormat ? 2 : t.format === THREE.RedFormat ? 1 : 0;
  if (!per) return undefined;
  const float = t.type === THREE.FloatType || t.type === THREE.HalfFloatType;
  const half = t.type === THREE.HalfFloatType;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * per, o = i / per * 4;
      for (let c = 0; c < 4; c++) {
        let v = c < per ? Number(data[i + c]) : c === 3 ? (float ? 1 : 255) : per === 1 ? Number(data[i]) : 0;
        if (half && c < per) v = THREE.DataUtils.fromHalfFloat(v);
        out[o + c] = float ? Math.round(Math.min(1, Math.max(0, v)) * 255) : v;
      }
    }
  }
  return out;
}

/** a texture's picture for raea, or undefined when it has none raea can load (a render target, a video) */
export function srcOf(t: THREE.Texture | null | undefined): string | undefined {
  if (!t) return undefined;
  // a render target the app drew into with a pass raea does on the CPU (targets.ts): its picture now
  const drawn = targetPixels(t);
  if (drawn) {
    const bytes = new Uint8Array(drawn.w * drawn.h * 4);
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, drawn.data[i])) * 255);
    // row 0 at v = 0: a target isn't flipped in y (its uvs reach raea as three gives them), so it's the PNG's top row
    return pngUrl(drawn.w, drawn.h, bytes);
  }
  // a render target raea's engine draws into (passes.ts, R3F23): the image its camera draws
  const rt = gpuTargetOf(t);
  if (rt) return imageOf(rt);
  const given = t.userData?.src;
  if (typeof given === "string") return given;
  const img = t.image as { src?: string; toDataURL?: () => string; data?: unknown } | undefined;
  if (!img) return undefined;
  if (urls.has(img)) return urls.get(img);
  if (typeof img.src === "string" && img.src !== "") return fetched(img.src);
  if (typeof img.toDataURL === "function") {
    const s = img.toDataURL();
    urls.set(img, s);
    return s;
  }
  if ((t as THREE.DataTexture).isDataTexture) {
    const bytes = bytesOf(t as THREE.DataTexture);
    if (!bytes) return undefined;
    const { width, height } = t.image as { width: number; height: number };
    const s = pngUrl(width, height, bytes);
    urls.set(img, s);
    return s;
  }
  return undefined;
}

/** whether `t` counts v from the bottom of its picture, as three's flipY picture does and a render target raea draws
 *  on the GPU does (Bevy's image counts rows from the top, three's target from the bottom): a mesh reading it has its v
 *  turned over (scene.ts), a shader's samples of it too (shader.ts, tsl.ts) */
export function flipsY(t: THREE.Texture): boolean {
  return t.flipY || onGpu(t);
}

/** a texture's repeat and offset, rotation, wrap and filter as raea's material props */
export function placementOf(t: THREE.Texture): { repeat?: [number, number]; uvTransform?: { offset?: [number, number]; rotation?: number; scale?: [number, number] }; sampler?: Record<string, unknown> } {
  const out: ReturnType<typeof placementOf> = {};
  const moved = t.offset.x !== 0 || t.offset.y !== 0 || t.rotation !== 0;
  if (moved) out.uvTransform = { offset: [t.offset.x, t.offset.y], rotation: t.rotation, scale: [t.repeat.x, t.repeat.y] };
  else if (t.repeat.x !== 1 || t.repeat.y !== 1) out.repeat = [t.repeat.x, t.repeat.y];
  const wrap = (w: number) => (w === THREE.RepeatWrapping ? "repeat" : w === THREE.MirroredRepeatWrapping ? "mirror" : "clamp");
  const nearest = t.magFilter === THREE.NearestFilter;
  const wrapS = wrap(t.wrapS), wrapT = wrap(t.wrapT);
  if (nearest || wrapS !== "clamp" || wrapT !== "clamp" || t.anisotropy > 1) {
    out.sampler = { filter: nearest ? "nearest" : "linear", wrap: wrapS === wrapT ? wrapS : [wrapS, wrapT], ...(t.anisotropy > 1 ? { anisotropy: t.anisotropy } : {}) };
  }
  return out;
}

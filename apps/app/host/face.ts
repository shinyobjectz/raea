// A face retouched by this computer's own Vision and Core Image, through JavaScript for Automation (raea
// docs/timeline.feature TL7n, CapCut's Retouch): nothing to build or download. Each frame's faces are found with
// their landmarks (VNDetectFaceLandmarksRequest, run as a sequence), and on each the skin is smoothed where it is flat
// and brightened (a mask of the face less its eyes, brows and lips, feathered), its eyes made bigger (a bump at each)
// and its cheeks and jaw drawn in (a warp toward the face's middle, most at the jaw). Each frame is written as a PNG.
import { execFile } from "node:child_process"
import { said } from "./vision.ts"

/** How much of each, 0 (none) to 1 (CapCut's 100). */
export interface Retouch {
  smooth: number
  brighten: number
  slim: number
  eyes: number
}

/** The JXA: argv is the job's JSON file ({ frames: [[in.png, out.png], ...], smooth, brighten, slim, eyes }); it
 *  prints how many it wrote and how many faces it found, and a frame with none is written as it was. */
export const RETOUCH_JXA = String.raw`
ObjC.import('Foundation'); ObjC.import('Vision'); ObjC.import('CoreImage'); ObjC.import('AppKit')
function b64(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const out = []
  let buf = 0, bits = 0
  for (const ch of s) {
    const v = A.indexOf(ch)
    if (v < 0) continue
    buf = ((buf << 6) | v) & 0xffffff
    bits += 6
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255) }
  }
  return new Uint8Array(out)
}
// a landmark region's points, shares of the face's box: read from its archive, since its C array of points can't be
// reached from here (they are float pairs, 8 bytes a point)
function points(region) {
  if (!region || region.isNil()) return []
  const n = Number(region.pointCount)
  const plist = $.NSPropertyListSerialization.propertyListWithDataOptionsFormatError($.NSKeyedArchiver.archivedDataWithRootObjectRequiringSecureCodingError(region, false, null), 0, null, null)
  const objs = plist.objectForKey('$objects')
  for (let i = 0; i < Number(objs.count); i++) {
    const o = objs.objectAtIndex(i)
    if (ObjC.unwrap(o.className).includes('Data') && Number(o.length) === n * 8) {
      const f = new Float32Array(b64(ObjC.unwrap(o.base64EncodedStringWithOptions(0))).buffer)
      return Array.from({ length: n }, (_, k) => [f[2 * k], f[2 * k + 1]])
    }
  }
  return []
}
function filter(name, kv) {
  const f = $.CIFilter.filterWithName(name)
  for (const [k, v] of Object.entries(kv)) f.setValueForKey(v, k)
  return f.outputImage
}
function grey(img, k) { return filter('CIColorMatrix', { inputImage: img, inputRVector: $.CIVector.vectorWithXYZW(k, 0, 0, 0), inputGVector: $.CIVector.vectorWithXYZW(k, 0, 0, 0), inputBVector: $.CIVector.vectorWithXYZW(k, 0, 0, 0) }) }
function times(a, b) { return filter('CIMultiplyCompositing', { inputImage: a, inputBackgroundImage: b }) }
// polygons filled white (or black) on black, the frame's size; points in px from the bottom left
function shapes(W, H, fills) {
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, W, H, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0)
  $.NSGraphicsContext.saveGraphicsState
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep))
  $.NSColor.blackColor.setFill
  $.NSBezierPath.fillRect($.NSMakeRect(0, 0, W, H))
  for (const [pts, white] of fills) {
    if (pts.length < 3) continue
    ;(white ? $.NSColor.whiteColor : $.NSColor.blackColor).setFill
    const p = $.NSBezierPath.bezierPath
    pts.forEach(([x, y], i) => (i ? p.lineToPoint($.NSMakePoint(x, y)) : p.moveToPoint($.NSMakePoint(x, y))))
    p.closePath
    p.fill
  }
  $.NSGraphicsContext.restoreGraphicsState
  // through its data: an image read straight from a bitmap comes out blank from any render with a warp kernel in it
  return $.CIImage.imageWithData(rep.TIFFRepresentation)
}
// an ellipse round a feature's points: kw times as wide, kh times as tall but at least 'least'
function around(pts, kw, kh, least) {
  if (!pts.length) return []
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const w = ((Math.max(...xs) - Math.min(...xs)) * kw) / 2, h = Math.max(((Math.max(...ys) - Math.min(...ys)) * kh) / 2, least)
  return Array.from({ length: 20 }, (_, k) => [cx + Math.cos((k / 20) * 2 * Math.PI) * w, cy + Math.sin((k / 20) * 2 * Math.PI) * h])
}
// each point samples from further out across the centre line by k times its distance, falling off over the ellipse
const SLIM = $.CIWarpKernel.kernelWithString('kernel vec2 slim(vec2 c, vec2 r, float k) { vec2 d = destCoord() - c; vec2 q = d / r; float f = clamp(1.0 - dot(q, q), 0.0, 1.0); f = f * f * (3.0 - 2.0 * f); return vec2(destCoord().x + d.x * k * f, destCoord().y); }')
function face(img, f, W, H, E, job) {
  const bb = f.boundingBox
  const bx = bb.origin.x * W, by = bb.origin.y * H, bw = bb.size.width * W, bh = bb.size.height * H
  const px = (r) => points(r).map(([x, y]) => [bx + x * bw, by + y * bh])
  const lm = f.landmarks
  if (!lm || lm.isNil()) return img
  const jaw = px(lm.faceContour), le = px(lm.leftEye), re = px(lm.rightEye), lb = px(lm.leftEyebrow), rb = px(lm.rightEyebrow), lips = px(lm.outerLips)
  if (jaw.length < 3) return img
  if (job.smooth > 0 || job.brighten > 0) {
    // the skin: the jaw's line, closed by an arc over the forehead a fifth of the face above the brows, less the
    // eyes, brows and lips
    const a = jaw[0], z = jaw[jaw.length - 1]
    const mx = (a[0] + z[0]) / 2, my = (a[1] + z[1]) / 2, half = Math.hypot(z[0] - a[0], z[1] - a[1]) / 2 || 1
    const ex = (a[0] - z[0]) / (2 * half), ey = (a[1] - z[1]) / (2 * half)
    const brows = [...lb, ...rb]
    const bcx = brows.reduce((s, p) => s + p[0], 0) / (brows.length || 1), bcy = brows.reduce((s, p) => s + p[1], 0) / (brows.length || 1)
    let nx = -ey, ny = ex
    if (brows.length && nx * (bcx - mx) + ny * (bcy - my) < 0) (nx = -nx), (ny = -ny)
    const reach = Math.max(0, ...brows.map((p) => (p[0] - mx) * nx + (p[1] - my) * ny)) + bh * 0.2
    const arc = Array.from({ length: 24 }, (_, k) => {
      const t = Math.PI * (k / 23), u = -Math.cos(t) * half, v = Math.sin(t) * reach
      return [mx + u * ex + v * nx, my + u * ey + v * ny]
    })
    const skin = shapes(W, H, [[[...jaw, ...arc], true], [around(le, 1.3, 1.6, bh * 0.035), false], [around(re, 1.3, 1.6, bh * 0.035), false], [around(lb, 1.15, 1.8, bh * 0.03), false], [around(rb, 1.15, 1.8, bh * 0.03), false], [around(lips, 1.2, 1.4, bh * 0.04), false]])
    const feathered = filter('CIGaussianBlur', { inputImage: skin.imageByClampingToExtent, inputRadius: $(bw * 0.025) }).imageByCroppingToRect(E)
    if (job.smooth > 0) {
      const blurred = filter('CIGaussianBlur', { inputImage: img.imageByClampingToExtent, inputRadius: $(bw * 0.012) }).imageByCroppingToRect(E)
      // flat where it differs little from its blur: its edges (a nostril, a lash line) kept sharp
      const diff = filter('CIDifferenceBlendMode', { inputImage: img, inputBackgroundImage: blurred })
      const flat = filter('CIColorInvert', { inputImage: filter('CIColorClamp', { inputImage: grey(diff, 7), inputMinComponents: $.CIVector.vectorWithXYZW(0, 0, 0, 1), inputMaxComponents: $.CIVector.vectorWithXYZW(1, 1, 1, 1) }) })
      const soft = filter('CIDissolveTransition', { inputImage: img, inputTargetImage: blurred, inputTime: $(0.8) })
      img = filter('CIBlendWithMask', { inputImage: soft, inputBackgroundImage: img, inputMaskImage: grey(times(feathered, flat), job.smooth) })
    }
    if (job.brighten > 0) {
      const lit = filter('CIExposureAdjust', { inputImage: img, inputEV: $(0.55 * job.brighten) })
      img = filter('CIBlendWithMask', { inputImage: lit, inputBackgroundImage: img, inputMaskImage: feathered })
    }
  }
  if (job.eyes > 0)
    for (const e of [le, re]) {
      if (!e.length) continue
      const xs = e.map((p) => p[0]), ys = e.map((p) => p[1])
      const c = $.CIVector.vectorWithXY(xs.reduce((s, v) => s + v, 0) / xs.length, ys.reduce((s, v) => s + v, 0) / ys.length)
      img = filter('CIBumpDistortion', { inputImage: img, inputCenter: c, inputRadius: $((Math.max(...xs) - Math.min(...xs)) * 2.2), inputScale: $(0.22 * job.eyes) }).imageByCroppingToRect(E)
    }
  if (job.slim > 0) {
    const cx = jaw.reduce((s, p) => s + p[0], 0) / jaw.length, cy = jaw.reduce((s, p) => s + p[1], 0) / jaw.length
    // what is under the warp made pixels first and read back through its data: written out, a render with a blur
    // under a warp whose region callback is JavaScript comes back without the blur's branch (the skin's mask)
    const made = $.CIImage.imageWithData($.NSBitmapImageRep.alloc.initWithCIImage(img.imageByCroppingToRect(E)).TIFFRepresentation)
    img = SLIM.applyWithExtentRoiCallbackInputImageArguments(E, (i, r) => $.CGRectInset(r, -bw * 0.2, -2), made.imageByClampingToExtent, $([$.CIVector.vectorWithXY(cx, cy), $.CIVector.vectorWithXY(bw * 0.8, bh * 0.6), $(0.16 * job.slim)])).imageByCroppingToRect(E)
  }
  return img
}
function run(argv) {
  const job = JSON.parse(ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null)))
  const seq = $.VNSequenceRequestHandler.alloc.init
  const req = $.VNDetectFaceLandmarksRequest.alloc.init
  let wrote = 0, faces = 0
  for (const [from, to] of job.frames) {
    const url = $.NSURL.fileURLWithPath(from)
    const src = $.CIImage.imageWithContentsOfURL(url)
    const E = src.extent, W = E.size.width, H = E.size.height
    let img = src
    if (seq.performRequestsOnImageURLError($([req]), url, null)) {
      const n = Math.min(4, Number(req.results.count))
      for (let i = 0; i < n; i++) img = face(img, req.results.objectAtIndex(i), W, H, E, job)
      faces += n
    }
    $.NSBitmapImageRep.alloc.initWithCIImage(img.imageByCroppingToRect(E)).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(to, true)
    wrote++
  }
  return wrote + ' ' + faces
}
`

/** Each frame retouched and written (`frames`: [picture, retouched] PNG paths), in one run; how many it wrote and
 *  the faces it found in them. */
export function retouchFrames(job: string): Promise<{ wrote: number; faces: number }> {
  if (process.platform !== "darwin") return Promise.reject(new Error("Retouch is made by Apple's Vision and Core Image, so on a Mac"))
  return new Promise((ok, fail) => {
    const p = execFile("osascript", ["-l", "JavaScript", "-", job], { maxBuffer: 1 << 20 }, (err, out, errOut) => {
      if (err) return fail(new Error(`Retouch: ${said(String(errOut || err))}`))
      const [wrote, faces] = String(out).trim().split(/\s+/).map(Number)
      ok({ wrote: wrote || 0, faces: faces || 0 })
    })
    p.stdin?.end(RETOUCH_JXA)
  })
}

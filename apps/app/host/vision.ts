// Apple's Vision on this Mac, through JavaScript for Automation (osascript's ObjC bridge): nothing to build or
// download, on every Mac raea runs on. Used for a clip's auto cutout (raea docs/timeline.feature TL7l): a person's
// matte (VNGeneratePersonSegmentationRequest, macOS 12, run as a sequence so it holds steady from frame to frame) or
// the picture's subject (VNGenerateForegroundInstanceMaskRequest, macOS 14), each frame's written as a PNG whose
// alpha is the matte.
import { execFile } from "node:child_process"

export type MatteKind = "person" | "subject" | "brushed"

/** The JXA: argv is the job's JSON file ({ kind, frames: [[in.png, out.png], ...] }); it prints how many it wrote,
 *  and each frame Vision found nothing in is written clear. */
export const MATTE_JXA = String.raw`
ObjC.import('Foundation'); ObjC.import('Vision'); ObjC.import('CoreImage'); ObjC.import('AppKit')
function run(argv) {
  const text = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null)
  const job = JSON.parse(ObjC.unwrap(text))
  const person = job.kind !== 'subject'
  if (!person && typeof $.VNGenerateForegroundInstanceMaskRequest !== 'function') throw new Error('a subject cutout needs macOS 14')
  const seq = $.VNSequenceRequestHandler.alloc.init
  let req
  if (person) {
    req = $.VNGeneratePersonSegmentationRequest.alloc.init
    req.qualityLevel = 0
  } else req = $.VNGenerateForegroundInstanceMaskRequest.alloc.init
  let wrote = 0
  for (const [from, to] of job.frames) {
    const url = $.NSURL.fileURLWithPath(from)
    let ci = null
    if (person) {
      if (seq.performRequestsOnImageURLError($([req]), url, null)) {
        const r = req.results.firstObject
        if (!r.isNil()) ci = $.CIImage.imageWithCVPixelBuffer(r.pixelBuffer)
      }
    } else {
      const h = $.VNImageRequestHandler.alloc.initWithURLOptions(url, $({}))
      if (h.performRequestsError($([req]), null)) {
        const r = req.results.firstObject
        if (!r.isNil()) {
          // (a pixel buffer comes back bare, not as an object)
          const pb = r.generateScaledMaskForImageForInstancesFromRequestHandlerError(r.allInstances, h, null)
          if (pb) ci = $.CIImage.imageWithCVPixelBuffer(pb)
        }
      }
    }
    const src = $.CIImage.imageWithContentsOfURL(url)
    const W = src.extent.size.width, H = src.extent.size.height
    if (ci === null) {
      // nothing found: a clear frame, the size of the picture
      ci = $.CIImage.imageWithColor($.CIColor.colorWithRedGreenBlueAlpha(0, 0, 0, 1)).imageByCroppingToRect(src.extent)
    } else if (ci.extent.size.width !== W || ci.extent.size.height !== H) {
      // the matte at the picture's own size (a person's comes at Vision's, in its own shape)
      const sy = H / ci.extent.size.height, sx = W / ci.extent.size.width
      const s = $.CIFilter.filterWithName('CILanczosScaleTransform')
      s.setValueForKey(ci, 'inputImage')
      s.setValueForKey($(sy), 'inputScale')
      s.setValueForKey($(sx / sy), 'inputAspectRatio')
      ci = s.outputImage.imageByCroppingToRect(src.extent)
    }
    const f = $.CIFilter.filterWithName('CIMaskToAlpha')
    f.setValueForKey(ci, 'inputImage')
    const rep = $.NSBitmapImageRep.alloc.initWithCIImage(f.outputImage)
    rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(to, true)
    wrote++
  }
  return String(wrote)
}
`

/** The JXA of a brushed cutout (TL7m, CapCut's Custom cutout): argv is the job's JSON file ({ frames: [[in.png,
 *  out.png], ...] in the order to follow, and either `strokes`, brushed on its first frame, or `follow`, the matte the
 *  frame before it kept). Vision's subject mask gives each frame's things apart; on the brushed frame those under more
 *  keep than erase strokes are kept, and on each frame after, those that lie mostly in the matte before it (or hold
 *  most of it). It prints how many it wrote; a frame with none of them kept is written clear. */
export const BRUSH_JXA = String.raw`
ObjC.import('Foundation'); ObjC.import('Vision'); ObjC.import('CoreImage'); ObjC.import('AppKit')
// a CIImage's mean, read through an 8-bit sRGB render and undone to linear, so it is a share of the frame
function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }
function mean(ci) {
  const f = $.CIFilter.filterWithName('CIAreaAverage')
  f.setValueForKey(ci, 'inputImage')
  f.setValueForKey($.CIVector.vectorWithCGRect(ci.extent), 'inputExtent')
  return lin($.NSBitmapImageRep.alloc.initWithCIImage(f.outputImage).colorAtXY(0, 0).redComponent)
}
function black(e) { return $.CIImage.imageWithColor($.CIColor.colorWithRedGreenBlueAlpha(0, 0, 0, 1)).imageByCroppingToRect(e) }
function times(a, b) {
  const f = $.CIFilter.filterWithName('CIMultiplyCompositing')
  f.setValueForKey(a, 'inputImage')
  f.setValueForKey(b, 'inputBackgroundImage')
  return f.outputImage
}
// the strokes of one kind drawn white on black, the frame's size (their points are shares of it, from its top left)
function drawn(strokes, erase, W, H) {
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, W, H, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0)
  $.NSGraphicsContext.saveGraphicsState
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep))
  $.NSColor.blackColor.setFill
  $.NSBezierPath.fillRect($.NSMakeRect(0, 0, W, H))
  $.NSColor.whiteColor.setStroke
  for (const s of strokes) {
    if (!!s.erase !== erase) continue
    const p = $.NSBezierPath.bezierPath
    p.lineWidth = Math.max(1, s.size * W)
    p.lineCapStyle = 1
    p.lineJoinStyle = 1
    const pts = s.points.length === 1 ? [s.points[0], [s.points[0][0] + 0.0001, s.points[0][1]]] : s.points
    pts.forEach(([x, y], i) => (i ? p.lineToPoint($.NSMakePoint(x * W, (1 - y) * H)) : p.moveToPoint($.NSMakePoint(x * W, (1 - y) * H))))
    p.stroke
  }
  $.NSGraphicsContext.restoreGraphicsState
  return $.CIImage.alloc.initWithBitmapImageRep(rep)
}
function run(argv) {
  const job = JSON.parse(ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null)))
  if (typeof $.VNGenerateForegroundInstanceMaskRequest !== 'function') throw new Error('a brushed cutout needs macOS 14')
  const req = $.VNGenerateForegroundInstanceMaskRequest.alloc.init
  // held: frames in a row the matte before was worn because Vision saw nothing at all (a dim frame), up to 3
  let ref = null, wrote = 0, held = 0
  if (job.follow) {
    const m = $.CIImage.imageWithContentsOfURL($.NSURL.fileURLWithPath(job.follow))
    if (!m.isNil()) ref = m.imageByCompositingOverImage(black(m.extent))
  }
  for (let n = 0; n < job.frames.length; n++) {
    const [from, to] = job.frames[n]
    const url = $.NSURL.fileURLWithPath(from)
    const src = $.CIImage.imageWithContentsOfURL(url)
    const W = src.extent.size.width, H = src.extent.size.height
    const h = $.VNImageRequestHandler.alloc.initWithURLOptions(url, $({}))
    const r = h.performRequestsError($([req]), null) ? req.results.firstObject : null
    const ks = [], masks = []
    if (r && !r.isNil()) {
      const all = r.allInstances
      for (let i = 0, k = all.firstIndex; i < all.count; i++, k = all.indexGreaterThanIndex(k)) {
        const pb = r.generateScaledMaskForImageForInstancesFromRequestHandlerError($.NSIndexSet.indexSetWithIndex(k), h, null)
        if (pb) (ks.push(k), masks.push($.CIImage.imageWithCVPixelBuffer(pb)))
      }
    }
    const kept = $.NSMutableIndexSet.indexSet
    if (n === 0 && job.strokes) {
      const K = drawn(job.strokes, false, W, H), E = drawn(job.strokes, true, W, H)
      masks.forEach((m, i) => {
        const k = mean(times(m, K)), e = mean(times(m, E))
        if (k * W * H > 12 && k > e) kept.addIndex(ks[i])
      })
      // (a count comes back through the bridge as a string)
      if (Number(kept.count) === 0) throw new Error('nothing Vision sees as a subject is under what you brushed')
    } else if (ref) {
      const was = mean(ref)
      masks.forEach((m, i) => {
        const a = mean(m), o = mean(times(m, ref))
        if (a > 0 && (o / a > 0.3 || (was > 0 && o / was > 0.3))) kept.addIndex(ks[i])
      })
    }
    let ci = null
    if (Number(kept.count) > 0) {
      const pb = r.generateScaledMaskForImageForInstancesFromRequestHandlerError(kept, h, null)
      if (pb) ci = $.CIImage.imageWithCVPixelBuffer(pb).imageByCroppingToRect(src.extent)
    }
    // Vision saw nothing here (not things that aren't it, which means it has gone): the matte before held a moment
    if (ci === null && !masks.length && ref !== null && held < 3) (ci = ref), held++
    else held = 0
    // what is followed next: this frame's, or the last one with any
    if (ci !== null) ref = ci
    const f = $.CIFilter.filterWithName('CIMaskToAlpha')
    f.setValueForKey(ci === null ? black(src.extent) : ci, 'inputImage')
    $.NSBitmapImageRep.alloc.initWithCIImage(f.outputImage).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(to, true)
    wrote++
  }
  return String(wrote)
}
`

/** What a script threw, without osascript's wrapping: "execution error: Error: Error: <it> (-2700)". */
export const said = (errOut: string) =>
  errOut
    .trim()
    .split("\n")
    .pop()!
    .replace(/^.*?execution error: (Error: )*/, "")
    .replace(/ \(-?\d+\)$/, "")

/** Each frame's matte written (`frames`: [picture, matte] PNG paths), in one run of Vision; how many it wrote. */
export function mattes(kind: MatteKind, job: string): Promise<number> {
  if (process.platform !== "darwin") return Promise.reject(new Error("an auto cutout is made by Apple's Vision, so on a Mac"))
  return new Promise((ok, fail) => {
    const p = execFile("osascript", ["-l", "JavaScript", "-", job], { maxBuffer: 1 << 20 }, (err, out, errOut) =>
      err ? fail(new Error(`Vision's ${kind} cutout: ${said(String(errOut || err))}`)) : ok(Number(String(out).trim()) || 0),
    )
    p.stdin?.end(kind === "brushed" ? BRUSH_JXA : MATTE_JXA)
  })
}

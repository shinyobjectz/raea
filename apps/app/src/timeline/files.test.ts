import { expect, test } from "vitest"
import { containedSize } from "./Files"

// A file from Media over the film (raea docs/timeline.feature TL3j): its vignette darkens its own picture, which is
// contained in the film's frame (TL7g).

test("a picture's contained size is a share of the frame each way: a square in a wide frame is its height across", () => {
  expect(containedSize({ w: 1, h: 1 }, { w: 1920, h: 1080 })).toBe("56.25% 100%")
  expect(containedSize({ w: 1080, h: 1920 }, { w: 1920, h: 1080 })).toBe("31.64% 100%")
  expect(containedSize({ w: 3840, h: 1080 }, { w: 1920, h: 1080 })).toBe("100% 50%")
  expect(containedSize({ w: 1280, h: 720 }, { w: 1920, h: 1080 })).toBe("100% 100%")
  // not known yet: the whole frame
  expect(containedSize(undefined, { w: 1920, h: 1080 })).toBe("100% 100%")
  expect(containedSize({ w: 0, h: 0 }, { w: 1920, h: 1080 })).toBe("100% 100%")
})

// Thumbnails of raea cloud's files (thumbs.js): only a raea cloud file's signed link asks for its thumbnail, and a grid
// or a card shows the thumbnail, never the master. The ids here are made up.
import { expect, test } from "bun:test"
import { thumbable, thumbImg, thumbOf } from "../thumbs.js"

const f = "https://api.raea.cloud/f/ag_0123456789abcdef/file-00112233445566778899aabb?exp=1796677890&sig=0a1b2c3d4e"

test("only a raea cloud file's signed link asks for a thumbnail", () => {
  expect(thumbOf(f)).toBe(`${f}&thumb=1`)
  expect(thumbable(`${f}&thumb=1`)).toBe(false)
  expect(thumbOf(`${f}&thumb=1`)).toBe(`${f}&thumb=1`)
  expect(thumbOf(f.replace("api.", "api-staging."))).toEndWith("&thumb=1")
  expect(thumbOf("https://example.com/a.jpg")).toBe("https://example.com/a.jpg")
  expect(thumbOf(f.replace(/&sig=\w+/, ""))).not.toContain("thumb=1")
  expect(thumbOf("http://127.0.0.1:5190/f/x/file-00112233445566778899aabb?exp=1&sig=2")).not.toContain("thumb=1")
  expect(thumbOf(undefined)).toBeUndefined()
})

test("a grid shows the thumbnail with the file it stands for; another link shows as it is, a playable's page never", () => {
  const img = thumbImg(f, "video")
  expect(img).toStartWith("<img ")
  expect(img).toContain(`src="${f.replace(/&/g, "&amp;")}&amp;thumb=1"`)
  expect(img).toContain(`data-thumb-of="${f.replace(/&/g, "&amp;")}"`)
  expect(img).toContain('data-kind="video"')
  expect(thumbImg("https://example.com/a.mp4", "video")).toStartWith('<video src="https://example.com/a.mp4#t=1"')
  expect(thumbImg("https://example.com/play/", "playable")).toBe("")
  expect(thumbImg('https://example.com/"x.jpg')).toContain("&quot;x.jpg")
})

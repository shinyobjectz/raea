import { describe, expect, it } from "vitest"
import { download, platform } from "./WebFirst"

// Which way in a browser gets (OB-E2, OB-E3): the desktop app's three systems get their own download, the rest the link.
describe("platform", () => {
  const ua = {
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    armLinux: "Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    chromeos: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  }
  it("tells the three desktop systems apart", () => {
    expect(platform(ua.mac, 0)).toBe("mac")
    expect(platform(ua.windows, 0)).toBe("windows")
    expect(platform(ua.linux, 0)).toBe("linux")
    expect(download("windows")).toBe("https://raea.io/download/windows")
  })
  it("sends phones, iPads, ChromeOS and ARM Linux the link instead", () => {
    expect(platform(ua.iphone, 5)).toBe("phone")
    expect(platform(ua.android, 5)).toBe("phone")
    // iPadOS asks for the desktop site as a Mac, with touch
    expect(platform(ua.mac, 5)).toBe("phone")
    expect(platform(ua.chromeos, 0)).toBe("other")
    expect(platform(ua.armLinux, 0)).toBe("other")
  })
})

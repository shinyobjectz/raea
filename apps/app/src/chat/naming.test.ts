import { describe, expect, it } from "vitest"
import { nameFor } from "./naming"

describe("a chat's name from its first message", () => {
  it("drops the preamble and keeps the ask's first clause", () => {
    expect(nameFor("can you also fix the source page and tables list so they arent so wide and we see actual thumbnails")).toBe("Fix the source page and tables list")
    expect(nameFor("Hey, please make sure that chats can be renamed. We should also have a rename strategy.")).toBe("Chats can be renamed")
    expect(nameFor("i notice all components and compositions have a really hard time loading")).toBe("All components and compositions have a really hard")
    expect(nameFor("Render the hero shot at 4K, then post it")).toBe("Render the hero shot at 4K")
    expect(nameFor("let's cut the launch film to the song's beat map because the edit drifts")).toBe("Cut the launch film to the song's beat")
  })
  it("leaves out links and code, and has a name for nothing", () => {
    expect(nameFor("Look at https://example.com/x and ```js\nfoo()\n``` tidy the feed")).toBe("Look at and tidy the feed")
    expect(nameFor("   ")).toBe("New chat")
    expect(nameFor("ok")).toBe("Ok")
  })
  it("keeps a version number's dot", () => {
    expect(nameFor("Ship v0.1.0 notes")).toBe("Ship v0.1.0 notes")
  })
})

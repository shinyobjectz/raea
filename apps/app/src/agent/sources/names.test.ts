import { describe, expect, it } from "vitest"
import { nameOf } from "./names"

describe("nameOf", () => {
  it("names what's pasted", () => {
    expect(nameOf("https://github.com/anthropics/skills/tree/main/skills/pdf")).toBe("pdf")
    expect(nameOf("https://github.com/github/github-mcp-server")).toBe("github-mcp-server")
    expect(nameOf("https://mcp.linear.app/mcp")).toBe("linear")
    expect(nameOf("npx -y @playwright/mcp@latest")).toBe("playwright")
    expect(nameOf("npx -y figma-developer-mcp --stdio")).toBe("figma-developer-mcp")
    // a skill on this computer, by its folder or its SKILL.md
    expect(nameOf("/Users/me/.claude/skills/impeccable")).toBe("impeccable")
    expect(nameOf("~/.claude/skills/media-use/SKILL.md")).toBe("media-use")
  })
})

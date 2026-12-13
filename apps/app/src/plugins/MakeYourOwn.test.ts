// src/plugins/MakeYourOwn.tsx: what a pasted link is, what's installed for it, and the ask a build chat starts with.
import { describe, expect, test } from "vitest"
import { buildPrompt, installable, linkKind } from "./MakeYourOwn"

describe("Add from a link", () => {
  test("reads what's pasted: a folder, a repository (with or without https://), an npm name or page, any other link", () => {
    expect(linkKind("~/code/my-plugin").kind).toBe("folder")
    expect(linkKind("/Users/me/plugin").kind).toBe("folder")
    expect(linkKind("github.com/acme/raea-moodboard").kind).toBe("git")
    expect(linkKind("https://gitlab.com/acme/grain").kind).toBe("git")
    expect(linkKind("git@github.com:acme/grain.git").kind).toBe("git")
    expect(linkKind("@you/raea-grain").kind).toBe("npm")
    expect(linkKind("raea-grain@1.2.0").kind).toBe("npm")
    expect(linkKind("https://www.npmjs.com/package/@you/raea-grain").kind).toBe("npm")
    expect(linkKind("https://developer.frame.io/api/reference/").kind).toBe("web")
    expect(linkKind("not a link at all").kind).toBe("none")
    expect(linkKind("  ").kind).toBe("none")
  })

  test("installs what the host takes: the npm name of an npmjs.com page, a repository with its scheme", () => {
    expect(installable("https://www.npmjs.com/package/@you/raea-grain/")).toBe("@you/raea-grain")
    expect(installable("github.com/acme/raea-moodboard")).toBe("https://github.com/acme/raea-moodboard")
    expect(installable("https://github.com/acme/raea-moodboard")).toBe("https://github.com/acme/raea-moodboard")
    expect(installable("~/code/my-plugin")).toBe("~/code/my-plugin")
  })
})

test("a build chat starts with the ask, where it shows, where it starts from, and how a raea plugin is made", () => {
  const p = buildPrompt("Show my Frame.io comments beside the feed", "panel", "https://developer.frame.io")
  expect(p).toMatch(/^Make me a raea plugin: Show my Frame.io comments beside the feed\nIt shows up as a panel beside the feed. Start from https:\/\/developer.frame.io./)
  expect(p).toContain('"raea" key')
  expect(p).toContain("raea app check DIR")
  expect(buildPrompt("A grain", "any")).toContain("wherever it fits best")
})

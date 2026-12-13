// An account from raea.io's sign-in keeps the person's email as its login: Face must not send it to github.com.
import { describe, expect, it } from "vitest"
import { isGitHubLogin } from "./Face"

describe("isGitHubLogin", () => {
  it("takes a GitHub login", () => {
    for (const l of ["octo", "shinyobjectz", "a-b", "A1", "x".repeat(39)]) expect(isGitHubLogin(l)).toBe(true)
  })
  it("refuses an email, an empty login and shapes GitHub doesn't allow", () => {
    for (const l of ["shane@example.com", "", undefined, null, "-a", "a-", "a--b", "a b", "x".repeat(40), "../x"]) expect(isGitHubLogin(l)).toBe(false)
  })
})

import { expect, test } from "vitest"
import type { Comment, Item } from "@/model/types"
import type { Link } from "./api"
import { openOn, openReviewComments, reviewsBySha, reviewState, stateLine } from "./status"

// A review link's state with its reviewers (docs/review.feature R6): approved on the version it shows, comments to
// address as synced here, waiting, or ended.

const link = (o: Partial<Link> = {}) =>
  ({ id: "rl_1", item: "a", state: "live", approved: null, version: { n: 2, sha256: "x", size: 1, type: "video/mp4" }, guest_comments: 0, views: 0, ...o }) as Link
const rc = (id: string, o: Partial<Comment> = {}): Comment => ({ id, text: "n", author: { kind: "person", name: "Dana (guest)" }, when: "x", review: { link: "rl_1", comment: id, version: 1, synced: false }, ...o })
const item = (id: string, comments: Comment[] = []) => ({ id, comments }) as unknown as Item

test("approved means approved on the version the link shows now", () => {
  expect(reviewState(link({ approved: { by: "Dana", at: 1, version: 2 } }), 0)).toBe("approved")
  expect(stateLine(link({ approved: { by: "Dana", at: 1, version: 2 } }), 0)).toBe("Approved by Dana")
  // an approval of v1 doesn't carry to v2: there's something new to look at
  expect(reviewState(link({ approved: { by: "Dana", at: 1, version: 1 } }), 0)).toBe("waiting")
})

test("comments to address are the open ones here: resolved or done ones don't count", () => {
  const items = [item("a", [rc("c1"), rc("c2", { resolved: true }), rc("c3", { task: { state: "done", by: "Cutter", at: "y" } })]), item("b", [rc("c4")])]
  expect(openOn(link(), items)).toBe(2)
  expect(reviewState(link({ guest_comments: 4 }), 2)).toBe("address")
  expect(stateLine(link({ guest_comments: 4 }), 2)).toBe("2 to address")
  expect(stateLine(link({ guest_comments: 4 }), 0)).toBe("All addressed")
  expect(openReviewComments(items)).toBe(2)
})

test("comments the service has that haven't come here yet count as open, so nothing reads addressed early", () => {
  // three on the page, none here yet
  expect(openOn(link({ guest_comments: 3 }), [item("a")])).toBe(3)
  // one here and resolved, a guest's reply to it here too, and one still on its way
  const here = rc("c1", { resolved: true, replies: [{ id: "rv-r1", text: "ok", author: { kind: "person", name: "Marco (guest)" }, when: "y" }] })
  expect(openOn(link({ guest_comments: 3 }), [item("a", [here])])).toBe(1)
})

test("a link whose item isn't on this Mac goes by the service's count", () => {
  expect(openOn(link({ item: "elsewhere" }), [item("a")])).toBeNull()
  expect(reviewState(link({ guest_comments: 3 }), null)).toBe("address")
  expect(stateLine(link({ guest_comments: 1 }), null)).toBe("1 comment")
  expect(stateLine(link({ views: 2 }), null)).toBe("Watched, no comments yet")
  expect(stateLine(link(), null)).toBe("Not opened yet")
})

test("a file out for review is found by the sha256 of the version its live link shows now", () => {
  const v = (sha256: string, n = 2) => ({ n, sha256, size: 1, type: "video/mp4" })
  const links = [
    link({ id: "rl_a", version: v("aa"), approved: { by: "Dana", at: 1, version: 2 } }),
    // a second link to the same file with comments to address: that one shows, since it needs the person
    link({ id: "rl_b", item: "elsewhere", version: v("aa"), guest_comments: 2 }),
    link({ id: "rl_c", version: v("cc"), state: "stopped" }),
    link({ id: "rl_d", version: null }),
  ]
  const by = reviewsBySha(links, [item("a")])
  expect([...by.keys()]).toEqual(["aa"])
  expect(by.get("aa")).toMatchObject({ state: "address", line: "2 comments", link: { id: "rl_b" } })
  // an ended link's file isn't out for review
  expect(by.has("cc")).toBe(false)
})

test("a stopped or expired link has ended, whatever its comments", () => {
  expect(reviewState(link({ state: "stopped", guest_comments: 3 }), 3)).toBe("ended")
  expect(stateLine(link({ state: "expired" }), 0)).toBe("Expired")
})

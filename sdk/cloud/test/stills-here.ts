// A render of a few stills is drawn on the agent VM, not sent to the farm (server/offload.ts stillsHere). 12-07, round 50:
// five stills drew in 0.6 s on the farm and came back after 104.8 s; drawn on the agent VM, 14.7 s.
// Run: node test/stills-here.ts (prints ok, or FAIL and exits 1)
import { joinAt, stillsHere, stillWhole } from "../server/offload.ts"

const fail = (m: string): never => {
  console.error(`FAIL ${m}`)
  process.exit(1)
}
const here = (args: string[], most = 12) => stillsHere(args, most) !== null
here(["render", "edit.tsx", "--composition", "acme_hook_v1-9x16", "--at", "0,100,200,300,400", "-o", "review"]) || fail("five stills into review/ stay here")
here(["render", "edit.tsx", "--frame", "30", "-o", "review/still.png"]) || fail("one frame stays here")
!here(["render", "edit.tsx", "--composition", "acme_hook_v1-9x16", "-o", "out/cuts/acme_hook_v1_9x16.mp4"]) || fail("a whole cut goes to the farm")
!here(["render", "edit.tsx", "--at", "0,1,2", "-o", "out/a.mp4"]) || fail("frames into a video go to the farm")
!here(["render", "edit.tsx", "--at", "0-300", "-o", "review"]) || fail("a range of frames goes to the farm")
!here(["render", "edit.tsx", "--at", Array.from({ length: 13 }, (_, i) => i * 10).join(","), "-o", "review"]) || fail("13 stills go to the farm")
!here(["render", "edit.tsx", "--at", "0,10", "-o", "review"], 0) || fail("RAEA_CLOUD_STILLS_HERE=0 sends every render")
!here(["check", "out/a.mp4"]) || fail("only a render")
// frames after --at given with spaces are one list (round 53: "--at 10 40 400" was refused on "40")
const j = (a: string[]) => joinAt(a).join(" ")
j(["render", "edit.tsx", "--composition", "acme_hook_v1-9x16", "--at", "10", "40", "400", "-o", "review/stills/"]) === "render edit.tsx --composition acme_hook_v1-9x16 --at 10,40,400 -o review/stills/" || fail("spaced frames join")
j(["render", "edit.tsx", "--at", "10,", "40", "-o", "review"]) === "render edit.tsx --at 10,40 -o review" || fail("\"10, 40\" joins")
j(["render", "edit.tsx", "--at", "0,100,200", "-o", "review"]) === "render edit.tsx --at 0,100,200 -o review" || fail("a list as it was stays")
j(["render", "edit.tsx", "--at", "30", "-o", "review"]) === "render edit.tsx --at 30 -o review" || fail("one frame stays")
j(["check", "out/a.mp4", "--at", "render"]) === "check out/a.mp4 --at render" || fail("only a render")
here(joinAt(["render", "edit.tsx", "--at", "10", "40", "400", "-o", "review"])) || fail("joined stills stay here")

// ten renders asked for at once: a tar that saw only a folder or raea's record change is whole, any other change isn't
const at = new URL("..", import.meta.url).pathname
const moved = (p: string) => `tar: ${p}: file changed as we read it`
stillWhole(1, `${moved("./.raea/record")}\n${moved("./server")}\n`, at) || fail("raea's record and a folder may change")
for (const [status, said] of [[1, moved("./server/offload.ts")], [1, `${moved("./.raea/record")}\ntar: ./x: Cannot open`], [2, moved("./.raea/record")], [1, ""]] as const) if (stillWhole(status, said, at)) fail(said)
console.log("ok")

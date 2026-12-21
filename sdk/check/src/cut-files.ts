// The check runner and Cloud review use the same filenames, even when one cut overrides the batch formats.
type Formats = { formats?: readonly string[] | null }
type Plan = Formats & { id: string }
type Cuts = Formats & { cuts?: readonly Plan[] | null }

export const formatsOf = (c: Cuts, p: Plan) => (p.formats?.length ? p.formats : (c.formats ?? []))
/** where a cut lands: out/cuts/ID_WxH.mp4 */
export const fileOf = (p: Plan, format: string) => `out/cuts/${p.id}_${format.replace(":", "x")}.mp4`
export const deliverables = (c: Cuts) => (c.cuts ?? []).flatMap((p) => formatsOf(c, p).map((f) => fileOf(p, f)))

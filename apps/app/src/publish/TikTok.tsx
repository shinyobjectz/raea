import { useEffect, useState, type ReactNode } from "react"
import { cn } from "@/lib/cn"
import { NotOpened, Switch, useOpenPage } from "@/settings/ui"
import { ask } from "./client"

// TikTok's part of a post, as TikTok's content sharing guidelines require of an app that posts for people
// (developers.tiktok.com/doc/content-sharing-guidelines): the account it goes to (creator_info, read when the
// destination is switched on); who can view, picked by the person from what that account offers, with nothing chosen
// first; comments, duets and stitches, each off until turned on and greyed out where the account has turned it off;
// whether the video is commercial (their own brand, branded content or both, with the label TikTok will add); and the
// declaration above Publish. raea-api checks the same rules again before anything is sent (publish/tiktok.ts).

export interface Creator {
  can_post: boolean
  reason?: string
  creator_nickname?: string
  creator_username?: string
  creator_avatar_url?: string
  privacy_level_options: string[]
  comment_disabled?: boolean
  duet_disabled?: boolean
  stitch_disabled?: boolean
  max_video_post_duration_sec?: number
}

type Values = Record<string, unknown>

const WHO: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
}
const NEED_KIND = "You need to indicate if your content promotes yourself, a third party, or both."
const NOT_PRIVATE = "Branded content visibility cannot be set to private."
const MUSIC = "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
const BRANDED = "https://www.tiktok.com/legal/page/global/bc-policy/en"

/** What stops this TikTok destination from being published, in the person's words. */
export function tiktokProblems(v: Values, creator: Creator | null | undefined, duration: number): string[] {
  if (creator === undefined) return ["TikTok: reading your account"]
  if (creator === null) return ["TikTok: couldn't read your account; switch it off and on to try again"]
  if (!creator.can_post) return ["TikTok says this account can't post right now; try again later"]
  const p: string[] = []
  if (!v.privacy) p.push("TikTok needs who can view")
  if (v.disclose === true && v.your_brand !== true && v.branded !== true) p.push(`TikTok: ${NEED_KIND.toLowerCase().replace(/\.$/, "")}`)
  if (v.disclose === true && v.branded === true && v.privacy === "SELF_ONLY") p.push(`TikTok: ${NOT_PRIVATE.toLowerCase().replace(/\.$/, "")}`)
  const max = creator.max_video_post_duration_sec
  if (max && duration > max) p.push(`TikTok: this account can post videos up to ${Math.floor(max / 60)} min ${max % 60 ? `${max % 60} s` : ""}`.trim())
  return p
}

/** The declaration TikTok asks for above the publish button; branded content adds its policy. */
export function TikTokDeclaration({ branded }: { branded: boolean }) {
  const policy = useOpenPage()
  const link = (href: string, text: string) => (
    <button type="button" className="text-ink-2 underline underline-offset-2 hover:text-ink" onClick={() => void policy.open(href)}>{text}</button>
  )
  return (
    <>
      <p className="mb-3 text-2xs leading-4 text-ink-4" data-testid="tiktok-declaration">
        By posting, you agree to TikTok's {branded && <>{link(BRANDED, "Branded Content Policy")} and </>}{link(MUSIC, "Music Usage Confirmation")}.
      </p>
      <NotOpened unopened={policy.unopened} testid="tiktok-unopened" className="mb-3" />
    </>
  )
}

function Check({ label, checked, onChange, disabled, title, testid }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string; testid: string }) {
  return (
    <label className={cn("flex items-center gap-1.5 text-xs", disabled ? "text-ink-4 opacity-50" : "text-ink-2")} title={title}>
      <input type="checkbox" className="size-3.5 accent-[var(--color-accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testid} />
      {label}
    </label>
  )
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-start gap-3">
    <span className="w-20 shrink-0 pt-1 text-2xs text-ink-4">{label}</span>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
)

export function TikTokFields({ connection, value, set, onCreator }: {
  connection: string
  value: Values
  set: (v: Values) => void
  onCreator: (c: Creator | null) => void
}) {
  const [creator, setCreator] = useState<Creator | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    ask<{ creator: Creator }>("creator", { id: connection }).then(
      (r) => live && (setCreator(r.creator), onCreator(r.creator)),
      () => live && (setCreator(null), onCreator(null)),
    )
    return () => void (live = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection])
  const put = (k: string, v: unknown) => set({ ...value, [k]: v })
  const input = "h-7 w-full rounded-md border border-line-strong bg-raised px-2 text-xs text-ink outline-none focus:border-accent"

  if (creator === undefined) return <p className="text-2xs text-ink-4" data-testid="tiktok-creator">Reading your TikTok account…</p>
  if (creator === null) return <p className="text-2xs text-fail" data-testid="tiktok-creator">Couldn't read your TikTok account. Switch it off and on to try again.</p>
  if (!creator.can_post) return <p className="text-2xs leading-4 text-fail" data-testid="tiktok-creator">TikTok says this account can't post right now. Try again later.</p>

  const branded = value.disclose === true && value.branded === true
  const label = value.disclose === true && (value.branded === true ? "Paid partnership" : value.your_brand === true ? "Promotional content" : null)
  return (
    <div className="space-y-3" data-testid="tiktok-fields">
      <div className="flex items-center gap-2 text-2xs text-ink-4" data-testid="tiktok-creator">
        {creator.creator_avatar_url && <img src={creator.creator_avatar_url} alt="" className="size-5 rounded-full" />}
        <span>Posting to <span className="text-ink-2">{creator.creator_nickname ?? creator.creator_username}</span>{creator.creator_username && <> · @{creator.creator_username}</>}</span>
      </div>
      <Row label="Who can view">
        <select className={input} value={String(value.privacy ?? "")} onChange={(e) => put("privacy", e.target.value)} aria-label="Who can view this video" data-testid="field-privacy">
          <option value="" disabled>Choose who can view</option>
          {creator.privacy_level_options.map((o) => (
            <option key={o} value={o} disabled={o === "SELF_ONLY" && branded} title={o === "SELF_ONLY" && branded ? NOT_PRIVATE : undefined}>{WHO[o] ?? o}</option>
          ))}
        </select>
      </Row>
      <Row label="Allow users to">
        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
          <Check label="Comment" checked={value.comments === true} onChange={(v) => put("comments", v)} disabled={creator.comment_disabled} title={creator.comment_disabled ? "Turned off in your TikTok settings" : undefined} testid="field-comments" />
          <Check label="Duet" checked={value.duet === true} onChange={(v) => put("duet", v)} disabled={creator.duet_disabled} title={creator.duet_disabled ? "Turned off in your TikTok settings" : undefined} testid="field-duet" />
          <Check label="Stitch" checked={value.stitch === true} onChange={(v) => put("stitch", v)} disabled={creator.stitch_disabled} title={creator.stitch_disabled ? "Turned off in your TikTok settings" : undefined} testid="field-stitch" />
        </div>
      </Row>
      <div className="rounded-lg border border-line px-3 py-2.5">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-ink-2">Disclose video content</div>
            <div className="text-2xs leading-4 text-ink-4">Say if this video promotes yourself, a brand, a product or a service.</div>
          </div>
          <Switch checked={value.disclose === true} onChange={(v) => set({ ...value, disclose: v, ...(v ? {} : { your_brand: false, branded: false }) })} label="Disclose video content" testid="field-disclose" />
        </div>
        {value.disclose === true && (
          <div className="mt-2.5 space-y-2 border-t border-line pt-2.5">
            <Check label="Your brand: you're promoting yourself or your own business" checked={value.your_brand === true} onChange={(v) => put("your_brand", v)} testid="field-your-brand" />
            <Check
              label="Branded content: you're promoting another brand or a third party"
              checked={value.branded === true}
              onChange={(v) => put("branded", v)}
              disabled={value.privacy === "SELF_ONLY"}
              title={value.privacy === "SELF_ONLY" ? NOT_PRIVATE : undefined}
              testid="field-branded"
            />
            {value.privacy === "SELF_ONLY" && <p className="text-2xs leading-4 text-ink-4">Branded content can't be private: choose who can view first.</p>}
            <p className={cn("text-2xs leading-4", label ? "text-ink-3" : "text-ink-4")} data-testid="tiktok-label">
              {label ? `Your video will be labeled as '${label}'` : NEED_KIND}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

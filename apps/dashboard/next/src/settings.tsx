import { useEffect, useState } from "react"
import { CircleDollarSign, ExternalLink, Globe, ImagePlus, LogOut, Mail, Moon, Pause, Play, Plug, Plus, Search, Sparkles, Sun, Users, X } from "lucide-react"
import { langPref, LOCALES, onLang, setLang } from "/lang.js"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import type { Admin, App, Member, Model, Offer, Role, Signing } from "./admin"
import { Pic } from "./cat"
import { AI } from "./marks"
import { field, Line, Part } from "./line"
import type { Space } from "./live"
import { and } from "./model"
import { today } from "./old"
import { goTo, Logo, Off } from "./parts"
import { Top } from "./space-head"

type Me = { name: string; email?: string; pic: string }
const row = "flex min-h-11 items-center gap-2.5 rounded-lg bg-background pr-1.5 pl-2.5", icon = "size-4"
/** An app's own logo. A black one gets a white ground in the dark. */
export const Mark = ({ src, name, className }: { src: string; name: string; className?: string }) => { const [bad, setBad] = useState(false); return bad || !src ? <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded bg-muted text-xs font-semibold", className)}>{name[0]}</span> : <img src={src} alt="" onError={() => setBad(true)} className={cn("size-5 shrink-0 rounded object-contain! object-center! dark:bg-white dark:p-0.5", className)} /> }
const useDark = () => { const root = document.documentElement, [dark, set] = useState(() => root.classList.contains("dark")); return [dark, (d: boolean) => { set(d); root.classList.toggle("dark", d); localStorage.setItem("raea.theme", d ? "dark" : "light") }] as const }
const useLang = () => { const [cur, set] = useState(langPref); useEffect(() => onLang((_, pref) => set(pref)), []); return [cur, setLang] as const }

/** You first, then the workspace: each line says how things stand, and opens to change it. */
export function Settings({ work, me, act, onOut, onMe, onMark }: { work: Space; me: Me; act: Admin; onOut: () => void; /** something of yours changed */ onMe: () => void; onMark: () => void }) {
  const [open, setOpen] = useState(""), [why, setWhy] = useState(""), [dark, setDark] = useDark(), [locale, setLocale] = useLang(), [set0, setSet] = useState<{ paused: boolean; limit: number | null }>(), [spent, setSpent] = useState<number>(), [people, setPeople] = useState<Member[]>(), [apps, setApps] = useState<App[]>(), [models, setModels] = useState<Model[]>()
  const say = (e: unknown) => setWhy(e instanceof Error ? e.message : String(e)), line = (id: string) => ({ open: open === id, onOpen: () => { setWhy(""); setOpen(o => o === id ? "" : id) } })
  const read = { set: () => act.settings().then(setSet), people: () => act.people().then(setPeople), apps: () => act.apps().then(setApps), models: () => act.models().then(setModels) }
  useEffect(() => { void read.set().catch(say); void act.spent().then(setSpent, () => { }); void read.people().catch(() => { }); void read.apps().catch(() => { }); void read.models().catch(() => { }) }, [])
  /* back from an app's own page: what is connected is read again */
  useEffect(() => { const on = () => { void read.apps().catch(() => { }) }; addEventListener("focus", on); return () => removeEventListener("focus", on) }, [])
  const does = (go: Promise<unknown>, then: () => Promise<unknown> | void) => { setWhy(""); void go.then(then).catch(say) }, called = (m: Model) => AI[m.provider]?.name ?? m.label, on = apps?.filter(a => a.status === "active") ?? [], names = [...new Set(models?.map(called))], pick = (then: (f: File) => void) => <input type="file" accept="image/*" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) then(f) }} />
  return <div className="flex h-full flex-col"><Top title="Settings" /><div className="quiet min-h-0 flex-1 overflow-y-auto px-5 pb-10 max-md:px-3"><div className="mx-auto flex max-w-xl flex-col gap-1">
    {why && <p role="alert" className="mb-1 rounded-lg bg-(--bad)/10 px-3 py-2 text-sm text-(--bad-ink)">{why}</p>}
    <ul className="flex flex-col gap-0.5">
      <Line {...line("you")} face={<Pic f={me} className="size-8" />} name={me.name || "You"} says={me.email ?? ""}>
        <Part name="Name"><Input aria-label="Your name" autoComplete="name" defaultValue={me.name} onBlur={e => { const n = e.target.value.trim(); if (n && n !== me.name) does(act.rename(n), onMe) }} className={field} /></Part>
        <div className="flex flex-wrap gap-2"><Button variant="secondary" asChild><label className="cursor-pointer focus-within:ring-3 focus-within:ring-ring/50"><ImagePlus />Change photo{pick(f => does(act.photo(f), onMe))}</label></Button><Button variant="secondary" onClick={onOut}><LogOut />Sign out</Button></div></Line>
      <li><label className="flex min-h-13 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 font-medium hover:bg-muted/60"><span className="grid size-8 place-items-center rounded-full bg-muted">{dark ? <Moon className={icon} /> : <Sun className={icon} />}</span><span className="flex-1">Dark mode</span><Switch checked={dark} onCheckedChange={setDark} /></label></li>
      <li className="flex min-h-13 items-center gap-3 rounded-xl px-3 py-2 font-medium hover:bg-muted/60"><span className="grid size-8 place-items-center rounded-full bg-muted"><Globe className={icon} /></span><span className="flex-1">Language</span><div role="group" aria-label="Language" className="flex gap-0.5 rounded-lg bg-muted p-0.5">{LOCALES.map(([id, label]) => <button key={id} type="button" data-no-i18n={id === "system" ? undefined : ""} aria-pressed={locale === id} onClick={() => setLocale(id)} className={cn("h-7 rounded-md px-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50", locale === id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>{label}</button>)}</div></li></ul>
    <div className="mt-6 mb-1 flex items-center gap-3 px-3"><label title="Change the logo" className="cursor-pointer rounded-lg focus-within:ring-3 focus-within:ring-ring/50"><Logo src={work.logo} name={work.name} className="size-8" />{pick(f => does(act.mark(work.id, f), onMark))}</label><h2 className="text-lg font-semibold tracking-tight">{work.name}</h2></div>
    <ul className="flex flex-col gap-0.5">
      <Line {...line("people")} face={<Users className={icon} />} name="People" says={people ? and(people.map(p => p.name ?? p.email)) : " "}><People l={people ?? []} mine={me.email} onRole={(p, r) => does(act.role(p.id, r), read.people)} onDrop={p => does(act.drop(p.id), read.people)} onAgain={p => does(act.again(p.id), read.people)} onAdd={m => does(act.invite(m, "member"), read.people)} /></Line>
      <Line {...line("apps")} face={on[0] ? <Mark src={on[0].logo} name={on[0].name} /> : <Plug className={icon} />} name="Apps" says={apps ? on.length ? and(on.map(a => a.name)) : "None connected" : " "}>{on.length > 0 && <div className="flex flex-col gap-1.5">{on.map(a => <div key={a.id} className={row}><Mark src={a.logo} name={a.name} /><b className="min-w-0 flex-1 truncate font-medium">{a.name}</b><Off name={`Disconnect ${a.name}`} does="Disconnect" onDo={() => does(act.unplug(a.id), read.apps)} /></div>)}</div>}<Offers act={act} has={on.map(a => a.toolkit)} onWhy={say} /></Line>
      <Line {...line("ai")} face={models?.[0] ? AI[models[0].provider]?.mark ?? <Sparkles className={icon} /> : <Sparkles className={icon} />} name="AI" says={models ? names.length ? `Works with ${and(names)}` : "Not signed in, so nothing can start" : " "}>{!!models?.length && <div className="flex flex-col gap-1.5">{models.map(m => <div key={m.id} className={row}>{AI[m.provider]?.mark}<span className="min-w-0 flex-1"><b className="block truncate font-medium">{called(m)}</b><span className={cn("block truncate text-xs text-muted-foreground", !m.ok && "text-(--bad-ink)")}>{m.ok ? m.label : m.note || "Sign in again"}</span></span><Off name={`Sign out of ${called(m)}`} does="Sign out" onDo={() => does(act.forget(m.id), read.models)} /></div>)}</div>}<SignIn act={act} onWhy={say} onDone={() => void read.models()} /></Line>
      <Line {...line("money")} face={<CircleDollarSign className={icon} />} name="Spending" says={spent === undefined ? " " : `$${Math.round(spent).toLocaleString("en")} this month${set0?.limit ? `. Stops at $${set0.limit}.` : ", with no limit"}`}><Part name="Stop everything each month at"><span className="flex items-center gap-2">$<Input key={set0?.limit ?? ""} inputMode="numeric" aria-label="Monthly limit, in dollars" placeholder="No limit" defaultValue={set0?.limit ?? ""} onBlur={e => { const n = +e.target.value.replace(/\D/g, "") || null; if (n !== set0?.limit) does(act.limit(n), read.set) }} className={cn(field, "w-28")} /></span></Part></Line>
      <Line {...line("work")} face={set0?.paused ? <Pause className={icon} /> : <Play className={icon} />} name="Work" says={set0 ? set0.paused ? "Paused. Nothing new starts." : "Running" : " "}><label className="flex h-9 cursor-pointer items-center justify-between">Start new work<Switch checked={!!set0 && !set0.paused} onCheckedChange={r => does(act.run(r), read.set)} /></label></Line></ul>
    <a href={today("settings")} className="mt-2 flex items-center gap-1.5 self-start rounded-lg px-3 py-1.5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">Everything else<ExternalLink className="size-3.5" /></a></div></div></div>
}

const ROLES: [Role, string][] = [["owner", "Owner"], ["admin", "Admin"], ["member", "Member"]]
/** People, each with their face, and one line to add another by email. */
function People({ l, mine, onRole, onDrop, onAgain, onAdd }: { onAgain: (p: Member) => void; l: Member[]; mine?: string; onRole: (p: Member, r: Role) => void; onDrop: (p: Member) => void; onAdd: (mail: string) => void }) {
  const [mail, setMail] = useState("")
  return <>{l.length > 0 && <div className="flex flex-col gap-1.5">{l.map(p => <div key={p.id} className={row}>{p.name || p.picture ? <Pic f={{ name: p.name ?? p.email, pic: /^https?:/.test(p.picture ?? "") ? p.picture! : "" }} className="size-7" /> : <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted"><Mail className="size-3.5" /></span>}
    <b className="min-w-0 flex-1 truncate font-medium">{p.name ?? p.email}<span className="block truncate text-xs font-normal text-muted-foreground">{p.status === "invited" ? "Invited" : p.name ? p.email : ""}</span></b>
    {p.status === "invited" && <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => onAgain(p)}>Send again</Button>}<Select value={p.role} onValueChange={r => onRole(p, r as Role)}><SelectTrigger aria-label={`What ${p.name ?? p.email} can do`} className="border-transparent dark:bg-transparent"><SelectValue /></SelectTrigger><SelectContent>{ROLES.map(([r, n]) => <SelectItem key={r} value={r}>{n}</SelectItem>)}</SelectContent></Select>
    {p.email !== mine ? <Off name={`Remove ${p.name ?? p.email}`} does="Remove" onDo={() => onDrop(p)} /> : <span className="size-8" />}</div>)}</div>}
    <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (mail.trim()) { onAdd(mail.trim()); setMail("") } }}><Input type="email" aria-label="Email" placeholder="Email" autoComplete="off" value={mail} onChange={e => setMail(e.target.value)} className={cn(field, "min-w-0 flex-1")} /><Button type="submit" disabled={!mail.trim()}>Invite</Button></form></>
}

/** Every app there is to connect, found by name. Its own page opens to say yes. */
function Offers({ act, has, onWhy }: { act: Admin; has: string[]; onWhy: (e: unknown) => void }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [l, setL] = useState<Offer[]>()
  useEffect(() => { if (!open) return; let live = true; const t = setTimeout(() => act.offers(q.trim()).then(x => live && setL(x), onWhy), q ? 250 : 0); return () => { live = false; clearTimeout(t) } }, [open, q])
  const go = (o: Offer) => { setOpen(false); goTo(act.connect(o.slug), onWhy) }
  return <><Button variant="ghost" className="-ml-2 self-start px-2" onClick={() => setOpen(true)}><Plus />Connect an app</Button>
    <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) setQ("") }}><DialogContent className="flex h-[70dvh] flex-col gap-3 rounded-xl p-4 sm:max-w-md" aria-describedby={undefined}><DialogTitle className="text-xl font-semibold">Connect an app</DialogTitle><label className="flex h-9 shrink-0 items-center gap-2 rounded-lg bg-muted px-2.5 focus-within:ring-3 focus-within:ring-ring/50"><Search aria-hidden className="size-4 text-muted-foreground" /><input autoFocus aria-label="Search apps" placeholder="Search apps" value={q} onChange={e => setQ(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
      <ul className="quiet -mx-1 min-h-0 flex-1 overflow-y-auto">{l?.filter(o => !has.includes(o.slug) && o.slug !== "composio").map(o => <li key={o.slug}><button type="button" onClick={() => go(o)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring"><Mark src={o.logo} name={o.name} className="size-6" /><span className="min-w-0 flex-1"><b className="block font-medium">{o.name}</b>{o.description && <span className="block truncate text-xs text-muted-foreground">{o.description}</span>}</span></button></li>)}</ul></DialogContent></Dialog></>
}
const open_ = () => window.open("about:blank", "_blank")

/** Signing in to the AI the work runs on: its own page, then the code it gives. */
function SignIn({ act, onWhy, onDone }: { act: Admin; onWhy: (e: unknown) => void; onDone: () => void }) {
  const [at, setAt] = useState<{ vendor: "claude" | "codex"; s?: Signing }>(), [code, setCode] = useState(""), [busy, setBusy] = useState(false), end = () => { setAt(undefined); setCode(""); setBusy(false) }
  const begin = (vendor: "claude" | "codex") => { const tab = vendor === "claude" ? open_() : null; setAt({ vendor }); act.signIn(vendor).then(s => { if (tab) tab.location.href = s.url; setAt({ vendor, s }) }, e => { tab?.close(); end(); onWhy(e) }) }
  /* its page says when it is done: until then the box stays, so the button can be pressed again */
  const finish = async () => { if (!at?.s) return; setBusy(true); try { for (let i = 0; i < 40; i++) if (!(await act.signed(at.vendor, at.s.id, code.trim() || undefined)).pending) { onDone(); return end() } setBusy(false) } catch (e) { end(); onWhy(e) } }
  return <><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" className="-ml-2 self-start px-2"><Plus />Sign in to another</Button></DropdownMenuTrigger><DropdownMenuContent align="start" className="w-48">{(["claude", "codex"] as const).map(v => <DropdownMenuItem key={v} className="gap-2" onSelect={() => begin(v)}>{AI[v].mark}{AI[v].name}</DropdownMenuItem>)}<DropdownMenuItem asChild className="gap-2"><a href={today("settings/ai")}>{AI.google.mark}Gemini</a></DropdownMenuItem></DropdownMenuContent></DropdownMenu>
    <Dialog open={!!at} onOpenChange={o => !o && end()}><DialogContent className="gap-4 rounded-xl p-4 sm:max-w-sm" aria-describedby={undefined}><DialogTitle className="text-xl font-semibold">Sign in to {at && AI[at.vendor].name}</DialogTitle>{!at?.s ? <p className="starting rounded-lg bg-muted px-3 py-2 text-sm">Opening its page</p> : <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); void finish() }}>
      {at.vendor === "codex" && <p className="flex items-center justify-between rounded-lg bg-muted px-3 py-2">Type this code there<b className="font-mono text-lg tracking-wider select-all">{at.s.code}</b></p>}<Button variant="secondary" asChild><a href={at.s.url} target="_blank" rel="noreferrer"><ExternalLink />Open its page</a></Button>
      {at.vendor === "claude" && <Input autoFocus aria-label="Code" placeholder="Paste the code it gives you" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} />}<Button type="submit" disabled={busy || (at.vendor === "claude" && !code.trim())}>{busy ? "Connecting" : "Connect"}</Button></form>}</DialogContent></Dialog></>
}

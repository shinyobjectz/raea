import { icon, toast } from "/ui.js"
import { esc } from "/base.js"
import { headIcon } from "/boards.js"
import { PERIOD, dollarAmount, monthlyFraction } from "./settings-controls.js"

export const money = (n) => n == null ? "None" : `$${n.toFixed(2)}`
/** a meter: grey, amber from 80%, red at 100% */
const meter = (f) => `<span class="meter${f >= 1 ? " full" : f >= 0.8 ? " near" : ""}"><i style="width:${Math.round(Math.min(1, Math.max(0, f)) * 100)}%"></i></span>`

/** The usage report gives separate views of the same spending. An agent's limit can run on a different clock. */
export function paidTools({s,usage,agents,access},{row,set,editing,workspace}) {
  if(!s || !usage) return set([row({title:"Could not load workspace usage"})])
  const by = usage.by_agent.filter(a=>a.spent_usd > 0 || a.budget)
  const tools = usage.by_tool.filter(t=>t.usd >= 0.005)
  const since = new Date(usage.starts).toLocaleDateString([], {month:"long",day:"numeric",timeZone:"UTC"})
  const section=(title,rows)=>rows.length?`<section class="set-group"><h3 class="set-gh">${title}</h3>${set(rows)}</section>`:""
  const heading = "Workspace spending limit"
  const limit = editing
    ? row({ ic: icon("gauge"), title: heading, sub: "Dollars per month. Leave blank to remove the limit.", right: `<span class="ctl"><input class="set-field" data-inline-field inputmode="decimal" size="6" placeholder="100" value="${esc(String(s.limit_usd ?? ""))}" aria-label="Monthly limit in dollars"><button class="change key" data-inline-ok>Save</button><button class="change" data-inline-cancel>Cancel</button></span>`, q: "budget cap limit" })
    : row({ ic: icon("gauge"), title: heading, sub: "Reaching the monthly limit pauses work across the workspace.", v: money(s.limit_usd), right: access.canOwn?'<button class="change" data-inline="limit">Change</button>':"", q: "budget cap limit monthly" })
  return section("Paid tools",[
    row({ic:icon("wallet"),title:money(usage.total_usd)+" this month",sub:"Since "+since+". Manage ad budgets on the ad platform.",q:"usage cost month"}),
    limit,
    row({ic:icon("models"),title:"Model costs",sub:"Check provider subscriptions and usage separately",go:"#/settings/models"}),
  ]) + section("By tool",tools.map(t=>row({ic:icon("gauge"),title:esc(t.name),v:money(t.usd)}))) +
    section("Project spending by identity",(usage.by_client||[]).map(c=>row({
      ic:icon("user"),title:esc(c.id?c.name:"No identity"),v:money(c.spent_usd),
      sub:c.projects===1?"1 project":c.projects+" projects",
    }))) +
    section("Agent budgets",[
      ...by.map(a=>{
        const ag=agents.find(x=>x.id===a.id), f=monthlyFraction(a)
        const limit=a.budget ? money(a.budget.usd)+" "+PERIOD[a.budget.period] : "No individual limit"
        return row({ic:headIcon(ag?.look,16),title:esc(a.name),sub:limit+(f===null?"":meter(f)),v:money(a.spent_usd),
          go:ag?"#/agents/"+encodeURIComponent(a.id):"",q:"agent usage budget"})
      }),
      row({ic:icon("bot"),title:"Manage individual limits",sub:"Choose an agent to change its spending limit",go:workspace?"#/settings/agents":"#/agents"}),
    ])
}

export function spendHtml(b) {
  return `<section class="agp-card"><h2>Spend</h2>
    <p class="agp-sub">This limit covers paid tools for this agent. Manage campaign budgets on the ad platform. Leave blank for no individual limit.</p>
    <div class="agp-spend"><span class="agp-dollar">$</span><input id="agp-usd" inputmode="decimal" placeholder="No limit" value="${b ? esc(String(b.usd)) : ""}"><span id="agp-per"></span></div></section>`
}

export function bindSpend(a,usd,mountSelect,patch) {
  const per = ["day", "week", "month", "project", ...(a.budget?.period === "total" ? ["total"] : [])]
  let period = a.budget?.period ?? "month"
  const saveSpend = () => {
    const v = usd.value.trim()
    const n = dollarAmount(v)
    if(n===undefined) {
      usd.value=a.budget?.usd ?? ""
      return toast("Enter a dollar amount with up to two decimal places. The limit hasn’t changed.")
    }
    const next = n===null ? null : { usd: n, period }
    if (JSON.stringify(next) === JSON.stringify(a.budget ?? null)) return
    patch({ budget: next }, next ? `Up to $${n} ${PERIOD[period]}` : "No spending limit")
  }
  usd.onblur = saveSpend
  usd.onkeydown = (e) => e.key === "Enter" && usd.blur()
  mountSelect("#agp-per", { options: per.map((v) => ({ value: v, label: PERIOD[v] })), value: period, onChange: (v) => { period = v; saveSpend() } })
}

// Empty clears a limit. Invalid text leaves the saved value alone.
export function dollarAmount(input) {
  const text=input.trim()
  if(!text) return null
  const amount=Number(text)
  if(/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(text) && Number.isFinite(amount)) return amount
}
export const PERIOD = { day:"a day", week:"a week", month:"a month", project:"a project", total:"in all" }

// The usage report covers one calendar month. Other limits use different windows.
export function monthlyFraction({spent_usd,budget}) {
  return budget?.period==="month" && budget.usd>0 ? spent_usd/budget.usd : null
}

// Shared by models, skills and agents. A missing identity must never read as workspace access.
export function scopeOf({clients},item) {
  return item.client ? clients.find(c=>c.id===item.client)?.name || "Identity" : "Workspace"
}

// Settings only offers controls the current viewer can use. The server enforces every change.
export function settingsAccess(you,people) {
  const owner=you?.role==="owner" || you?.kind==="key"
  const admin=owner || you?.role==="admin"
  return {admin,canOwn:owner || (admin && Array.isArray(people) && !people.some(p=>p.role==="owner"))}
}

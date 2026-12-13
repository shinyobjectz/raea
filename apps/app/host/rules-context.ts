// What an agent the feed launches reads about rules and the fingerprint with its project's context (useAgentSession's
// context, src/agent/rulesContext.ts): the feed runs `raea context` on a scratch copy of the brief, which has the
// person's taste but not the workspace's house rules or the project's own, so they come here, each with when it
// applies and what checks it; then how to keep them (rules_read, rule_add) and how the project's work is
// judged by the fingerprint (Shane 11-16: "im not entirely sure ive ever seen an agent use it": until now an agent heard
// of it only if it read the skill's fingerprint page).
import type { Judge } from "./fingerprint.ts"
import type { RulesFile, RuleRow } from "./rules.ts"

const how = (r: RuleRow) =>
  [r.when && `when ${r.when}`, r.check && `raea check measures ${r.check.form} ${r.check.value}`, r.run && `checked by ${r.run}`, r.axis && `fingerprint axis ${r.axis}`, r.by && `${r.by}'s${r.kept ? "" : ", waiting for the person to keep it"}`].filter(Boolean).join("; ")

/** The workspace's and the project's rules, then how to keep them and the fingerprint, as one section of the context. */
export function rulesContext(files: RulesFile[], judge: Judge | null): string {
  const near = files.filter((f) => f.level !== "yours" && !f.missing)
  const blocks = near.map((f) => {
    const rules = f.sections.flatMap((s) => s.rules.map((r) => `- [${s.heading}] ${r.text}${how(r) ? ` (${how(r)})` : ""}`))
    return `${f.level === "project" ? "PROJECT" : "WORKSPACE"} ${f.place} (${f.file})\n${f.error ? `(raea can't read it: ${f.error})` : rules.join("\n") || "(no rules yet)"}`
  })
  const lines = [
    "Besides the person's taste above, this work follows the workspace's house rules and the project's own rules, nearest first: the project's, then the workspace's, then the person's. A rule's when says when it applies; where two disagree, the nearer wins.",
    ...blocks,
    "Keeping them: rules_read lists every rule as it stands (the person can change them while you work). Keep to them as you make the work: raea's one check runs after each render, and the person reviews the rest. When the person states a standing preference (\"make this a rule\", \"always…\", \"never again…\"), add it with rule_add to the project: it holds at once, and they keep, change or drop it in Fingerprint › Rules.",
    judge
      ? `Fingerprint: ${judge.name} is what raea has learned of the person's eye for this project (${judge.why}). Read what it has learned (\`raea fingerprint report\`) before you make the piece; it's context, never a grade on your work.`
      : "Fingerprint: none judges this project yet (the person makes one in Fingerprint).",
  ]
  return `===== RULES (the raea app: workspace and project) =====\n\n${lines.join("\n\n")}\n`
}

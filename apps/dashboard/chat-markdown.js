import { esc } from "/base.js"

/* ---------- the agent's words: markdown as Streamdown sets it (fences, tables, quotes, links), escaped first ---------- */

function inl(t) {
  return String(t).split(/(`[^`\n]+`)/).map((x, i) => {
    if (i % 2) return `<code>${esc(x.slice(1, -1))}</code>`
    return esc(x)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?'"])/g, '$1<a href="$2" target="_blank" rel="noreferrer">$2</a>')
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
      .replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
      .replace(/~~(.+?)~~/g, "<s>$1</s>")
  }).join("")
}
export function mdx(src, depth = 0) {
  const L = String(src ?? "").replace(/\r/g, "").split("\n")
  const out = []
  let i = 0
  const isList = (l) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l)
  while (i < L.length) {
    const l = L[i]
    const fence = /^\s*(```|~~~)\s*([\w+-]*)/.exec(l)
    if (fence) {
      const body = []
      i++
      while (i < L.length && !L[i].trim().startsWith(fence[1])) body.push(L[i++])
      i++
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`)
      continue
    }
    if (!l.trim()) { i++; continue }
    const h = /^\s*(#{1,6})\s+(.*)/.exec(l)
    if (h) { const n = Math.min(4, h[1].length + 1); out.push(`<h${n}>${inl(h[2])}</h${n}>`); i++; continue }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l)) { out.push("<hr>"); i++; continue }
    if (/^\s*>/.test(l)) {
      const q = []
      while (i < L.length && /^\s*>/.test(L[i])) q.push(L[i++].replace(/^\s*>\s?/, ""))
      out.push(`<blockquote>${depth < 6 ? mdx(q.join("\n"), depth + 1) : esc(q.join("\n"))}</blockquote>`)
      continue
    }
    if (l.includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(L[i + 1] ?? "")) {
      const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())
      const head = cells(l)
      const rows = []
      i += 2
      while (i < L.length && L[i].includes("|") && L[i].trim()) rows.push(cells(L[i++]))
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inl(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inl(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`)
      continue
    }
    if (isList(l)) {
      const ordered = /^\s*\d/.test(l)
      const items = []
      while (i < L.length && (isList(L[i]) || (/^\s{2,}\S/.test(L[i]) && items.length))) {
        if (isList(L[i])) items.push(L[i].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""))
        else items[items.length - 1] += `\n${L[i].trim()}`
        i++
      }
      out.push(`<${ordered ? "ol" : "ul"}>${items.map((x) => `<li>${x.split("\n").map(inl).join("<br>")}</li>`).join("")}</${ordered ? "ol" : "ul"}>`)
      continue
    }
    const para = []
    while (i < L.length && L[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>)/.test(L[i]) && !isList(L[i])) para.push(L[i++])
    if (!para.length) para.push(L[i++])
    out.push(`<p>${para.map(inl).join("<br>")}</p>`)
  }
  return out.join("")
}

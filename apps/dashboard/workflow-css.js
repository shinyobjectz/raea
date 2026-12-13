// The workflow builder's styles (workflow.js, stepcard.js, qsource.js), added once when it first opens. It uses the
// page's tokens (index.html :root) and ui.js's look: white cards on the page's warm grey, one accent, quiet lines.
const CSS = `
#panel.wf-wide { width: min(780px, 100vw); }
.wf { display: flex; flex-direction: column; gap: 14px; }
.wf-note { display: flex; gap: 9px; align-items: flex-start; margin: 0; padding: 10px 12px; border-radius: 10px; background: var(--col); color: var(--ink-2); font-size: 13px; line-height: 1.45; }
.wf-note svg { flex: none; margin-top: 1px; color: var(--ink-3); }
.wf-note.warn { background: var(--accent-soft); color: var(--accent-ink); }
.wf-note.warn svg { color: var(--accent-ink); }
.wf-line { position: relative; list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.wf-line::before { content: ""; position: absolute; left: 17px; top: 22px; bottom: 22px; width: 2px; background: repeating-linear-gradient(to bottom, var(--line) 0 6px, transparent 6px 10px); }
.wf-node { position: relative; display: grid; grid-template-columns: 36px 1fr; gap: 12px; align-items: start; }
.wf-dot { position: relative; z-index: 1; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: var(--card); border: 1px solid var(--line); color: var(--ink-2); margin-top: 6px; }
.wf-dot .head { width: 20px !important; height: 24px !important; background-size: contain; background-repeat: no-repeat; background-position: center bottom; }
.wf-node.wf-agent .wf-dot { border-radius: 11px; }
.wf-node.wf-person .wf-dot { background: var(--dot-bg, var(--accent-soft)); border-color: var(--dot-line, #f6c4ae); color: var(--dot-ink, var(--accent-ink)); }
.wf-start .wf-dot { background: var(--ink); border-color: var(--ink); color: #fff; }
.wf-end .wf-dot { background: var(--col); border-color: var(--line-2); color: var(--ink-2); }
.wf-card { min-width: 0; background: var(--card); border: 1px solid var(--line); border-radius: 12px; transition: border-color .15s, box-shadow .15s; }
.wf-card:hover { border-color: #d3d1ca; }
.wf-node.open > .wf-card { border-color: #d3d1ca; box-shadow: var(--shadow); }
.wf-head { display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 14px; min-height: 48px; cursor: pointer; border-radius: 12px; }
.wf-head:focus-visible { outline: 2px solid var(--brand, #141416); outline-offset: -2px; }
.wf-grip { flex: none; width: 18px; height: 28px; margin-left: -8px; display: grid; place-items: center; color: #b9b8b3; cursor: grab; border-radius: 5px; touch-action: none; }
.wf-grip:hover { color: var(--ink-2); background: var(--col); }
.wf-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.wf-t b { font-size: 14px; font-weight: 600; letter-spacing: -.005em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-t small { font-size: 12.5px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-kind { flex: none; font-size: 11.5px; font-weight: 500; padding: 3px 8px; border-radius: 999px; background: var(--col); color: var(--ink-2); white-space: nowrap; }
.wf-kind.stop { background: var(--dot-bg, var(--accent-soft)); color: var(--dot-ink, var(--accent-ink)); }
@media (max-width: 520px) { .wf-kind { display: none; } .wf-node { grid-template-columns: 30px 1fr; gap: 8px; } .wf-dot { width: 30px; height: 30px; } .wf-line::before { left: 14px; } }
.wf-ib { flex: none; width: 28px; height: 28px; display: grid; place-items: center; border: 0; background: none; border-radius: 7px; color: var(--ink-3); }
.wf-ib:hover, .wf-ib[aria-expanded="true"] { background: var(--col); color: var(--ink); }
.wf-chev { transition: transform .2s var(--ease); }
.wf-node.open .wf-chev { transform: rotate(180deg); }
.wf-body { display: none; padding: 4px 16px 16px; border-top: 1px solid var(--line); flex-direction: column; gap: 14px; }
.wf-node.open .wf-body { display: flex; padding-top: 14px; }
.wf-start.open .wf-body { padding-top: 12px; }
.wf-start .wf-head { min-height: 56px; }
.wf-f { display: flex; flex-direction: column; gap: 6px; }
.wf-f > label, .wf-f > span { font-size: 12.5px; font-weight: 500; color: var(--ink-2); }
.wf-f small { font-size: 12px; color: var(--ink-3); line-height: 1.4; }
.wf-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 620px) { .wf-row { grid-template-columns: 1fr; } }
.wf-in { font: inherit; font-size: 14px; color: var(--ink); border: 1px solid var(--line); border-radius: 8px; padding: 9px 12px; width: 100%; background: var(--card); }
.wf-in:focus { outline: 2px solid var(--brand, #141416); outline-offset: 0; border-color: transparent; }
.wf-seg { display: flex; flex-wrap: wrap; gap: 6px; }
.wf-seg button { display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); font: inherit; font-size: 13px; color: var(--ink); }
.wf-seg button[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: #fff; }
.wf-checks { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px; border: 1px solid var(--line); border-radius: 8px; min-height: 42px; }
.wf-checks:focus-within { outline: 2px solid var(--brand, #141416); border-color: transparent; }
.wf-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 6px 4px 9px; border-radius: 6px; background: var(--col); color: var(--ink-2); box-shadow: inset 0 0 0 1px var(--line); font-size: 13px; }
.wf-chip svg { flex: none; }
.wf-chip button { border: 0; background: none; padding: 0 2px; color: inherit; opacity: .6; line-height: 1; font-size: 15px; }
.wf-chip button:hover { opacity: 1; }
.wf-checks input { flex: 1; min-width: 160px; border: 0; outline: 0; font: inherit; font-size: 13.5px; padding: 4px 6px; background: none; }
.wf-ideas { display: flex; flex-wrap: wrap; gap: 6px; }
.wf-ideas button { border: 1px dashed var(--line); background: none; border-radius: 6px; padding: 3px 8px; font: inherit; font-size: 12.5px; color: var(--ink-3); }
.wf-ideas button:hover { color: var(--ink); border-color: var(--ink-3); }
.wf-try-btn { align-self: flex-start; border: 1px solid var(--line); background: var(--card); border-radius: 7px; padding: 4px 10px; font: inherit; font-size: 12.5px; font-weight: 500; color: var(--ink-2); }
.wf-try-btn:hover:not(:disabled) { border-color: var(--ink-3); color: var(--ink); }
.wf-try-btn:disabled { opacity: .5; }
.wf-tried { border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px 4px; }
.wf-tried-h { display: flex; align-items: baseline; gap: 8px; font-size: 12.5px; color: var(--ink-2); padding-bottom: 4px; }
.wf-tried-h > span { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-tried-h b { font-weight: 550; color: var(--ink); }
.wf-tried-h small { font-variant-numeric: tabular-nums; }
.wf-tried-h button { border: 0; background: none; padding: 0; font: inherit; font-size: 12.5px; color: var(--ink-2); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line); }
.wf-tried-h button:hover { color: var(--ink); text-decoration-color: var(--ink-3); }
.wf-tried-err { margin: 0 0 6px; font-size: 12.5px; color: var(--bad); }
.wf-house { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--ink-3); }
.wf-house span { display: inline-flex; align-items: center; gap: 5px; }
.wf-house b { font-weight: 500; color: var(--ink-2); }
.wf-gap { position: relative; height: 30px; display: grid; grid-template-columns: 36px 1fr; gap: 12px; }
.wf-plus { position: relative; z-index: 1; justify-self: center; align-self: center; width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--line); background: var(--page); color: var(--ink-3); display: grid; place-items: center; padding: 0; opacity: 0; transition: opacity .15s, transform .15s; }
.wf-gap:hover .wf-plus, .wf-plus:focus-visible, .wf-plus[aria-expanded="true"], .wf-gap.last .wf-plus { opacity: 1; }
.wf-plus:hover, .wf-plus[aria-expanded="true"] { color: #fff; background: var(--ink); border-color: var(--ink); transform: scale(1.1); }
.wf-gap .wf-hint { align-self: center; font-size: 12px; color: var(--ink-3); opacity: 0; transition: opacity .15s; }
.wf-gap:hover .wf-hint, .wf-gap.last .wf-hint { opacity: 1; }
.wf-line.dragging .wf-gap { visibility: hidden; }
.wf-node.drag { z-index: 5; }
.wf-node.drag > .wf-card { box-shadow: var(--shadow-pop); border-color: var(--ink-3); }
.wf-line.dragging .wf-node:not(.drag) { transition: transform .15s var(--ease); }
.wf-q .fe { margin-left: 30px; }
.wf-q-count { font-size: 12px; color: var(--ink-3); font-weight: 400; }
.wf-probs { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--bad); }
.wf-end-t { padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
.wf-end-t b { font-size: 14px; font-weight: 600; }
.wf-end-t small { font-size: 12.5px; color: var(--ink-3); }
.wf-tip { font-size: 12px; color: var(--ink-3); display: flex; gap: 6px; align-items: center; }

/* a choice question's options: typed in, or synced from a source (qsource.js) */
.qs { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 8px 0 2px; font-size: 12.5px; color: var(--ink-3); }
.qs-btn { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; padding: 4px 8px; font: inherit; font-size: 12.5px; color: var(--ink); }
.qs-btn:hover, .qs-btn[aria-expanded="true"] { border-color: var(--ink-3); }
.qs-btn img.ui-logo { width: 14px; height: 14px; }
.qs-meta { display: inline-flex; align-items: center; gap: 8px; }
.qs-re { border: 0; background: none; padding: 2px 4px; border-radius: 5px; color: var(--ink-3); display: inline-flex; align-items: center; gap: 4px; font: inherit; font-size: 12.5px; }
.qs-re:hover { background: var(--col); color: var(--ink); }
.qs-re.spin svg { animation: ui-spin .7s linear infinite; }
.qs-prev { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 5px; }
.qs-prev span { padding: 3px 8px; border-radius: 6px; background: var(--col); color: var(--ink-2); font-size: 12.5px; }
.qs-err { flex-basis: 100%; display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; background: var(--bad-soft); color: var(--bad); font-size: 12.5px; }
.qs-err a { color: var(--bad); font-weight: 500; text-decoration: underline; text-underline-offset: 3px; margin-left: auto; white-space: nowrap; }
.blk.ask.qs-synced .opts { display: none; }
@keyframes ui-spin { to { transform: rotate(360deg); } }
/* room to breathe (11-23, Shane: "the padding on the cards and form builder look too tight") */
.wf-line { gap: 2px; }
.wf-head { padding: 14px 14px 14px 18px; min-height: 58px; gap: 12px; }
.wf-start .wf-head { min-height: 62px; }
.wf-t { gap: 3px; }
.wf-body { padding: 6px 22px 22px; gap: 18px; }
.wf-node.open .wf-body { padding-top: 18px; }
.wf-start.open .wf-body { padding-top: 16px; }
.wf-end-t { padding: 16px 18px; gap: 3px; }
.wf .fe { padding: 2px 0; }
.wf .ask { margin: 12px 0 8px; padding: 16px 18px 18px; border-radius: 12px; }
.wf .ask:hover { background: var(--page); }
.wf .blk { margin: 12px 0; }
.wf .doc > .blk + .blk { margin-top: 10px; }
.wf .well { margin-top: 12px; }
.wf .opts { margin-top: 10px; }
.wf .fe-add { margin-top: 6px; }
.wf input:not([type=checkbox]):not([type=radio]), .wf select, .wf textarea { min-height: 38px; }
`
let added = false
export function addStyles() {
  if (added) return
  added = true
  const s = document.createElement("style")
  s.textContent = CSS
  document.head.append(s)
}

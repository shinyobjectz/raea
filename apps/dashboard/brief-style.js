let styled = false
export function style() {
  if (styled) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="brf-css">
.brf-bar { position: relative; display: flex; align-items: center; gap: 8px; height: 42px; padding: 0 5px 0 12px; border: 1px solid var(--line, #e6e5e1); border-radius: 11px; background: var(--card); transition: height .22s var(--ease, ease), border-color .15s, box-shadow .15s, background .15s; }
.brf-bar:hover { border-color: #d3d1ca; }
.brf-bar:focus-within { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-ring); }
.brf.bad .brf-bar { border-color: var(--bad, #b42318); }
.brf-s { flex: none; position: relative; display: grid; place-items: center; width: 16px; height: 16px; color: var(--ink-3, #75747b); transition: width .22s var(--ease, ease), height .22s var(--ease, ease), background .2s, border-radius .2s; }
.brf-s i { position: absolute; inset: 0; display: grid; place-items: center; transition: opacity .18s, transform .22s var(--ease, ease); }
.brf-s2 { opacity: 0; transform: translateY(3px); }
.brf-bar input { flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: none; font: 400 14px var(--sans); color: var(--ink); }
.brf-bar input::placeholder { color: #a9a8ae; transition: color .2s; }
.brf-srcs { display: none; flex: none; align-items: center; gap: 4px; }
.brf-srcs i { width: 24px; height: 24px; border-radius: 7px; background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1); display: grid; place-items: center; color: var(--ink-3, #75747b); }
.brf-srcs img.ui-logo { width: 14px; height: 14px; }
.brf-up { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px; border: 0; border-radius: 8px; background: var(--col); font: 500 13px var(--sans); color: var(--ink-2, #44434a); cursor: pointer; transition: background .15s, color .15s; }
.brf-up:hover { background: var(--line); color: var(--ink); }
.brf-up:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }
/* empty and not in use: a drop card (drop it, or search) with the places it searches */
.brf.idle .brf-bar { height: 64px; padding: 0 12px 0 14px; gap: 12px; border-style: dashed; border-color: #d3d1ca; cursor: text; }
.brf.idle .brf-bar:hover { border-color: var(--ink-3); }
.brf.idle .brf-s { width: 36px; height: 36px; border-radius: 10px; background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1); color: var(--ink-2, #44434a); }
.brf.idle .brf-s1 { opacity: 0; transform: translateY(-3px); } .brf.idle .brf-s2 { opacity: 1; transform: none; }
.brf.idle .brf-bar input { font-weight: 500; cursor: text; }
.brf.idle .brf-bar input::placeholder { color: var(--ink-2, #44434a); }
.brf.idle .brf-srcs { display: inline-flex; }
.brf.idle .brf-up { background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1); }
.brf.drop .brf-bar { border-style: dashed; border-color: var(--brand); background: var(--brand-soft); box-shadow: 0 0 0 3px var(--brand-ring); }
.brf.drop .brf-bar input::placeholder { color: var(--brand-ink); }
.brf.drop .brf-s { color: var(--brand-ink); }
.brf-res { max-height: 320px; overflow-y: auto; overscroll-behavior: contain; padding: 4px; }
.brf-g { padding: 8px 10px 4px; font: 600 11px/1.2 var(--sans); letter-spacing: .05em; text-transform: uppercase; color: var(--ink-3, #75747b); }
.brf-row { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 10px; border-radius: 8px; cursor: pointer; }
.brf-row[aria-selected="true"] { background: var(--col); }
.brf-row.wait { cursor: default; color: var(--ink-3, #75747b); }
.brf-row.wait b { font-weight: 400; }
.brf-ic { flex: none; width: 28px; height: 28px; border-radius: 8px; background: var(--col); color: var(--ink-2, #44434a); display: grid; place-items: center; }
.brf-ic img.ui-logo { width: 16px; height: 16px; }
.brf-logos { display: inline-flex; gap: 1px; } .brf-logos img.ui-logo { width: 11px; height: 11px; }
.brf-n { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; position: relative; }
.brf-n b, .brf-n a { font-weight: 500; font-size: 13.5px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: none; }
.brf-n a:hover { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line); }
.brf-n small { font-size: 12px; color: var(--ink-3, #75747b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brf-k { flex: none; font: 500 11px/1 var(--sans); color: var(--ink-3, #75747b); padding: 3px 5px; border: 1px solid var(--line, #e6e5e1); border-radius: 5px; opacity: 0; }
.brf-row[aria-selected="true"] .brf-k { opacity: 1; }
.brf-go { flex: none; font: 550 12.5px var(--sans); color: var(--ink); padding: 5px 10px; border-radius: 7px; border: 1px solid var(--line, #e6e5e1); }
.brf-say { margin: 0; padding: 10px 10px 6px; font-size: 13px; color: var(--ink-3, #75747b); }
.brf-spin { flex: none; width: 28px; height: 28px; display: grid; place-items: center; }
.brf-spin::after { content: ""; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--line, #e6e5e1); border-top-color: var(--ink-3, #75747b); animation: brf-turn .7s linear infinite; }
@keyframes brf-turn { to { transform: rotate(360deg); } }
.brf-list { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.brf-item { display: flex; align-items: center; gap: 10px; padding: 7px 6px 7px 7px; border: 1px solid var(--line, #e6e5e1); border-radius: 11px; background: var(--card); animation: brf-in .22s var(--ease, ease); }
@keyframes brf-in { from { opacity: 0; transform: translateY(-4px) scale(.99); } }
.brf-item.ok .brf-ic { background: var(--brand-soft); color: var(--brand-ink); }
.brf-item.bad { border-color: color-mix(in srgb, var(--bad, #b42318) 30%, var(--card)); } .brf-item.bad small { color: var(--bad, #b42318); }
.brf-p { position: absolute; left: 0; right: 0; bottom: -4px; height: 2px; border-radius: 2px; background: var(--line); overflow: hidden; }
.brf-p::after { content: ""; position: absolute; inset: 0 auto 0 0; width: var(--p); background: var(--brand); transition: width .2s; }
.brf-item.up small { font-variant-numeric: tabular-nums; }
.brf-x { flex: none; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ink-3, #75747b); display: grid; place-items: center; cursor: pointer; }
.brf-x:hover { background: rgba(20,20,22,.05); color: var(--ink); }
.brf-sync { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border: 1px solid var(--line, #e6e5e1); border-radius: 999px; background: var(--card); font: 500 12px var(--sans); color: var(--ink-3, #75747b); cursor: pointer; }
.brf-sync:hover { color: var(--ink); border-color: #d3d1ca; }
.brf-sync[aria-pressed="true"] { background: var(--brand-soft); border-color: transparent; color: var(--brand-ink); }
.brf-review {font-size:13px;line-height:1.5}
.brf-review summary {cursor:pointer;padding:5px 0}
.brf-review>div {max-height:240px;overflow:auto;padding:6px 10px;border:1px solid var(--line);border-radius:8px}
.brf-review details>div,.brf-stage {display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;padding:4px 0}
.brf-review label {flex:1;min-width:120px;overflow-wrap:anywhere}
.brf-review input {width:auto;margin-right:4px}
.brf-review input[type=search] {width:100%;box-sizing:border-box;padding:7px 9px;margin:6px 0;font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:6px}
.brf-review details[hidden],.brf-review details>div[hidden] {display:none}
.brf-review button,.brf-stage button {font:inherit;cursor:pointer;background:none;border:none;color:var(--blue);font-size:12px}
.brf-ft { display: flex; flex-direction: column; gap: 6px; }
.brf-ft-h { display: flex; align-items: baseline; gap: 8px; font-size: 12.5px; color: var(--ink-3, #75747b); }
.brf-ft-s { font-size: 12px; color: var(--ink-4, #a9a8ae); }
.brf-ft-l { display: flex; flex-wrap: wrap; gap: 6px; }
.brf-chip, .brf-ft-add { display: inline-flex; align-items: center; gap: 6px; height: 28px; max-width: 100%; padding: 0 4px 0 9px; border: 1px solid var(--line, #e6e5e1); border-radius: 999px; background: var(--card); font: 500 12.5px var(--sans); color: var(--ink); }
.brf-chip i { display: grid; place-items: center; color: var(--ink-3, #75747b); }
.brf-chip.sug { background: var(--brand-soft); border-color: transparent; color: var(--brand-ink); } .brf-chip.sug i { color: inherit; }
.brf-chip b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brf-chip small { font-size: 11.5px; opacity: .65; font-variant-numeric: tabular-nums; }
.brf-chip button { width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; opacity: .6; display: grid; place-items: center; cursor: pointer; }
.brf-chip button:hover { opacity: 1; background: rgba(127,127,127,.15); }
.brf-ft-add { padding: 0 11px 0 9px; color: var(--ink-3, #75747b); border-style: dashed; cursor: pointer; }
.brf-ft-add:hover { color: var(--ink); border-color: #d3d1ca; }
.brf-notes { display:grid; grid-template-columns:1fr auto; align-items:center; gap:9px; width:min(360px,calc(100vw - 24px)); padding:14px; box-sizing:border-box; }
.brf-notes[hidden] { display:none; }
.brf-notes label { font:550 14px var(--sans); }
.brf-notes textarea,.brf-notes small { grid-column:1/-1; }
.brf-notes textarea { width:100%; min-height:105px; max-height:35vh; resize:vertical; }
.brf-notes small { font:400 12px/1.4 var(--sans); color:var(--ink-3); }
/* a narrow screen: Upload is its icon, and the drop card shows no logos */
@media (max-width: 560px) { .brf-up span { display: none; } .brf-up { padding: 0 9px; } .brf.idle .brf-srcs { display: none; } }
@media (prefers-reduced-motion: reduce) { .brf-item, .brf-spin::after { animation: none; } .brf-bar, .brf-s, .brf-s i { transition: none; } }
</style>`)
}

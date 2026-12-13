// Agents (Shane, 11-24: "combining agents and chats because ultimately it's the same: click into an agent to chat, and
// see sessions sorted by agents in the left panel"). Was Chats (11-23): every agent session in the workspace.
//   #/agents, #/chats    a new chat with the default agent
//   #/chats/@<agent>     a new chat with that agent (its row in the sidebar; its page is #/agents/<agent>, the gear)
//   #/chats (or /new)    a new workspace chat: the composer in the middle; the agent works as you, with your role. Beside
//                        it a sidebar (folds away) of the workspace's agents, each with its sessions under it (each
//                        folds), what's working or needs you first, then the latest
//   #/chats/<bot>~<id>   one session: its turns (what was asked, what the agent said, thought and did), live while a
//                        turn runs (watched over the API's SSE, the agent's ACP updates as Responses events), and a
//                        composer to ask again, or to stop the running turn and say something instead
// The API is /v1/chats (harness/chats-route.ts). Members see their own chats; admins every session.
import { skeleton } from "/thumbs.js"
import { icon, toast, contextMenu } from "/ui.js"
import { esc, ago, api, state, LOCAL, BASE, setTitleCount, authHeader } from "/app.js"
import { portrait } from "/portraits.js"
import { newAgent } from "/agents.js"
import { filesInto, SESSION_FILES_CSS } from "/sessionfiles.js"
import { findingsOf } from "/finding.js"
import * as CM from "/chatmedia.js"
import * as OS from "/outside.js"

const CSS = `${SESSION_FILES_CSS}${CM.CHAT_MEDIA_CSS}
/* the sidebar of sessions */
.cx { display: flex; height: 100%; }
.cx-side { flex: none; width: var(--cx-w, 288px); display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--line); position: relative; }
/* its right edge drags it wider or narrower (Shane 11-28: "sidebar resizable"); double-click puts it back */
.cx-drag { position: absolute; top: 0; right: -4px; bottom: 0; width: 8px; cursor: col-resize; z-index: 4; }
.cx-drag:hover, .cx-drag.on { background: linear-gradient(to right, transparent 3px, var(--line-2, #cfcdc8) 3px, var(--line-2, #cfcdc8) 5px, transparent 5px); }
.cx-title { margin: 0; padding: 18px 14px 12px; font-size: 17px; font-weight: 600; letter-spacing: -0.01em; color: var(--ink); }
.cx-find { margin: 0 10px 8px; position: relative; }
.cx-find input { width: 100%; height: 30px; padding: 0 10px 0 30px; border-radius: 8px; border: 1px solid var(--line); background: color-mix(in srgb, var(--ink) 3%, transparent); color: var(--ink); font: inherit; font-size: 12.5px; outline: none; }
.cx-find input:focus { border-color: var(--ink-4, #a3a2a8); }
.cx-find svg { position: absolute; left: 10px; top: 8px; color: var(--ink-4, #a3a2a8); pointer-events: none; }
.cx.closed .cx-side { display: none; }
.cx-main { flex: 1; min-width: 0; position: relative; display: flex; }
.cx-body { height: 100%; flex: 1; min-width: 0; }
/* beside the chat: a swipe graph (12-02), at half the room; over the chat where there isn't room for both */
.cx-dock { flex: none; width: clamp(440px, 52%, 900px); height: 100%; min-height: 0; border-left: 1px solid var(--line); background: var(--card); }
.cx-dock[hidden] { display: none; }
.cx-dock > .ai-root { height: 100%; }
.cx-rv { position: relative; height: 100%; min-height: 0; overflow: hidden; } /* the island's classes are scoped under .ai-root: its own height is the page's to set */
@media (max-width: 1180px) { .cx-dock { position: absolute; inset: 0 0 0 auto; width: min(100%, 680px); z-index: 6; box-shadow: -12px 0 32px -12px rgba(0,0,0,.18); } }
.cx-docked .sg { height: 100%; position: relative; }
.cx-docked .sg-main { padding: 14px 18px 32px; }
.cx-docked .sg-back, .cx-docked .sg-t h1 { display: none; }
.cx-docked .sg-scroll { margin: 0 -18px; padding: 0 18px 6px; }
.cx-docked .sg-grid tbody th { left: -18px; padding-left: 18px; }
.cx-docked .sg-has-side .sg-side { position: absolute; inset: 0 0 0 auto; width: min(400px, 100%); z-index: 2; box-shadow: -10px 0 28px -14px rgba(0,0,0,.25); }
.cx-sh { display: flex; align-items: center; gap: 2px; padding: 0 8px 8px 10px; }
.cx-sh .cx-find { flex: 1; min-width: 0; margin: 0 4px 0 0; }
.cx-tog { width: 28px; height: 28px; border: 0; background: none; border-radius: 7px; color: var(--ink-3); display: grid; place-items: center; }
.cx-tog:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.cx-open { position: absolute; top: 10px; left: 14px; z-index: 3; display: none; }
.cx.closed .cx-open { display: grid; }
.cx.closed .cs-head { padding-left: 52px; }
.cx-list { flex: 1; overflow-y: auto; padding: 0 8px 20px; }
.cx-g { margin-bottom: 6px; }
.cx-work { margin-top: 14px; }
.cx-day { padding: 12px 10px 4px; font-size: 11.5px; font-weight: 500; color: var(--ink-4, #a3a2a8); }
.cx-day:first-child { padding-top: 2px; }
.cx-g > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 6px; padding: 6px 10px; font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-3); border-radius: 6px; }
.cx-g > summary::-webkit-details-marker { display: none; }
.cx-g > summary::before { content: ""; width: 0; height: 0; border: 4px solid transparent; border-left-color: currentColor; margin-right: 1px; transition: transform .15s; }
.cx-g[open] > summary::before { transform: rotate(90deg) translateX(2px); }
.cx-g > summary span { margin-left: auto; font-weight: 500; letter-spacing: 0; font-variant-numeric: tabular-nums; }
.cx-g > summary:hover { color: var(--ink); }
.cx-r { display: grid; grid-template-columns: 10px minmax(0, 1fr); gap: 9px; align-items: start; width: 100%; padding: 7px 10px; border: 0; border-radius: 9px; background: none; text-align: left; }
.cx-r .ch-dot { margin-top: 6px; }
.cx-r:hover { background: rgba(20,20,22,.04); }
.cx-r[aria-current] { background: var(--card); box-shadow: var(--shadow); }
.cx-r .t, .cx-r .s { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cx-r .t { font-size: 13px; font-weight: 500; }
.cx-r .s { font-size: 11.5px; color: var(--ink-3); margin-top: 1px; }
.cx-none { color: var(--ink-3); font-size: 13px; padding: 8px 10px; margin: 0; }
/* an agent in the sidebar: its fold, its name (a new chat with it), its count and its page */
.cx-a { margin-bottom: 4px; }
.cx-ah { display: flex; align-items: center; gap: 2px; border-radius: 9px; }
.cx-ah:hover { background: rgba(20,20,22,.04); }
.cx-ah[aria-current] { background: var(--card); box-shadow: var(--shadow); }
.cx-af { flex: none; width: 24px; height: 30px; border: 0; background: none; color: var(--ink-4); display: grid; place-items: center; border-radius: 6px; }
.cx-af::before { content: ""; width: 0; height: 0; border: 4px solid transparent; border-left-color: currentColor; transition: transform .15s; transform: translateX(2px); }
.cx-a.open .cx-af::before { transform: rotate(90deg) translateY(-2px); }
.cx-af:hover { color: var(--ink); }
.cx-an { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 34px; border: 0; background: none; text-align: left; padding: 0 2px; font-size: 13px; font-weight: 500; color: var(--ink); }
.cx-an > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cx-an .n { flex: none; margin-left: auto; font-size: 11px; font-weight: 500; color: var(--ink-4); font-variant-numeric: tabular-nums; }
.cx-an .n.you { color: var(--accent); }
.cx-ag { flex: none; width: 26px; height: 26px; border: 0; background: none; border-radius: 6px; color: var(--ink-4); display: grid; place-items: center; opacity: 0; }
.cx-ah:hover .cx-ag, .cx-ag:focus-visible { opacity: 1; }
.cx-ag:hover { color: var(--ink); background: rgba(20,20,22,.06); }
.cx-ss { padding-left: 14px; }
.cx-a:not(.open) .cx-ss { display: none; }
.cx-more { border: 0; background: none; font-size: 12px; color: var(--ink-3); padding: 4px 10px 6px 29px; }
.cx-crew { display: flex; justify-content: space-between; gap: 8px; padding: 10px 14px 4px 18px; font-size: 11.5px; font-weight: 500; color: var(--ink-3); }
.cx-crew span:last-child { font-weight: 400; color: var(--ink-4, #a3a2a8); font-variant-numeric: tabular-nums; }
.cx-put .cx-r { opacity: .7; }
.cx-more:hover { color: var(--ink); }
.cx-add { display: flex; align-items: center; gap: 8px; width: 100%; height: 34px; border: 0; background: none; border-radius: 9px; padding: 0 10px 0 24px; font-size: 13px; color: var(--ink-3); margin-top: 4px; }
.cx-add:hover { color: var(--ink); background: rgba(20,20,22,.04); }
@media (max-width: 760px) { .cx-side { width: 220px; } }
.ch-dot { width: 8px; height: 8px; border-radius: 50%; background: #c9c8c4; justify-self: center; }
/* working is a grey that pulses, a failure a darker grey: colour is only for what needs you */
.ch-dot.run { background: var(--ink-3, #75747b); box-shadow: 0 0 0 0 rgba(20,20,22,.3); animation: ch-pulse 1.6s infinite; }
.ch-dot.bad { background: var(--ink-2, #44434a); }
@keyframes ch-pulse { 70% { box-shadow: 0 0 0 7px rgba(20,20,22,0); } 100% { box-shadow: 0 0 0 0 rgba(20,20,22,0); } }

/* one session, as the desktop app draws an agent's session (apps/app/src/agent/AgentView.tsx and AI Elements): a slim
   header, the conversation in a 720 px column, your words in a bubble, the agent's as prose, its calls folded into a
   line (ToolRun.tsx), and the composer docked over the end */
.cs { --ink-4: #a3a2a8; --side: var(--rail, #f3f1ec); display: flex; flex-direction: column; height: 100%; position: relative; }
.cs-head { flex: none; height: 48px; display: flex; align-items: center; gap: 10px; padding: 0 20px 0 24px; border-bottom: 1px solid var(--line); font-size: 12.5px; color: var(--ink-4); min-width: 0; }
.cs-head .head { flex: none; }
.cs-head h1 { margin: 0; font-size: 14px; font-weight: 500; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; max-width: 40ch; }
.cs-head .w { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.cs-head a { color: var(--ink-3); } .cs-head a:hover { color: var(--ink); }
.cs-head .grow { flex: 1; }
.cs-tag.cs-full { color: var(--bad, #c0392b); }
.cs-spend { margin-bottom: 8px !important; } .cs.has-spend .cs-turns { padding-bottom: 300px; } .cs.has-spend.has-goal .cs-turns { padding-bottom: 360px; }
.cs-head-lib { padding: 0 14px 0 14px; } .cs-head-host { flex: 1; min-width: 0; }
.cs-tag { flex: none; display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--line); border-radius: 5px; padding: 0 6px; font-size: 11px; line-height: 20px; color: var(--ink-4); background: none; }
button.cs-tag:hover { color: var(--ink-2); border-color: var(--line-2, #d6d4ce); }
.cs-tag .ch-dot { width: 6px; height: 6px; }
.cs-log { flex: 1; overflow-y: auto; isolation: isolate; }
.cs-turns { max-width: 720px; margin: 0 auto; padding: 24px 24px 184px; display: flex; flex-direction: column; gap: 24px; }
.cs-you { align-self: flex-end; max-width: 85%; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.cs-you .b { background: var(--col); border-radius: 10px; padding: 10px 14px; font-size: 14px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.cs-you .m { font-size: 11px; color: var(--ink-4); opacity: 0; transition: opacity .15s; }
.cs-you:hover .m { opacity: 1; }
.cs-queued .b { background: transparent; border: 1px dashed var(--line, rgba(127,127,127,.4)); color: var(--ink-3); }
.cs-queued .m { opacity: 1; }
.cs-goal { display: flex; align-items: baseline; gap: 8px; font-size: 12px; color: var(--ink-3); padding: 0 4px 8px; min-width: 0; }
.cs.has-goal .cs-dock { background: linear-gradient(to bottom, rgba(249,247,243,0), var(--page) 22px); }
.cs-goal .k { font-weight: 600; color: var(--ink-2); }
.cs-goal .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-2); }
.cs-goal .w { white-space: nowrap; max-width: 45%; overflow: hidden; text-overflow: ellipsis; }
.cs.has-goal .cs-turns { padding-bottom: 214px; }
.cs-goal .linkish { font: inherit; color: var(--ink-2); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; }
.cs-lightbox { position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,.82); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 32px; }
.cs-lightbox img, .cs-lightbox video { max-width: 100%; max-height: calc(100% - 40px); border-radius: 6px; }
.cs-lightbox .cap { color: rgba(255,255,255,.75); font-size: 12px; }
.cs-goal-line { align-self: center; font-size: 12px; color: var(--ink-4); padding: 2px 0; }
.cs-queued .linkish { font: inherit; color: var(--ink-2); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; }
.cs-agent { display: flex; flex-direction: column; gap: 14px; font-size: 14px; line-height: 1.65; min-width: 0; }
.cs-agent > .md + .md { margin-top: -4px; }

/* the agent's words: markdown, as Streamdown sets it */
.md { overflow-wrap: anywhere; }
.md > :first-child { margin-top: 0; } .md > :last-child { margin-bottom: 0; }
.md p { margin: 0 0 .7em; }
.md h2, .md h3, .md h4 { margin: 1.1em 0 .45em; font-weight: 600; line-height: 1.35; letter-spacing: -0.005em; }
.md h2 { font-size: 17px; } .md h3 { font-size: 15px; } .md h4 { font-size: 14px; }
.md ul, .md ol { margin: 0 0 .7em; padding-left: 1.35em; } .md li { margin: .2em 0; } .md li::marker { color: var(--ink-4); }
.md strong { font-weight: 600; }
.md a { color: inherit; text-decoration: underline; text-decoration-color: #c9c7c1; text-underline-offset: 2px; } .md a:hover { text-decoration-color: currentColor; }
.md code { font: 12.5px var(--mono); background: rgba(20,20,22,.055); padding: 1px 5px; border-radius: 5px; }
.md pre { margin: 0 0 .8em; background: var(--side); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; overflow-x: auto; }
.md pre code { background: none; padding: 0; font-size: 12.5px; line-height: 1.55; }
.md blockquote { margin: 0 0 .7em; padding-left: 12px; border-left: 2px solid var(--line); color: var(--ink-2); }
.md hr { border: 0; border-top: 1px solid var(--line); margin: 1.2em 0; }
.md table { border-collapse: collapse; margin: 0 0 .8em; font-size: 13px; display: block; overflow-x: auto; }
.md th, .md td { text-align: left; padding: 6px 12px 6px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
.md th { font-weight: 600; }

/* thinking (AI Elements' Reasoning) */
.cs-think > summary { display: inline-flex; align-items: center; gap: 8px; list-style: none; cursor: pointer; color: var(--ink-3); font-size: 13.5px; transition: color .15s; }
.cs-think > summary::-webkit-details-marker { display: none; }
.cs-think > summary:hover { color: var(--ink); }
.cs-think .tx { margin-top: 12px; color: var(--ink-3); font-size: 13.5px; }
.cs-think.live { display: flex; flex-direction: column; }
.cs-think.live .hd { display: inline-flex; align-items: center; gap: 8px; color: var(--ink-3); font-size: 13.5px; }
.cs-ic { flex: none; width: 16px; height: 16px; }
.cs-chev { flex: none; width: 14px; height: 14px; color: var(--ink-4); transition: transform .15s; }
details[open] > summary > .cs-chev { transform: rotate(180deg); }
.shim { background: linear-gradient(90deg, var(--ink-3) 0%, var(--ink-3) 35%, var(--ink) 50%, var(--ink-3) 65%, var(--ink-3) 100%); background-size: 250% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: cs-shim 1.6s linear infinite; }
@keyframes cs-shim { from { background-position: 100% 0; } to { background-position: -150% 0; } }

/* tool calls (ToolRun.tsx): a run in one line, its tiles stacked; opened, its calls grouped by kind */
.cs-run { border: 1px solid var(--line); border-radius: 10px; background: color-mix(in oklab, var(--side) 60%, var(--page)); font-size: 12.5px; }
.cs-run.one { padding: 4px 6px; }
.cs-run > summary { height: 36px; display: flex; align-items: center; gap: 10px; padding: 0 10px; list-style: none; cursor: pointer; min-width: 0; }
.cs-run > summary::-webkit-details-marker, .cs-call > summary::-webkit-details-marker { display: none; }
.cs-tiles { display: flex; align-items: center; flex: none; }
.cs-tiles > span { border-radius: 6px; background: color-mix(in oklab, var(--side) 60%, var(--page)); box-shadow: 0 0 0 2px color-mix(in oklab, var(--side) 60%, var(--page)); }
.cs-tiles > span + span { margin-left: -8px; }
.cs-tile { position: relative; flex: none; width: 20px; height: 20px; border-radius: 6px; display: grid; place-items: center; }
.cs-tile svg { width: 12.5px; height: 12.5px; }
.cs-tile.busy { animation: cs-pulse 1.4s ease-in-out infinite; }
.cs-tile .x { position: absolute; right: -2px; bottom: -2px; width: 8px; height: 8px; border-radius: 50%; background: var(--ink-2, #44434a); box-shadow: 0 0 0 2px var(--page); }
@keyframes cs-pulse { 50% { opacity: .45; } }
.cs-rt { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink-3); }
.cs-rt.busy, .cs-rt.bad { color: var(--ink-2); }
.cs-n { flex: none; font-size: 11px; color: var(--ink-4); font-variant-numeric: tabular-nums; }
.cs-failn { flex: none; font-size: 11px; line-height: 16px; padding: 0 4px; border-radius: 4px; color: var(--ink-2); background: var(--col); }
.cs-run-body { border-top: 1px solid var(--line); padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.cs-cs { height: 32px; display: flex; align-items: center; gap: 10px; padding: 0 4px; border-radius: 6px; min-width: 0; list-style: none; }
summary.cs-cs { cursor: pointer; } summary.cs-cs:hover { background: rgba(20,20,22,.04); }
.cs-call.bare .cs-cs { height: 28px; }
.cs-ct { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink-2); }
.cs-call.bare .cs-ct { color: var(--ink-3); }
.cs-ct.busy { color: var(--ink-2); } .cs-ct.bad { color: var(--ink); }
.cs-lang { flex: none; border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; font: 10px/16px var(--mono); color: var(--ink-4); }
.cs-nt { flex: none; font: 10px var(--mono); color: var(--ink-4); font-variant-numeric: tabular-nums; }
.cs-fail { flex: none; font-size: 11px; color: var(--ink-2); }
.cs-st { flex: none; width: 20px; display: grid; place-items: center; }
.cs-st i { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-4); }
.cs-st i.bad { background: var(--ink-2, #44434a); }
.cs-st i.run { width: 10px; height: 10px; background: none; border: 1.5px solid var(--ink-3); border-top-color: transparent; animation: cs-spin .8s linear infinite; }
@keyframes cs-spin { to { transform: rotate(360deg); } }
.cs-gl { margin-left: 13px; border-left: 1px solid var(--line); padding-left: 12px; }
.cs-cbody { margin: 4px 0 6px 30px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; font: 11.5px/1.55 var(--mono); }
.cs-cbody pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 240px; overflow: auto; color: var(--ink-3); font: inherit; }
.cs-cbody .cmd { color: var(--ink-2); }
.cs-cbody .out { border-top: 1px solid var(--line); padding-top: 6px; }
.cs-cbody .out.bad { color: var(--ink); }
.cs-cbody .del { color: oklch(0.55 0.15 25); } .cs-cbody .add { color: oklch(0.5 0.12 160); }
.cs-cbody.tx { font: 12.5px/1.55 var(--sans); white-space: pre-wrap; color: var(--ink-3); max-height: 240px; overflow: auto; }

/* a stop for a person, an end */
.cs-ask { border: 1px solid var(--line); border-radius: 10px; background: var(--side); font-size: 13px; }
.cs-ask > summary, .cs-ask > .hd { display: flex; align-items: center; gap: 10px; padding: 8px 12px; list-style: none; }
.cs-ask > summary { cursor: pointer; }
.cs-ask > summary::-webkit-details-marker { display: none; }
.cs-ask b { font-weight: 500; color: var(--ink); } .cs-ask .w { flex: 1; min-width: 0; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cs-ask .md { padding: 2px 12px 12px 42px; font-size: 13.5px; color: var(--ink-2); }
.cs-end { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-3); }
.cs-end.bad { color: var(--ink-2); }
.cs-end svg { flex: none; }
.cs-work { font-size: 13.5px; }

/* the composer (ui/Composer.tsx): one card, the box over a row of what it's sent as and the send button; docked over
   the end of the conversation */
.cs-dock { z-index: 5; position: absolute; left: 0; right: 0; bottom: 0; padding: 28px 24px 18px; background: linear-gradient(to bottom, rgba(249,247,243,0), var(--page) 34%); pointer-events: none; }
.cs-dock > * { pointer-events: auto; max-width: 720px; margin: 0 auto; }
.cmp { --ink-4: #a3a2a8; position: relative; display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 12px; background: var(--card); box-shadow: 0 12px 32px -20px rgba(20,20,22,.4); transition: border-color .15s; }
.cmp:focus-within { border-color: var(--line-2, #cfcdc7); }
.cmp textarea { display: block; width: 100%; box-sizing: border-box; border: 0; outline: none; resize: none; background: none; box-shadow: none; border-radius: 12px 12px 0 0; padding: 12px 14px 4px; font: inherit; font-size: 14px; line-height: 24px; min-height: 64px; max-height: 240px; color: var(--ink); }
.cmp textarea::placeholder { color: var(--ink-4); }
.cmp-row { display: flex; align-items: center; gap: 4px; padding: 0 8px 8px; min-width: 0; }
.cmp-tools { display: flex; align-items: center; gap: 2px; min-width: 0; flex: 1; }
.cmp-pill { height: 28px; display: inline-flex; align-items: center; gap: 6px; padding: 0 8px; border-radius: 6px; font-size: 12px; color: var(--ink-3); white-space: nowrap; min-width: 0; }
.cmp-pill span { overflow: hidden; text-overflow: ellipsis; }
.cmp-pill svg, .cmp-pill .head { flex: none; }
.cmp-hint { font-size: 11.5px; color: var(--ink-4); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 8px; }
.cmp-go { flex: none; width: 32px; height: 32px; border-radius: 8px; border: 0; display: grid; place-items: center; background: var(--ink); color: #fff; transition: background .15s, color .15s, opacity .15s; }
.cmp-go:hover { background: color-mix(in srgb, var(--ink) 88%, var(--card)); }
.cmp-go:disabled { background: rgba(20,20,22,.06); color: var(--ink-3); opacity: .5; cursor: default; }
.cmp-go.stop { background: rgba(20,20,22,.07); color: var(--ink); }
.cmp-go.stop:hover { background: rgba(20,20,22,.11); }

/* a new chat (chat/NewChat.tsx): the composer in the middle */
.cn { --ink-4: #a3a2a8; height: 100%; display: flex; align-items: center; justify-content: center; padding: 0 24px 96px; }
.cn-in { width: min(680px, 100%); }
.cn h2 { margin: 0 0 24px; text-align: center; font-size: 20px; font-weight: 500; letter-spacing: -0.01em; }
.cn-foot { margin: 12px 0 0; text-align: center; font-size: 11.5px; color: var(--ink-4); }
.cmp-ai { text-align: left; }
.cs-reader .cs-doc { width: min(860px, calc(100vw - 48px)); max-height: calc(100vh - 64px); overflow: auto; border-radius: 18px; }
.cn-away { margin: 0 auto 28px; max-width: 680px; text-align: left; }
/* the list folded away: its button carries a dot while a chat works or one waits on the person */
.cx-open[data-state]::after { content: ""; position: absolute; top: 4px; right: 4px; width: 7px; height: 7px; border-radius: 50%; background: var(--ink-3, #75747b); box-shadow: 0 0 0 2px var(--bg, #fff); }
.cx-open[data-state="run"]::after { animation: ch-pulse 1.6s infinite; }
.cx-open[data-state="you"]::after { background: #c0392b; }
@media (prefers-reduced-motion: reduce) { .cx-open[data-state="run"]::after { animation: none; } }
.cn-try { margin-top: 20px; display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
.cn-try button { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border: 1px solid var(--line); border-radius: 8px; background: none; font-size: 12.5px; color: var(--ink-3); transition: color .15s, border-color .15s, background .15s; }
.cn-try button:hover { border-color: var(--line-2, #d6d4ce); color: var(--ink); background: var(--card); }
.cs-loading { max-width: 720px; margin: 0 auto; padding: 28px 24px; }
@media (prefers-reduced-motion: reduce) { .ch-dot.run, .shim, .cs-tile.busy, .cs-st i.run { animation: none; } .shim { color: var(--ink-3); background: none; } }
`
let styled = false
const style = () => { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = CSS; document.head.append(s) }

let root = null
let main = null // the chat or session beside the sidebar
let side = null // the sidebar's list
let sessions = []
let loaded = false
let filter = ""
// the sidebar's agents folded open (each starts shut but the one you're with), and those showing all their sessions
let unfolded = new Set(JSON.parse(localStorage.getItem("chats.open") || "[]"))
const whole = new Set()
const SHOWN = 6 // an agent's latest sessions shown before "Show all"
const CREW = 4 // an agent's sessions under Agents' work before its "Show all"
let view = null // { kind: "new", agent } | { kind: "session", bot, id, agent, data, live, sending }
let stream = null // the running turn's reader: { abort(), turn }
// Messages written while a turn runs (Shane 11-15: "there's no clue that when i send a message its waiting to be
// delivered or delivered or what"): each waits in the thread, under the turn, and goes when the turn ends, in order.
// Send now stops the turn and sends it; Take back puts its words back in the box. Kept per session on this computer.
const QUEUE = "chat-queue"
const queueKey = (v) => `${v.bot}~${v.id}`
const queues = (() => { try { return JSON.parse(localStorage.getItem(QUEUE) || "{}") } catch { return {} } })()
const queueOf = (v) => (v?.bot && v?.id ? (queues[queueKey(v)] ??= []) : [])
// /goal (Shane 11-14: "make sure i can use /goal command in chat thats vital for me"), one loop with raea goal (11-26,
// Shane: "it can't stop unless all the goals pass, or all the rules in the brief"; raea's docs/goal.feature MK28-MK29).
// The agent first writes the person's condition as rules in the project's brief.ts (`goal: rules({...})`, or rules on
// the goal it already has). Each time a turn ends with the goal open, `raea check` decides in the session's
// folder (/v1/chats/:bot/:session/make); the agent saying it's met never closes it. What's still open goes back as the
// next turn. Stop pauses it, as do MAX_CHECKS checks and the same open items STALL checks running; /goal alone resumes
// it, /goal clear clears it.
const GOALS = "chat-goals", GOAL_MARK = "[raea /goal]", MAX_CHECKS = 40, STALL = 3
const goals = (() => { try { return JSON.parse(localStorage.getItem(GOALS) || "{}") } catch { return {} } })()
/** the sessions whose goal raea check is checking now */
const goalChecking = new Set()
const goalOf = (v) => (v?.bot && v?.id ? goals[queueKey(v)] : undefined)
/** goals met earlier in a chat: their checklists stay where they were met once a new message or goal follows */
const doneOf = (v) => (v?.bot && v?.id ? goals[`${queueKey(v)}#done`] ?? [] : [])
/** a met goal is put away when the chat moves on (a message, or a new /goal): an open one stays until it's met,
 *  cleared or replaced */
function retireGoal(v) {
  const gk = queueKey(v), g = goals[gk]
  if (!g?.met) return
  goals[`${gk}#done`] = [...(goals[`${gk}#done`] ?? []), g].slice(-20)
  delete goals[gk]
  saveGoals()
}
/** the goal as the composer draws it, in its frame */
function goalBox(v, running) {
  const g = goalOf(v)
  if (!g) return undefined
  const n = g.open?.length ?? 0
  const tone = g.met ? "met" : g.checking ? "checking" : g.paused ? "paused" : "working"
  const state = g.met ? "Met" : g.checking ? "Checking…" : g.paused ? `Paused: ${g.why}` : g.checks ? `${n} open · check ${g.checks}` : "Working toward it"
  const detail = g.met ? g.how : g.open?.length ? g.open.join("\n") : undefined
  return { text: g.text, state, tone, detail, onClear: () => goalTo({ op: "clear" }, running), onResume: g.paused ? () => goalTo({ op: "resume" }, running) : undefined }
}
const saveGoals = () => { try { localStorage.setItem(GOALS, JSON.stringify(goals)) } catch {} }
function goalCommand(text) {
  const m = /^\/goal(?:\s+([\s\S]*))?$/.exec(text.trim())
  if (!m) return null
  const rest = (m[1] ?? "").trim()
  if (!rest) return { op: "resume" }
  if (/^(clear|off|stop|none)$/i.test(rest)) return { op: "clear" }
  return { op: "set", text: rest }
}
const goalStart = (g) => `${GOAL_MARK} The person set a goal for this chat: ${g.text}\n\nBefore you start, write it as rules in the project's brief.ts, so raea can hold you to it: \`goal: rules({ aim: "their words", rules: [...] })\` from "raea/brief", each rule a command that must pass (\`run\`) or a file you deliver (\`file\`). If brief.ts already has a goal this is about, add this one beside it (\`goal\` takes a list) or add what it lacks to that one. Then work toward it; when it takes more than one step, plan the steps in the project's plan first. Each time you stop, raea runs \`raea check\` in this folder and keeps you going until it passes. Saying it's done doesn't end it.`
const goalCheck = (g, open) => `${GOAL_MARK} Check ${g.checks} of the goal: ${g.text}\n\n\`raea check\` says it isn't met yet:\n${open.map((x) => `- ${x}`).join("\n")}\n\nWork on what's open now. A rule that can't hold as written is the person's to change: say so and why, and don't weaken it yourself.`
/** what raea check still holds the goal on, one line each (its report's errors and broken checks) */
function openOf(made) {
  const r = made?.report
  if (!r) return [`raea check couldn't run in this folder (${(made?.said || "no answer").replace(/\s+/g, " ").slice(0, 200)})`]
  if (!(r.goals ?? []).some((g) => g.kind !== "floor")) return ["no goal in brief.ts yet: write the goal's rules there"]
  const name = (f) => (f ? ` ${String(f).split("/").pop()}` : "")
  return [
    ...findingsOf(r.findings).filter((x) => x.severity === "error").map((x) => `${x.source}${name(x.where.file)}: ${x.what}${x.fix ? ` (fix: ${x.fix})` : ""}`),
    ...(r.broke ?? []).map((x) => `${x.check} broke: ${x.says}`),
  ].map(String)
}
function goalLine(text) {
  if (!text?.startsWith(GOAL_MARK)) return null
  const check = /^\[raea \/goal\] Check (\d+) of the goal: ([^\n]*)/.exec(text)
  if (check) return `Checking the goal (${check[1]}): ${check[2]}`
  const set = /^\[raea \/goal\] The person set a goal for this chat: ([^\n]*)/.exec(text)
  return set ? `Goal set: ${set[1]}` : "Goal"
}
/** a chat's title as it's shown: one that began with /goal is named by its goal, not by the words the agent was sent */
const titleOf = (t) => { const g = t ? goalLine(String(t).split("\n")[0]) : null; return g ? g.replace(/^Goal set: /, "Goal: ") : t }
/** what a turn's agent said, as text */
const replyOf = (t) => (t?.output ?? []).filter((o) => o?.type === "message").flatMap((o) => (Array.isArray(o.content) ? o.content : [])).map((c) => c?.text ?? "").join("\n")
/** whether a turn's end is the goal's to look at (each turn is looked at once) */
const goalDue = (g, t) => !!(g && !g.met && !g.paused && t?.id && g.seen !== t.id)
/** after a turn ends with the goal open, given raea check in the folder (MADE): closed, paused, or the next check */
function goalStep(g, t, made) {
  const now = new Date().toISOString()
  const r = made?.report
  const open = openOf(made)
  if (r?.passed && r.kind !== "floor") return { goal: { ...g, seen: t.id, met: now, open: [], how: `raea check: passed (${r.kind}, ${r.checks?.length ?? 0} checks)` } }
  // a stopped turn pauses it, unless the person resumed it after that stop
  if (t.status === "cancelled" && g.resumed !== t.id) return { goal: { ...g, seen: t.id, paused: now, open, why: "You stopped it" } }
  if (g.checks >= MAX_CHECKS) return { goal: { ...g, seen: t.id, paused: now, open, why: `Checked ${g.checks} times without it being met` } }
  const sig = open.join("\n")
  const same = sig === g.last ? (g.same ?? 1) + 1 : 1
  if (same >= STALL) return { goal: { ...g, seen: t.id, paused: now, open, why: `The same ${open.length === 1 ? "thing stayed" : "things stayed"} open ${same} checks running` } }
  const goal = { ...g, seen: t.id, checks: g.checks + 1, last: sig, same, open }
  return { goal, ask: goalCheck(goal, open) }
}
/** the goal's rules as the agent wrote them in brief.ts, for its checklist: each rule's name and what checks it */
function rulesOf(made) {
  const g = made?.spec?.goal ?? (made?.spec?.goals ?? [])[0]
  const rules = (g?.rules ?? []).map((r) => ({ id: String(r.id ?? ""), what: String(r.says || r.file || r.run || "").slice(0, 160) })).filter((r) => r.id)
  return rules.length ? rules : null
}
/** the checklist as the library's plan draws it: a rule named in what's still open is failed, the rest hold */
function goalPlan(g) {
  if (!g?.rules?.length) return undefined
  const open = (g.open ?? []).join("\n")
  const words = (id) => id.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase())
  return { title: g.met ? "Goal met" : g.paused ? "Goal paused" : "Goal", steps: g.rules.map((r) => ({ id: r.id, title: words(r.id), description: r.what, status: g.met ? "done" : open.includes(r.id) ? "failed" : g.checking ? "running" : g.open?.length ? "done" : "pending" })) }
}
function goalHtml(g) {
  if (!g) return ""
  const open = g.open?.length ? `<span title="${esc(g.open.join("\n"))}">${g.open.length} open</span>` : ""
  const where = g.met ? `<span title="${esc(g.how)}">Met</span>` : g.checking ? "Checking with raea check…" : g.paused ? `Paused: ${esc(g.why)} · <button type="button" class="linkish" data-goal-resume>Resume</button>` : g.checks ? `Working toward it · ${open} (check ${g.checks})` : "Working toward it"
  return `<div class="cs-goal" data-testid="chat-goal"><span class="k">Goal</span><span class="t" title="${esc(g.text)}">${esc(g.text)}</span><span class="w">${where}</span><button type="button" class="linkish" data-goal-clear title="Clear the goal (/goal clear)">Clear</button></div>`
}
const saveQueues = () => { for (const k of Object.keys(queues)) if (!queues[k].length) delete queues[k]; try { localStorage.setItem(QUEUE, JSON.stringify(queues)) } catch {} }

/* ---------- the API's streams ---------- */

// read when used: app.js imports this module before its own constants exist
const key = () => authHeader()
/** an SSE answer of the API (a chat's turn, a watch), each event to `on(type, data)`; resolves when it ends */
async function sse(path, init, on, signal) {
  const res = await fetch(BASE + path, { ...init, signal, credentials: LOCAL ? "same-origin" : "include", headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(state.ws ? { "x-raea-workspace": state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(key() ? { authorization: key() } : {}) } })
  if (!res.ok || !/event-stream/.test(res.headers.get("content-type") || "")) {
    const j = await res.json().catch(() => ({}))
    throw Object.assign(new Error(j?.error?.message || `${res.status}`), { status: res.status, code: j?.error?.code ?? null })
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i)
      buf = buf.slice(i + 2)
      let type = "message", data = ""
      for (const l of block.split("\n")) {
        if (l.startsWith("event: ")) type = l.slice(7)
        else if (l.startsWith("data: ")) data += l.slice(6)
      }
      if (!data) continue
      try { on(type, JSON.parse(data)) } catch {}
    }
  }
}

/** a turn as it runs: its output items, kept up by the stream's events (api/writer.ts) */
function liveTurn(asked, who) {
  const t = { id: null, asked, who, status: "in_progress", output: [], error: null, incomplete: null }
  t.on = (type, d) => {
    if (type === "response.created" || type === "response.in_progress") { t.id = d.response?.id ?? t.id; return }
    if (type === "response.output_item.added" || type === "response.output_item.done") { t.output[d.output_index] = d.item; return }
    const it = t.output[d.output_index]
    if (type === "response.output_text.delta" && it) {
      it.content = it.content?.length ? it.content : [{ type: "output_text", text: "" }]
      it.content[0].text += d.delta
    } else if (type === "response.reasoning_summary_text.delta" && it) {
      it.summary = it.summary?.length ? it.summary : [{ type: "summary_text", text: "" }]
      it.summary[0].text += d.delta
    } else if (/^response\.(completed|failed|incomplete|cancelled)$/.test(type)) {
      t.status = d.response?.status ?? type.slice(9)
      t.output = d.response?.output ?? t.output
      t.error = d.response?.error?.message ?? null
      t.incomplete = d.response?.incomplete_details?.reason ?? null
    } else if (type === "error") {
      t.status = "failed"; t.error = d.message
    } else if (type === "watch.ended" && d.response) {
      t.status = d.response.status; t.output = d.response.output ?? t.output; t.error = d.response.error?.message ?? null
    }
  }
  return t
}

/* ---------- drawing ---------- */

const VIA = { chat: "Chat", project: "Project", api: "API" }
const WORD = { completed: "done", failed: "failed", cancelled: "stopped", incomplete: "cut short", in_progress: "working", queued: "queued", lost: "lost in a restart" }
const dot = (s) => `<span class="ch-dot ${s === "in_progress" || s === "queued" ? "run" : s === "failed" || s === "lost" ? "bad" : ""}" title="${esc(WORD[s] ?? s)}"></span>`
const whoOf = (s) => s.who ? s.who.split("@")[0] : null

/** where a session stands, as the board's columns (projects.js COL): its project's column when it's one's, else
 *  Working while a turn runs, Needs you when it stopped for a person or failed, Done otherwise */
const GROUPS = [["working", "Working"], ["you", "Needs you"], ["todo", "To do"], ["done", "Done"]]
// as the board files them (base.js STATUS_GROUP); a stopped project waits under To do, never under Done
const PCOL = { queued: "todo", needs_info: "you", working: "working", needs_you: "you", failed: "you", done: "done", delivered: "done", stopped: "todo" }
function colOf(s) {
  if (s.status === "in_progress") return "working"
  if (s.project?.status && PCOL[s.project.status]) return PCOL[s.project.status]
  if (s.waiting || s.status === "failed" || s.status === "lost") return "you"
  return "done"
}

/** where a session stands, first to last: working, needs you, to do, done */
const RANK = { working: 0, you: 1, todo: 2, done: 3 }
const agentHere = () => view?.kind === "new" ? view.agent : view?.kind === "session" ? (view.agent ?? sessions.find((x) => x.id === view.id && x.bot === view.bot)?.agent ?? null) : null
const defaultAgent = () => agents.find((a) => a.primary) ?? agents[0] ?? null

/** when a chat was last touched, as the sidebar files it */
function whenOf(ts) {
  const d = new Date(), day = 86400
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000
  return ts >= today ? "Today" : ts >= today - day ? "Yesterday" : ts >= today - 7 * day ? "This week" : "Earlier"
}
/** The sidebar: the chats, newest first by day, each with who it's with when that isn't the general agent. Under them,
 *  folded, the sessions agents ran for projects and the API: those are the agents' work, kept with their workflows
 *  (12-02, Shane: "chat is just a generalized agent"; agents are managed in Workflows). */
/** with the list folded away, its button says whether a chat works or one waits on the person: the list's own rows
 *  say it while it's open (12-02, Shane, of the tray that sat here: "why does there have a loading badge in the top
 *  left"; it named the running chat a second time and lay over the open chat's title) */
function drawTray() {
  const b = root?.querySelector(".cx-open")
  if (!b) return
  const week = Date.now() / 1000 - 7 * 86400
  const live = sessions.filter((s) => s.running || s.status === "in_progress" || s.status === "queued").length
  const you = sessions.filter((s) => colOf(s) === "you" && s.updated_at > week).length
  if (live || you) b.dataset.state = live ? "run" : "you"
  else delete b.dataset.state
  b.title = `Show the chats${live ? ` (${live} working)` : you ? ` (${you} for you)` : ""}`
}
/** what ended, failed or came to need the person since they were last on this page, over a new chat */
function drawAway() {
  const el = main?.querySelector(".cn-away")
  if (!el || !ai?.away || awayShut || !loaded) return
  const events = sessions.filter((s) => s.updated_at * 1000 > seenAt && !(s.running || s.status === "in_progress" || s.status === "queued")).slice(0, 20).map((s) => ({
    id: `${s.bot}~${s.id}`, kind: s.waiting ? "approval" : s.status === "failed" || s.status === "lost" ? "failed" : "completed", title: s.project?.title || titleOf(s.title) || "Chat",
    summary: String(s.last?.answer ?? "").replace(/```(next|ask)[\s\S]*$/, "").replace(/[#*`|]/g, "").replace(/\s+/g, " ").trim().slice(0, 140), source: { name: s.via === "chat" ? "General agent" : s.bot_name ?? "Agent" }, at: s.updated_at * 1000 }))
  el.hidden = !events.length
  if (events.length) ai.away(el, { events, since: seenAt, maxRows: 4, title: "While you were away", onSelect: (e) => (location.hash = `#/chats/${e.id}`), onDismiss: () => { awayShut = true; el.hidden = true } })
}
// when the person was last on this page before now (kept on this device), and whether they closed the digest this visit
const SEEN = "chat-seen"
let seenAt = Date.now(), awayShut = false

const heads = new WeakMap() // a session's view -> the element its header is drawn in
const built = new WeakMap(), shellOf = new WeakMap() // a session page's element -> how it was built, and for which view
/** a chat's name, set from its row's menu or its header ("" gives back the one its first message made) */
async function renameChat(bot, sid, title) {
  try {
    await api(`/v1/chats/${encodeURIComponent(bot)}/${encodeURIComponent(sid)}`, { method: "PATCH", body: JSON.stringify({ title }) })
    const s = sessions.find((x) => x.bot === bot && x.id === sid)
    if (s && title.trim()) s.title = title.trim()
    drawSide()
    if (view?.kind === "session" && view.bot === bot && view.id === sid) redraw()
    loadList()
  } catch (e) { toast(`Couldn't rename it: ${e.message}`) }
}
/** a chat put away from the list, or brought back; anything said in it later brings it back by itself */
async function archiveChat(bot, sid, on = true) {
  const s = sessions.find((x) => x.bot === bot && x.id === sid)
  if (s) s.archived = on
  drawSide()
  try {
    await api(`/v1/chats/${encodeURIComponent(bot)}/${encodeURIComponent(sid)}`, { method: "PATCH", body: JSON.stringify({ archived: on }) })
    if (on) toast("Archived", () => archiveChat(bot, sid, false))
  } catch (e) { if (s) s.archived = !on; drawSide(); toast(`Couldn't ${on ? "archive" : "bring back"} it: ${e.message}`) }
}
const pin = (id, on) => { on ? pinned.add(id) : pinned.delete(id); localStorage.setItem("chats.pinned", JSON.stringify([...pinned])); drawSide() }
/** a row's right-click menu: a chat's (pin, archive) or an archived one's (bring back) */
function rowMenu(target) {
  const el = target.closest?.("[data-session-id], .cx-r")
  const id = el?.dataset.sessionId ?? el?.dataset.id
  const s = id && sessions.find((x) => `${x.bot}~${x.id}` === id)
  if (!s) return null
  if (s.archived) return [{ label: "Bring back", icon: "undo", onSelect: () => archiveChat(s.bot, s.id, false) }]
  const mine = s.via === "chat" || !s.via
  return [
    { label: "Open", icon: "chat", onSelect: () => (location.hash = `#/chats/${id}`) },
    ...(mine ? [{ label: pinned.has(id) ? "Unpin" : "Pin", icon: pinned.has(id) ? "pinoff" : "pin", onSelect: () => pin(id, !pinned.has(id)) }] : []),
    { label: "Archive", icon: "archive", onSelect: () => archiveChat(s.bot, s.id) },
  ]
}
let listHost = null
const pinned = new Set((() => { try { return JSON.parse(localStorage.getItem("chats.pinned") || "[]") } catch { return [] } })())
function drawSide() {
  if (!side) return
  drawTray()
  drawAway()
  const top = side.scrollTop
  const kept = sessions.filter((s) => !s.archived), put = sessions.filter((s) => s.archived).sort((x, y) => y.updated_at - x.updated_at)
  const shown = kept.filter((s) => !filter || `${s.title} ${s.last.asked} ${s.last.answer} ${s.bot_name} ${s.project?.title ?? ""} ${s.who ?? ""}`.toLowerCase().includes(filter))
  setTitleCount(null)
  const here = view?.kind === "session" ? `${view.bot}~${view.id}` : ""
  const general = defaultAgent()?.id ?? null
  const row = (s, grouped) => {
    const withA = s.agent && s.agent !== general ? agentOf(s.agent)?.name ?? s.bot_name : ""
    const state = colOf(s) === "you" ? "Needs you" : ""
    return `<button type="button" class="cx-r" data-id="${esc(s.bot)}~${esc(s.id)}" ${here === `${s.bot}~${s.id}` ? 'aria-current="true"' : ""}>
        ${dot(s.status)}<span style="min-width:0"><span class="t">${esc(s.project?.title || titleOf(s.title))}</span>
        <span class="s">${[state, withA && s.via === "chat" ? `with ${esc(withA)}` : s.via !== "chat" && !grouped ? esc(s.bot_name ?? "") : "", ago(s.updated_at * 1000)].filter(Boolean).join(" · ")}</span></span></button>`
  }
  const chats = shown.filter((s) => s.via === "chat" || !s.via).sort((x, y) => y.updated_at - x.updated_at)
  const work = shown.filter((s) => s.via && s.via !== "chat").sort((x, y) => RANK[colOf(x)] - RANK[colOf(y)] || y.updated_at - x.updated_at)
  const days = []
  for (const s of chats) { const w = whenOf(s.updated_at); (days.at(-1)?.[0] === w ? days.at(-1) : days[days.push([w, []]) - 1])[1].push(s) }
  const workOpen = filter ? work.length > 0 : unfolded.has("work") || work.some((s) => `${s.bot}~${s.id}` === here)
  // the agents' work, an agent at a time (12-02, Shane: "grouped by per agent"): the one with something for the person
  // first, then the busiest; each shows its first few
  const crews = []
  for (const s of work) { const k = s.bot_name || "Agent"; (crews.find((c) => c[0] === k) ?? crews[crews.push([k, []]) - 1])[1].push(s) }
  const crew = ([name, list]) => {
    const all = whole.has(`work:${name}`) || filter, some = all ? list : list.slice(0, CREW)
    return `<div class="cx-crew"><span>${esc(name)}</span><span>${list.length}</span></div>${some.map((s) => row(s, true)).join("")}${some.length < list.length ? `<button type="button" class="cx-more" data-all="${esc(name)}">Show all ${list.length}</button>` : ""}`
  }
  const putOpen = unfolded.has("put") || put.some((s) => `${s.bot}~${s.id}` === here)
  // the person's chats are the library's session list (by day, pinned first, pins kept on this device); its element
  // is kept across redraws so an open row menu isn't shut by one
  const lib = loaded && ai?.sessions && chats.length ? (listHost ??= Object.assign(document.createElement("div"), { className: "cx-lib" })) : null
  if (lib) ai.sessions(lib, {
    sessions: chats.map((s) => ({ id: `${s.bot}~${s.id}`, title: s.project?.title || titleOf(s.title) || "Chat", updatedAt: s.updated_at * 1000, pinned: pinned.has(`${s.bot}~${s.id}`),
      status: liveNow(s) ? "streaming" : s.status === "failed" || s.status === "lost" ? "error" : "ready", unread: colOf(s) === "you" && here !== `${s.bot}~${s.id}` })),
    activeId: here || undefined, onSelect: (id) => (location.hash = `#/chats/${id}`),
    onRename: (id, title) => renameChat(...id.split("~"), title),
    onPin: pin,
    onArchive: (id) => archiveChat(...id.split("~")),
  })
  side.innerHTML = !loaded ? skeleton(5, 52)
    : `${lib ? `<div class="cx-slot"></div>` : days.map(([w, list]) => `<div class="cx-day">${w}</div>${list.map(row).join("")}`).join("") || `<p class="cx-none">${filter ? "Nothing matches." : "No chats yet. Ask for anything in the workspace."}</p>`}
    ${work.length ? `<details class="cx-g cx-work" ${workOpen ? "open" : ""}><summary>Agents' work<span>${work.length}</span></summary>${crews.map(crew).join("")}</details>` : ""}
    ${put.length && !filter ? `<details class="cx-g cx-put" ${putOpen ? "open" : ""}><summary>Archived<span>${put.length}</span></summary>${put.map((s) => row(s)).join("")}</details>` : ""}`
  if (lib) side.querySelector(".cx-slot").replaceWith(lib)
  side.scrollTop = top
  side.querySelectorAll(".cx-r").forEach((b) => (b.onclick = () => (location.hash = `#/chats/${b.dataset.id}`)))
  const g = side.querySelector(".cx-work")
  if (g) g.ontoggle = () => { g.open ? unfolded.add("work") : unfolded.delete("work"); localStorage.setItem("chats.open", JSON.stringify([...unfolded])) }
  side.querySelectorAll("[data-all]").forEach((b) => (b.onclick = () => { whole.add(`work:${b.dataset.all}`); drawSide() }))
  const pg = side.querySelector(".cx-put")
  if (pg) pg.ontoggle = () => { pg.open ? unfolded.add("put") : unfolded.delete("put"); localStorage.setItem("chats.open", JSON.stringify([...unfolded])) }
}

/** the page: the sidebar and the main area; the sidebar folds away and stays as it was left. (Not an <aside>: the
 *  page styles every aside as the slide-in panel) */
function drawShell() {
  const closed = localStorage.getItem("chats.side") === "closed"
  root.innerHTML = `<div class="cx${closed ? " closed" : ""}">
    <div class="cx-side" role="navigation" aria-label="Chats"><h1 class="cx-title">Chat</h1><div class="cx-sh"><div class="cx-find">${icon("search", 14)}<input type="search" placeholder="Search chats" aria-label="Search chats" value="${esc(filter)}"></div>
      <button type="button" class="cx-tog" title="New chat" aria-label="New chat" data-new>${icon("plus", 14)}</button>
      <button type="button" class="cx-tog" title="Hide the chats" aria-label="Hide the chats" data-fold>${icon("panel", 14)}</button></div>
      <div class="cx-list"></div><div class="cx-drag" role="separator" aria-orientation="vertical" aria-label="Resize the chats" title="Drag to resize"></div></div>
    <section class="cx-main"><button type="button" class="cx-tog cx-open" title="Show the chats" aria-label="Show the chats" data-fold>${icon("panel", 14)}</button><div class="cx-body"></div><div class="cx-dock" hidden></div></section></div>`
  side = root.querySelector(".cx-list")
  contextMenu(side, rowMenu)
  main = root.querySelector(".cx-body")
  // a swipe graph's link in an answer opens it beside the chat, not away from it
  main.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[href*="#/swipe/"]')
    const id = a && decodeURIComponent(a.getAttribute("href").split("#/swipe/")[1] ?? "").split(/[?#/]/)[0]
    if (!id || e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    openDock(id)
  })
  docked = []
  dockOn = null
  root.querySelectorAll("[data-fold]").forEach((b) => (b.onclick = () => {
    const shut = root.querySelector(".cx").classList.toggle("closed")
    localStorage.setItem("chats.side", shut ? "closed" : "open")
  }))
  root.querySelector("[data-new]").onclick = () => newChat()
  // the search: what each session asked and answered, its title, project, agent and who started it
  const find = root.querySelector(".cx-find input")
  find.oninput = () => { filter = find.value.trim().toLowerCase(); drawSide() }
  find.onkeydown = (e) => {
    if (e.key === "Escape") { find.value = ""; filter = ""; drawSide(); find.blur() }
    if (e.key === "Enter") side.querySelector(".cx-r")?.click()
  }
  // the width, kept on this device
  const cx = root.querySelector(".cx"), drag = root.querySelector(".cx-drag")
  const setW = (w) => cx.style.setProperty("--cx-w", `${Math.round(Math.min(560, Math.max(200, w)))}px`)
  const kept = Number(localStorage.getItem("chats.sideW"))
  if (kept) setW(kept)
  drag.onpointerdown = (e) => {
    e.preventDefault()
    const x0 = e.clientX, w0 = root.querySelector(".cx-side").getBoundingClientRect().width
    drag.setPointerCapture(e.pointerId); drag.classList.add("on")
    drag.onpointermove = (m) => setW(w0 + m.clientX - x0)
    drag.onpointerup = () => {
      drag.onpointermove = drag.onpointerup = null; drag.classList.remove("on")
      localStorage.setItem("chats.sideW", String(Math.round(root.querySelector(".cx-side").getBoundingClientRect().width)))
    }
  }
  drag.ondblclick = () => { cx.style.removeProperty("--cx-w"); localStorage.removeItem("chats.sideW") }
}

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
function mdx(src) {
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
    const h = /^(#{1,6})\s+(.*)/.exec(l)
    if (h) { const n = Math.min(4, h[1].length + 1); out.push(`<h${n}>${inl(h[2])}</h${n}>`); i++; continue }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(l)) { out.push("<hr>"); i++; continue }
    if (/^\s*>/.test(l)) {
      const q = []
      while (i < L.length && /^\s*>/.test(L[i])) q.push(L[i++].replace(/^\s*>\s?/, ""))
      out.push(`<blockquote>${mdx(q.join("\n"))}</blockquote>`)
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
    out.push(`<p>${para.map(inl).join("<br>")}</p>`)
  }
  return out.join("")
}

/* ---------- tool calls in words (apps/app/src/agent/tools/digest.ts, for raea cloud's own tools too) ---------- */

const PATHS = {
  read: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4",
  edit: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z",
  write: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 11v6M9 14h6",
  run: "M8 9l-3 3 3 3M16 9l3 3-3 3M13.5 6l-3 12",
  test: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.5 15h9",
  build: "M21 8l-9-5-9 5 9 5zM3 8v8l9 5 9-5V8M12 13v8",
  git: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  web: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
  think: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z",
  feed: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13.5v6M13.5 16.5h6",
  raea: "M4 10h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 10l1.2-4.4L19 4.5l1 4.2M9 5.1l1.2 4.9M14 4.8l1.2 5M10.5 13.5l3.5 2-3.5 2z",
  media: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.5 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM20 15l-5-5L5 20",
  delete: "M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3",
  move: "M4 8h16M16 4l4 4-4 4M20 16H4M8 12l-4 4 4 4",
  tools: "M13 2 4 14h7l-1 8 9-12h-7z",
  other: "M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z",
  ask: "M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0",
}
// each kind's colour: the desktop's eight hues (--a0…--a7, one lightness and chroma), inked darker for a light page
const HUE = { read: 250, edit: 70, write: 70, run: 160, test: 160, build: 115, git: 25, search: 205, web: 205, think: 300, feed: 345, raea: 345, media: 300, delete: 25, move: 205, tools: 115, ask: 25 }
const svg = (d, size, cls = "", w = 1.8) => `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`
const CHEV = svg("M6 9l6 6 6-6", 14, "cs-chev", 2)
const BRAIN = svg("M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18ZM12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18ZM15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4M17.599 6.5a3 3 0 0 0 .399-1.375M6.003 5.125A3 3 0 0 0 6.401 6.5M3.477 10.896a4 4 0 0 1 .585-.396M19.938 10.5a4 4 0 0 1 .585.396M6 18a4 4 0 0 1-1.967-.516M19.967 17.484A4 4 0 0 1 18 18", 16, "cs-ic", 1.7)
function tile(family, busy, failed) {
  const h = HUE[family]
  const look = h == null ? "background:rgba(20,20,22,.06);box-shadow:inset 0 0 0 1px rgba(20,20,22,.1);color:var(--ink-3)" : `background:oklch(0.8 0.11 ${h} / .2);box-shadow:inset 0 0 0 1px oklch(0.7 0.12 ${h} / .4);color:oklch(0.5 0.13 ${h})`
  return `<span class="cs-tile${busy ? " busy" : ""}" style="${look}" data-family="${family}">${svg(PATHS[family] ?? PATHS.other, 13, "", 2)}${failed ? '<span class="x"></span>' : ""}</span>`
}

const base = (p) => String(p).replace(/\/+$/, "").split("/").pop() || String(p)
const LANG = { ts: "TS", tsx: "TSX", js: "JS", jsx: "JSX", mjs: "JS", rs: "Rust", py: "Python", sh: "Shell", json: "JSON", md: "Markdown", css: "CSS", html: "HTML", toml: "TOML", yaml: "YAML", yml: "YAML", org: "Org", sql: "SQL", go: "Go", swift: "Swift" }
const langOf = (p) => LANG[/\.([A-Za-z0-9]+)$/.exec(p ?? "")?.[1]?.toLowerCase()]
const MEDIA = /\.(png|jpe?g|webp|gif|avif|svg|mp4|mov|webm|m4v|wav|mp3|m4a|aac|flac|ogg)$/i
const quoted = (s, max = 30) => `“${s.length > max ? `${s.slice(0, max - 1)}…` : s}”`
const hostOf = (u) => (/^[a-z]+:\/\/([^/?#]+)/i.exec(u ?? "")?.[1] ?? u ?? "").replace(/^www\./, "")
const lines = (s) => (typeof s === "string" && s ? s.split("\n").length : 0)
const listOf = (names, show = 2) => { const u = [...new Set(names)]; return u.length <= show ? (u.length === 2 ? `${u[0]} and ${u[1]}` : u.join(", ")) : `${u.slice(0, show).join(", ")} and ${u.length - show} more` }

/** a shell command in a few words: what its first real step did */
function sayCommand(cmd) {
  // a heredoc's body is the script's, not more commands; a loop's or a wrapper's words lead into the command it runs
  const flat = String(cmd).replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\b/g, "").replace(/\\\n/g, " ")
  const steps = flat.split(/&&|\|\||;|\n/)
    .map((x) => x.split(/\s\|\s?/)[0].trim().replace(/^(?:(?:do|then|else|time|nohup|sudo|exec|env|timeout\s+\S+)\s+)+/, "").replace(/^\(+/, ""))
    .filter((x) => x && !/^(cd|export|set|source|\.|for|while|until|if|elif|fi|done|esac|case|true|false|wait|echo|printf|sleep|trap|local|read)\b/.test(x) && !/^\w+=\S*$/.test(x))
  const say = (step) => {
    const w = step.split(/\s+/).filter((x) => !/^\w+=/.test(x))
    const p = base(w[0] ?? "")
    const args = w.slice(1).filter((x) => !x.startsWith("-"))
    const file = args.find((x) => /[./]/.test(x) && !/^['"]?\d/.test(x))
    if (/^(cat|head|tail|less|wc|sed|awk|jq|nl)$/.test(p)) return file ? { family: "read", text: `Read ${base(file.replace(/['"]/g, ""))}`, object: base(file), lang: langOf(file) } : { family: "read", text: "Read a file" }
    if (/^(ls|tree|du|pwd)$/.test(p)) return { family: "read", text: args[0] ? `Listed ${base(args[0])}` : "Looked around" }
    if (/^(grep|rg|ag|find|fd)$/.test(p)) { const pat = args[0]?.replace(/^['"]|['"]$/g, ""); return { family: "search", text: pat ? `Searched for ${quoted(pat, 26)}` : "Searched", object: pat && quoted(pat, 18) } }
    if (p === "git") return { family: "git", text: `Ran git ${args[0] ?? ""}`.trim() }
    if (p === "raea") return { family: "raea", text: args[0] === "render" ? `Rendered ${file ? base(file) : "with raea"}` : args[0] ? `Ran raea ${args[0]}` : "Ran raea" }
    if (/^(ffmpeg|ffprobe|sox|magick|convert)$/.test(p)) return { family: "media", text: p === "ffprobe" ? `Probed ${file ? base(file) : "a file"}` : `Ran ${p}${file ? ` on ${base(file)}` : ""}` }
    if (/^(curl|wget|http)$/.test(p)) { const u = args.find((x) => /^['"]?https?:/.test(x)); return { family: "web", text: u ? `Fetched ${hostOf(u.replace(/['"]/g, ""))}` : "Fetched a page", object: u && hostOf(u.replace(/['"]/g, "")) } }
    if (p === "rm") return { family: "delete", text: file ? `Removed ${base(file)}` : "Removed files" }
    if (/^(mv|cp|rsync)$/.test(p)) return { family: "move", text: file ? `${p === "mv" ? "Moved" : "Copied"} ${base(file)}` : "Moved files" }
    if (p === "mkdir") return { family: "write", text: file ? `Made ${base(file)}` : "Made a folder" }
    if (/^(pytest|vitest|jest)$/.test(p) || (/^(npm|pnpm|bun|yarn|cargo|go)$/.test(p) && args[0] === "test") || (p === "bun" && args[0] === "run" && /test/.test(args[1] ?? ""))) return { family: "test", text: "Ran tests" }
    if (p === "tsc" || /^(npm|pnpm|bun|yarn|cargo|make|go)$/.test(p) && /^(build|run)$/.test(args[0] ?? "") && (args[0] === "build" || /build/.test(args[1] ?? ""))) return { family: "build", text: p === "tsc" ? "Type-checked" : "Built" }
    if (/^(python3?|node|bun|deno|tsx|ruby)$/.test(p)) return { family: "run", text: file ? `Ran ${base(file)}` : `Ran a ${p.replace(/3$/, "")} script`, lang: { python: "Python", python3: "Python", node: "JS", bun: "TS", deno: "TS", tsx: "TS", ruby: "Ruby" }[p] }
    return p ? { family: "run", text: `Ran ${p}` } : null
  }
  const said = steps.map(say).filter(Boolean)
  if (!said.length) return { family: "run", text: "Ran a command", lang: "Shell" }
  const extra = said.slice(1).filter((d) => d.text !== said[0].text).length
  return { ...said[0], lang: said[0].lang ?? "Shell", note: extra ? `+${extra} more` : undefined }
}

/** one call in words, its kind, its language and a note */
function digestOf(it) {
  let a = {}
  try { a = JSON.parse(it.arguments || "{}") || {} } catch {}
  // Gemini's agent (Antigravity) names raea's tools raea_<tool>, hands their arguments over inside "arguments" too,
  // names a command by its own line, and other steps "Running <step>"
  if (a.arguments && typeof a.arguments === "object" && !Array.isArray(a.arguments)) a = { ...a.arguments, ...a }
  const name = String(it.name || "").replace(/^mcp__.+?__/, "").replace(/^raea_(?=\w)/, "").replace(/^Running\s+/, "")
  const path = a.path ?? a.file_path ?? a.filePath ?? a.AbsolutePath
  const file = typeof path === "string" && path ? base(path) : null
  const line = a.command_line ?? a.commandLine ?? a.CommandLine
  const cmd = typeof a.command === "string" ? a.command : Array.isArray(a.command) ? a.command.join(" ") : typeof line === "string" ? line : null
  if (cmd || /^(shell|bash|Bash|exec)$/.test(name)) {
    const d = cmd ? sayCommand(cmd) : { family: "run", text: "Ran a command", lang: "Shell" }
    return typeof a.description === "string" && a.description.trim() ? { ...d, text: a.description.trim().replace(/\.$/, "") } : d
  }
  switch (name) {
    case "read_file": case "Read": case "ReadFile":
      if (file && MEDIA.test(file)) return { family: "media", text: `Looked at ${file}`, object: file }
      return { family: "read", text: file ? `Read ${file}` : "Read a file", object: file, lang: langOf(file) }
    case "list_files": case "LS": return { family: "read", text: file ? `Listed ${file}` : "Listed the files" }
    case "write_file": case "Write": return { family: "write", text: file ? `Wrote ${file}` : "Wrote a file", object: file, lang: langOf(file), note: lines(a.content) ? `${lines(a.content)} lines` : undefined }
    case "edit_file": case "Edit": case "MultiEdit": case "str_replace": {
      const add = lines(a.new_text ?? a.new_string), del = lines(a.old_text ?? a.old_string)
      return { family: "edit", text: file ? `Edited ${file}` : "Edited a file", object: file, lang: langOf(file), note: add || del ? `+${add} −${del}` : undefined }
    }
    case "look": return { family: "media", text: file ? `Looked at ${file}` : "Looked at the picture", object: file, note: Array.isArray(a.seconds) && a.seconds.length > 1 ? `${a.seconds.length} frames` : undefined }
    case "raea": { const x = Array.isArray(a.args) ? a.args : []; return { family: "raea", text: x[0] === "--help" || x.includes("--help") ? `Read raea's help${x[0] && x[0] !== "--help" ? ` on ${x[0]}` : ""}` : x[0] ? `Ran raea ${x[0]}` : "Ran raea" } }
    case "render": return { family: "raea", text: a.out ? `Rendered ${base(a.out)}` : "Rendered", object: a.out && base(a.out) }
    case "check": return { family: "test", text: "Checked the render" }
    case "publish": return { family: "feed", text: file ? `Published ${file}` : "Published a file", object: file }
    case "skill": return { family: "tools", text: "Read a skill" }
    case "library": return { family: "feed", text: a.q ? `Searched the library for ${quoted(String(a.q), 24)}` : "Read the library" }
    case "references": return { family: "feed", text: "Read the fingerprints" }
    case "plan": return { family: "think", text: "Read the plan" }
    case "remember": return { family: "think", text: "Kept a note" }
    case "cloud": return { family: "feed", ...cloudWords(String(a.method || "GET").toUpperCase(), String(a.path ?? ""), a.body) }
    case "view_file": return { family: "read", text: file ? `Read ${file}` : "Read a file", object: file, lang: langOf(file) }
    case "swipe_posts": return { family: "web", text: a.account ? `Pulled @${String(a.account).replace(/^@/, "")}'s posts` : "Pulled an account's posts", object: a.account && `@${String(a.account).replace(/^@/, "")}` }
    case "swipe_graph": return { family: "feed", text: a.graph || a.cells ? "Saved the swipe graph" : "Read the swipe graphs" }
    case "swipe_add": return { family: "feed", text: a.source === "ours" ? "Put one of our concepts on the swipe graph" : "Added a post to the swipe graph", object: a.name }
    case "swipe_near": return { family: "search", text: a.text ? `Asked the swipe graph for posts like ${quoted(String(a.text), 24)}` : "Asked the swipe graph for posts like one", object: a.name }
    case "ToolSearch": return { family: "tools", text: "Loaded tools" }
    case "TodoWrite": return { family: "think", text: "Updated the plan" }
    case "Task": case "Agent": return { family: "think", text: a.description ? `Asked a helper: ${a.description}` : "Asked a helper" }
    case "Grep": case "Glob": { const pat = a.pattern ?? a.glob; return { family: "search", text: pat ? `Searched for ${quoted(String(pat), 26)}` : "Searched", object: pat && quoted(String(pat), 18) } }
    case "WebSearch": case "web_search": case "search_web": { const q = a.query ?? a.objective; return { family: "web", text: q ? `Searched the web for ${quoted(String(q), 28)}` : "Searched the web", object: q && quoted(String(q), 18) } }
    case "WebFetch": case "web_fetch": case "read_url_content": { const h = a.url && !REDIRECT.test(a.url) ? hostOf(a.url) : ""; return { family: "web", text: h ? `Read ${h}` : "Read a page from the search", object: h || undefined } }
  }
  const words = name.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim()
  return { family: "other", text: words ? words[0].toUpperCase() + words.slice(1).toLowerCase() : "A tool call" }
}
/** a call of the cloud tool, as what it did in the workspace: "Read the workflows", "Made a workflow: Weekly recap" */
const CLOUD_THING = [[/^triggers/, "workflow"], [/^agents\/[^/]+\/triggers/, "workflow"], [/^agents\/[^/]+\/plan/, "agent's plan"], [/^agents/, "agent"], [/^projects/, "project"], [/^references\/boards|^fingerprints/, "fingerprint"], [/^references/, "reference"],
  [/^brands/, "brand"], [/^skills/, "skill"], [/^libraries/, "library"], [/^library|^folders/, "library item"], [/^clients/, "client"], [/^research/, "research"], [/^search/, "search"], [/^inbox/, "inbox"], [/^integrations|^composio/, "integration"],
  [/^tools/, "tool"], [/^settings\/people/, "people"], [/^settings/, "settings"], [/^swipe/, "swipe graph"]]
function cloudWords(method, path, body) {
  const p = path.replace(/^\/v1\//, "").split("?")[0]
  const thing = CLOUD_THING.find(([re]) => re.test(p))?.[1]
  if (!thing) return { text: `Asked raea cloud: ${method} ${path}`.trim() }
  const one = /\/[^/]+$/.test(p.replace(/^agents\/[^/]+\/(triggers|plan)/, "$1")) && !/\/(fire|decide|stop|again|duplicate|fingerprint|import)$/.test(p)
  const named = body && typeof body === "object" && typeof (body.name ?? body.title) === "string" ? `: ${quoted(String(body.name ?? body.title), 40)}` : ""
  const many = { inbox: "the inbox", people: "the people", settings: "the settings", research: "the research", search: "the workspace" }[thing] ?? (thing === "library" ? "the libraries" : `the ${thing}s`)
  if (thing === "search") return { text: `Searched the workspace${/[?&]q=([^&]+)/.test(path) ? ` for ${quoted(decodeURIComponent(/[?&]q=([^&]+)/.exec(path)[1].replace(/\+/g, " ")), 28)}` : ""}` }
  const act = /\/fire$/.test(p) ? `Started a project on a ${thing}` : /\/(decide|stop|again)$/.test(p) ? `${{ decide: "Decided on", stop: "Stopped", again: "Started again" }[p.split("/").pop()]} a ${thing}`
    : method === "GET" ? `Read ${one ? `a ${thing}` : many}` : method === "POST" ? `Made a ${thing}${named}` : method === "DELETE" ? `Deleted a ${thing}` : `Changed ${one || /plan$/.test(thing) ? `a ${thing}` : many}${named}`
  return { text: act.replace(/\ba (agent|inbox|integration)/g, "an $1").replace("a people", "the people").replace("a settings", "the settings").replace("a research", "research"), object: thing }
}
const thoughtText = (it) => (it.summary ?? []).map((x) => x.text ?? "").join("\n").trim() || (it.content ?? []).map((x) => x.text ?? "").join("\n").trim()
const thoughtDigest = (it) => { const l = thoughtText(it).split(/\n|(?<=[.!?])\s/)[0] ?? ""; return { family: "think", text: l ? `Thought: ${l}` : "Thought" } }

function groupText(ds) {
  if (ds.length === 1) return ds[0].text
  const objs = ds.map((d) => d.object).filter(Boolean)
  const named = objs.length === ds.length, n = ds.length
  if (ds.every((d) => d.text === ds[0].text)) return `${ds[0].text} ×${n}`
  switch (ds[0].family) {
    case "read": return named ? `Read ${listOf(objs)}` : `Read ${n} files`
    case "edit": return named ? `Edited ${listOf(objs)}` : `Made ${n} edits`
    case "write": return named ? `Wrote ${listOf(objs)}` : `Wrote ${n} files`
    case "media": return named ? `Looked at ${listOf(objs)}` : `Looked at ${n} things`
    case "search": return `Searched ${n} times`
    case "web": return `Went to the web ${n} times`
    case "git": return `${n} git steps`
    case "test": return `Checked ${n} times`
    case "build": return `${n} build steps`
    case "think": return `Planned ${n} times`
    case "delete": return named ? `Removed ${listOf(objs)}` : `Removed ${n} files`
    case "feed": case "raea": case "tools": return listOf(ds.map((d) => d.text), 1)
    default: return `Ran ${n} commands`
  }
}
const groupsOf = (calls) => calls.reduce((out, c) => { const last = out.at(-1); if (last && last[0].d.family === c.d.family) last.push(c); else out.push([c]); return out }, [])
function brief(d) {
  if (d.text.length <= 30) return d.text
  const one = { run: "Ran a command", raea: "Used raea", git: "Used git", test: "Checked", build: "Built", search: "Searched", web: "Went to the web", think: "Planned", feed: "Used raea cloud", tools: "Loaded tools" }
  return one[d.family] ?? (d.object ? `${d.text.split(" ")[0]} ${d.object}` : `${d.text.slice(0, 29)}…`)
}

/* ---------- a turn, as the desktop draws one (AgentView.tsx TurnParts, ToolRun.tsx) ---------- */

// Gemini's agent looks for a notes file beside each MCP server at the start of every session, and raea's has none: its
// own housekeeping, which put "1 failed" on every chat
const housekeeping = (it) => it.type === "mcp_call" && !!it.error && /\/mcp\/[\w-]+\/instructions\.md/.test(String(it.arguments ?? ""))
const shown = (it) => it && !housekeeping(it) && (it.type === "mcp_call" || it.type === "function_call" || (it.type === "reasoning" && thoughtText(it)) || (it.type === "message" && (it.content ?? []).some((c) => c.text)))
const callStatus = (it) => (it.error ? "failed" : it.status === "in_progress" || it.status === "calling" ? "in_progress" : "completed")

/** a turn's parts as they show: each alone, or a run of calls (with the thinking between them) as one */
function segments(parts) {
  const out = []
  const inRun = (p) => p.type === "mcp_call" || p.type === "reasoning"
  for (let i = 0; i < parts.length; ) {
    if (!inRun(parts[i])) { out.push({ kind: "part", part: parts[i], index: i }); i++; continue }
    let j = i
    while (j < parts.length && inRun(parts[j])) j++
    let start = i
    while (start < j && parts[start].type === "reasoning") start++
    let end = j
    while (end > start && parts[end - 1].type === "reasoning") end--
    for (let k = i; k < start; k++) out.push({ kind: "part", part: parts[k], index: k })
    if (end > start) out.push({ kind: "run", parts: parts.slice(start, end), index: start })
    for (let k = Math.max(end, start); k < j; k++) out.push({ kind: "part", part: parts[k], index: k })
    i = j
  }
  return out
}

function bodyHtml(it) {
  if (it.type === "reasoning") return `<div class="cs-cbody tx">${esc(thoughtText(it))}</div>`
  let a = {}
  try { a = JSON.parse(it.arguments || "{}") || {} } catch {}
  const cmd = typeof a.command === "string" ? a.command : Array.isArray(a.command) ? a.command.join(" ") : null
  const oldT = a.old_text ?? a.old_string, newT = a.new_text ?? a.new_string
  const edit = typeof oldT === "string" || typeof newT === "string"
  const rest = Object.fromEntries(Object.entries(a).filter(([k, v]) => !["command", "description", "old_text", "new_text", "old_string", "new_string"].includes(k) && !(k === "content" && typeof v === "string" && v.length > 400)))
  const out = it.error ? String(it.error) : it.output == null ? "" : String(it.output)
  const diff = edit ? `<pre>${String(oldT ?? "").split("\n").filter(Boolean).map((l) => `<span class="del">− ${esc(l)}</span>`).join("\n")}${oldT && newT ? "\n" : ""}${String(newT ?? "").split("\n").filter(Boolean).map((l) => `<span class="add">+ ${esc(l)}</span>`).join("\n")}</pre>` : ""
  return `<div class="cs-cbody">${cmd ? `<pre class="cmd">$ ${esc(cmd)}</pre>` : ""}${diff}${Object.keys(rest).length ? `<pre>${esc(JSON.stringify(rest, null, 2))}</pre>` : ""}${out ? `<pre class="out${it.error ? " bad" : ""}">${esc(out.length > 6000 ? `${out.slice(0, 6000)}\n…(${out.length - 6000} more characters)` : out)}</pre>` : ""}</div>`
}

function callHtml(c, live, bare) {
  const it = c.p
  const tool = it.type === "mcp_call"
  const status = tool ? callStatus(it) : "completed"
  const busy = live && status === "in_progress"
  const failed = status === "failed"
  const has = tool ? !!((it.arguments && it.arguments !== "{}") || it.output || it.error) : !!thoughtText(it)
  const lead = bare ? `<span class="cs-st" aria-label="${status}"><i class="${busy ? "run" : failed ? "bad" : ""}"></i></span>` : tile(c.d.family, busy, failed)
  const row = `${lead}<span class="cs-ct${busy ? " busy" : failed ? " bad" : ""}">${esc(c.d.text)}</span>${c.d.lang ? `<span class="cs-lang">${esc(c.d.lang)}</span>` : ""}${c.d.note ? `<span class="cs-nt">${esc(c.d.note)}</span>` : ""}${failed ? '<span class="cs-fail">Failed</span>' : ""}${has ? CHEV : ""}`
  if (!has) return `<div class="cs-call${bare ? " bare" : ""}"><div class="cs-cs" title="${esc(c.d.text)}">${row}</div></div>`
  return `<details class="cs-call${bare ? " bare" : ""}" data-k="${c.k}"><summary class="cs-cs" title="${esc(c.d.text)}">${row}</summary>${bodyHtml(it)}</details>`
}

// The pictures and videos a run of tool calls read, looked at or made, under its line whether it's open or not (Shane
// 11-14: "if the agent reads an image or sheet or looks at something or posts something i want to see it in the chat
// ui"): each path its calls name, read from the session's folder (GET /v1/chats/:bot/:session/file), a click opens it.
// (chatmedia.js: which of the folder's files a run's calls named, their tiles, and how each opens)
const mediaIn = CM.mediaIn
const mediaRow = CM.mediaRow
const PIC_FILE = /\.(png|jpe?g|webp|gif|avif)$/i
/** a run's pictures for the library's image results: each with its data once it's been read from the folder (read
 *  now when it hasn't been, and the page drawn again when it has) */
const runUrls = new Map() // `${bot}~${id} ${path}` -> its data URL ("" when it couldn't be read)
function picsOf(files) {
  const v = view
  if (!ai || !v?.bot || !v.id) return undefined
  const pics = files.filter((f) => PIC_FILE.test(f))
  if (!pics.length) return undefined
  return pics.map((path) => {
    const k = `${queueKey(v)} ${path}`
    if (!runUrls.has(k)) { runUrls.set(k, null); CM.thumbOf(v, path).then((u) => { runUrls.set(k, u && u !== "gone" ? u : ""); if (view === v) redraw() }) }
    return { path, url: runUrls.get(k) }
  }).filter((p) => p.url !== "")
}
/** what the page's own row keeps once the library draws the pictures: videos, sound and documents */
const rowFiles = (files) => (ai && view?.bot && view.id ? files.filter((f) => !PIC_FILE.test(f)) : files)
/** the session's tiles filled in, and each opening: a file the chat's project delivered opens its review beside the
 *  chat, the rest over the page */
function wireRunMedia(v) {
  CM.wireMedia(v, main, { onReview: v.data?.project?.id ? (link) => openReviewDock(v, link) : undefined, onText: openText })
  // the library's image results open their picture large themselves; a picture the project delivered opens its review
}
/** a picture, video, sound, page or document from the session's folder, over the page */
export const openMedia = (v, path) => CM.openFile(v, path, { onText: openText })

/** a text file from the folder, to read: the library's artifact panel over the page (a document as it reads and as
 *  its source, code in its colours, copy and download) */
async function openText(path, url) {
  await new Promise((ok) => (ai ? ok() : (aiReady.add(ok), loadAi())))
  const content = await (await fetch(url)).text()
  const box = document.createElement("div")
  box.className = "cs-lightbox cs-reader"
  box.innerHTML = `<div class="cs-doc"></div>`
  const close = () => { ai.unmount(box.firstChild); box.remove(); document.removeEventListener("keydown", onKey, true) }
  // Escape shuts the reader alone: the Files panel under it stays open for the next file
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close() } }
  box.onclick = (e) => { if (e.target === box) close() }
  document.addEventListener("keydown", onKey, true)
  document.body.appendChild(box)
  ai.artifact(box.firstChild, { path, content, onClose: close })
}

/* ---------- beside the chat: a swipe graph (12-02, Shane: "a way to view a swipe graph from the chat view") ----------
   A run that made or read a graph ends with its card; the card, or the graph's link in an answer, opens the map here
   in the library's dock, beside the chat, with "Open in Libraries" for its own page. Several graphs are tabs. */
let docked = [], dockOn = null
let graphsNow = null, graphsAt = 0
const graphsMissed = new Set()
const slugOf = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48)
function graphsLoad() {
  if (Date.now() - graphsAt < 10_000) return
  graphsAt = Date.now()
  api("/v1/swipe").then((r) => { graphsNow = r.data ?? []; redraw() }).catch(() => {})
}
/** the graphs a run's swipe_graph calls made or read, as they're kept now (its own answer isn't recorded: its name is) */
function graphsIn(parts) {
  const out = []
  for (const p of parts) {
    if (p.type !== "mcp_call" || !/swipe_graph$/.test(String(p.name ?? "")) || callStatus(p) === "in_progress" || p.error) continue
    let a = {}
    try { a = JSON.parse(p.arguments || "{}") || {} } catch {}
    const args = a.arguments && typeof a.arguments === "object" ? { ...a, ...a.arguments } : a
    if (!args.name) continue
    if (graphsNow === null) { graphsLoad(); continue }
    const same = graphsNow.filter((g) => slugOf(g.title) === slugOf(args.name))
    const g = same.find((x) => !args.client || x.client === args.client) ?? same[0]
    // one made since the list was read: read again, once a name
    if (!g) { if (!graphsMissed.has(args.name)) { graphsMissed.add(args.name); graphsAt = 0; graphsLoad() } continue }
    if (!out.some((x) => x.id === g.id)) out.push({ id: g.id, title: g.title, line: `${g.posts} ${g.kind === "ads" ? "ads" : "posts"} · ${g.accounts} accounts`, stage: g.stage })
  }
  return out.length ? out : undefined
}
function openDock(id) {
  const g = graphsNow?.find((x) => x.id === id)
  if (!docked.some((d) => d.id === id)) docked.push({ id, kind: "graph", title: g?.title ?? "Swipe graph", href: `#/swipe/${encodeURIComponent(id)}`, hrefLabel: "Open in Libraries" })
  dockOn = id
  new Promise((ok) => (ai ? ok() : (aiReady.add(ok), loadAi()))).then(drawDock)
}
/* ---------- beside the chat: the project's canvas and the session's files (12-03, Shane: "open up the canvas in a
   side window on the right instead of the ACP and files buttons") ----------
   The Canvas tab is the project's review, docked: its canvas, comments, markup and approve, as the Inbox opens it.
   A tile of a file the project delivered opens it there at that file. The Files tab is what the session's folder
   holds (its to-do list, raea's scan, every file, the agent's ACP session id). */
function onDock(fn) { new Promise((ok) => (ai ? ok() : (aiReady.add(ok), loadAi()))).then(fn) }
/** the chat's project's review in the dock, at `link` (one of its files) when one is given */
function openReviewDock(v, link) {
  const p = v?.data?.project
  if (!p?.id) return
  const id = `review:${p.id}`
  let d = docked.find((x) => x.id === id)
  if (!d) docked.unshift((d = { id, kind: "review", title: titleOf(p.title) || "Canvas", href: `#/projects/${encodeURIComponent(p.id)}`, hrefLabel: "Open project", project: p.id, at: link }))
  else if (link && d.host) { d.at = link; mountReview(d) }
  dockOn = id
  onDock(drawDock)
}
/** the session's folder in the dock */
function openFilesDock(v, memory, acp) {
  const id = `files:${v.bot}~${v.id}`
  if (!docked.some((x) => x.id === id)) docked.push({ id, kind: "files", title: "Files", v, memory, acp })
  dockOn = id
  onDock(drawDock)
}
async function mountReview(d) {
  const host = d.host
  if (!host?.isConnected) return
  host.innerHTML = `<div class="cx-rv"></div>`
  const { reviewIn } = await import("/projects.js")
  const ok = await reviewIn(host.firstChild, d.project, { open: d.at, onClose: () => closeDockItem(d.id) }).catch(() => false)
  if (!ok && host.isConnected) host.innerHTML = `<p class="sf-none" style="padding:18px">This project isn't here any more.</p>`
}
/** a tab put away: its review closed with it */
function closeDockItem(id, next) {
  const d = docked.find((x) => x.id === id)
  if (!d) return
  docked = docked.filter((x) => x.id !== id)
  if (dockOn === id) dockOn = next ?? docked[0]?.id ?? null
  if (d.kind === "review") import("/review.js").then((R) => { if (R.reviewing() === d.project) R.closeReview({ quiet: true }) })
  drawDock()
}
function drawDock() {
  const el = root?.querySelector(".cx-dock")
  if (!el || !ai) return
  el.hidden = !docked.length
  root.querySelector(".cx")?.classList.toggle("has-dock", docked.length > 0)
  if (!docked.length) return void ai.unmount(el)
  ai.dock(el, {
    items: docked, active: dockOn,
    onActive: (id) => { dockOn = id; drawDock() },
    onClose: (id, next) => closeDockItem(id, next),
    onDismiss: () => { for (const d of [...docked]) closeDockItem(d.id) },
    draw: (item, host) => {
      const d = docked.find((x) => x.id === item.id)
      if (d?.kind === "review") { d.host = host; return void mountReview(d) }
      if (d?.kind === "files") return void filesInto(host, d.v, (path) => openMedia(d.v, path), d.memory, d.acp)
      import("/swipegraph.js").then((m) => m.showGraph(host, item.id, api)).then((g) => {
        // its name as kept, on its tab
        if (d && d.title !== g.title) { d.title = g.title; drawDock() }
      }).catch((e) => { host.innerHTML = `<p class="sg-none" style="padding:18px">${esc(e.status === 404 ? "This swipe graph isn't kept any more." : `It didn't load: ${e.message}`)}</p>` })
    },
  })
}

function runHtml(parts, k, live) {
  return runCalls(parts, k, live) + mediaRow(mediaIn(parts))
}
function runCalls(parts, k, live) {
  const calls = parts.map((p, i) => ({ p, d: p.type === "reasoning" ? thoughtDigest(p) : digestOf(p), k: `${k}.${i}` }))
  const tools = calls.filter((c) => c.p.type === "mcp_call")
  if (calls.length === 1 && tools.length === 1) return `<div class="cs-run one">${callHtml(calls[0], live, false)}</div>`
  const busy = live && tools.some((c) => callStatus(c.p) === "in_progress")
  const failed = tools.filter((c) => c.p.error).length
  const now = busy ? tools.find((c) => callStatus(c.p) === "in_progress") : null
  const groups = groupsOf(calls)
  const said = groupsOf(tools).map((g) => (g.length === 1 ? brief(g[0].d) : groupText(g.map((c) => c.d))))
  const title = now ? now.d.text : (said.length > 3 ? [...said.slice(0, 3), `${said.length - 3} more`] : said).join(" · ")
  const fams = [...new Set(tools.map((c) => c.d.family))]
  return `<details class="cs-run" data-k="${k}"><summary title="${esc(title)}">
    <span class="cs-tiles">${fams.slice(0, 4).map((f, i) => `<span style="z-index:${i}">${tile(f, busy && i === Math.min(fams.length, 4) - 1)}</span>`).join("")}</span>
    <span class="cs-rt${busy ? " busy" : failed ? " bad" : ""}">${esc(title)}</span>${failed ? `<span class="cs-failn">${failed} failed</span>` : ""}<span class="cs-n">${tools.length}</span>${CHEV}</summary>
    <div class="cs-run-body">${groups.map((g, i) => (g.length === 1 ? callHtml(g[0], live, false) : groupHtml(g, live, `${k}.g${i}`))).join("")}</div></details>`
}

function groupHtml(calls, live, k) {
  const tools = calls.filter((c) => c.p.type === "mcp_call")
  const busy = live && tools.some((c) => callStatus(c.p) === "in_progress")
  const failed = tools.filter((c) => c.p.error).length
  const text = groupText(calls.map((c) => c.d))
  return `<details class="cs-call" data-k="${k}"><summary class="cs-cs" title="${esc(text)}">${tile(calls[0].d.family, busy, failed > 0)}<span class="cs-ct">${esc(text)}</span>${failed ? `<span class="cs-fail">${failed} failed</span>` : ""}<span class="cs-n">${calls.length}</span>${CHEV}</summary>
    <div class="cs-gl">${calls.map((c) => callHtml(c, live, true)).join("")}</div></details>`
}

function partHtml(it, k, live) {
  if (it.type === "message") return `<div class="md">${mdx((it.content ?? []).map((c) => c.text ?? "").join(""))}</div>`
  if (it.type === "reasoning") {
    const text = thoughtText(it)
    if (live) return `<div class="cs-think live"><span class="hd">${BRAIN}<span class="shim">Thinking…</span></span>${text ? `<div class="tx md">${mdx(text)}</div>` : ""}</div>`
    return `<details class="cs-think" data-k="${k}"><summary>${BRAIN}Thought for a few seconds${CHEV}</summary><div class="tx md">${mdx(text)}</div></details>`
  }
  if (it.type === "mcp_call") return runHtml([it], k, live)
  if (it.type === "function_call") {
    let a = {}
    try { a = JSON.parse(it.arguments || "{}") || {} } catch {}
    const step = a.step || a.title || it.name
    const head = `${tile("ask")}<b>Waiting on you</b><span class="w">${esc(step)}</span>`
    const files = stopFiles(view, it.call_id, String(step || ""))
    return a.summary ? `<details class="cs-ask" data-k="${k}" open><summary>${head}${CHEV}</summary><div class="md">${mdx(a.summary)}</div>${files}</details>` : `<div class="cs-ask"><div class="hd">${head}</div>${files}</div>`
  }
  return ""
}

/* ---------- the turns, drawn by the AI component library (ai/, React: vendor/ai/chat.js) ---------- */

// Loaded when a chat is first shown (the Chat page, Ideate's thread), with its stylesheet: half a megabyte no other
// page needs. Until it's here, or if it can't be read, the turns are drawn as HTML below, as they were.
let ai = null, aiAsked = false
const aiReady = new Set() // what to draw again once it's here
function loadAi() {
  if (aiAsked) return
  aiAsked = true
  const css = document.createElement("link")
  css.rel = "stylesheet"
  css.href = "/vendor/ai/ai.css"
  document.head.append(css)
  import("/vendor/ai/chat.js").then((m) => {
    ai = m
    if (view?.kind === "session" && view.data && main?.isConnected) drawSession()
    drawTray()
    for (const draw of aiReady) draw()
    aiReady.clear()
  }).catch(() => {})
}
let turnsHost = null // the element React draws a session's turns into, kept across this page's redraws
// The log stays at its end while what's in it grows after a draw (a card opening, a picture loading), unless the
// person scrolled up: `stick` is where they left it, and the turns' own size says when to follow.
let stick = true
const grown = typeof ResizeObserver === "function" ? new ResizeObserver(() => { const log = turnsHost?.closest(".cs-log"); if (log && stick) log.scrollTop = 1e9 }) : null
/** `.cs-turns` of the page just drawn, filled by the library: the same element while the session is the same */
/** the scheduled workflow a cloud call made or changed, as it stands now, for its card: the call says which (its
 *  name in what it sent), the workspace's workflows say the rest (its id, when it runs next, whether it's paused). One
 *  since deleted has no card */
function scheduleIn(input) {
  const b = input?.body
  if (!input || !/^(POST|PATCH)$/i.test(input.method ?? "") || !/\/triggers\b/.test(input.path ?? "") || /\/fire$/.test(input.path ?? "")) return undefined
  const id = /\/triggers\/([\w-]+)/.exec(input.path)?.[1]
  if (!id && !(b?.kind === "schedule" && b.name)) return undefined
  readTriggers()
  const t = triggersNow.find((x) => (id ? x.id === id : x.name === b.name))
  if (!t) return undefined
  const now = schedules.get(t.id) ?? t // what the person did to it on its card since
  return { id: t.id, name: String(now.name ?? "Schedule"), note: String(now.note ?? "").split("\n")[0].slice(0, 200), at: now.schedule?.at ?? t.schedule.at, repeat: now.schedule?.repeat ?? null, paused: !!now.paused }
}
let triggersNow = null // the workspace's scheduled workflows, read when a chat first shows a call that made one
let triggersAll = [] // and all of its workflows, for a call that listed them
function readTriggers() {
  if (triggersNow) return
  triggersNow = []
  api("/v1/triggers").then((r) => { triggersAll = r.data ?? r ?? []; triggersNow = triggersAll.filter((t) => t.kind === "schedule" && t.schedule?.at); redraw() }).catch(() => {})
}
/** the workspace's workflows as they are now, under a call that listed them: each can be paused, resumed and opened
 *  where it's read, in place of the agent's table of them going stale */
const HOW = { form: ["manual", "Started by its form"], schedule: ["schedule", "On a schedule"], webhook: ["webhook", "Started by a webhook"], tracker: ["event", "Watches a tracker"], slack: ["event", "Started from Slack"] }
function workflowsIn(input) {
  if (!input || !/^GET$/i.test(input.method ?? "GET") || !/^\/v1\/triggers\/?(\?.*)?$/.test(input.path ?? "")) return undefined
  readTriggers()
  if (!triggersAll.length) return undefined
  return triggersAll.slice(0, 12).map((t) => {
    const now = schedules.get(t.id) ?? t, [kind, how] = HOW[t.kind] ?? ["manual", "Started by hand"]
    return { id: t.id, kind, name: String(now.name ?? "Workflow"), detail: [how, agentOf(t.agent)?.name].filter(Boolean).join(" · "), paused: !!now.paused, at: !now.paused && t.kind === "schedule" ? now.schedule?.at ?? null : null }
  })
}
const schedules = new Map() // a schedule as its card last left it, by id
async function scheduleDo(id, what) {
  try {
    if (what === "run") { await api(`/v1/triggers/${encodeURIComponent(id)}/fire`, { method: "POST", body: "{}" }); toast("Started: it's in Projects") }
    else { schedules.set(id, await api(`/v1/triggers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ paused: what === "pause" }) })); redraw() }
  } catch (e) { toast(`Couldn't do that: ${e.message}`); throw e }
}

function drawTurns(v, turns) {
  const k = `${v.bot}~${v.id}`
  const slot = main.querySelector(".cs-turns")
  if (!slot) return
  if (turnsHost?.dataset.session !== k) {
    if (turnsHost) ai.unmount(turnsHost)
    grown?.disconnect()
    turnsHost = document.createElement("div")
    turnsHost.className = "cs-turns"
    turnsHost.dataset.session = k
    grown?.observe(turnsHost)
    stick = true
  }
  if (slot !== turnsHost) slot.replaceWith(turnsHost)
  const running = !!(v.data?.running || turns.some((t) => t.status === "in_progress" || t.status === "queued"))
  const q = queueOf(v)
  ai.thread(turnsHost, {
    turns: turns.map(turnView),
    title: titleOf(turns[0]?.asked?.split("\n")[0]) || "The chat",
    queue: [...q],
    onQueue: (next) => { q.splice(0, q.length, ...next); saveQueues(); drawSession() },
    onSendNow: (i) => { const [text] = q.splice(i, 1); saveQueues(); if (text) sendTo(text, true) },
    onRetry: (t) => { const text = turns[+t.k]?.asked; if (text) sendTo(text, false) },
    onContinue: running || v.sending ? undefined : () => sendTo("Continue from where that stopped.", false),
    onAsk: running || v.sending ? undefined : (text) => sendTo(text, false),
    onDecide: decidable(v) ? (approve) => decide(v, approve) : undefined,
    onWorkflow: (id, what) => (what === "open" ? void (location.hash = `#/workflows/${id}`) : scheduleDo(id, what)),
    onSchedule: scheduleDo,
    onGraph: openDock,
    goal: goalPlan(goalOf(v)),
    done: doneOf(v).map((g) => ({ ...goalPlan(g), after: String(Math.max(0, turns.findIndex((t) => t.id === g.seen))) })).filter((g) => g.steps),
  })
}

/** a run of calls in a few words, as the folded line says it: "Read the workflows · Made a workflow · 4 more" */
function runTitle(parts) {
  const tools = parts.filter((p) => p.type === "mcp_call").map((p, i) => ({ p, d: digestOf(p), k: String(i) }))
  const said = groupsOf(tools).map((g) => (g.length === 1 ? brief(g[0].d) : groupText(g.map((c) => c.d))))
  return (said.length > 3 ? [...said.slice(0, 3), `${said.length - 3} more`] : said).join(" · ")
}
/** a call as the library's card shows it: what it was in plain words, what went in and what came back */
function callView(c) {
  const it = c.p
  if (it.type === "reasoning") return { k: c.k, title: c.d.text, family: "think", status: "completed", note: "", thought: thoughtText(it) }
  let input
  try { input = JSON.parse(it.arguments || "{}") } catch { input = it.arguments }
  if (input && typeof input === "object" && input.arguments && typeof input.arguments === "object") input = input.arguments
  if (input && typeof input === "object" && !Object.keys(input).length) input = undefined
  const out = it.output == null ? undefined : String(it.output)
  return { k: c.k, title: c.d.text, family: c.d.family, status: callStatus(it), note: [c.d.lang, c.d.note].filter(Boolean).join(" · "), input, schedule: scheduleIn(input), workflows: workflowsIn(input), output: out && out.length > 6000 ? `${out.slice(0, 6000)}\n…(${out.length - 6000} more characters)` : out, error: it.error ? String(it.error) : undefined }
}

/** a turn as the library draws it (ai/src/thread.tsx TurnView) */
/** What the agent may leave at the end of an answer for this page (chats.ts chatInstructions): a ```next block of
 *  things to ask next, and an ```ask block when it needs a choice (the question, then "- option" lines). Taken out of
 *  the words and drawn as buttons. */
function tails(text) {
  let next = [], ask = null, sources = []
  const rest = text.replace(/\n?```(next|ask|sources)[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, kind, body) => {
    const lines = body.split("\n").map((l) => l.trim()).filter(Boolean)
    // the pages an answer rests on, numbered as its [n] marks are: only ones with a real address
    if (kind === "sources") { sources = lines.map((l) => /^\[?(\d{1,2})\]?[.):]?\s*(.*?)\s*\|\s*(https?:\/\/\S+)$/.exec(l)).filter((m) => m && !REDIRECT.test(m[3])).map((m) => ({ id: m[1], title: m[2] || hostOf(m[3]), url: m[3] })).slice(0, 12); return "" }
    if (kind === "next") next = lines.map((l) => l.replace(/^[-*\d.)\s]+/, "")).filter(Boolean).slice(0, 3)
    else { const opts = lines.filter((l) => /^[-*]/.test(l)).map((l) => l.replace(/^[-*]\s*/, "")); const q = lines.find((l) => !/^[-*]/.test(l)); if (q && opts.length >= 2) ask = { question: q, options: opts.slice(0, 6) } }
    return ""
  }).trimEnd()
  return { rest, next, ask, sources }
}
// a search result's address as Gemini hands it on: Google's redirect, which names no site
const REDIRECT = /vertexaisearch\.cloud\.google/
/** the pages a turn read on the web, each once, and what it searched for first */
function researchOf(parts) {
  const sources = [], seen = new Set()
  let query = "", reads = 0, searches = 0
  for (const p of parts) {
    if (p.type !== "mcp_call") continue
    let a = {}
    try { a = JSON.parse(p.arguments || "{}") || {} } catch {}
    if (a.arguments && typeof a.arguments === "object") a = a.arguments
    const name = String(p.name ?? "").replace(/^Running /, "")
    if (/^(search_web|web_search|WebSearch)$/.test(name) && !query) query = String(a.query ?? a.objective ?? "").replace(/["()]/g, "").replace(/\s+OR\s+/g, ", ").slice(0, 120)
    const url = /^(read_url_content|web_fetch|WebFetch)$/.test(name) ? String(a.url ?? "") : ""
    if (/^https?:/.test(url)) reads++
    if (/^(search_web|web_search|WebSearch)$/.test(name)) searches++
    if (!/^https?:/.test(url) || REDIRECT.test(url)) continue
    const host = hostOf(url)
    if (!seen.has(host)) { seen.add(host); sources.push({ id: String(sources.length), title: host, url }) }
  }
  const web = parts.filter((p) => p.type === "mcp_call" && /^(Running )?(search_web|web_search|WebSearch|read_url_content|web_fetch|WebFetch)$/.test(String(p.name ?? ""))).length
  return web >= 3 ? { query, sources, searches, reads } : undefined
}

function turnView(t, ti) {
  const live = t.status === "in_progress" || t.status === "queued"
  const parts = (t.output ?? []).filter(shown)
  let next = [], ask = null
  const segs = segments(parts).map((s) => {
    const k = `${ti}.${s.kind === "run" ? "r" : ""}${s.index}`
    if (s.kind === "run") return { k, kind: "run", research: researchOf(s.parts), title: runTitle(s.parts), live: live && s.index + s.parts.length >= parts.length - 1, calls: s.parts.map((p, i) => callView({ p, d: p.type === "reasoning" ? thoughtDigest(p) : digestOf(p), k: `${k}.${i}` })), media: mediaRow(rowFiles(mediaIn(s.parts))), pictures: picsOf(mediaIn(s.parts)), graphs: graphsIn(s.parts) }
    const it = s.part, last = live && s.index === parts.length - 1
    if (it.type === "message") { const tl = tails(links((it.content ?? []).map((c) => c.text ?? "").join(""))); if (!live) { if (tl.next.length) next = tl.next; if (tl.ask) ask = tl.ask } return { k, kind: "text", sources: tl.sources.length ? tl.sources : undefined, text: tl.rest, live: last } }
    if (it.type === "reasoning") return { k, kind: "think", text: thoughtText(it), live: last }
    if (it.type === "mcp_call") return { k, kind: "run", title: "", live: last, calls: [callView({ p: it, d: digestOf(it), k: `${k}.0` })], media: mediaRow(rowFiles(mediaIn([it]))), pictures: picsOf(mediaIn([it])), graphs: graphsIn([it]) }
    let a = {}
    try { a = JSON.parse(it.arguments || "{}") || {} } catch {}
    return { k, kind: "ask", step: String(a.step || a.title || it.name || ""), summary: String(a.summary || ""), plan: waits.get(view)?.call_id === it.call_id ? planOf(a.document) : undefined, files: stopFiles(view, it.call_id, String(a.step || a.title || "")) }
  // a stopped turn says so in its own row: the API's sentence about it isn't the agent's words
  }).filter((x) => !(x.kind === "text" && t.status === "cancelled" && /^The request was cancelled by the client\.?$/.test(x.text.trim())))
  // a graph's card once a turn, after the last run that touched it (it's called two or three times while it's built)
  const carded = new Set()
  for (const s of [...segs].reverse()) if (s.graphs) { s.graphs = s.graphs.filter((g) => !carded.has(g.id) && carded.add(g.id)); if (!s.graphs.length) delete s.graphs }
  const lastP = parts.at(-1)
  const working = live && !(lastP?.type === "reasoning") && !(lastP?.type === "mcp_call" && callStatus(lastP) === "in_progress")
  const end = live ? null : t.error ? { bad: true, text: t.error, reason: "error" } : t.status === "cancelled" ? { bad: false, text: "Stopped", reason: "stopped" } : t.incomplete ? { bad: false, text: `Cut short: ${t.incomplete.replace(/_/g, " ")}`, reason: "length" } : null
  const came = filesOf(t.asked ?? "")
  return { k: String(ti), asked: came.text, files: came.files, next, ask, who: t.who ? t.who.split("@")[0] : "", meta: t.created_at ? ago(t.created_at * 1000) : "", goal: goalLine(t.asked), live,
    segs, working: working ? (parts.length ? "Working" : "Thinking") : null, end, said: tails(replyOf(t)).rest }
}
/** an agent's text as the page links it: a file on the agent's box named as a link reads as the file's name in code,
 *  since nothing in a browser opens file:// on a Sprite */
const links = (text) => text.replace(/\[([^\]\n]+)\]\(file:\/\/[^)\s]+\)/g, (_, w) => (w.startsWith("`") ? w : `\`${w}\``))

function turnHtml(t, ti) {
  const live = t.status === "in_progress" || t.status === "queued"
  const parts = (t.output ?? []).filter(shown)
  const body = segments(parts).map((s) => (s.kind === "run" ? runHtml(s.parts, `${ti}.r${s.index}`, live && s.index + s.parts.length >= parts.length - 1) : partHtml(s.part, `${ti}.${s.index}`, live && s.index === parts.length - 1))).join("")
  const last = parts.at(-1)
  const working = live && !(last?.type === "reasoning") && !(last?.type === "mcp_call" && callStatus(last) === "in_progress")
  const end = working ? `<div class="cs-work cs-think live"><span class="hd">${parts.length ? "" : BRAIN}<span class="shim">${parts.length ? "Working…" : "Thinking…"}</span></span></div>`
    : t.error ? `<div class="cs-end bad">${icon("stop", 13)}${esc(t.error)}</div>`
    : t.status === "cancelled" ? `<div class="cs-end">${icon("stop", 13)}Stopped</div>`
    : t.incomplete ? `<div class="cs-end">${icon("stop", 13)}Cut short: ${esc(t.incomplete.replace(/_/g, " "))}</div>` : ""
  const meta = [t.who ? t.who.split("@")[0] : "", t.created_at ? ago(t.created_at * 1000) : ""].filter(Boolean).join(" · ")
  const gl = goalLine(t.asked)
  if (gl) return `<div class="cs-goal-line">${esc(gl)}</div>${body || end ? `<div class="cs-agent">${body}${end}</div>` : ""}`
  return `${t.asked ? `<div class="cs-you"><div class="b">${esc(t.asked)}</div>${meta ? `<span class="m">${esc(meta)}</span>` : ""}</div>` : ""}
    ${body || end ? `<div class="cs-agent">${body}${end}</div>` : ""}`
}

/** the composer: the box, and under it what it's sent as (`tools`) and the send button; while a turn runs and the box
 *  is empty, the button stops it, as the desktop's does */
function composerHtml(o) {
  return `<div class="cmp"><textarea rows="2" placeholder="${esc(o.placeholder)}" aria-label="Message"></textarea>
    <div class="cmp-row"><div class="cmp-tools">${o.tools ?? ""}${o.hint ? `<span class="cmp-hint">${esc(o.hint)}</span>` : ""}</div>
    <button type="button" class="cmp-go" aria-label="Send" title="Send (Enter)" disabled>${icon("send", 16)}</button></div></div>`
}
function wireComposer(el, onSend, running = false, onStop = null) {
  const ta = el.querySelector("textarea"), go = el.querySelector(".cmp-go")
  const fit = () => {
    ta.style.height = "auto"
    ta.style.height = `${Math.min(240, Math.max(64, ta.scrollHeight))}px`
    const text = !!ta.value.trim()
    const stopping = running && !text && onStop
    go.classList.toggle("stop", !!stopping)
    go.disabled = !text && !stopping
    go.innerHTML = icon(stopping ? "stop" : "send", 16)
    go.title = stopping ? "Stop" : running ? "Send when this turn ends (Enter)" : "Send (Enter)"
    go.setAttribute("aria-label", stopping ? "Stop" : running ? "Send when this turn ends" : "Send")
  }
  ta.addEventListener("input", fit)
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (ta.value.trim()) send() } })
  const send = () => { const v = ta.value.trim(); if (!v) return; ta.value = ""; fit(); onSend(v) }
  go.onclick = () => (ta.value.trim() ? send() : running && onStop ? onStop() : null)
  fit()
  return ta
}

/* The box as the library draws it (ai/src/chat.tsx composer): / opens the chat's commands, @ the workspace's agents,
   workflows and projects. React keeps what's written in it, so its element is kept across this page's redraws and put
   back where the plain box was drawn; the caret is put back with it. */
const boxes = new Map() // "new" -> the element React draws the new chat's box in
const docks = new WeakMap() // a session's view -> its box, so what's half written stays with its chat
const hostOfBox = (place) => (typeof place === "string" ? boxes : docks).get(place)
const put = {} // text set in a box from outside (a starter, ?ask=), by place
let things = [] // what @ offers
async function loadThings() {
  const [tr, pr] = await Promise.all([api("/v1/triggers").catch(() => null), api("/v1/projects").catch(() => null)])
  const was = things.length
  things = [
    ...agents.map((a) => ({ id: `agent:${a.id}`, name: a.name, desc: "Agent", kind: "agent", ref: a.id })),
    ...((tr?.data ?? tr ?? []).map((t) => ({ id: `workflow:${t.id}`, name: t.name, desc: "Workflow", kind: "workflow", ref: t.id }))),
    ...((pr?.data ?? pr ?? []).slice(0, 40).map((p) => ({ id: `project:${p.id}`, name: p.title, desc: "Project", kind: "project", ref: p.id }))),
  ].filter((t) => t.name)
  if (things.length !== was) view?.kind === "new" ? drawNew() : redraw()
}
const COMMANDS = [{ id: "goal", name: "goal", desc: "Keep working until this is true" }]
/** what was written, as it's sent: /goal ahead of a goal's condition, and what was @-mentioned named with its id */
function written(text, w) {
  text = text.replace(/\u00a0/g, " ").replace(/^\s*\/goal\b\s*/, "").replace(/[ \t]*\n[ \t]*/g, "\n").trim()
  if (w.skills.length || w.sources.length) text = text.replace(/\s*\n\s*/g, " ").replace(/ {2,}/g, " ") // a pill sits on its own line in the editor's text
  const about = w.sources.map((id) => things.find((t) => t.id === id)).filter(Boolean)
  if (about.length) text += `\n\n(Mentioned: ${about.map((t) => `the ${t.kind} “${t.name}”, id ${t.ref}`).join("; ")})`
  return w.skills.includes("goal") ? `/goal ${text}` : text
}
/** where the caret is in a box about to be taken out of the page, and a way to put it back there */
function caretIn(host) {
  const box = document.activeElement
  if (box?.matches?.("textarea") && host?.contains(box)) { const at = [box.selectionStart, box.selectionEnd]; return () => { const b = host.querySelector("textarea"); b?.focus({ preventScroll: true }); try { b?.setSelectionRange(at[0], at[1]) } catch {} } }
  const sel = getSelection()
  if (!host?.isConnected || !sel?.rangeCount || !host.contains(sel.anchorNode)) return null
  const r = sel.getRangeAt(0), at = [r.startContainer, r.startOffset, r.endContainer, r.endOffset]
  return () => { host.querySelector("[contenteditable]")?.focus({ preventScroll: true }); try { const n = document.createRange(); n.setStart(at[0], at[1]); n.setEnd(at[2], at[3]); sel.removeAllRanges(); sel.addRange(n) } catch {} }
}
/** the library's box in place of the plain one `slot`; false while the library isn't here */
function box(place, slot, o) {
  if (!ai?.composer || !slot) return false
  let host = hostOfBox(place)
  if (!host) (typeof place === "string" ? boxes : docks).set(place, (host = Object.assign(document.createElement("div"), { className: "cmp-ai" })))
  if (slot !== host) slot.replaceWith(host)
  ai.composer(host, { goal: o.goal, agents: o.agents, agent: o.agent, onAgent: o.onAgent, placeholder: o.placeholder, pills: o.pills, hint: o.hint, running: o.running, onStop: o.onStop, value: typeof place === "string" ? put[place] : undefined, skills: o.commands ? COMMANDS : [], sources: things, files: !!o.files,
    onSend: (text, w) => { if (typeof place === "string") put[place] = undefined; const files = o.files ? w.files ?? [] : []; const t = written(text, w) || (files.length ? (files.length === 1 ? "See the attached file." : "See the attached files.") : ""); if (t) o.onSend(t, files) } })
  return true
}
/** a message's files, kept with the bot its chat is (or will be) on: their ids, to send with the words. A file that
 *  can't be kept stops the message, and says why. */
/** how a message's files are written at its end, as the API writes them (bot.ts askedOf): read back by filesOf */
const cameWith = (files) => `(+${files.length} file${files.length > 1 ? "s" : ""}: ${files.map((f) => f.name.replace(/[,()]/g, " ")).join(", ")})`
function filesOf(asked) {
  const m = /\s*\(\+(\d+) files?(?:: ([^)]*))?\)$/.exec(asked)
  if (!m) return { text: asked, files: [] }
  const names = m[2] ? m[2].split(", ") : Array.from({ length: Number(m[1]) }, (_, i) => `File ${i + 1}`)
  return { text: asked.slice(0, m.index), files: names }
}
export async function upload(files, where) {
  const ids = []
  for (const f of files.slice(0, 10)) {
    const body = new FormData()
    body.set("file", f)
    ids.push({ id: (await api(`/v1/chats/files${where ? `?${new URLSearchParams(where)}` : ""}`, { method: "POST", body })).id, name: f.name })
  }
  return ids
}
const focusBox = (place) => setTimeout(() => hostOfBox(place)?.querySelector("textarea, [contenteditable]")?.focus({ preventScroll: true }), 0)

/* ---------- a new chat ---------- */

// what a new chat offers: one of each kind of thing the general agent does, the words put in the box to edit and send
const TRY = [
  [["workflow", "Build a workflow"], "Make a workflow that starts from a form asking for a brief and a deadline, has an agent make the cut, and has me approve it before it's delivered."],
  [["clock", "Schedule something"], "Every weekday at 9, look at what moved in our projects yesterday and what's waiting on people, and post the summary to my inbox."],
  [["board", "Check on a project"], "Which projects are running right now, what is each agent doing, and is anything stuck or waiting on someone?"],
  [["layers", "Explore our data"], "What's in our libraries and fingerprints? Count them by client and kind, and tell me what's thin or missing."],
  [["sparkles", "Map a swipe graph"], "Make a swipe graph of the best-performing short videos from "],
  [["search", "Research"], "Find what's new this week about "],
]
let agents = [] // the workspace's agents, for their portraits
const agentOf = (id) => agents.find((a) => a.id === id)
const roleOf = () => (state.staff || state.settings?.you?.role === "admin" || state.settings?.you?.role === "owner" ? "admin" : "member")
function drawNew() {
  const ws = state.workspaces.find((w) => w.id === state.ws)?.name ?? state.ws
  // a chat is with the general agent (12-02): the workspace's default, on its connection, able to do anything in the
  // workspace. One agent picked on its own page (#/chats/@<id>) is talked to as itself
  const ag = view.agent ? agentOf(view.agent) : null
  // what's in the box already survives a redraw (the agents arriving drew it again, emptying a handed-over ?ask=)
  const kept = main.querySelector(".cn .cmp textarea")?.value ?? ""
  const tools = `${ag ? `<span class="cmp-pill" title="Who you're talking to">${portrait(ag.look, 14)}<span>${esc(ag.name)}</span></span>` : `<span class="cmp-pill" title="The general agent: it can read and change anything you can in ${esc(ws)}, search the web, and work in its own computer">${icon("sparkles", 14)}<span>General agent</span></span>`}
    <span class="cmp-pill" title="It works as you: what you can do in ${esc(ws)}, and no more">${icon("user", 14)}<span>As you · ${roleOf()}</span></span>`
  main.innerHTML = `<div class="cn"><div class="cn-in">
    <div class="cn-away" hidden></div>
    <h2>${ag ? `${portrait(ag.look, 40)}<span style="display:block;margin-top:12px">Ask ${esc(ag.name)}</span>` : `What can I do in ${esc(ws)}?`}</h2>
    ${composerHtml({ placeholder: ag ? `Ask ${esc(ag.name)} for anything…` : "Ask for anything, or type /goal and what must be true…", tools })}
    <div class="cn-try">${TRY.map(([label, text]) => `<button type="button" data-text="${esc(text)}">${icon(label[0], 13)}${esc(label[1])}</button>`).join("")}</div></div></div>`
  const pills = [ag ? { icon: portrait(ag.look, 14), label: ag.name, title: "Who you're talking to" } : { icon: icon("sparkles", 14), label: "General agent", title: `It can read and change anything you can in ${ws}, search the web, and work in its own computer` }, { icon: icon("user", 14), label: `As you · ${roleOf()}`, title: `It works as you: what you can do in ${ws}, and no more` }]
  const others = agents.filter((a) => a.id !== defaultAgent()?.id)
  const mount = () => box("new", main.querySelector(".cn .cmp"), { placeholder: ag ? `Ask ${ag.name} for anything…` : "Ask for anything. / sets a goal, @ names something in the workspace…", pills: others.length ? pills.slice(1) : pills, commands: !ag, files: true, onSend: (text, files) => startChat(text, files),
    // who the chat is with: the general agent, or one of the workspace's own
    agents: others.length ? [{ id: "general", name: "General agent", desc: `Anything you can do in ${ws}` }, ...others.map((a) => ({ id: a.id, name: a.name, desc: a.role || a.about || "Agent" }))] : undefined,
    agent: ag?.id ?? "general", onAgent: (id) => newChat(id === "general" ? null : id) })
  if (view.ask) { put.new = kept || view.ask; view.ask = "" }
  if (mount()) {
    main.querySelectorAll(".cn-try button").forEach((b) => (b.onclick = () => { put.new = b.dataset.text; drawNew(); }))
    focusBox("new")
  } else {
    const ta = wireComposer(main.querySelector(".cmp"), (text) => startChat(text))
    const set = (text) => { ta.value = text; ta.dispatchEvent(new Event("input")); ta.focus({ preventScroll: true }) }
    main.querySelectorAll(".cn-try button").forEach((b) => (b.onclick = () => set(b.dataset.text)))
    if (kept || put.new) { ta.value = kept || put.new; ta.dispatchEvent(new Event("input")) }
    setTimeout(() => ta.focus({ preventScroll: true }), 0)
    aiReady.add(() => { if (view?.kind === "new" && main?.isConnected) drawNew() })
  }
  ai ? drawAway() : aiReady.add(drawAway)
}

async function startChat(text, files = []) {
  const agent = view?.kind === "new" ? view.agent ?? null : null
  const gc = goalCommand(text)
  const goal = gc?.op === "set" ? { text: gc.text, set: new Date().toISOString(), checks: 0 } : null
  if (gc && !goal) return toast("Start a chat with /goal and its condition: /goal the reel renders and passes raea check")
  if (goal) text = goalStart(goal)
  view = { kind: "session", bot: null, id: null, agent, data: { turns: [], running: null }, sending: true, goal }
  const v = view, t = liveTurn(files.length ? `${text} ${cameWith(files)}` : text, state.settings?.you?.email ?? null)
  view.data.turns.push(t)
  drawSession()
  let ids = []
  try { ids = await upload(files, agent ? { agent } : null) } catch (e) { t.status = "failed"; t.error = `A file couldn't be attached: ${e.message}`; v.sending = false; return view === v ? drawSession() : undefined }
  await runTurn(t, "/v1/chats", { input: text, ...(agent ? { agent } : {}), ...(ids.length ? { files: ids } : {}) }, (bot) => (view.bot = bot))
}

/* ---------- one session ---------- */

const STATE = { working: "Working", you: "Waiting on you", todo: "To do", done: "Done" }
function drawSession() {
  const v = view
  const d = v.data
  const running = !!(d.running || d.turns.some((t) => t.status === "in_progress" || t.status === "queued"))
  const s = sessions.find((x) => x.id === v.id && x.bot === v.bot)
  const via = d.turns.find((t) => t.via)?.via ?? s?.via
  // a chat with the workspace's default agent is the general agent's: no portrait, no name to learn
  const general = (via ?? "chat") === "chat" && (!(s?.agent ?? v.agent) || (s?.agent ?? v.agent) === defaultAgent()?.id)
  const ag = general ? null : agentOf(s?.agent ?? v.agent)
  const who = general ? "General agent" : s?.bot_name ?? ag?.name ?? "Agent"
  const failed = !running && ["failed", "lost"].includes(d.turns.at(-1)?.status)
  const where = d.project ? `<a href="#/projects/${esc(d.project.id)}">${esc(d.project.title)}</a>` : via === "chat" ? "a workspace chat" : via === "api" ? "through the API" : ""
  // where it stands now: this page's own turns first (the list can be a moment behind), then its project's column
  const lastT = d.turns.at(-1)
  const waiting = !running && (lastT?.output ?? []).some((o) => o?.type === "function_call")
  const stateWord = running ? "Working" : failed ? "Failed" : waiting ? "Waiting on you" : d.project?.status && PCOL[d.project.status] ? STATE[PCOL[d.project.status]] : lastT ? "Done" : ""
  const title = titleOf(s?.title || d.title || d.turns[0]?.asked?.split("\n")[0]) || "New chat"
  const was = main.querySelector(".cs-log")
  const atEnd = !was || was.scrollHeight - was.scrollTop - was.clientHeight < 80
  const top = was?.scrollTop ?? 0
  const draft = main.querySelector(".cs-dock textarea")?.value ?? ""
  const hadFocus = document.activeElement?.matches?.(".cs-dock textarea")
  const caret = caretIn(docks.get(v))
  const opened = new Set([...main.querySelectorAll("details[data-k][open]")].map((e) => e.dataset.k))
  const closed = new Set([...main.querySelectorAll("details[data-k]:not([open])")].map((e) => e.dataset.k))
  const ws = state.workspaces.find((w) => w.id === state.ws)?.name ?? state.ws
  const tools = `<span class="cmp-pill">${general ? icon("sparkles", 14) : portrait(ag?.look, 14)}<span>${esc(who)}</span></span>${via === "chat" ? `<span class="cmp-pill" title="The agent works as you in ${esc(ws)}">${icon("user", 14)}<span>As you · ${roleOf()}</span></span>` : ""}`
  // what opens beside the chat (the dock): the project's canvas, and the session's folder (its ACP session id is there)
  const besideButtons = `${d.project?.id ? `<button type="button" class="cs-tag" data-canvas title="The project's canvas beside the chat: its files to look at, comment on and approve">${icon("layers", 13)}Canvas</button>` : ""}<button type="button" class="cs-tag" data-files title="What this session's folder holds: its to-do list, raea's scan and its files">${icon("folder", 13)}Files</button>`
  const plainHead = `<header class="cs-head">
      ${ag?.look ? portrait(ag.look, 20) : ""}
      <h1 title="${esc(title)}">${esc(title)}</h1>
      <span class="w">${[general ? "" : esc(who), stateWord, general ? "" : where].filter(Boolean).map((x) => `· ${x}`).join(" ")}</span>
      <span class="grow"></span>
      ${v.bot && v.id ? besideButtons : ""}
    </header>`
  // with the library, the page is built once a chat and then changed in place: each streamed event used to build it
  // anew and put the kept React parts back in, which restarted what was animating and flashed the page (Shane 12-02)
  const lib = !!(ai?.header && v.bot && v.id)
  const shell = main.querySelector(":scope > .cs")
  const same = !!(ai?.thread && ai?.composer && shell && built.get(shell) === `lib:${lib}` && shellOf.get(shell) === v)
  if (same) {
    shell.classList.toggle("has-goal", !!goalOf(v))
    shell.classList.toggle("has-spend", spendNear())
    const dock = shell.querySelector(".cs-dock"), sp = dock.querySelector(".cs-spend")
    if (spendNear() && !sp) dock.prepend(Object.assign(document.createElement("div"), { className: "cs-spend" }))
    else if (!spendNear() && sp) sp.remove()
    if (!lib) shell.querySelector("header.cs-head").outerHTML = plainHead
  } else main.innerHTML = `<div class="cs${goalOf(v) ? " has-goal" : ""}${spendNear() ? " has-spend" : ""}">
    ${lib ? `<header class="cs-head cs-head-lib"><span class="cs-head-slot"></span></header>` : plainHead}
    <div class="cs-log"><div class="cs-turns">${ai ? "" : d.turns.map((t, i) => turnHtml(t, i)).join("") + queueOf(v).map((q, i) => queuedHtml(q, i)).join("")}</div></div>
    <div class="cs-dock">${spendNear() ? `<div class="cs-spend"></div>` : ""}${ai?.composer ? "" : goalHtml(goalOf(v))}${composerHtml({ placeholder: running ? "Write the next message: it's sent when this turn ends…" : general ? "Ask for anything, or /goal and what must be true…" : `Write to ${who}`, tools, hint: running ? "Waits for this turn; Send now on it stops the turn" : via === "project" ? "Asks on a branch beside the project" : "" })}</div></div>`
  if (!same) { const el = main.querySelector(":scope > .cs"); built.set(el, ai?.thread && ai?.composer ? `lib:${lib}` : "plain"); shellOf.set(el, v) }
  if (ai) drawTurns(v, d.turns)
  main.querySelectorAll("details[data-k]").forEach((e) => { if (opened.has(e.dataset.k)) e.open = true; else if (closed.has(e.dataset.k)) e.open = false })
  const log = main.querySelector(".cs-log")
  // the end: past any height, which layout clamps to the log's own (raea's window learns a new log's scrollHeight only
  // once it's laid out, so asking it here reads 0); run media grows the log as it loads, so once more a frame later
  const END = 1e9
  if (same) { if (stick) log.scrollTop = END }
  else {
    log.scrollTop = atEnd ? END : top
    stick = atEnd
    log.addEventListener("scroll", () => { stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80 }, { passive: true })
    if (atEnd) requestAnimationFrame(() => requestAnimationFrame(() => { if (log.isConnected) log.scrollTop = END }))
  }
  // a message puts away a goal that's been met; /goal sets, clears or resumes one
  const onText = (text, files = []) => { const gc = goalCommand(text); if (gc) return goalTo(gc, running); retireGoal(v); return running ? queueTo(text) : sendTo(text, false, files) }
  drawSpend(main.querySelector(".cs-spend"))
  const boxed = box(v, main.querySelector(".cs-dock .cmp") ?? docks.get(v), { goal: goalBox(v, running), placeholder: running ? "Write the next message: it's sent when this turn ends…" : general ? "Ask for anything. / sets a goal, @ names something in the workspace…" : `Write to ${who}`, running, onStop: stopTurn, commands: general, files: !running && via === "chat", // files go with a message that's sent now, not one that waits its turn
    pills: [{ icon: general ? icon("sparkles", 14) : portrait(ag?.look, 14), label: who }, ...(via === "chat" ? [{ icon: icon("user", 14), label: `As you · ${roleOf()}`, title: `The agent works as you in ${ws}` }] : [])], onSend: onText })
  if (boxed && !same) { caret ? caret() : document.activeElement === document.body ? focusBox(v) : null }
  const ta = boxed ? null : wireComposer(main.querySelector(".cs-dock"), onText, running, stopTurn)
  main.querySelector("[data-goal-clear]")?.addEventListener("click", () => goalTo({ op: "clear" }, running))
  main.querySelector("[data-goal-resume]")?.addEventListener("click", () => goalTo({ op: "resume" }, running))
  main.querySelectorAll("[data-q-now]").forEach((b) => (b.onclick = () => { const [text] = queueOf(v).splice(+b.dataset.qNow, 1); saveQueues(); if (text) sendTo(text, true) }))
  main.querySelectorAll("[data-q-back]").forEach((b) => (b.onclick = () => {
    const [text] = queueOf(v).splice(+b.dataset.qBack, 1)
    saveQueues()
    drawSession()
    const box = main.querySelector(".cs-dock textarea")
    if (box && text) { box.value = box.value ? `${text}\n${box.value}` : text; box.dispatchEvent(new Event("input")); box.focus({ preventScroll: true }) }
  }))
  if (ta && draft) { ta.value = draft; ta.dispatchEvent(new Event("input")) }
  if (ta && (hadFocus || document.activeElement === document.body)) ta.focus({ preventScroll: true })
  // the header as the library draws it (its name renamed in place), kept across redraws so a rename under way isn't lost
  const slot = main.querySelector(".cs-head-slot") ?? (lib ? heads.get(v) : null)
  if (slot) {
    let host = heads.get(v)
    if (!host) heads.set(v, (host = Object.assign(document.createElement("div"), { className: "cs-head-host" })))
    if (slot !== host) slot.replaceWith(host)
    ai.header(host, {
      title, onRename: (t) => renameChat(v.bot, v.id, t),
      status: `${ag?.look ? portrait(ag.look, 18) : ""}<span>${[general ? "" : esc(who), stateWord, general ? "" : where].filter(Boolean).join(" · ")}</span>`,
      actions: `${(() => { const h = [...d.turns].reverse().find((t) => t.context)?.context, f = h ? h.used / h.size : 0; return f >= 0.8 ? `<button type="button" class="cs-tag cs-full" data-files data-testid="chat-context-near" title="The agent's context window is nearly full: it will start to forget the start of this chat. A new chat starts clean.">${Math.round(f * 100)}% full</button>` : "" })()}${besideButtons}`,
    })
  }
  if (v.bot && v.id) wireRunMedia(v)
  // how full the agent's context is, from the newest turn that said: in the Files panel, and named on the header's
  // button once it's four fifths full
  const held = [...d.turns].reverse().find((t) => t.context)?.context
  const memory = held && ai?.context ? (el) => ai.context(el, { used: held.used, size: held.size, agent: who }) : undefined
  main.querySelectorAll("[data-files]").forEach((b) => (b.onclick = () => openFilesDock(v, memory, s?.acp_session ? { id: s.acp_session, live: running } : null)))
  main.querySelectorAll("[data-canvas]").forEach((b) => (b.onclick = () => openReviewDock(v)))
}

/* ---------- a session started outside raea (Shane 11-28: "connected sessions ... outside ones like Claude Code";
   "Open in chat" on what one showed). On this computer, read from its transcript as it goes (raea-feed host
   outside-chat.ts look) and written to through its inbox, which raea's hook hands over at its next step, or when it
   starts again if it has closed; on raea cloud, only what it showed ---------- */

async function openOutside(id) {
  stream?.abort()
  const v = (view = { kind: "outside", id, turns: [], at: 0, s: null })
  main.innerHTML = `<div class="cs-loading"><span class="shim">Loading the session…</span></div>`
  drawSide()
  const list = await OS.host({}).then((j) => j?.sessions ?? null).catch(() => null)
  const live = list?.find((x) => x.id === id)
  let s
  if (live) s = { id: live.id, cwd: live.cwd, open: true, inbox: live.inbox, poster: live.harness || "Claude Code", title: live.topic || live.name, folder: live.cwd }
  else {
    // a project one showed: the session behind it when this computer keeps it, else what it showed
    const [of, p] = await Promise.all([OS.sessionOf(id), api(`/v1/projects/${encodeURIComponent(id)}`).catch(() => null)])
    s = { ...(of ?? {}), poster: p?.poster || "A session outside raea", title: p?.title, project: p, folder: of?.cwd }
  }
  if (view !== v || !root) return
  v.s = s
  if (s.id && s.cwd) {
    const pull = async () => {
      const r = await OS.host({ op: "look", id: s.id, cwd: s.cwd, ...(v.at ? { from: v.at } : {}) }).catch(() => null)
      if (view !== v || !root || !r) return
      const grew = r.updates?.length
      OS.acpTurns(r.updates, v.turns)
      v.at = r.at
      if (s.open !== r.open) { s.open = r.open; return drawOutside() }
      if (grew || !main.querySelector(".cs-outside")) drawOutside()
    }
    await pull()
    const tick = setInterval(() => (view === v && root ? pull() : clearInterval(tick)), 2000)
  } else {
    // what it showed, each version as one turn: its step and words, and the answer given
    for (const [i, r] of (s.project?.reports ?? []).entries()) {
      v.turns.push({ id: `r${i}`, asked: "", status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: [r.step && `**${r.step}**`, r.summary].filter(Boolean).join("\n\n") || "Showed its files" }] }] })
      if (r.answer) v.turns.push({ id: `a${i}`, asked: r.answer === "approved" ? `Approved${r.note ? `: ${r.note}` : ""}` : r.answer === "seen" ? "Seen" : r.note || "Sent notes", status: "completed", output: [] })
    }
    drawOutside()
  }
}

function drawOutside() {
  const v = view
  if (v?.kind !== "outside" || !main) return
  const s = v.s
  const live = !!(s.id && s.cwd)
  const was = main.querySelector(".cs-log")
  const atEnd = !was || was.scrollHeight - was.scrollTop - was.clientHeight < 80
  const draft = main.querySelector(".cs-dock textarea")?.value ?? ""
  const opened = new Set([...main.querySelectorAll("details[data-k][open]")].map((e) => e.dataset.k))
  const name = s.poster || "Claude Code"
  const stateWord = live ? (s.open ? "Open in its terminal" : "Closed") : "Ran on another computer"
  const moved = s.id && OS.movedTo(s.id)
  const logo = /claude/i.test(name) ? icon("claude", 20) : icon("terminal", 18)
  main.innerHTML = `<div class="cs cs-outside">
    <header class="cs-head">${logo}
      <h1 title="${esc(s.title || name)}">${esc(s.title || name)}</h1>
      <span class="w">· ${esc(name)} · ${esc(stateWord)}${s.folder ? ` · ${esc(String(s.folder).split(/[\\/]/).pop())}` : ""}</span>
      <span class="grow"></span>
      ${s.project ? `<a class="cs-tag" href="#/projects/${esc(s.project.id)}?from=inbox">${icon("panel", 13)}What it showed</a>` : ""}
      ${live && !s.open ? `<button type="button" class="cs-tag" data-move>${icon("arrow", 13)}${moved ? "Moved into raea" : "Move into raea"}</button>` : ""}
    </header>
    <div class="cs-log"><div class="cs-turns">${v.turns.length ? v.turns.map((t, i) => turnHtml(t, i)).join("") : `<p class="cx-none">Nothing said in it yet.</p>`}</div></div>
    ${live ? `<div class="cs-dock">${composerHtml({ placeholder: s.open ? `Write to ${name}: it reads it at its next step` : `Write to ${name}: it reads it when it starts again`, hint: s.open ? "Goes to its inbox; raea's hook hands it over" : "It's closed: this waits in its inbox" })}</div>` : `<div class="cs-dock"><p class="cx-none">${esc(name)} ran on another computer: open raea there to follow it and write to it.</p></div>`}
  </div>`
  main.querySelectorAll("details[data-k]").forEach((e) => { if (opened.has(e.dataset.k)) e.open = true })
  const log = main.querySelector(".cs-log")
  log.scrollTop = atEnd ? 1e9 : (was?.scrollTop ?? 0)
  main.querySelector("[data-move]")?.addEventListener("click", () => OS.moveIn(s, ""))
  if (!live) return
  const ta = wireComposer(main.querySelector(".cs-dock"), async (text) => {
    try {
      const r = await OS.host({ op: "tell", id: s.id, text, inbox: s.inbox, queue: true })
      v.turns.push({ id: `t${Date.now()}`, asked: text, who: null, status: "completed", output: [] })
      drawOutside()
      if (r?.open === false) { toast(`${name} is closed: it gets this when it starts again`); await OS.askMove(s, text) }
      else toast(`Sent: ${name} reads it at its next step`)
    } catch (e) { toast(`Couldn't send it: ${e.message}`) }
  })
  if (draft) { ta.value = draft; ta.dispatchEvent(new Event("input")) }
}

let frame = 0
const redraw = () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; if (view?.kind === "session" && root) drawSession() }) }

/** a turn streamed from the API into the view (a new chat, a message, an interjection) */
async function runTurn(t, path, body, onBot) {
  stream?.abort()
  const ac = new AbortController()
  stream = { abort: () => ac.abort(), turn: t }
  try {
    await sse(path, { method: "POST", body: JSON.stringify(body) }, (type, d) => {
      if (type === "chat.session") return onBot?.(d.bot)
      t.on(type, d)
      if (type === "response.created" && !view.id) {
        view.id = t.id
        if (view.goal && view.bot) { goals[queueKey(view)] = view.goal; view.goal = null; saveGoals() }
        history.replaceState(null, "", `#/chats/${view.bot}~${view.id}`)
        loadList()
      }
      redraw()
    }, ac.signal)
  } catch (e) {
    if (e.name !== "AbortError") { t.status = "failed"; t.error = e.message; redraw() }
  } finally {
    if (stream?.turn === t) stream = null
    view.sending = false
    if (view.kind === "session" && view.id) reload()
    loadList()
  }
}

/** watch the session's running turn live: what it did so far, then as it goes */
async function watch(responseId) {
  if (stream?.turn?.id === responseId) return
  stream?.abort()
  const v = view
  const i = v.data.turns.findIndex((x) => x.id === responseId)
  const was = v.data.turns[i]
  const t = liveTurn(was?.asked ?? "", was?.who ?? null)
  t.id = responseId
  t.created_at = was?.created_at
  if (i >= 0) v.data.turns[i] = t
  else v.data.turns.push(t)
  const ac = new AbortController()
  stream = { abort: () => ac.abort(), turn: t }
  try {
    await sse(`/v1/chats/${encodeURIComponent(v.bot)}/watch/${encodeURIComponent(responseId)}`, {}, (type, d) => { t.on(type, d); redraw() }, ac.signal)
  } catch (e) {
    if (e.name !== "AbortError") toast(`Couldn't watch it: ${e.message}`)
  } finally {
    if (stream?.turn === t) { stream = null; if (view === v) reload(); loadList() }
  }
}

async function sendTo(text, running, files = []) {
  const v = view
  // written in the moment a turn was ending: it waits its turn, where it used to be dropped without a word
  if (v.sending) { if (files.length) toast("The files weren't sent: attach them again once this turn has ended"); return queueTo(text) }
  v.sending = true
  stream?.abort()
  const t = liveTurn(files.length ? `${text} ${cameWith(files)}` : text, state.settings?.you?.email ?? null)
  v.data.turns.push(t)
  v.data.running = null
  drawSession()
  let ids = []
  try { ids = await upload(files, { bot: v.bot }) } catch (e) { t.status = "failed"; t.error = `A file couldn't be attached: ${e.message}`; v.sending = false; return view === v ? drawSession() : undefined }
  await runTurn(t, `/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}/send`, { input: text, stop: running, ...(ids.length ? { files: ids } : {}) })
}

/** /goal in a session: set (and start on it), clear, or resume a paused one */
function goalTo(c, running) {
  const v = view
  const gk = queueKey(v)
  if (c.op === "clear") { delete goals[gk]; saveGoals(); toast("Goal cleared"); return drawSession() }
  const was = goals[gk]
  if (c.op === "resume") {
    if (!was) return toast("No goal to resume: /goal and its condition sets one")
    // the next turn's end is checked; with none running, the last turn is checked again now (reload)
    const g = { ...was, paused: undefined, why: undefined, met: undefined, how: undefined, checks: 0, same: 0, last: undefined, seen: undefined, resumed: v.data.turns.at(-1)?.id }
    goals[gk] = g
    saveGoals()
    return running ? drawSession() : reload()
  }
  retireGoal(v)
  const g = { text: c.text, set: new Date().toISOString(), checks: 0, seen: v.data.turns.at(-1)?.id }
  goals[gk] = g
  saveGoals()
  return running ? queueTo(goalStart(g)) : sendTo(goalStart(g), false)
}

/** a message written while the turn runs: it waits in the thread for the turn's end (reload sends it) */
function queueTo(text) {
  queueOf(view).push(text)
  saveQueues()
  drawSession()
}

function queuedHtml(text, i) {
  return `<div class="cs-you cs-queued" data-testid="chat-queued"><div class="b">${esc(text)}</div>
    <span class="m">Waiting · sent when this turn ends · <button type="button" class="linkish" data-q-now="${i}" title="Stop the turn and send this now">Send now</button> · <button type="button" class="linkish" data-q-back="${i}" title="Put it back in the box">Take back</button></span></div>`
}

async function stopTurn() {
  const v = view
  const id = v.data.running || [...v.data.turns].reverse().find((t) => t.status === "in_progress")?.id
  if (!id) return
  try { await api(`/v1/bots/${encodeURIComponent(v.bot)}/responses/${encodeURIComponent(id)}/cancel`, { method: "POST" }); toast("Stopping…") }
  catch (e) { toast(`Couldn't stop it: ${e.message}`) }
}

/** the session as the API has it, then live if a turn runs */
async function reload() {
  const v = view
  if (v?.kind !== "session" || !v.id) return
  try {
    const d = await api(`/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}`)
    if (view !== v) return
    // a turn this page is streaming stays as it's drawn
    if (stream?.turn) d.turns = d.turns.map((t) => (t.id === stream.turn.id ? stream.turn : t))
    v.data = d
    drawSession()
    if (d.running && !stream) watch(d.running)
    else if (!stream && !v.sending && !d.turns.some((t) => t.status === "in_progress" || t.status === "queued")) {
      if (queueOf(v).length) {
        const text = queueOf(v).shift()
        saveQueues()
        sendTo(text, false)
        return
      }
      const g = goalOf(v), t = d.turns.at(-1), gk = queueKey(v)
      if (goalDue(g, t) && !goalChecking.has(gk)) {
        // raea check runs the goal's commands: it can take a while, and is asked once a turn
        goalChecking.add(gk)
        goals[gk] = { ...g, checking: true }
        drawSession()
        const made = await api(`/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}/goal`).catch((e) => ({ report: null, said: e.message }))
        goalChecking.delete(gk)
        const now = goals[gk]
        // cleared, paused or set again while it was checked: that wins
        if (!now || now.set !== g.set || now.paused) return view === v ? drawSession() : undefined
        const step = goalStep({ ...now, checking: undefined, rules: rulesOf(made) ?? now.rules }, t, made)
        goals[gk] = step.goal
        saveGoals()
        if (view !== v) return
        if (step.ask) sendTo(step.ask, false)
        else drawSession()
      }
    }
  } catch (e) {
    if (view === v) main.innerHTML = `<div class="cs-loading"><div class="cs-end bad">${icon("stop", 13)}${esc(e.message)}</div><p class="cn-foot" style="text-align:left"><a href="#/chats" style="text-decoration:underline">Start a new chat</a></p></div>`
  }
}

/** the workspace's agents, the default first: the sidebar's groups, and who a new chat is with */
async function loadAgents() {
  try {
    const j = await api("/v1/agents")
    const next = (j.data ?? []).sort((a, b) => Number(!!b.primary) - Number(!!a.primary) || (a.created_at ?? 0) - (b.created_at ?? 0))
    if (JSON.stringify(next) === JSON.stringify(agents)) return
    agents = next
  } catch { return }
  if (!root) return
  if (view?.kind === "new") drawNew()
  else if (view?.kind === "session") redraw()
  drawSide()
}

/** a checkpoint's document as a plan: its heading and its list, when it's a list of at least two things */
function planOf(doc) {
  if (typeof doc !== "string") return undefined
  const lines = doc.split("\n").map((l) => l.trim())
  const steps = lines.filter((l) => /^([-*]|\d+[.)])\s+\S/.test(l)).map((l) => l.replace(/^([-*]|\d+[.)])\s+/, "").replace(/[*_`]/g, "")).slice(0, 30)
  if (steps.length < 2) return undefined
  const head = lines.find((l) => /^#+\s/.test(l))
  return { title: head ? head.replace(/^#+\s+/, "").replace(/^Plan:\s*/i, "") : "", steps, doc }
}
/** the files a project's stop handed over, under its "Waiting on you" in the chat (12-03: the four masters at Brackenvole's
 *  sign-off showed as four black squares; now each is its picture and its name, and opens the review beside the chat):
 *  read once a chat (chatmedia.js projectFiles), and the page drawn again when it's in */
const stopReads = new WeakMap() // a session's view -> its project's read (null while it's being read)
function stopFiles(v, callId, step) {
  if (!v?.data?.project?.id) return ""
  if (!stopReads.has(v)) {
    stopReads.set(v, null)
    CM.projectFiles(v).then((pf) => { stopReads.set(v, pf); if (pf && view === v) redraw() })
  }
  const pf = stopReads.get(v)
  if (!pf) return ""
  // the stop it waits at now, by its call; an earlier one by its step's name
  const links = pf.p.waiting?.call_id === callId ? pf.p.waiting.links ?? [] : CM.stopLinks({ ...pf, p: { ...pf.p, waiting: null } }, step)
  return CM.stopRow(links, pf.names)
}
/** whether the open chat's project waits on an approval this person can give here: its state is read once per chat
 *  and again after a decision */
const waits = new WeakMap() // a session's view -> its project's waiting state (null while it's being read)
function decidable(v) {
  const id = v?.data?.project?.id
  if (!id || v.data.running) return false
  if (!waits.has(v)) {
    waits.set(v, null)
    api(`/v1/projects/${encodeURIComponent(id)}`).then((p) => { waits.set(v, p?.waiting ?? false); if (view === v && p?.waiting) redraw() }).catch(() => {})
  }
  return waits.get(v)?.decides === "approve"
}
async function decide(v, approve) {
  const id = v.data.project.id
  if (!approve) return void (location.hash = `#/projects/${id}`)
  try {
    await api(`/v1/projects/${encodeURIComponent(id)}/decide`, { method: "POST", body: JSON.stringify({ approve: true, note: "" }) })
    waits.set(v, false)
    toast("Approved: the agent carries on")
    redraw(); loadList()
  } catch (e) { toast(`Couldn't approve it: ${e.message}`) }
}
/** this month's paid-tool spend against the workspace's limit (Settings > Paid tools): the workspace pauses itself at
 *  the limit, so the chat says so from 80% of it on, over the message box, with the way to raise it */
let spend = null, spendAt = 0
async function loadSpend() {
  if (Date.now() - spendAt < 60_000) return
  spendAt = Date.now()
  const u = await api("/v1/settings/usage").catch(() => null)
  if (!u) return
  const was = spendNear()
  spend = { used: u.total_usd ?? 0, limit: u.limit_usd ?? null, ends: u.ends ?? null }
  if (spendNear() !== was && view?.kind === "session" && main?.isConnected) redraw()
}
const spendNear = () => !!(ai?.usage && spend?.limit && spend.used / spend.limit >= 0.8)
function drawSpend(el) {
  if (!el || !spendNear()) return
  ai.usage(el, { used: spend.used, limit: spend.limit, ends: spend.ends, onRaise: state.settings?.you?.role === "admin" ? () => (location.hash = "#/settings/paid-tools") : undefined })
}
async function loadList() {
  loadSpend()
  const was = loaded ? new Map(sessions.map((s) => [`${s.bot}~${s.id}`, liveNow(s)])) : null
  try { sessions = (await api("/v1/chats?limit=200")).data ?? []; loaded = true }
  catch (e) { loaded = true; if (side) side.innerHTML = `<p class="cx-none">${esc(e.message)}</p>`; return }
  drawSide()
  // a chat that was at work the last time this looked and has ended since, other than the one that's open
  if (was && ai?.finished) for (const x of sessions) {
    const id = `${x.bot}~${x.id}`
    if (!was.get(id) || liveNow(x) || (view?.kind === "session" && `${view.bot}~${view.id}` === id)) continue
    ai.finished({ id: `${id}@${x.updated_at}`, kind: x.waiting ? "approval" : x.status === "failed" || x.status === "lost" ? "failed" : "completed", title: x.project?.title || titleOf(x.title) || "Chat", source: { name: x.via === "chat" ? "General agent" : x.bot_name ?? "Agent" }, at: x.updated_at * 1000 }, () => (location.hash = `#/chats/${id}`))
  }
}
const liveNow = (s) => !!(s.running || s.status === "in_progress" || s.status === "queued")

function open(arg) {
  if (!root) return
  const m = /^([A-Za-z0-9_-]+)~([A-Za-z0-9_-]+)$/.exec(arg || "")
  // a session started outside raea (Claude Code in a terminal), or the project one showed (outside.js)
  if (m && m[1] === "outside") return void openOutside(m[2])
  if (m) {
    // the session this page just started (its address was set as it began): nothing to redraw
    if (view?.kind === "session" && view.bot === m[1] && view.id === m[2]) return drawSide()
    stream?.abort()
    view = { kind: "session", bot: m[1], id: m[2], data: { turns: [], running: null } }
    main.innerHTML = `<div class="cs-loading"><span class="shim">Loading the session…</span></div>`
    drawSide()
    reload()
    return
  }
  // #/chats, #/chats/new, #/agents: a new chat with the default agent; #/chats/@<agent>: with that one;
  // #/chats/new?ask=<words>: with those words in its box, to read and send (raea.app's Build a plugin)
  stream?.abort()
  const w = /^@([A-Za-z0-9_-]+)$/.exec(arg || "")
  const ask = /^new\?ask=([\s\S]*)$/.exec(arg || "")?.[1] ?? ""
  view = { kind: "new", agent: w ? w[1] : null, ask }
  drawNew()
  drawSide()
}

/** A workspace chat's turns inside another page (Ideate, when what's asked is something to do rather than a brief): the
 *  Chats page's own drawing and streams on a state of its own. The chat is an ordinary one: it runs as the person
 *  signed in, is kept with its agent's sessions and opens on the Chats page too.
 *    thread(el, { bot, id, agent, onChange, rehearse }) -> { ask(text, files) -> the agent's last words, load(), stop(), ref(), running(), close() }
 *  (files: [{id, name}] from upload(), put in the chat's folder as media/NAME) */
export function thread(el, { bot = null, id = null, agent = null, onChange = null, rehearse = false } = {}) {
  style()
  loadAi()
  const v = { bot, id, turns: [], stream: null, raf: 0, shut: false }
  const live = (t) => t.status === "in_progress" || t.status === "queued"
  let host = null // where the library draws, once it's here
  function draw() {
    if (v.shut) return
    if (ai) {
      if (!host?.isConnected) { el.innerHTML = ""; host = document.createElement("div"); host.className = "cs-turns"; el.append(host) }
      ai.thread(host, { turns: v.turns.map(turnView) })
      return void onChange?.()
    }
    const opened = new Set([...el.querySelectorAll("details[data-k][open]")].map((e) => e.dataset.k))
    const closed = new Set([...el.querySelectorAll("details[data-k]:not([open])")].map((e) => e.dataset.k))
    el.innerHTML = `<div class="cs-turns">${v.turns.map((t, i) => turnHtml(t, i)).join("")}</div>`
    el.querySelectorAll("details[data-k]").forEach((e) => { if (opened.has(e.dataset.k)) e.open = true; else if (closed.has(e.dataset.k)) e.open = false })
    onChange?.()
  }
  const redraw = () => { if (!v.raf) v.raf = requestAnimationFrame(() => { v.raf = 0; draw() }) }
  if (!ai) aiReady.add(redraw)
  const said = (t) => (t.output ?? []).filter((o) => o?.type === "message").flatMap((o) => (o.content ?? []).map((c) => c.text ?? "")).join("\n").trim()
  async function follow(t, path, init) {
    v.stream?.abort()
    const ac = new AbortController()
    v.stream = { abort: () => ac.abort(), turn: t }
    try {
      const on = (type, d) => {
        if (type === "chat.session") { v.bot = d.bot; return }
        t.on(type, d)
        if (type === "response.created" && !v.id) v.id = t.id
        redraw()
      }
      // a connection that drops with an error (WebKit's "Load failed") is a stream that ended early too, once the turn
      // has an id to watch: it's watched again below, and fails only if it can't be
      let dropped = null
      await sse(path, init, on, ac.signal).catch((e) => { if (e.name === "AbortError" || !t.id) throw e; dropped = e })
      // the stream ended while the agent still works (a dropped connection, the Worker's time on one request): watch it
      // again rather than call it stopped (11-28, Shane: "it will say it is and then not")
      for (let n = 0; live(t) && t.id && v.bot && !ac.signal.aborted && !v.shut && n < 20; n++) {
        await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** Math.min(n, 3), 8000)))
        if (ac.signal.aborted || v.shut) break
        // finished while nobody watched: the chat has how it ended
        const d = v.id ? await api(`/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}`).catch(() => null) : null
        if (d && d.running !== t.id) {
          const done = (d.turns ?? []).find((x) => x.id === t.id)
          if (done) Object.assign(t, { status: done.status, output: done.output ?? t.output, error: done.error ?? null })
          break
        }
        // the watch replays the turn from its start: its text would otherwise be added twice
        t.output = []
        await sse(`/v1/chats/${encodeURIComponent(v.bot)}/watch/${encodeURIComponent(t.id)}`, {}, on, ac.signal).catch((e) => { if (e.name === "AbortError") throw e })
      }
      if (dropped && live(t) && !ac.signal.aborted) throw dropped
    } catch (e) {
      if (e.name !== "AbortError") { t.status = "failed"; t.error = e.message }
    } finally {
      if (v.stream?.turn === t) v.stream = null
      if (live(t)) t.status = "cancelled"
      draw()
    }
    return said(t)
  }
  /** rehearsal: a turn with nothing behind it, shaped as the API's */
  async function pretend(t) {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    t.id = v.id = v.id ?? `resp_r${Date.now().toString(16)}`
    v.bot = v.bot ?? "bot-rehearsal"
    t.output = [{ type: "mcp_call", name: "search_workspace", arguments: JSON.stringify({ query: t.asked.slice(0, 60) }), status: "in_progress" }]
    draw(); await wait(350)
    t.output[0].status = "completed"
    t.output.push({ type: "message", content: [{ type: "output_text", text: `Done (a rehearsal: nothing was changed). You asked: ${t.asked}` }] })
    t.status = "completed"
    draw()
    return said(t)
  }
  return {
    /** a message to the agent: the chat's first, or one more (a running turn is stopped first, as on the Chats page) */
    ask(text, files = []) {
      const busy = v.turns.some(live)
      const t = liveTurn(files.length ? `${text} ${cameWith(files)}` : text, state.settings?.you?.email ?? null)
      v.turns.push(t)
      draw()
      if (rehearse) return pretend(t)
      const with_ = files.length ? { files } : {}
      return v.id
        ? follow(t, `/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}/send`, { method: "POST", body: JSON.stringify({ input: text, stop: busy, ...with_ }) })
        : follow(t, "/v1/chats", { method: "POST", body: JSON.stringify({ input: text, ...(agent ? { agent } : {}), ...with_ }) })
    },
    /** the chat as the API has it (a session picked up again), then live if a turn still runs */
    async load(turns = null) {
      if (rehearse || !v.id) { v.turns = turns ?? v.turns; return draw() }
      const d = await api(`/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}`)
      v.turns = d.turns ?? []
      draw()
      if (d.running) {
        const i = v.turns.findIndex((x) => x.id === d.running)
        const t = Object.assign(liveTurn(v.turns[i]?.asked ?? "", v.turns[i]?.who ?? null), { id: d.running })
        if (i >= 0) v.turns[i] = t; else v.turns.push(t)
        follow(t, `/v1/chats/${encodeURIComponent(v.bot)}/watch/${encodeURIComponent(d.running)}`, {})
      }
    },
    async stop() {
      const t = [...v.turns].reverse().find(live)
      if (!t?.id || rehearse) return
      await api(`/v1/bots/${encodeURIComponent(v.bot)}/responses/${encodeURIComponent(t.id)}/cancel`, { method: "POST" }).catch(() => {})
    },
    ref: () => (v.id ? { bot: v.bot, id: v.id } : null),
    turns: () => v.turns.map((t) => ({ id: t.id, asked: t.asked, who: t.who, status: live(t) ? "cancelled" : t.status, output: t.output, error: t.error })),
    running: () => v.turns.some(live),
    close() { v.shut = true; aiReady.delete(redraw); v.stream?.abort(); if (host) { ai?.unmount(host); host = null } },
  }
}

/** The chat's composer in another page (a review's chat, beside the file it's about): the Chats page's own, drawn once
 *  the library is here. -> { set(o) draws it again with o changed (running, placeholder), close() }
 *    composerIn(el, { placeholder, hint, running, onStop, onSend(text) }) */
export function composerIn(el, o) {
  loadAi()
  let cur = { ...o }
  const draw = () => {
    if (!ai?.composer || !el.isConnected) return
    ai.composer(el, { placeholder: cur.placeholder, hint: cur.hint, running: !!cur.running, onStop: cur.onStop, files: false, skills: [], sources: [], onSend: (text, w) => { const t = written(text, { skills: w?.skills ?? [], sources: w?.sources ?? [] }); if (t) cur.onSend(t) } })
  }
  ai ? draw() : aiReady.add(draw)
  return { set(p) { cur = { ...cur, ...p }; draw() }, close() { aiReady.delete(draw); if (ai) ai.unmount(el) } }
}

/** a new chat (with an agent, or the default one): from the New menu, the header, the sidebar's + and an agent's row
 *  (already on it: a fresh one) */
export function newChat(agent) {
  const to = agent ? `#/chats/@${encodeURIComponent(agent)}` : "#/chats/new"
  if (location.hash === to && root) open(agent ? `@${agent}` : "new")
  else location.hash = to
}

export default {
  title: "Chat",
  head: false, // no bar over the page: "Chat" tops the sidebar
  placeholder: "Search chats",
  // the search is the sidebar's own, beside what it searches (Shane 11-28: "make agent session searchable")
  actions: () => [{ label: "New chat", menu: true, onClick: () => newChat(agentHere()) }],
  mount(el, arg) {
    style(); loadAi(); triggersNow = null
    // a visit after 10 minutes away is a new one: what changed since the last is the digest's
    { const was = Number(localStorage.getItem(SEEN)) || 0, now = Date.now(); if (now - was > 600_000) { seenAt = was || now; awayShut = false } localStorage.setItem(SEEN, String(now)) }
    root = el; filter = ""; drawShell(); open(arg); loadList(); loadAgents().then(loadThings)
  },
  open,
  unmount() { stream?.abort(); stream = null; root = main = side = null; view = null },
  refresh() { loadList(); loadAgents() },
  // chats at work: the app looks again every 20 s while there are any, so the list, the tray and the toast for one
  // that ended elsewhere keep up without a reload
  busy: () => sessions.some(liveNow),
}

/* ---------- the page's frame stays put ----------
   Focusing or scrolling to something low in the chat scrolls every frame around it too, the ones that clip
   (overflow: hidden) included: the whole page then sits shifted up, its top cut off and an empty band under the
   composer, with no scrollbar to bring it back (12-02, Shane: "at the bottom of the chat is a weird empty space
   sometimes"). A clipping frame around the chat that finds itself scrolled is put back. */
document.addEventListener("scroll", (e) => {
  const t = e.target === document ? document.scrollingElement : e.target
  if (!(t instanceof Element) || !(t.scrollTop || t.scrollLeft)) return
  const chat = document.querySelector(".cs, .cn")
  if (!chat || t === chat || !t.contains(chat)) return
  const cs = getComputedStyle(t)
  const page = t === document.scrollingElement || t === document.body
  if (page || /hidden|clip/.test(cs.overflowY)) { t.scrollTop = 0; t.scrollLeft = 0 }
}, true)

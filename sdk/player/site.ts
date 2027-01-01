// A standalone film with playback, scrubbing and sound controls.
import { mount, type Site, unpack } from "./player";

const by = <T extends HTMLElement>(id: string) => document.getElementById(id) as T,
  play = by<HTMLButtonElement>("play"),
  mute = by<HTMLButtonElement>("mute"),
  at = by<HTMLInputElement>("at"),
  said = by("said");
async function site(): Promise<Site> {
  const r = await fetch("film.json", { cache: "no-cache" });
  if (!r.ok) throw new Error(await r.text());
  return JSON.parse(await r.text(), unpack);
}
const preparing = "Preparing audio…";
const told = (what: string, more: any) => {
  if (what === "sound" && said.textContent === preparing) said.textContent = "";
  if (what === "frame") at.value = more.frame;
  if (what === "wrong") said.textContent = more.why;
  if (what === "ended") play.textContent = "Play";
  heard.push({ what, ...more });
  if (heard.length > 200) heard.shift();
};
let on = "",
  muted = false;
/** What the film has said of late. */
const heard: ({ what: string } & Record<string, unknown>)[] = [];
let player: ReturnType<typeof mount> | undefined;
/** Takes the film in, where the last one was if there was one. */
async function take() {
  try {
    const s = await site();
    if (player && on !== s.engine) return location.reload();
    on = s.engine;
    player ??= mount(by("film"), s, told);
    await player.load(s);
    const { frames } = await player.state();
    at.max = `${frames - 1}`;
    at.hidden = !Number.isFinite(frames);
    said.textContent = "";
    play.disabled = mute.disabled = false;
  } catch (e: any) {
    said.textContent = e.message;
  }
}
play.onclick = async () => {
  const { playing, mixing } = await player!.state();
  if (!playing && !muted && mixing && !said.textContent) said.textContent = preparing;
  else if (said.textContent === preparing) said.textContent = "";
  playing ? await player!.pause() : await player!.play();
  play.textContent = playing ? "Play" : "Pause";
};
mute.onclick = () => {
  muted = !muted;
  void player?.ask("quiet", muted);
  mute.textContent = muted ? "Unmute" : "Mute";
  if (muted && said.textContent === preparing) said.textContent = "";
};
at.oninput = () => void player?.seek(+at.value);
// Only the built-in preview server has a change stream. Static pages can be
// served locally too and shouldn't wait for that request before loading.
declare const WATCH_SCENE: boolean;
if (WATCH_SCENE) {
  const changes = new EventSource("changes");
  let soon: ReturnType<typeof setTimeout> | undefined;
  // listening before the film is taken, so no change falls between
  await new Promise((go) => (changes.onopen = changes.onerror = go));
  changes.onmessage = () => {
    clearTimeout(soon);
    soon = setTimeout(take, 60);
  };
  changes.onerror = () => changes.readyState === EventSource.CLOSED && changes.close();
}
await take();
Object.assign(window, { raea: { player, site, heard } });

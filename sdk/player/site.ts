// The page `raea page` shows: one film, a button and where it is.
import { mount, type Site, unpack } from "./player";

const by = <T extends HTMLElement>(id: string) => document.getElementById(id) as T,
  play = by<HTMLButtonElement>("play"),
  at = by<HTMLInputElement>("at"),
  said = by("said");
async function site(): Promise<Site> {
  const r = await fetch("film.json", { cache: "no-cache" });
  if (!r.ok) throw new Error(await r.text());
  return JSON.parse(await r.text(), unpack);
}
const told = (what: string, more: any) => {
  if (what === "frame") at.value = more.frame;
  if (what === "wrong") said.textContent = more.why;
  if (what === "ended") play.textContent = "Play";
  heard.push({ what, ...more });
  if (heard.length > 200) heard.shift();
};
let on = "";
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
    play.disabled = false;
  } catch (e: any) {
    said.textContent = e.message;
  }
}
play.onclick = async () => {
  const { playing } = await player!.state();
  playing ? await player!.pause() : await player!.play();
  play.textContent = playing ? "Play" : "Pause";
};
at.oninput = () => void player?.seek(+at.value);
if (["127.0.0.1", "localhost"].includes(location.hostname)) {
  const changes = new EventSource("changes");
  let soon: ReturnType<typeof setTimeout> | undefined;
  // listening before the film is taken, so no change falls between
  await new Promise((go) => (changes.onopen = changes.onerror = go));
  changes.onmessage = () => {
    clearTimeout(soon);
    soon = setTimeout(take, 60);
  };
  // a folder that's only looked at from here has none
  changes.onerror = () => changes.readyState === EventSource.CLOSED && changes.close();
}
await take();
Object.assign(window, { raea: { player, site, heard } });

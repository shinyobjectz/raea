// How long a film will take, for whoever is about to wait for it.
const lasting = (ms: number) =>
  ms < 90e3 ? `${Math.round(ms / 1000)} seconds` : `${Math.round(ms / 60e3)} minutes`;
/** What a slow film will take, from what one frame did: said before it's begun, and not after. */
export function slow(each: number, film: { rays?: boolean | number }, frames: number) {
  const all = each * frames,
    { rays } = film,
    fewer = typeof rays === "number" && rays > 16 && all * (16 / rays);
  return all < 120e3
    ? ""
    : `a frame takes ${(each / 1000).toFixed(1)} s, so all ${frames} take about ${lasting(all)}${fewer ? `: with rays: 16 it's about ${lasting(fewer)}` : ""}`;
}

// The probe on Bevy's side: @raea/ui on raea-page-host. The trace is read through a page action (`parity.read`, run over
// BRP page.action+watch), the same way an agent reads a page.
import { emit, on } from "@raea/ui/wire";

export const side = "bevy";
const log: unknown[] = [];
export function trace(ev: string, on: string, data?: unknown) {
  log.push(data === undefined ? { ev, on } : { ev, on, data: JSON.parse(JSON.stringify(data ?? null)) });
}
emit("actions", [{ name: "parity.read", about: "the case's event trace so far", args: {} }]);
on<{ id: number; name: string }>("action", ({ id, name }) => {
  if (name === "parity.read") emit("actionDone", { id, value: { trace: log, now: performance.now() } });
  else emit("actionDone", { id, error: `no action ${name}` });
});

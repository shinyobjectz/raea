/** Whether a key was pressed in something it's typed in, where the arrows move the cursor. */
export const typing = (e: { target: EventTarget | null }) =>
  e.target instanceof Element && !!e.target.closest("input, textarea, select, [contenteditable]");
/** Which way an arrow key goes, across and down. */
export const ARROWS: Record<string, [x: number, y: number] | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** What deploy/engine/rays.sh wrote for WebGPU, by the name each has in the Slang. */
export const entries = (code: string): Record<string, string> =>
  Object.fromEntries(
    `${code}`
      .split("//// ")
      .slice(1)
      .map((s) => [s.slice(0, s.indexOf("\n")), s.slice(s.indexOf("\n"))]),
  );

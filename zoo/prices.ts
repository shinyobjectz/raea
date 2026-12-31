// What a million tokens cost on each maker's own price list, in dollars: read, out, read again from its cache, and put
// there. An agent's on a subscription, so nobody is sent this bill; it's what makes one run comparable with another, and a
// budget something that can be kept. From platform.claude.com/docs/en/about-claude/pricing (caches kept an hour) and
// developers.openai.com/api/docs/pricing, 2026-12-27.
const PRICES: Record<string, [read: number, out: number, again: number, put: number]> = {
  "claude-fable-5-2": [8, 40, 0.2, 16],
  "claude-opus-5-6": [4, 20, 0.2, 8],
  "claude-opus-5-5": [4, 20, 0.2, 8],
  "claude-sonnet-5-6": [2, 10, 0.1, 4],
  "claude-sonnet-5-5": [2, 10, 0.1, 4],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.2],
  "gpt-6.3-astra": [8, 40, 0.4, 10],
  "gpt-6.2-astra": [8, 40, 0.4, 10],
  "gpt-6.2-sol": [2, 10, 0.1, 2.5],
  "gpt-6.1-terra": [1, 5, 0.05, 1.25],
};
/** One that isn't on the list costs what the dearest does, so a budget is never overrun by something new. */
const DEAREST: (typeof PRICES)[string] = [8, 40, 0.4, 16];

/** An agent's own count of a call: what's read includes what came from its cache, and what went there. */
export type Tokens = {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens?: number;
  cachedWriteTokens?: number;
};
export function cost(model: string, t: Tokens) {
  const name = Object.keys(PRICES).find((n) => model === n || model.startsWith(`${n}-`)),
    [read, out, again, put] = name ? PRICES[name] : DEAREST,
    { cachedReadTokens: had = 0, cachedWriteTokens: kept = 0 } = t;
  return (
    (Math.max(0, t.inputTokens - had - kept) * read +
      t.outputTokens * out +
      had * again +
      kept * put) /
    1e6
  );
}

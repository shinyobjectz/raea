// Where a step can go from here. Most go on to the next one in the product's path. "## Goes another way when" in its page says
// when it doesn't, and to where: a step by its name, `back` to whoever made it, or `skip`, on to the next without doing it.
import type { Step } from "./steps.ts";

export type Way = { when: string; to: string };
const WAYS = /^## Goes another way when\n([^]*?)(?=^## |$(?![^]))/m;

export const waysIn = (text: string): Way[] =>
  (text.match(WAYS)?.[1] ?? "").split("\n").flatMap((l) => {
    const m = l.match(/^- (.+): (\S+)$/);
    return m ? [{ when: m[1], to: m[2] }] : [];
  });
export const without = (text: string) => text.replace(WAYS, "").trim();
/** A step's page with these ways out of it. */
export const withWays = (text: string, ways: Way[]) =>
  [
    text.trim(),
    ways.length &&
      `## Goes another way when\n${ways.map((w) => `- ${w.when.replace(/\s+/g, " ").trim()}: ${w.to}`).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

export const person = (s: Step) => !["raea", "client", "send"].includes(s.by);
/** Who a step sends back to: whoever made it, or for the client, whoever on the team saw it last. */
export function maker(steps: Step[], path: string[], step: Step) {
  const way = path
    .slice(0, path.indexOf(step.name))
    .flatMap((n) => steps.find((s) => s.name === n) ?? []);
  return (
    (step.by === "client" ? way.findLast(person) : undefined) ??
    way.findLast((s) => s.by === "raea")
  );
}
/** The step a way goes to, for one product's path. "" is the end, and nothing is one that isn't on this path. */
export const aim = (steps: Step[], path: string[], step: Step, to: string) =>
  to === "skip"
    ? (path[path.indexOf(step.name) + 1] ?? "")
    : to === "back"
      ? maker(steps, path, step)?.name
      : path.includes(to)
        ? to
        : undefined;

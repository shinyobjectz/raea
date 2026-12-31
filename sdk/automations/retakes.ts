// The same line said again, nearly word for word: the last whole go stays, in one file or from one take to the next.
import { automation, remove, type Word } from "raea/automation";
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
/** How many of the words of one come in the same order in the other. */
const alike = (a: string[], b: string[]) => {
  let row: number[] = Array(b.length + 1).fill(0);
  for (const x of a) {
    const next = [0];
    b.forEach((y, i) => next.push(x === y ? row[i] + 1 : Math.max(row[i + 1], next[i])));
    row = next;
  }
  return row.at(-1)!;
};
export default automation(({ words, shots }, { like = 0.7, within = 4 }) => {
  const lines: Word[][] = [];
  words.forEach((w, i) => {
    const was = words[i - 1];
    if (!was || was.pick !== w.pick || w.from - was.to > 0.7 || /[.?!–—-]$/.test(was.text))
      lines.push([]);
    lines.at(-1)!.push(w);
  });
  const said = lines.map((l) => l.map((w) => plain(w.text)).filter(Boolean)),
    out: { gone: Word[]; why: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (said[i].length < 4) continue;
    for (let j = Math.min(i + within, lines.length - 1); j > i; j--) {
      const [a, b] = [lines[i][0], lines[j][0]];
      // someone who says back what they were told isn't starting over
      if (a.source === b.source && a.voice && b.voice && a.voice !== b.voice) continue;
      // between two goes there's a word to the crew, or more goes
      const other = said.slice(i + 1, j).filter((l) => alike(l, said[j]) < 0.6 * l.length);
      if (other.flat().length > 12) continue;
      if (said[j].length < 0.7 * said[i].length) continue;
      if (alike(said[i], said[j].slice(0, said[i].length + 4)) < like * said[i].length) continue;
      // "Okay." before it goes along
      const led = i && lines[i - 1][0].pick === a.pick && lines[i - 2]?.[0].pick !== a.pick,
        gone = lines.slice(led && said[i - 1].length < 3 ? i - 1 : i, j).flat();
      out.push({ gone, why: `"${lines[i].map((w) => w.text).join(" ")}" is said again` });
      i = j - 1;
      break;
    }
  }
  // a take with nothing left to say goes whole
  const gone = new Set(out.flatMap((o) => o.gone)),
    done = shots.filter((s) => {
      const said = words.filter((w) => w.pick === s.pick);
      return said.length && said.every((w) => gone.has(w));
    }),
    left = (w: Word) => !done.some((s) => s.pick === w.pick);
  return [
    ...done.map((s) => remove(s, { why: "this take is said again" })),
    ...out
      .map((o) => ({ ...o, gone: o.gone.filter(left) }))
      .filter((o) => o.gone.length)
      .map(({ gone, why }) => remove(gone, { why })),
  ];
});

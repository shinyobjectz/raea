// A phrase started over: "this is- this is" keeps the last go.
import { automation, remove } from "raea/automation";
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
export default automation(({ words }, { longest = 6 }) => {
  const out = [];
  for (let i = 0; i < words.length; i++)
    for (let n = longest; n >= 1; n--) {
      const a = words.slice(i, i + n),
        b = words.slice(i + n, i + n * 2);
      if (
        b.length < n ||
        a.some(
          (w, k) => plain(w.text) !== plain(b[k].text) || !plain(w.text) || w.pick !== b[k].pick,
        )
      )
        continue;
      // one word said twice is often meant ("very, very"): only a broken-off one goes
      if (n === 1 && !/[-–—…]$/.test(a[0].text)) continue;
      out.push(remove(a, { why: `"${a.map((w) => w.text).join(" ")}" is said again` }));
      i += n - 1;
      break;
    }
  return out;
});

// What a project is about, drawn from what's known of it: its question, whoever is looked at, and their posts once there
// are any. It stands in for the project until there's something made to show.
import { createSignal, For, Show } from "solid-js";
import { face, file, type Loaded, still, type Space, toRead } from "./api.ts";
import { hue, productOf } from "./flow.tsx";
import { Icon, Logo, Thumb } from "./parts.tsx";

/* what a question is after, by its own words, and what's lit in each post for it */
const AFTER: [is: string, by: RegExp][] = [
  ["Openings", /\b(open(s|ed|ings?)?|hooks?|first (line|second|word)s?|start(s|ed)? with)\b/i],
  ["Offers", /\b(offers?|pric(e|es|ing)|discounts?|deals?)\b/i],
  ["Comments", /\b(comments?|repl(y|ies)|complain\w*|objections?)\b/i],
  ["Audience", /\b(audiences?|who (buys|watches|is it for)|customers?)\b/i],
  ["Formats", /\b(formats?|styles?|lengths?|how long)\b/i],
  ["Ads", /\bads?\b/i],
];
export const after = (l: Loaded) =>
  productOf(l)?.group === "Research"
    ? (AFTER.find(([, by]) => by.test(l.project.text))?.[0] ?? "Research")
    : undefined;

const bare = (link: string) => link.replace(/^https?:\/\/(www\.)?|\/+$/g, "").toLowerCase();
/** Whoever a project looks at: those its brief or an answer names, and with none of those, all its space watches. */
export function whom(l: Loaded) {
  const all = l.space.watching ?? [],
    said = [l.project.text, ...l.stage.asks.flatMap((a) => (a.accounts && a.answer?.text) || [])]
      .join(" ")
      .toLowerCase(),
    own = all.filter((w) => said.includes(bare(w.link)));
  return own.length ? own : after(l) ? all : [];
}
/** A site's own small picture, before raea has read it. */
export const Site = (p: { of: string }) => {
  const [none, setNone] = createSignal(false),
    host = () => bare(p.of).split("/")[0];
  return (
    <Logo>
      {!none() ? (
        <img
          src={`https://${host()}/favicon.ico`}
          alt=""
          referrerpolicy="no-referrer"
          onError={() => setNone(true)}
        />
      ) : (
        host()[0]?.toUpperCase()
      )}
    </Logo>
  );
};
export const Whom = (p: { space: Space; of: NonNullable<Space["watching"]>[number] }) => (
  <Logo src={p.of.logo && file(p.space.name, "research", p.of.name, p.of.logo)} name={p.of.title} />
);

/** The same numbers for the same project, every time. */
const drawn = (of: string) => {
  let n = 7;
  for (const c of of) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 2 ** 32;
};
/** A post, drawn: somebody, a thing or some words, a caption, and how far it's played. What's asked about is lit. */
const Post = (p: { is: number; asks?: string }) => (
  <svg viewBox="0 0 54 96" aria-hidden="true">
    {p.is < 0.45 ? (
      <g class={{ lit: p.asks === "Audience" }}>
        <circle cx="27" cy="36" r="10" />
        <path d="M9 74c0-13 8-21 18-21s18 8 18 21z" />
      </g>
    ) : p.is < 0.75 ? (
      <g class={{ lit: p.asks === "Formats" }}>
        <rect x="17" y="26" width="20" height="38" rx="5" />
        <rect x="22" y="18" width="10" height="7" rx="2" />
      </g>
    ) : (
      <g class={{ lit: p.asks === "Formats" }}>
        <rect x="9" y="28" width="36" height="5" rx="2.5" />
        <rect x="9" y="38" width="30" height="5" rx="2.5" />
        <rect x="9" y="48" width="33" height="5" rx="2.5" />
      </g>
    )}
    {p.asks === "Offers" && <rect class="lit" x="25" y="12" width="22" height="11" rx="5.5" />}
    {p.asks === "Comments" && (
      <path class="lit" d="M10 62h26a5 5 0 0 1 5 5v5a5 5 0 0 1-5 5H18l-8 6z" />
    )}
    {p.asks === "Ads" && <rect class="lit" x="8" y="76" width="38" height="10" rx="4" />}
    {p.asks === "Openings" && (
      <rect class="lit" x="8" y="10" width={20 + p.is * 16} height="8" rx="3" />
    )}
    <Show when={p.asks !== "Ads"}>
      <rect x="8" y="86" width="38" height="3" rx="1.5" />
      <rect
        class="lit"
        x="8"
        y="86"
        width={p.asks === "Openings" ? 9 : 38 * p.is}
        height="3"
        rx="1.5"
      />
    </Show>
  </svg>
);
/** The wall of them. */
export function Subject(p: { l: Loaded; small?: boolean }) {
  const posts = () => {
    const next = drawn(p.l.id + p.l.project.text),
      who = whom(p.l),
      pics = who.flatMap((w) => w.posts.map((x) => file(p.l.space.name, "research", w.name, x))),
      n = p.small ? 1 : 24;
    return Array.from({ length: n }, (_, i) => ({
      is: next(),
      // real ones as soon as there are any, and drawn ones between them
      pic: pics.length
        ? pics[p.small ? Math.floor(next() * pics.length) : (i * 5) % Math.max(pics.length, 12)]
        : undefined,
      who: who.length && (p.small || i % 3 === 1) ? who[Math.floor(i / 3) % who.length] : undefined,
    }));
  };
  return (
    <span
      class={["subject", { small: !!p.small }]}
      style={{ "--hue": hue(productOf(p.l)) }}
      aria-hidden="true"
    >
      <span>
        <For each={posts()} keyed={false}>
          {(x) => (
            <i>
              {x().pic ? <img src={x().pic} alt="" /> : <Post is={x().is} asks={after(p.l)} />}
              <Show when={!p.small && x().who}>{(w) => <Whom space={p.l.space} of={w()} />}</Show>
            </i>
          )}
        </For>
      </span>
    </span>
  );
}
/** What a project goes by in a list: a moment of what was made, or what it's about. */
export const Look = (p: { l: Loaded }) => (
  <Show
    when={still(p.l, face(p.l))}
    fallback={
      <Thumb class={{ paper: !!toRead(p.l) }}>
        {toRead(p.l) ? <Icon name="file" /> : <Subject l={p.l} small />}
      </Thumb>
    }
  >
    {(src) => <Thumb src={src()} />}
  </Show>
);

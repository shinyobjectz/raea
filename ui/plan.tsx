// What a research project goes on, what it'll do and how often: what's there already, what does well in it, and what would
// make the answer better. It's all counted from the space's own research, so it's so whenever it's looked at.
import { uiText } from "./lang.ts";
import { createMemo, For, Show } from "solid-js";
import { standing } from "../sdk/edit/learned.ts";
import { act, Button, Icon, Tag } from "./parts.tsx";
import { changed, here, type Loaded, of } from "./api.ts";
import { many, spoken } from "./arrange.ts";
import { productOf } from "./flow.tsx";
import { go } from "./main.tsx";
import { begins, says } from "./starts.tsx";
import { whom } from "./subject.tsx";

/** One thing it goes on: whether it's there, and what would bring it. */
const Has = (p: { is: boolean; name: string; says: string; does?: string; onDo?: () => void }) => (
  <li class={["across", { there: p.is }]}>
    <span class="middle">
      <Icon name={p.is ? "check" : "minus"} />
    </span>
    <b>{p.name}</b>
    <small>{p.says}</small>
    {!p.is && p.does && <Button onClick={p.onDo}>{p.does}</Button>}
  </li>
);
export function Plan(p: { l: Loaded }) {
  const learned = createMemo(async () => {
      changed(p.l.space.name);
      return of(p.l.space.name, "learn");
    }),
    is = createMemo(() => {
      const { research, proposed, results } = learned();
      return standing({ research: [...research, ...proposed.research], results });
    }),
    start = () => here().starts.find((s) => s.name === p.l.project.factors.start),
    product = () => productOf(p.l),
    names = () => {
      const l = whom(p.l).map((w) => w.title);
      return !l.length || l.length > 3
        ? `the ${l.length || ""} brands you pick`.replace("  ", " ")
        : l.join(", ");
    };
  return (
    <section class="plan stack" aria-label={uiText("The plan")}>
      <div>
        <h3>{uiText("What it goes on")}</h3>
        <ul>
          <Has
            is={is().posts > 0}
            name="Posts and ads"
            says={
              is().posts
                ? `${is().posts} from ${many(is().brands, "brand")}`
                : "None yet. The brands you pick bring them"
            }
          />
          <Has
            is={is().results > 0}
            name="Your ad results"
            says={
              is().results
                ? many(is().results, "ad")
                : "Without them it knows what others do, not what sells for you"
            }
            does={here().apps && "Connect"}
            onDo={() => go(p.l.space.name, "~learning")}
          />
          <Has
            is={!!learned().goal}
            name="A goal"
            says={learned().goal ?? "So it can say what’s good enough"}
            does="Set one"
            onDo={() => go(p.l.space.name, "~learning")}
          />
        </ul>
      </div>
      <Show when={is().good.length}>
        <div>
          <h3>{uiText("Doing well so far")}</h3>
          <p class="good wraps">
            <For each={is().good}>
              {(g, i) => (
                <span class="across">
                  <Tag tone={i() % 6}>{spoken(g.value)}</Tag>
                  <small>
                    {g.times.toFixed(1)}× usual, {many(g.who, "brand")}
                  </small>
                </span>
              )}
            </For>
          </p>
        </div>
      </Show>
      <div>
        <h3>What it’ll do</h3>
        <ol>
          <li>Read what {names()} posted and ran</li>
          <li>Measure each against that brand’s own usual</li>
          <li>Say what to try next, with the posts that show it</li>
        </ol>
      </div>
      <Show when={start() || product()?.weekly}>
        <footer>
          <Icon name="calendar" />
          <span>{start() ? says(start()!) : "Runs once"}</span>
          {start() ? (
            <Button onClick={() => go("~engine")}>{uiText("Change")}</Button>
          ) : (
            <Button
              onClick={() =>
                void act(
                  begins(
                    p.l.project.title,
                    { every: "monday 09:00", product: product()!.name, space: p.l.space.name },
                    p.l.project.text,
                  ),
                  "Every Monday from now on",
                )
              }
            >
              Make it weekly
            </Button>
          )}
        </footer>
      </Show>
    </section>
  );
}

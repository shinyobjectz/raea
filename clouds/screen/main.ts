import { open, raea } from "./raea.ts";

const app = document.querySelector("#app")!;
raea((is) => {
  app.replaceChildren(
    ...is.spaces.flatMap((s) => {
      const h = document.createElement("h2");
      h.textContent = s.title;
      return [
        h,
        ...s.projects.map((p) => {
          const b = document.createElement("button");
          b.className = "row";
          b.textContent = p.title;
          b.onclick = () => open(s.name, p.name);
          return b;
        }),
      ];
    }),
  );
});

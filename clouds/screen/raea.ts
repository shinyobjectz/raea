// What raea tells an application, and what it can ask. An application is walled off, so this is all it has of raea.
export type Raea = {
  workspace: string;
  /** who's looking */
  person: string;
  dark: boolean;
  spaces: { name: string; title: string; projects: { name: string; title: string }[] }[];
};
const inside = parent !== window;
/** Told at once, and again whenever something in the workspace changes. Opened by itself, it's told of a made-up one. */
export function raea(told: (is: Raea) => void) {
  const say = (is: Raea) => {
    document.documentElement.classList.toggle("dark", is.dark);
    told(is);
  };
  if (!inside)
    return say({
      workspace: "Oak Studio",
      person: "Ann",
      dark: matchMedia("(prefers-color-scheme: dark)").matches,
      spaces: [
        {
          name: "cedar",
          title: "Cedar",
          projects: [
            { name: "spring", title: "Spring" },
            { name: "summer", title: "Summer" },
          ],
        },
      ],
    });
  addEventListener("message", (e) => {
    if (e.source === parent && e.data?.raea) say(e.data.raea);
  });
  parent.postMessage({ raea: "ready" }, "*");
}
/** Goes to a space in raea, or a project in it. */
export const open = (space: string, project?: string) =>
  parent.postMessage({ raea: "open", space, project }, "*");

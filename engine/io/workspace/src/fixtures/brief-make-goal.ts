// A brief as an older raea wrote it for work held to a goal: the field `make`, the function `goal` and, in it, the
// goal's words under `goal`. `raea doctor --fix` is held to it (engine/io/workspace/src/tests.rs): `goal: rules({ aim, ... })`.
import { brief, goal } from "raea/brief";

export default brief({
  title: "Flight desk site",
  make: goal({
    goal: "the booking page loads and every link on it answers",
    rules: [
      { id: "builds", run: "npm run build" },
      // a rule's words may say goal: they are not a field
      { id: "reads", says: "the page's goal: one booking, is plain in its first screen" },
    ],
  }),
});

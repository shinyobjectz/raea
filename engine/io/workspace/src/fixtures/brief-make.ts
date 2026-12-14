// A brief as raea wrote it before 11-29, when its goal was the field `make`: the fixture `raea doctor --fix` is held to
// (engine/io/workspace/src/tests.rs).
import { brief, kit } from "raea/brief";

export default brief({
  title: "Flight desk kit",
  make: kit({
    style: "1960s airline desk: bakelite, brushed steel, one fictional maker",
    objects: [
      {
        id: "phone",
        label: "Rotary phone",
        h: 0.12,
        // a deeper field of the same name is not the brief's, and stays
        make: "a rotary desk phone",
        source: "invented",
      },
    ],
  }),
});

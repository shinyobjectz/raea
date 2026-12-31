// What somebody said, by who they are here. It looks the same wherever it is.
import { omit } from "solid-js";
import { Comment as Said, type CommentProps } from "../library/solid/comment.tsx";
import { here } from "./api.ts";
import { person, Tag } from "./parts.tsx";

export const Comment = (p: Omit<CommentProps, "who"> & { who: string }) => (
  <Said
    {...omit(p, "who", "tags")}
    who={person(p.who)}
    tags={
      <>
        {person(p.who).client && !here().guest && <Tag>Client</Tag>}
        {p.tags}
      </>
    }
  />
);

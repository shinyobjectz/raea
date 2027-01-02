// What somebody said, by who they are here. It looks the same wherever it is.
import { uiText } from "./lang.ts";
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
        {person(p.who).client && !here().guest && <Tag>{uiText("Client")}</Tag>}
        {p.tags}
      </>
    }
  />
);

// The models footage is looked at with stay on the server; a cut is framed on what they found.
const none = (): never => {
  throw new Error("a player doesn't look at footage");
};
export { none as model, none as session, none as tensor };

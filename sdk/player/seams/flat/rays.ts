// A film with no 3D has no light to follow.
export const rays = (): never => {
  throw new Error("rays are for a film with something in 3D");
};

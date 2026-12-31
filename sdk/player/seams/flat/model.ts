// A film of footage, words and pictures has no models.
export const onPage = undefined;
export const loadModel = () => {
  throw new Error("this film has a model in it, which needs the whole player");
};
export { loadModel as model };
export const asLight = { value: 0 };

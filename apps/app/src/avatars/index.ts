// raea's avatar SDK (docs/avatars.md): import from here, which adds raea's own types and objects first.
import "./builtin"

export { HEAD, OBJECT, OBJECTS, OBJECTS_FILE, SVG } from "./builtin"
export { MaterialSwatch, materialOf } from "./objects/Face"
export { flat, FROM_ANIMAL, FROM_TONE, MATERIAL_INFO, MATERIALS, OBJECT_MATERIALS, OBJECT_SHAPES, SHAPE_INFO, type ObjectMaterial, type ObjectShape } from "./objects/table"
export { collectionDef, jsonSchema, readCollection, FORMAT } from "./format"
export { avatarsFolder, collect, loadAvatars, type AvatarFile } from "./load"
export { Beside, FaceSvg, Shadow, useRig, type Rig } from "./rig"
export {
  avatarProblems,
  avatarType,
  avatarTypes,
  collectionOf,
  collections,
  defineAvatarType,
  RAEA_ANIMALS,
  RAEA_OBJECTS,
  resolve,
  setCollections,
  upgradeLook,
  useAvatars,
  type Avatar,
  type AvatarType,
  type Collection,
  type FaceProps,
  type HeadState,
  type Look,
  type Problem,
  type Resolved,
  type Source,
} from "./sdk"
export { paints, PAINT_NAMES, toneOf, TONES, type Paints, type Tone } from "./tones"
export { PARTS } from "./svg/parse"

// One motion database per body (integrations/character/specs/clips.feature): every clip's frames (Kimodo's, on SOMA) in one binary file, each
// with its quantised features and state, ground frame, contacts, crouch, speed, tag bits and an HDC hypervector, and
// a library loaded from it that perform matches over (every frame scanned unless a SearchBackend narrows them).
//
//   bun tools/library.ts db SKELETON.json LIB          builds LIB/motion.db
//   const lib = dbLibraryAt(skel, LIB, { actions: [...] });      (clips-bun.ts: the file and clips read from disk)
import { type TagCond } from "./matching";
export { TAGS, TAG_INDEX, tagsOf, QF, NAN16, FLAG, HW, HLEVELS, HSTEP, FS, SS, writeDb, parseDb, MF_SRC, MF_SIGN, MS_SRC, MS_SIGN, qround, hbit, hlevel, hdcEncode, popcount, buildDb, dbLibrary, fullHdc, QW, MODE, SCORE_MAX, SCORE_CAP, BLOCK, kernelQuery, kernelScore, blockMins, topK, topKFast, blockFrames } from "./clips/all";
export type { Tag, DbClip, DbHeader, MotionDb, BuildClip, ClipSource, DbLibraryOptions, DbLibrary, KernelQuery } from "./clips/all";

export type { TagCond };

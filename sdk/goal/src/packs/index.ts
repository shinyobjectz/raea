// raea's packs by name (contract.ts PACKS says what each holds a job to).
import type { Check } from "raea/check"
import type { PackName } from "../contract.ts"
import captions from "./captions.ts"
import { countPack, ctaPack, neverPack, openPack, quotesPack, sayOncePack, sayPack, shapePack } from "./cut.ts"
import { floorPack, stillsPack } from "./floor.ts"
import frames from "./frames.ts"
import montage from "./montage.ts"
import { runPack, saysPack } from "./goal.ts"
import { criticPack, deliverablesPack, notesPack, recordPack } from "./job.ts"
import { seenPack, surprisePack } from "./look.ts"
import naming from "./naming.ts"
import place from "./place.ts"
import { playablePack } from "./playable.ts"
import sizes, { allSizes } from "./sizes.ts"
import sound from "./sound.ts"
import reading from "./reading.ts"
import { airgapsPack, hookPack } from "./hook.ts"
import voice from "./voice.ts"
import words from "./words.ts"

/** each pack's checks (say holds each cut, and the phrases one cut is enough for across them) */
export const PACK_CHECKS: Record<PackName, Check[]> = {
  words: [words],
  captions: [captions],
  voice: [voice],
  reading: [reading],
  hook: [hookPack],
  airgaps: [airgapsPack],
  sound: [sound],
  frames: [frames],
  montage: [montage],
  place: [place],
  seen: [seenPack],
  surprise: [surprisePack],
  naming: [naming],
  sizes: [sizes, allSizes],
  quotes: [quotesPack],
  count: [countPack],
  open: [openPack],
  say: [sayPack, sayOncePack],
  never: [neverPack],
  cta: [ctaPack],
  shape: [shapePack],
  run: [runPack],
  says: [saysPack],
  deliverables: [deliverablesPack],
  critic: [criticPack],
  record: [recordPack],
  notes: [notesPack],
  floor: [floorPack],
  stills: [stillsPack],
  playable: [playablePack],
}

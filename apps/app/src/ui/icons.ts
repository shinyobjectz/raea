// Solar linear icons at one stroke weight, as on raea.io. Types and storage are told apart by icon, never by colour.
import Artifact from "~icons/solar/widget-4-linear"
import Ask from "~icons/solar/chat-square-question-mark-linear"
import Board from "~icons/solar/clapperboard-edit-linear"
import Look from "~icons/solar/gallery-linear"
import Listen from "~icons/solar/soundwave-linear"
import Play from "~icons/solar/gamepad-linear"
import Scene from "~icons/solar/box-minimalistic-linear"
import Read from "~icons/solar/document-text-linear"
import Test from "~icons/solar/test-tube-linear"
import Watch from "~icons/solar/clapperboard-play-linear"
import Whiteboard from "~icons/solar/pallete-2-linear"
import Plugin from "~icons/solar/plug-circle-linear"
import Message from "~icons/solar/chat-round-line-linear"
import Session from "~icons/solar/bolt-circle-linear"
import Local from "~icons/solar/monitor-linear"
import Drive from "~icons/solar/ssd-round-linear"
import BackedUp from "~icons/solar/cloud-check-linear"
import CloudArchive from "~icons/solar/archive-linear"
import type { ItemType, Storage } from "@/model/types"
import { osWords } from "@/lib/machine"

export const TYPE_ICON: Record<ItemType, typeof Watch> = {
  watch: Watch,
  look: Look,
  listen: Listen,
  play: Play,
  scene: Scene,
  read: Read,
  test: Test,
  artifact: Artifact,
  ask: Ask,
  board: Board,
  whiteboard: Whiteboard,
  plugin: Plugin,
  message: Message,
  session: Session,
}

export const STORAGE_ICON: Record<Storage, typeof Watch> = {
  local: Local,
  drive: Drive,
  "backed-up": BackedUp,
  "cloud-archive": CloudArchive,
}

export const STORAGE_LABEL: Record<Storage, string> = {
  local: osWords("On this Mac"),
  drive: "On a drive",
  "backed-up": "Backed up",
  "cloud-archive": "Archived to cloud",
}

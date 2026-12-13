// What the host's /host/fingerprint answers (host/fingerprint.ts, host/fingerprint-map.ts), for the page.
export type Encoder = "siglip" | "clap" | "yamnet" | "gemma" | "measures"

export interface MapNode {
  axis: string
  encoder: Encoder
  learned: boolean
  words: { word: string; own: boolean; cos: number }[]
  confound: string | null
  /** its direction as 16 bits (host/fingerprint-map.ts simhash) */
  bits: string | null
}

export interface Axis {
  axis: string
  group: string
  modality: string
  state: "gating" | "advice" | "words" | "none"
  held_out: number | null
  words: number | null
  labels: [number, number]
  projects: number
  why: string
  cheats: Record<string, number>
  check?: string
}

export interface Job {
  op: "new" | "bootstrap"
  fp: string
  running: boolean
  line: string
  ok?: boolean
}

/** the kinds of piece and project tags a fingerprint judges */
export interface Applies {
  kinds?: string[]
  tags?: string[]
}

export interface Listed {
  name: string
  about?: string
  extends?: string
  applies?: Applies
  axes: number
  knows: number
  default: boolean
}

export interface FingerprintStatus {
  name: string | null
  who?: string
  made?: number
  about?: string
  extends?: string
  isDefault: boolean
  list: Listed[]
  axes: Axis[]
  gate: { labels_each: number; projects: number; held_out_auc: number; cheat_caught: number }
  evidence: { rows: number; by_source: Record<string, number> }
  bootstrap: { sources: number; holds: number; curves: number } | null
  cannot_judge: string[]
  machine: {
    chip: string
    arch: string
    mem_gb: number
    free_gb: number | null
    need: { mem_gb: number; disk_gb: number }
    models: { id: string; label: string; bytes: number | null }[]
    raea: "ready" | "no-verb" | "missing"
  }
  notes: { notes: number; moments: number; projects: number }
  renders: number
  job: Job | null
  map: { nodes: MapNode[]; links: { a: string; b: string; cos: number }[] }
}

/** the fingerprint that judges a project's pieces (host/fingerprint.ts which) */
export interface Judge {
  name: string
  about?: string
  level: string
  why: string
  mine: boolean
}

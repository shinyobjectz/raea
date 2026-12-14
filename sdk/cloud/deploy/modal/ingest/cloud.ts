// raea cloud's use of the library indexer (docs/cloud-ingest.feature IG5, IG8): the desktop's own indexFile (apps/app
// host/library/index-file.ts) on a synced file, run on Modal (sdk/cloud/deploy/modal/ingest.py) instead of handing
// its fragment to the API worker; a stand-in client keeps what it would upload, and the fragment comes back with its
// posters, for raea cloud to write to turbopuffer in raea-api's layout (apps/site/api src/library/tpuf.ts).
//
// Documents too: fragmentOf reads their text in windows (index-file.ts).
import { asQuery, f16, MODEL, texts } from "../../../../../apps/app/host/library/embed.ts"

export { MODEL }
export { type FragmentKind, fragmentOf } from "../../../../../apps/app/host/library/index-file.ts"

/** search words as EmbeddingGemma 2 query vectors, f16 base64 like a fragment's */
export async function queryVectors(words: string[]): Promise<string[]> {
  return (await texts(words.map(asQuery))).map(f16)
}

// Workers' FixedLengthStream, which Node hasn't: the Worker puts every streamed file through one (harness/files.ts: an
// agent's publish, an upload in parts), so without it no agent on this Mac could publish a file ("FixedLengthStream is
// not defined", 11-24). Bytes pass through; more or fewer than it was made for end it in an error, as a Worker's do.
export class FixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(length: number | bigint) {
    const want = Number(length)
    let seen = 0
    super({
      transform(chunk, c) {
        seen += chunk.byteLength
        if (seen > want) throw new TypeError("Attempt to write too many bytes through a FixedLengthStream.")
        c.enqueue(chunk)
      },
      flush() {
        if (seen < want) throw new TypeError("FixedLengthStream did not see all expected bytes before close().")
      },
    })
  }
}

/** in the host's globals, where the Worker's code finds it */
export function installFixedLengthStream() {
  ;(globalThis as { FixedLengthStream?: unknown }).FixedLengthStream ??= FixedLengthStream
}

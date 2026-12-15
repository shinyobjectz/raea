import { afterEach, expect, it, vi } from "vitest"

const { loadModel } = vi.hoisted(() => ({
  loadModel: vi.fn(async () => async () => ({ sentence_embedding: { tolist: () => [[1]] } })),
}))
vi.mock("@huggingface/transformers", () => ({
  env: {},
  AutoProcessor: { from_pretrained: async () => (input: unknown) => input },
  AutoModel: { from_pretrained: loadModel },
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
  vi.clearAllMocks()
})

it.each([
  { device: "cuda", dtype: "fp16" },
  { device: undefined, dtype: undefined },
])("loads the library model with the worker's device and weights (B174) $device", async ({ device, dtype }) => {
  vi.stubEnv("RAEA_LIBRARY_DEVICE", device)
  vi.stubEnv("RAEA_LIBRARY_DTYPE", dtype)
  const { texts, MODEL_ID } = await import("./embed.ts")
  await texts(["test"])
  expect(loadModel).toHaveBeenCalledWith(MODEL_ID, expect.objectContaining({ device: device ?? "cpu", dtype: dtype ?? "q8" }))
})

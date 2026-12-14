// the image's build step (Dockerfile): EmbeddingGemma 2's weights into RAEA_MODELS, loaded once to show they work.
// cloud-build.sh writes the model's id in for @GEMMA@ from its zoo key. No transcriber: the cloud's words are Whisper
// large-v3 on Groq only (apps/app host/library/words.ts, RAEA_LIBRARY_WORDS=groq)
const tf = await import("@huggingface/transformers")
tf.env.cacheDir = process.env.RAEA_MODELS
const id = "@GEMMA@"
await tf.AutoProcessor.from_pretrained(id)
await tf.AutoModel.from_pretrained(id, { dtype: "q8", device: "cpu" })
// a GPU's precisions too: downloaded here (a build has no GPU), loaded on the GPU when the indexer starts
for (const dtype of (process.env.WARM_DTYPES ?? "q8").split(",").filter((d) => d !== "q8"))
  await tf.AutoModel.from_pretrained(id, { dtype, device: "cpu" }).catch((e) => console.log(`${dtype} weights kept; not loadable on a CPU: ${e.message.slice(0, 120)}`))
console.log("weights ready")

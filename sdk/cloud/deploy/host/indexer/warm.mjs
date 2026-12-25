// the image's build step (Dockerfile): EmbeddingGemma 2's weights into RAEA_MODELS, loaded once to show they work.
// bundle.sh writes the model's id in for @GEMMA@ from its zoo key. No transcriber: the cloud's words are Whisper
// large-v3 on Groq only (apps/app host/library/words.ts, RAEA_LIBRARY_WORDS=groq)
const tf = await import("@huggingface/transformers")
tf.env.cacheDir = process.env.RAEA_MODELS
const id = "@GEMMA@"
await tf.AutoProcessor.from_pretrained(id)
await tf.AutoModel.from_pretrained(id, { dtype: "q8", device: "cpu" })
console.log("weights ready")

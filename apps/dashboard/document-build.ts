// Both servers expose the same public entry. Its imports of the SDK resolve at build time.
export async function documentBundle() {
  const result=await Bun.build({entrypoints:[import.meta.dir+"/document/index.js"],target:"browser"})
  if (!result.success) throw new AggregateError(result.logs)
  return result.outputs[0].text()
}

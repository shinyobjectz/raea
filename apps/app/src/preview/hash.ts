/** An asset's page: #/compositions/<project>/asset/<its path in the project>. */
export const assetHash = (project: string, rel: string) => `#/compositions/${project}/asset/${encodeURIComponent(rel)}`

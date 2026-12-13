const GB = 1024 ** 3

/** Bytes as the Storage pages say them: KB under a MB, MB under a GB, GB with a decimal under 10 GB, TB past 1000 GB. */
export const size = (n: number) => (n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : n < GB ? `${Math.round(n / 1024 ** 2)} MB` : n < 1024 * GB ? `${(n / GB).toFixed(n < 10 * GB ? 1 : 0)} GB` : `${(n / (1024 * GB)).toFixed(1)} TB`)

/** "3 files", "1 file" */
export const files = (n: number) => `${n.toLocaleString("en")} file${n === 1 ? "" : "s"}`

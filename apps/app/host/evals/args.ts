// The evals' command line: the words after the script, and opt(k), which takes `k VALUE` out of them.
export const args = process.argv.slice(2)
export const opt = (k: string) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}

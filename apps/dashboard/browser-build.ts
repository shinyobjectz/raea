import { realpathSync } from "node:fs"
import { basename } from "node:path"

// All dashboard modules share one transport, store and router. Leave the vendor builds independent.
// reviewchat.js imports chats by name at runtime, so give that name a path into the same graph.
export async function browserPage(out: string, page: string) {
  out = realpathSync(out) // entry points and imports must use the same path even through a symlink
  const entries = [...page.matchAll(/<script type="module"(?: async)? src="\/(.+?\.js)"/g)].map(m => m[1])
  const { metafile } = await Bun.build({
    root:out, outdir:out + "/boot", entrypoints:[...entries,"chats.js"].map(name => out + "/" + name),
    target:"browser", external:["three"], splitting:true, minify:true, metafile:true,
    naming:"[name]-[hash].[ext]",
    plugins:[{name:"dashboard",setup(builder) {
      builder.onResolve({filter:/^\//}, ({path}) => {
        if (path.startsWith(out + "/")) return
        return path.startsWith("/vendor/") ? {path,external:true} : {path:out + path}
      })
    }}],
  })
  const files = metafile!.outputs
  const routes = new Map<string,string>()
  for (const [path,file] of Object.entries(files)) if (file.entryPoint) routes.set(basename(file.entryPoint),path)
  const boot = new Set<string>()
  function preload(path: string) {
    if (boot.has(path)) return
    boot.add(path)
    for (const dep of files[path].imports) if (dep.kind === "import-statement" && files[dep.path]) preload(dep.path)
  }
  const url = (path:string) => "/boot/" + basename(path)
  for (const name of entries) {
    const path = routes.get(name)!
    preload(path)
    page = page.replace(`src="/${name}"`,`src="${url(path)}"`)
  }
  const links = [...boot].map(path => `<link rel="modulepreload" href="${url(path)}">`).join("\n")
  return page.replace(/(<script type="importmap">)(.*)(<\/script>)/, (_,open,json,close) => {
    const map = JSON.parse(json)
    map.imports["/chats.js"] = url(routes.get("chats.js")!)
    return open + JSON.stringify(map) + close + "\n" + links
  })
}

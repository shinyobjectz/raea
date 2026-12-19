// Draft parsing is local. Only the signed-in resolver can confirm access or choose footage.
export function folderLink(value) {
  let url
  try {url=new URL(value)} catch {return null}
  if(url.protocol!=="https:" || url.username || url.password || url.port)return null
  const path=url.pathname
  const drive=url.hostname==="drive.google.com" && /^\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})\/?$/.exec(path)
  if(drive)return {app:"drive",ref:drive[1],path:"Drive folder · "+drive[1]}
  const air=/^(app\.)?air\.inc$/.test(url.hostname) && /\/boards?\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?:\/|$)/i.exec(path)
  return air ? {app:"air",ref:air[1],path:"Air board · "+air[1]} : null
}
export function sourceKey(url) {
  const folder=folderLink(url)
  return folder ? folder.app+"/"+folder.ref : url
}
export function sourceDraft(text="",files=[],attached=[]) {
  const seen=new Map()
  for(const a of attached)if(a.url && !seen.has(sourceKey(a.url)))seen.set(sourceKey(a.url),a)
  for(const found of text.match(/https:\/\/[^\s<>"']+/gi)??[]){
    const url=found.replace(/[),.;!?\]}]+$/,"")
    const folder=folderLink(url)
    if(folder && !seen.has(sourceKey(url)))seen.set(sourceKey(url),{url,name:folder.app==="air"?"Air board":"Google Drive folder"})
  }
  return {links:[...seen.values()],files:[...files]}
}
export function sourceSelection(places,rows) {
  return places.map(({library,folder,only},n)=>({library,folder:folder??null,...(only?{only}:{}),
    ...(rows?{picks:rows.filter(r=>r.place===n && r.use).map(({item,revision})=>({item,revision}))}:{})}))
}

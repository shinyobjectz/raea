import { serialize } from "./model.js"

// One write at a time. Keep the local copy, including edits made during a write, until its revision is acknowledged.
export function writing(s,saved,storage,notify){
  const key=s.storageKey
  let latest=saved.latest,timer,active,error="",local="",edited=false
  const conflict=()=>s.version!==latest
  const status=()=>notify(conflict()?"A newer document exists. Your draft is here. Open History to compare.":error,conflict())
  function keep(){
    try{
      local=JSON.stringify({version:s.version,book:s.book,page:s.page.id})
      storage.setItem(key,local)
    }catch{error="Browser storage is unavailable. Keep this page open until syncing finishes."}
  }
  function changed(){
    s.dirty=edited=true
    error=""
    keep();status()
    clearTimeout(timer)
    if(!conflict())timer=setTimeout(flush,1500)
  }
  async function write(){
    try{
      const text=serialize(s.book)
      const v=await s.put({version:s.version,book:JSON.parse(text)})
      if(!v.book)throw Error("The server could not save this document.")
      s.version=latest=v.version
      if(s.book.connections&&!v.book.connections){
        keep()
        throw Error("The server has not updated yet. Your links are still in this tab.")
      }
      const same=text===serialize(s.book)
      if(same){s.dirty=edited=false;error=""}
      if(storage?.getItem(key)===local){
        if(same)storage.removeItem(key)
        else keep()
      }
    }catch(e){
      if(e.status===409){
        latest=-1
        try{latest=(await s.load("?book")).latest}catch{error="Could not read newer changes."}
      }else error=e.message||"Could not save changes."
    }
  }
  async function flush(){
    clearTimeout(timer)
    if(active)return active
    if(!s.dirty||conflict())return !s.dirty
    error="";s.busy=true;status()
    active=(async()=>{
      do{await write()}while(s.dirty&&!error&&!conflict())
      s.busy=false;active=null;status()
      return !s.dirty
    })()
    return active
  }
  function leave(){
    clearTimeout(timer)
    if(edited&&!error)void flush()
  }
  return {status,changed,flush,leave,latest:()=>latest,reset(version){
    clearTimeout(timer);latest=s.version=version;s.dirty=edited=false;error=""
    storage?.removeItem(key);status()
  }}
}

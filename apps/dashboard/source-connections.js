import {api} from "/app.js"
import {requireProjectInput} from "/project-mode.js"

// New connections are separate from draft inspection. Only explicit actions may write.
export function sourceConnections(keep,canConnect,{current,setLibrary,active,reload,say}){
  let making=null
  async function destination(){
    if(current())return current()
    requireProjectInput(keep?.client,"Choose the destination first.")
    making??=api("/v1/libraries",{method:"POST",body:JSON.stringify({name:"Space uploads · "+keep.client,client:keep.client})}).finally(()=>{making=null})
    const dest=await making
    requireProjectInput(dest?.id && dest.client===keep.client,"Check the Space destination.")
    keep.library=dest.id
    setLibrary(dest.id)
    if(!keep.libraries.some(l=>l.id===dest.id))keep.libraries.push(dest)
    return dest.id
  }
  async function connect(x,once){
    if(!canConnect())return say("A private test uses existing sources. Connect a new folder outside test mode.")
    x.busy=true;x.draw()
    try{
      const dest=await destination()
      if(!canConnect() || !active(x))return
      const next=await api(`/v1/libraries/${dest}/sources`,{method:"POST",body:JSON.stringify({...x.root,once,direction:"in"})})
      const src=next.sources?.find(s=>s.app===x.root.app && s.ref===x.root.ref)
      requireProjectInput(src && canConnect(),"Check the connection before continuing.")
      const result=await api(`/v1/libraries/${dest}/syncs/${src.id}/run`,{method:"POST"})
      requireProjectInput(result.status==="synced",result.error || "Check the connection before continuing.")
      reload()
    }catch(e){say(e.message)}finally{x.busy=false;x.draw()}
  }
  return {destination,connect}
}

export function stageFiles(files,list,size,upload,changed){
  const staged=[...(files??[])]
  for(const file of staged.slice()){
    const row=document.createElement("div")
    row.className="brf-stage"
    row.textContent=file.name+" · "+size(file.size)+" "
    for(const send of [true,false]){
      const b=document.createElement("button")
      b.type="button"
      b.textContent=send?"Upload to Space":"Remove"
      b.onclick=()=>{staged.splice(staged.indexOf(file),1);row.remove();if(send)upload(file);changed()}
      row.append(b)
    }
    list.after(row)
  }
  return staged
}

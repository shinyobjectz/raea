// Follow only the open project. The Space refresh owns status and run changes.
// Brief and media reads are independent so a busy renderer never stalls the page.
export function followProject(ctx,initial,paint,{current,activity,statusWord,read}) {
  let project=initial, alive=true, card=null, report=null
  const missing=new Set(), tasks=new Map()
  const eligible=()=>alive && current() && project.status==="working" && !document.hidden
  function draw(){
    if(!alive||!current())return
    const live=activity(project)
    const state=live||{title:project.status==="needs_you"?"Ready for review":statusWord(project.status)}
    if(live && !live.queued && !state.animate && !missing.has("") && report?.rendering?.length)
      Object.assign(state,{title:"Rendering previews",animate:true})
    paint({project,card:live?card:project.reports?.at(-1)?.brief??card,report,state,ended:!live,offline:!!live&&missing.size>0})
  }
  function cancel(){
    for(const t of tasks.values()){clearTimeout(t.timer);t.control.abort()}
    tasks.clear()
  }
  async function poll(path){
    if(!eligible()||tasks.has(path))return
    const task={control:new AbortController()}
    const valid=()=>tasks.get(path)===task && eligible()
    tasks.set(path,task)
    try{
      const data=await read(path,task.control.signal)
      if(!valid())return
      if(data.ended){ctx.refresh();return}
      if(data.unread)throw Error("Preview unavailable")
      if(path){
        if(data.object==="project.brief" && data.brief && data.response===project.responses?.at(-1))card=data.brief
      }else report=data
      missing.delete(path)
    }catch{
      if(valid())missing.add(path)
    }finally{
      if(valid()){
        draw()
        task.timer=setTimeout(()=>{tasks.delete(path);poll(path)},missing.has(path)?20000:path?16000:9000)
      }
    }
  }
  function resume(){
    if(!eligible()){cancel();return}
    poll("?brief=1")
    poll("")
  }
  function change(next){
    if(!next || next.id!==project.id || !alive)return
    const previous=project.responses?.at(-1)
    project=next
    if(previous!==project.responses?.at(-1)){
      cancel();missing.clear()
      if(project.status==="working"||project.status==="queued"){card=null;report=null}
    }
    draw()
    resume()
  }
  ctx.onProduction=change
  document.addEventListener("visibilitychange",resume)
  draw()
  resume()
  return ()=>{
    alive=false
    if(ctx.onProduction===change)delete ctx.onProduction
    document.removeEventListener("visibilitychange",resume)
    cancel()
  }
}

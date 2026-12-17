// Only new requests get a clock. Record a response ID for matching the server trace,
// never questions, output, filenames, workspace names or user identity.
export function timeTurn(surface, mode, answer, browser=window) {
  const {document,performance:clock}=browser
  const start=clock.now()
  let createdMs=null,firstVisibleMs=null,frame=0,finished=false
  const elapsed=()=>Math.round(clock.now()-start)
  function visible(){
    frame=0
    if(firstVisibleMs!==null||document.hidden)return
    const body=answer()
    if(!body?.isConnected||!body.textContent.trim())return
    const rect=body.getBoundingClientRect()
    if(!rect.height||rect.bottom<=0||rect.top>=browser.innerHeight)return
    const log=body.closest('[role="log"],.cs-log')
    if(log){
      const bounds=log.getBoundingClientRect()
      if(rect.bottom<=bounds.top||rect.top>=bounds.bottom)return
    }
    firstVisibleMs=elapsed()
  }
  function observe(turn){
    if(createdMs===null&&turn.id)createdMs=elapsed()
    if(firstVisibleMs!==null||frame||document.hidden)return
    if(turn.output?.some(item=>item?.type==="message"&&item.phase!=="commentary"&&item.content?.some(c=>c.text?.trim())))
      frame=browser.requestAnimationFrame(visible)
  }
  return {observe,finish(turn){
    if(finished)return
    finished=true
    const end=clock.now(),responseId=turn.id,status=turn.status
    observe(turn)
    let saved=false
    const save=()=>{
      if(saved)return
      saved=true
      document.removeEventListener("visibilitychange",save)
      if(frame){browser.cancelAnimationFrame(frame);visible()}
      const detail={surface,mode,responseId,createdMs,firstVisibleMs,totalMs:Math.round(end-start),status}
      clock.measure("raea.chat.turn",{start,end,detail})
    }
    // A final answer can arrive without deltas. Allow the consumer to commit it first.
    if(!frame||document.hidden)return save()
    document.addEventListener("visibilitychange",save)
    browser.requestAnimationFrame(save)
  }}
}

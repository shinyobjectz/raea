// Each import belongs to the elements from this draw, including a quick change to another workflow.
export function loadExtras({el,id},reload) {
  const method=el.querySelector("#wfp-method"), notes=el.querySelector("#wfp-notes")
  import("/methodedit.js").then(m=>method?.isConnected && m.workflowMethod(method,id,()=>{if(method.isConnected) reload()})).catch(()=>{})
  import("/wfnotes.js").then(m=>notes?.isConnected && m.workflowNotes(notes,id)).catch(()=>{
    if(notes?.isConnected) notes.textContent="Could not load notes."
  })
}

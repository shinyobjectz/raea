import { autoBrief } from "./model.js"
// Use the host Markdown renderer for imports. The shared book stores text and marks.
// Keep source for features the book cannot represent, such as a linked table or fenced code.
const source="sourceProse"
const plain=n=>n?.type==="paragraph"&&n.content?.length&&n.content.every(c=>c.type==="hardBreak"||c.type==="text"&&!c.marks?.length)
const line=n=>n.content.map(c=>c.text??"\n").join("")
export function formatted(text){
  return /^\s*(?:#{1,6}\s|[-*+>]\s|\d+[.)]\s|```|~~~)|\*\*[^*\n]+\*\*|~~.+?~~|`[^`\n]+`|(?:^|\s)[_*][^\s\n].*?[_*](?!\w)|\[[^\]\n]+\]\(https?:\/\/|\|[^\n]*\n\s*\|?\s*:?-{2,}/m.test(text)
}
export function stored(doc,previous){
  const content=doc.content.flatMap(n=>n.type===source?n.attrs.blocks:[n])
  const index=previous?.content.findIndex(autoBrief)??-1
  if(index>=0)content.splice(index,0,previous.content[index])
  return {...doc,content}
}
export function prose(s,kit){
  const {markdown,tt}=s
  function convert(blocks){
    const text=blocks.map(line).join("\n")
    if(!formatted(text))return blocks
    const html=markdown(text)
    if(!html||/<(?:a |pre>|hr>|table>)/.test(html))return [{type:source,attrs:{blocks}}]
    const parser=new tt.Editor({element:null,extensions:[kit],content:html.replace(/<(\/?)h4>/g,"<$1h3>")})
    try{return parser.getJSON().content}finally{parser.destroy()}
  }
  function project(doc){
    const content=[]
    for(let i=0;i<doc.content.length;){
      const node=doc.content[i++]
      if(!plain(node)){content.push(node);continue}
      const first=line(node),next=doc.content[i]
      const table=first.includes("|")&&plain(next)&&formatted(first+"\n"+line(next))
      if(!formatted(first)&&!table){content.push(node);continue}
      const run=[node]
      while(i<doc.content.length&&plain(doc.content[i]))run.push(doc.content[i++])
      content.push(...convert(run))
    }
    return {...doc,content}
  }
  const extension=tt.Node.create({
    name:source,group:"block",atom:true,isolating:true,
    addAttributes:()=>({blocks:{default:[]}}),
    renderHTML:({node})=>["div",{},node.attrs.blocks.map(line).join("\n")],
    addNodeView(){return ({node,editor,getPos})=>{
      const el=document.createElement("div"),blocks=node.attrs.blocks
      el.className="pd-prose pd-written";el.contentEditable="false"
      el.innerHTML=markdown(blocks.map(line).join("\n"))
      const edit=document.createElement("button")
      edit.type="button";edit.className="pd-link";edit.textContent="Edit Markdown"
      edit.onclick=()=>{
        const pos=getPos()
        const nodes=blocks.map(b=>editor.schema.nodeFromJSON(b))
        editor.view.dispatch(editor.state.tr.replaceWith(pos,pos+node.nodeSize,nodes).setMeta("preventUpdate",true))
        editor.commands.focus(pos+1)
      }
      el.append(edit)
      return {dom:el,stopEvent:()=>true,ignoreMutation:()=>true}
    }}
  })
  const input=text=>formatted(text)?convert([{type:"paragraph",content:[{type:"text",text}]}]):
    text.split(/\r?\n/).map(t=>t?{type:"paragraph",content:[{type:"text",text:t}]}:{type:"paragraph"})
  const insert=text=>s.editor.chain().focus().insertContentAt(s.editor.state.selection.to,input(text)).run()
  function paste(_,e){
    const text=e.clipboardData?.getData("text/plain")
    if(!text||e.clipboardData.getData("text/html")||!formatted(text)||s.editor.isActive("code"))return false
    e.preventDefault()
    return s.editor.commands.insertContent(input(text))
  }
  return {extension,project,insert,paste}
}

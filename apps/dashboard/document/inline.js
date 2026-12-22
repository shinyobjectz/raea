import { autoBrief, available, components, paragraph } from "./model.js"

// Give StarterKit its typing line at mount. Otherwise the first click can append it and trigger a save.
export function editorDoc(doc){
  if(doc.content.at(-1)?.type==="paragraph"&&!doc.content.some(autoBrief))return doc
  const content=doc.content.filter(n=>!autoBrief(n))
  if(content.at(-1)?.type!=="paragraph")content.push(paragraph())
  return {...doc,content}
}

const textBlocks=[
  ["text","Text","Aa"],["heading","Heading","H1"],["subheading","Subheading","H2"],
  ["bulletList","Bullet list","•"],["orderedList","Numbered list","1."],["blockquote","Quote","“"],
]
export function textBlock(kind){
  if(kind==="heading"||kind==="subheading")return {type:"heading",attrs:{level:kind==="heading"?2:3}}
  if(kind==="blockquote")return {type:kind,content:[paragraph()]}
  if(kind==="bulletList"||kind==="orderedList")return {type:kind,content:[{type:"listItem",content:[paragraph()]}]}
  return paragraph()
}

// The gutter belongs to the editor, outside its serialized content. Resolve the actual block under the pointer.
export function inlineTools(s){
  const {host,btn,icon,esc}=s
  const paper=host.querySelector(".sp-paper"),plus=host.querySelector(".pd-add")
  const menu=host.querySelector(".pd-palette")
  let block,where
  function hide(){
    menu.hidden=true
    plus.setAttribute("aria-expanded","false")
  }
  function reset(){
    hide();where=block=null;plus.hidden=true
  }
  reset()
  function point(el){
    const root=s.editor?.view.dom
    if(!el||!root?.contains(el)||!menu.hidden)return
    while(el&&el.parentElement!==root)el=el.parentElement
    if(!el)return
    block=el
    const box=el.getBoundingClientRect(),parent=plus.offsetParent||paper.querySelector("article")
    plus.style.top=box.top-parent.getBoundingClientRect().top+"px"
    plus.style.left=box.left-parent.getBoundingClientRect().left-29+"px"
    plus.hidden=false
  }
  function cursor(editor){
    if(editor.isDestroyed||!editor.isFocused)return
    if(!editor.state.selection.empty){plus.hidden=true;return}
    const pos=editor.state.selection.$from
    point(editor.view.nodeDOM(pos.depth?pos.before(1):pos.pos))
  }
  function hover(e){
    if(e.target.closest(".tiptap"))point(e.target)
  }
  function outside(e){
    if(!menu.contains(e.target)&&!plus.contains(e.target)){
      hide()
      if(!e.target.closest(".tiptap"))plus.hidden=true
    }
  }
  const leave=()=>{if(menu.hidden&&!s.editor?.isFocused)plus.hidden=true}
  paper.addEventListener("pointerleave",leave)
  paper.addEventListener("pointermove",hover)
  paper.addEventListener("pointerdown",hover)
  host.ownerDocument.addEventListener("pointerdown",outside,true)
  const remaining=()=>available(components,s.enabled).filter(k=>k!=="collection"||s.files.length)
  function palette(rect){
    const frame=host.getBoundingClientRect()
    menu.hidden=false;plus.setAttribute("aria-expanded","true")
    const items=[
      ...textBlocks.map(([k,label,glyph])=>["text:"+k,label,esc(glyph)]),
      ["requestBlock","Ask for a block",icon("chat")],
      ...remaining().map(k=>["addBlock:"+k,components[k],icon(k==="collection"?"layers":"file")]),
      ...s.book.artifacts.map(x=>["reuse:"+x.id,x.title,icon("link")]),
    ]
    menu.innerHTML=`<input type="search" placeholder="Find a block" aria-label="Find a block"><div role="group" aria-label="Blocks">${items.map(([cmd,label,glyph])=>btn(cmd,`<span>${glyph}</span>${esc(label)}`,"pd-entry")).join("")}</div><small hidden>No matching blocks</small>`
    const input=menu.querySelector("input"),rows=[...menu.querySelectorAll("button")]
    let selected
    function mark(row){
      selected?.removeAttribute("aria-current")
      selected=row
      selected?.setAttribute("aria-current","true")
      menu.querySelector("small").hidden=!!selected
    }
    const matches=()=>rows.filter(b=>!b.hidden)
    input.oninput=()=>{
      for(const row of rows)row.hidden=!row.textContent.toLowerCase().includes(input.value.trim().toLowerCase())
      mark(matches()[0])
    }
    menu.onpointermove=e=>{const row=e.target.closest("button");if(row)mark(row)}
    menu.onkeydown=e=>{
      if(e.isComposing)return
      if(e.key==="Escape"){e.preventDefault();hide();s.editor.commands.focus();return}
      if(e.target!==input)return
      if(e.key==="Enter"){e.preventDefault();selected?.click();return}
      if(e.key!=="ArrowUp"&&e.key!=="ArrowDown")return
      e.preventDefault()
      const all=matches()
      mark(all[(all.indexOf(selected)+(e.key==="ArrowUp"?-1:1)+all.length)%all.length])
      selected?.scrollIntoView({block:"nearest"})
    }
    mark(rows[0])
    const above=rect.top-frame.top,below=frame.bottom-rect.bottom
    const up=below<300&&above>below
    menu.style.maxHeight=Math.max(135,Math.min(344,(up?above:below)-12))+"px"
    menu.style.left=Math.max(6,Math.min(rect.left-frame.left,frame.width-menu.offsetWidth-7))+"px"
    menu.style.top=Math.max(4,up?above-menu.offsetHeight-5:rect.bottom-frame.top+5)+"px"
    input.focus({preventScroll:true})
  }
  function target(pos,node){
    const empty=node.type.name==="paragraph"&&!node.content.size
    const to=pos+node.nodeSize
    where={doc:s.editor.state.doc,from:empty?pos:to,to}
  }
  function slash(view){
    const p=view.state.selection.$from
    if(p.depth!==1)return false
    target(p.before(1),p.parent)
    palette(view.coordsAtPos(p.pos))
    return true
  }
  function insert(nodes){
    const editor=s.editor,p=editor.state.selection.$from
    const at=where?.doc===editor.state.doc?where:null
    where=null
    const from=at?.from??(p.depth?p.after(1):p.pos)
    const size=nodes.reduce((n,v)=>n+editor.schema.nodeFromJSON(v).nodeSize,0)
    editor.chain().insertContentAt({from,to:at?.to??from},nodes)
      .setTextSelection(from+size-(nodes.at(-1).type.endsWith("List")?3:nodes.at(-1).type==="blockquote"?2:1)).run()
    editor.view.focus()
  }
  return {cursor,reset,slash,insert,dispose(){
    paper.removeEventListener("pointerleave",leave)
    paper.removeEventListener("pointermove",hover)
    paper.removeEventListener("pointerdown",hover)
    host.ownerDocument.removeEventListener("pointerdown",outside,true)
  },actions:{
    add(){
      if(!menu.hidden)return hide()
      const {view,state}=s.editor
      state.doc.forEach((node,pos)=>{if(view.nodeDOM(pos)===block)target(pos,node)})
      palette(plus.getBoundingClientRect())
    },
    text:k=>{hide();insert([textBlock(k)])},
    requestBlock(){hide();s.chat.prompt("Create a draft for this page: ")},
    addBlock:k=>{hide();return s.content.add(k)},
    reuse:k=>{hide();s.insert("artifact",{ref:k})},
  }}
}

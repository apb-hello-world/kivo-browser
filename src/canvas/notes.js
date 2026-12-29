// Never load note text as privileged HTML.
(() => {
  const { mediaFrame, playerLayout } =
    ChromeUtils.importESModule("chrome://browser/content/CanvasGeometry.sys.mjs");
  const m=window.CardFlows,{el,action}=m, deck=gBrowser.tabpanels, surface=deck.parentElement;
  const {SessionStore:store}=ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const {PrivateBrowsingUtils}=ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
  const persistent=!PrivateBrowsingUtils.isWindowPrivate(window),key="kivo-markdown-notes-v1";
  const title=m.noteTitle=n=>n.title.trim()||"Untitled note";
  // Limit the comparison matrix and DOM fragments for large pasted notes.
  // Equal prefixes and suffixes remain plain even in the bounded fallback.
  function noteChanges(left,right){
    if(left===right)return null;
    const tokenize=text=>text.match(/[\p{L}\p{M}\p{N}_]+|[^\S\n]+|./gsu)||[];
    const [a,b]=[left,right].map(t=>t.length>60000?t.split(/(?<=\n)/):tokenize(t));
    let start=0,x=a.length,y=b.length;
    while(start<x && start<y && a[start]===b[start])start++;
    while(start<x && start<y && a[x-1]===b[y-1]){x--;y--;}
    const parts=[[],[]];
    function add(side,text,changed){
      if(!text)return;
      const last=parts[side].at(-1);
      if(last?.changed===changed)last.text+=text;
      else parts[side].push({text,changed});
    }
    for(const side of [0,1])add(side,a.slice(0,start).join(""),false);
    const stride=y-start+1;
    if((x-start+1)*stride<=400000){
      const table=new Uint16Array((x-start+1)*stride);
      const at=(i,j)=>(i-start)*stride+j-start;
      for(let i=x-1;i>=start;i--)for(let j=y-1;j>=start;j--){
        const k=at(i,j);
        table[k]=a[i]===b[j]?1+table[k+stride+1]:Math.max(table[k+stride],table[k+1]);
      }
      let i=start,j=start;
      while(i<x || j<y){
        if(i<x && j<y && a[i]===b[j]){
          add(0,a[i++],false);add(1,b[j++],false);
        }else if(j===y || (i<x && table[at(i+1,j)]>=table[at(i,j+1)]))add(0,a[i++],true);
        else add(1,b[j++],true);
      }
    }else{
      add(0,a.slice(start,x).join(""),true);
      add(1,b.slice(start,y).join(""),true);
    }
    for(const side of [0,1])add(side,a.slice(x).join(""),false);
    return parts;
  }
  m.highlightNoteChanges=(nodes,left,right)=>{
    const parts=noteChanges(left,right);
    if(!parts)return false;
    nodes.forEach((node,side)=>{
      if(!parts[side].length)return;
      node.replaceChildren();
      for(const {text,changed} of parts[side]){
        if(changed){
          const mark=el(node,"mark",text);
          if(!text.trim())mark.title="Whitespace differs";
        }else node.append(text);
      }
    });
    return true;
  };
  const editors=new Map();
  const checkpoints=new WeakMap();
  function remember(n,force=false){
    if(!persistent || n.asset || (!n.title&&!n.body))return;
    const now=Date.now(),last=checkpoints.get(n);
    const save=force||!last||now-last.start>=60000||now-last.edit>=10000;
    checkpoints.set(n,{start:save?now:last.start,edit:now});
    if(save)return m.database.rememberNote(n.id,n.title,n.body);
  }
  function checkpoint(n,force=false){
    remember(n,force)?.catch(()=>checkpoints.delete(n));
  }
  let records,notesTab=false,selected=null,incomingIndex;
  function all(){
    if (!m.ready) return [];
    if (!records) records=persistent?JSON.parse(store.getCustomWindowValue(window,key)||"[]"):[];
    return records;
  }
  function space(n) {
    // A deleted workspace must never strand its notes.
    return m.spaces.find(w=>w.id===n.space)||m.spaces[0];
  }
  function local(){return all().filter(n=>space(n)===m.activeSpace());}
  m.noteBoxes=()=>local().filter(n=>!n.archived);
  function itemFlow(n){
    const flows=space(n).flows;
    return flows.find(f=>f.id===n.flow)||flows.find(f=>f.unassigned)||null;
  }
  function styleItem(node,n){
    const f=itemFlow(n);
    if(f) m.styleFlow(node,f);
    else m.styleWorkspace(node,space(n));
  }
  function assign(n,f){
    if(!all().includes(n)||n.archived||space(n)!==m.activeSpace()||f&&!m.flows.includes(f)) return;
    if(f===itemFlow(n)) return;
    n.flow=f?.unassigned?null:f?.id??null;
    change();
    m.refreshOverview();
  }
  function chooseFlow(n){
    const dialog=el(document.documentElement,"dialog");
    dialog.id="item-destination";
    styleItem(dialog,n);
    el(dialog,"h2","Move to flow");
    el(dialog,"p",title(n));
    for(const f of m.flows){
      const b=action(dialog,f?.name??"Unassigned",()=>{dialog.close();assign(n,f);});
      b.disabled=f===itemFlow(n);
      if(f) m.styleFlow(b,f); else m.styleWorkspace(b,space(n));
    }
    action(dialog,"Cancel",()=>dialog.close());
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();
  }
  function groupHeading(parent,f,count,owner=null){
    const group=el(parent,"div",null,"item-group");
    if(f) m.styleFlow(group,f); else m.styleWorkspace(group,m.activeSpace());
    const header=el(group,"strong",(owner?owner.name+" / ":"")+(f?.name??"Unassigned")+" · "+count);
    header.className="item-group-heading";
    return group;
  }
  function cards(){
    return m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs.filter(t=>!t.closing && t.isConnected)));
  }
  const label=t=>t.label||"New card";
  function persist(){
    incomingIndex=null;
    if (!persistent) return;
    if (m.saveNotes) m.saveNotes(all());
    else store.setCustomWindowValue(window,key,JSON.stringify(all()));
  }
  m.receiveNotes=list=>{
    incomingIndex=null;
    const previous=new Map(all().map(n=>[n.id,n]));
    records=list.map(n=>{
      const old=previous.get(n.id);
      if (!old) return n;
      if (editors.has(old) && (old.title!==n.title || old.body!==n.body || n.archived)) {
        // Retain an in-progress local draft when the same note is edited elsewhere.
        old.id=crypto.randomUUID();
        return n;
      }
      if(old.body!==n.body||old.title!==n.title)checkpoint(old,true);
      if(!n.archived){delete old.archived;delete old.removedAt;}
      if(!n.flow) delete old.flow;
      if(!n.canvasLinks) delete old.canvasLinks;
      index.delete(old);
      return Object.assign(old,n);
    });
    for(const active of editors.keys()) if(!records.includes(active)) records.push(active);
    dirty=true;
    edgeGraph=null;
  };
  function change(){
    persist();
    edgeGraph=null;
    dirty=true;
    m.refreshSidebar();
    m.redrawBoard();
  }
  m.canvasItems={all,local,space,cards,change,links,pointing,reference,trash,glyph,itemFlow,styleItem,assign,chooseFlow,groupHeading,
    savePositions:persist,
    editing:n=>editors.has(n),
    bodyChanged(n){index.delete(n);captions.delete(n);change();},
    save(){for(const n of all()) if(n.asset) index.delete(n);change();}};
  const linkPattern=/\x60([^\x60]+)\x60|\[([^\]\n]*)\]\(kivo:(note|card):([\w-]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~/g;
  // Only literal text has a one-to-one position in the Markdown source.
  // Generated link captions and embedded files deliberately have no mapping.
  const sourceOffsets=new WeakMap();
  // Gecko shares one document selection across all cards, including those
  // outside the viewport. Bound a drag to the reader where it started.
  let selectionY=null;
  function readerSelection(){
    const selection=window.getSelection();
    if(!selection?.anchorNode)return null;
    const anchor=selection.anchorNode;
    const root=(anchor.nodeType===Node.ELEMENT_NODE?anchor:anchor.parentElement)
      ?.closest(".canvas-note > .note-markdown:not([inert])");
    if(!root)return null;
    if(!root.contains(selection.focusNode)){
      const bounds=document.createRange();
      bounds.selectNodeContents(root);
      // Absolutely positioned neighbors can be in the opposite DOM order
      // from the drag. Prefer the physical edge crossed by the pointer.
      const rect=root.getBoundingClientRect();
      const before=selectionY!==null && (selectionY<rect.top || selectionY>rect.bottom)
        ? selectionY<rect.top : bounds.comparePoint(selection.focusNode,selection.focusOffset)<0;
      selection.extend(root,before?0:root.childNodes.length);
    }
    return root;
  }
  function trackSelection(e){selectionY=e.clientY;}
  function stopTracking(e){
    window.removeEventListener("pointermove",trackSelection,true);
    window.removeEventListener("pointerup",stopTracking,true);
    window.removeEventListener("pointercancel",stopTracking,true);
    if(e.type==="pointerup"){
      trackSelection(e);
      readerSelection();
    }
    selectionY=null;
  }
  function startTracking(e){
    if(e.button || e.target.closest("button,input"))return;
    e.currentTarget.focus({preventScroll:true});
    trackSelection(e);
    window.addEventListener("pointermove",trackSelection,true);
    window.addEventListener("pointerup",stopTracking,true);
    window.addEventListener("pointercancel",stopTracking,true);
  }
  document.addEventListener("selectionchange",readerSelection);
  document.addEventListener("copy",readerSelection,true);
  function copyText(text){
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text);
  }
  function readerShortcut(e){
    if(e.target!==e.currentTarget || !(e.ctrlKey||e.metaKey) || e.altKey || e.shiftKey)return;
    const key=e.key.toLowerCase(),selection=window.getSelection();
    if(key==="a")selection.selectAllChildren(e.currentTarget);
    else if(key==="c" && readerSelection()===e.currentTarget && !selection.isCollapsed)
      copyText(selection.toString());
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function readerRange(root,event,body,selection){
    const doc=root.ownerDocument;
    if(!selection.isCollapsed){
      if(selection.rangeCount!==1)return null;
      const r=selection.getRangeAt(0);
      if(!root.contains(r.commonAncestorContainer))return null;
      if(r.startContainer===root && !r.startOffset && r.endContainer===root &&
         r.endOffset===root.childNodes.length)return [0,body.length];
      const a=sourceOffsets.get(r.startContainer),b=sourceOffsets.get(r.endContainer);
      if(a===undefined||b===undefined)return null;
      let start=a+r.startOffset,end=Math.min(body.length,b+r.endOffset);
      // Keep partial inline formatting balanced, including a selection
      // spanning the closing and opening markers of two different runs.
      const left=r.startContainer.parentNode,right=r.endContainer.parentNode;
      const marker=node=>({strong:"**",em:"*",s:"~~",code:"`"}[node.localName]||"");
      if(left===right){
        if(!r.startOffset&&r.endOffset===r.endContainer.length){
          start-=marker(left).length;
          end+=marker(right).length;
        }
      }else{
        if(left.matches("pre")||right.matches("pre"))return null;
        const l=marker(left),h=marker(right);
        if(!r.startOffset)start-=l.length;
        if(r.endOffset===r.endContainer.length)end+=h.length;
        return [start,end,r.startOffset?l:"",r.endOffset===r.endContainer.length?"":h];
      }
      return [start,end];
    }
    if(!body)return [0,0];
    const pos=doc.caretPositionFromPoint(event.clientX,event.clientY);
    if(!pos||!root.contains(pos.offsetNode))return null;
    const base=sourceOffsets.get(pos.offsetNode);
    if(base===undefined)return null;
    const at=Math.min(body.length,base+pos.offset);
    return [at,at];
  }
  function clipboardText(doc){
    const tr=Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
    tr.init(null);
    tr.addDataFlavor("text/plain");
    const result={};
    Services.clipboard.getData(tr,Ci.nsIClipboard.kGlobalClipboard,doc.defaultView.browsingContext.currentWindowContext);
    tr.getTransferData("text/plain",result);
    return result.value.QueryInterface(Ci.nsISupportsString).data.replace(/\r\n?/g,"\n");
  }
  function readerMenu(event,n,root,body){
    if(event.altKey||root.inert||event.target.closest("button,input"))return;
    event.preventDefault();
    event.stopPropagation();
    const doc=root.ownerDocument,selection=doc.defaultView.getSelection();
    const inside=selection.rangeCount===1 && root.contains(selection.getRangeAt(0).commonAncestorContainer);
    const text=inside?selection.toString():"";
    const range=readerRange(root,event,body,selection);
    const current=()=>all().includes(n)&&!n.archived&&!editors.has(n);
    const ready=()=>range && root.isConnected && current() && n.body===body;
    const copy=()=>copyText(text);
    function replace(value){
      if(!ready())return;
      const [start,end,before="",after=""]=range;
      const next=body.slice(0,start)+before+value+after+body.slice(end);
      if(next===body)return;
      checkpoint(n,true);
      selection.removeAllRanges();
      n.body=next;
      m.canvasItems.bodyChanged(n);
      m.offerUndo("reader",count=>count===1?"Note edited":count+" note edits",[
        {name:title(n),restore(){
          if(!current()||n.body!==next)return false;
          checkpoint(n,true);
          n.body=body;
          m.canvasItems.bodyChanged(n);
          return true;
        }}
      ]);
    }
    const menu=doc.createXULElement("menupopup");
    menu.id="note-reader-menu";
    function item(label,enabled,command){
      const entry=doc.createXULElement("menuitem");
      entry.setAttribute("label",label);
      if(!enabled)entry.setAttribute("disabled","true");
      else entry.addEventListener("command",command);
      menu.append(entry);
    }
    item("Cut",text&&ready(),()=>{if(ready()){copy();replace("");}});
    item("Copy",text,copy);
    item("Paste",ready()&&Services.clipboard.hasDataMatchingFlavors(["text/plain"],Ci.nsIClipboard.kGlobalClipboard),()=>{
      if(!ready())return;
      let value;
      try{value=clipboardText(doc);}catch{return;}
      if(value)replace(value);
    });
    item("Delete",text&&ready(),()=>replace(""));
    menu.append(doc.createXULElement("menuseparator"));
    item("Select All",body,()=>{if(root.isConnected)selection.selectAllChildren(root);});
    doc.documentElement.append(menu);
    menu.addEventListener("popuphidden",()=>menu.remove(),{once:true});
    menu.openPopupAtScreen(event.screenX,event.screenY,true,event);
  }
  // Both the preview and backlink index use the same tokenizer, including code exclusions.
  function markdown(n,root=null,names=null){
    const refs=new Set();
    let code=false,pre,list,nextOffset=0;
    if (root) root.replaceChildren();
    let renderedBody=n.body;
    if(root&&!root.noteEditor)root.oncontextmenu=event=>readerMenu(event,n,root,renderedBody);
    for(const [row,line] of n.body.split("\n").entries()){
      const offset=nextOffset;
      nextOffset+=line.length+1;
      if (/^\x60{3}/.test(line)) {
        code=!code;
        if (root && code) pre=el(root,"pre");
        list=null;continue;
      }
      if(code){
        if(root){
          pre.append(line+"\n");
          sourceOffsets.set(pre.lastChild,offset);
        }
        continue;
      }
      const match=line.match(/^(#{1,3} |> |[-*] (?:\[[ xX]\] )?|\d+\. )/);
      const prefix=match?.[0]||"",text=line.slice(prefix.length);
      let block;
      if (root) {
        if (!line.trim()){list=null;continue;}
        if (/^[-*\d]/.test(prefix)){
          const tag=/^\d/.test(prefix)?"ol":"ul";
          if (list?.localName!==tag) list=el(root,tag);
          block=el(list,"li");
          if (prefix.includes("[")) {
            block.className="task";
            const check=el(block,"input");
            check.type="checkbox";
            check.checked=/[xX]/.test(prefix);
            check.setAttribute("aria-label",text||"Task");
            check.onchange=()=>{
              const {source,update}=root.noteEditor||{};
              const editing=!!source;
              const rows=(editing?source.value:n.body).split("\n");
              // A reader can lag behind an edit in another window.
              if(!editing&&(n.archived||editors.has(n)||n.body!==renderedBody||!/^[-*] \[[ xX]\] /.test(rows[row])||
                  rows[row].slice(5)!==line.slice(5))){
                check.checked=!check.checked;
                return;
              }
              rows[row]=rows[row].replace(/^([-*] \[)[ xX]\]/,(_,open)=>open+(check.checked?"x":" ")+"]");
              if(editing){
                const {selectionStart,selectionEnd,selectionDirection,scrollTop}=source;
                const at=rows.slice(0,row).reduce((pos,v)=>pos+v.length+1,0)+3;
                source.focus();
                source.setSelectionRange(at,at+1);
                if(!source.ownerDocument.execCommand("insertText",false,rows[row][3]))check.checked=!check.checked;
                source.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
                source.scrollTop=scrollTop;
              } else {
                checkpoint(n,true);
                n.body=rows.join("\n");
                renderedBody=n.body;
                persist();
              }
            };
          }
        } else {
          list=null;
          block=el(root,prefix.startsWith("#")?"h"+(prefix.length-1):prefix==="> "?"blockquote":"p");
        }
      }
      let last=0;
      for(const token of text.matchAll(linkPattern)){
        const [raw,mono,caption,type,id,bold,italic,strike]=token;
        if(type){
          refs.add(type+":"+id);
          names?.set(type+":"+id,caption);
        }
        if(!root) continue;
        const embed=type==="note" && text[token.index-1]==="!";
        block.append(text.slice(last,token.index-(embed?1:0)));
        sourceOffsets.set(block.lastChild,offset+prefix.length+last);
        if(type){
          const target=type==="note"?all().find(x=>x.id===id&&!x.archived):cards().find(t=>m.identity(t)===id);
          const link=action(block,target?(type==="note"?title(target):label(target)):caption,()=>{
            root.closest("#note-editor")?.close();
            if(type==="note") m.jumpNote(target);
            else m.jumpCard(target);
          },"note-link");
          link.disabled=!target;
          if(target?.asset && embed && !root.inert) m.files.embed(link,target);
          link.title=target?(type==="note"?"Go to note":"Go to card"):"Unavailable · archived or closed";
        } else {
          const span=el(block,mono?"code":bold?"strong":italic?"em":"s",mono||bold||italic||strike);
          sourceOffsets.set(span.firstChild,offset+prefix.length+token.index+(bold||strike?2:1));
        }
        last=token.index+raw.length;
      }
      if(root){
        block.append(text.slice(last));
        sourceOffsets.set(block.lastChild,offset+prefix.length+last);
      }
    }
    return refs;
  }
  const index=new WeakMap(),captions=new WeakMap();
  function links(n){
    if (!index.has(n)){
      const names=new Map();
      index.set(n,markdown(n,null,names));
      captions.set(n,names);
    }
    return index.get(n);
  }
  // A drawn connection is layout data, never an edit to the user's Markdown.
  // Keep one owner even when the drag starts at the web card.
  const drawnLinks=n=>Array.isArray(n.canvasLinks)?n.canvasLinks:[];
  m.linkNote=(from,to,removeKey=null)=>{
    if(from.localName)[from,to]=[to,from];
    const notes=m.noteBoxes(),graph=m.graph();
    if(from===to||!notes.includes(from)||!(to.localName?graph.cards:notes).includes(to))return false;
    if(removeKey){
      if(!drawnLinks(from).includes(removeKey))return false;
      from.canvasLinks=drawnLinks(from).filter(k=>k!==removeKey);
    }else{
      if(m.noteEdges(graph).some(e=>e.from===from&&e.to===to||e.from===to&&e.to===from))return false;
      const id=to.localName?"card:"+m.identity(to):"note:"+to.id;
      from.canvasLinks=[...drawnLinks(from),id];
    }
    change();
    return true;
  };
  // Keep Markdown references out of the browser's parent/child tree.
  let edgeGraph,edges;
  m.noteEdges=graph=>{
    if(edgeGraph===graph) return edges;
    const notes=m.noteBoxes(), byId=new Map(notes.map(n=>[n.id,n]));
    edges=[];
    const seen=new Set(),pairs=new Map();
    for(const from of notes) {
      const targets=new Set();
      pairs.set(from,targets);
      for(const key of links(from)){
        const [type,id]=key.split(":");
        const to=type==="note"?byId.get(id):graph.lookup.get(id);
        if(!to || to===from || targets.has(to)) continue;
        if(type==="note" && seen.has(to) && links(to).has("note:"+from.id)) continue;
        targets.add(to);
        edges.push({from,to,note:true});
      }
      seen.add(from);
    }
    // Authored references take precedence over a coincident drawn line.
    for(const from of notes)for(const key of drawnLinks(from)){
      if(typeof key!=="string"||!/^(note|card):[\w-]+$/.test(key))continue;
      const [type,id]=key.split(":");
      const to=type==="note"?byId.get(id):graph.lookup.get(id);
      if(!to||to===from||pairs.get(from).has(to)||pairs.get(to)?.has(from))continue;
      pairs.get(from).add(to);
      edges.push({from,to,directNote:key});
    }
    edgeGraph=graph;
    return edges;
  };
  function pointing(id){
    if(!m.ready) return [];
    if(!incomingIndex){
      incomingIndex=new Map();
      for(const n of all()) if(!n.archived) for(const key of links(n)){
        if(!incomingIndex.has(key)) incomingIndex.set(key,[]);
        incomingIndex.get(key).push(n);
      }
    }
    return incomingIndex.get(id)||[];
  }
  m.notesFor=t=>pointing("card:"+m.identity(t));
  m.noteResults=()=>all().filter(n=>!n.archived).map(n=>({title:title(n),detail:space(n).name,
    kind:n.asset?"File":"Note",run:()=>m.jumpNote(n),aliases:(n.asset?"file attachment ":"notes markdown ")+n.body.toLowerCase()}));
  function backlinks(parent,n){
    parent.replaceChildren();
    const incoming=pointing("note:"+n.id).filter(item=>item!==n);
    el(parent,"strong","Backlinks · "+incoming.length);
    for (const item of incoming) action(parent,title(item),()=>{
      parent.closest("#note-editor")?.close();
      m.jumpNote(item);
    },"note-link").title=space(item).name;
  }
  m.selectCanvasItem=n=>{selected=n;};
  m.jumpNote=n=>{
    m.library?.minimize();
    m.closeOverview();
    m.switchSpace(space(n));
    m.cardGroups.reveal(n);
    if(!m.find(gBrowser.selectedTab) && m.current()?.tabs.length) gBrowser.selectedTab=m.current().tabs[0];
    selected=n;
    const zoom=Math.max(m.minimumZoom,Math.min(1,(deck.clientWidth-40)/n.w,(deck.clientHeight-40)/n.h));
    m.restoreCamera({zoom,x:n.x+(n.w-deck.clientWidth/zoom)/2,y:n.y+(n.h-deck.clientHeight/zoom)/2});
    m.refreshSidebar();
  };
  m.newNote=(point=null,tab=null,flow=null,{floating=false,copy=null}={})=>{
    if(!floating)m.closeOverview();
    if(!flow&&tab)flow=m.find(tab);
    const view=m.camera(),boxes=m.board().concat(m.noteBoxes());
    const anchor=boxes.find(b=>b.t===m.representative(tab||gBrowser.selectedTab));
    const n={id:crypto.randomUUID(),space:m.activeSpace().id,flow:flow?.unassigned?null:flow?.id??null,title:"",
      body:tab?reference("card",m.identity(tab),label(tab))+"\n\n":"",
      x:Math.round(point?.x??(anchor?anchor.x+anchor.w+32:view.x+48)),
      y:Math.round(point?.y??anchor?.y??view.y+48),w:416,h:328};
    if(!point) {
      let hit;
      while((hit=boxes.find(b=>b.x<n.x+n.w && b.x+b.w>n.x && b.y<n.y+n.h && b.y+b.h>n.y))) n.y=hit.y+hit.h+32;
    }
    if(copy)Object.assign(n,{title:copy.title,body:copy.body,icon:copy.icon,space:copy.space,flow:copy.flow});
    all().push(n);
    change();
    if(floating)return n;
    m.jumpNote(n);
    m.editNote(n);
  };

  function reference(type,id,name){
    return "["+name.replace(/[\[\]\n]/g," ")+"](kivo:"+type+":"+id+")";
  }
  const icons={
    plus:"M12 5v14M5 12h14",
    arrow:"m9 6 6 6-6 6",
    edit:"M15 5l4 4M4 20l4-1L21 6l-4-4L4 15z",
    back:"M10 6l-6 6 6 6M4 12h10q6 0 6 7",
    page:"M3 4h18v16H3zM3 9h18",
    expand:"M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6",
    restore:"M10 4v6H4m16 0h-6V4M4 14h6v6m4 0v-6h6",
    preview:"M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    history:"M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l4 2",
    list:"m3 6 2 2 4-4M12 6h9M3 13l2 2 4-4m3 2h9M3 20h18",
    star:"m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
    idea:"M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM10 21h4",
    code:"m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
    book:"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
    flag:"M5 21V4q4-2 8 0t7 0v10q-4 2-7 0t-8 0",
    heart:"M12 21 3 12C-2 4 7 0 12 6c5-6 14-2 9 6z",
    note:"M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4"
  };
  function glyph(parent,key){
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    svg.classList.add("note-icon");
    const path=document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",icons[key]);
    svg.append(path);
    parent.append(svg);
  }
  const choices={note:"Document",list:"Checklist",star:"Star",idea:"Idea",code:"Code",book:"Book",flag:"Flag",heart:"Heart"};
  const iconFor=n=>Object.hasOwn(choices,n.icon)?n.icon:"note";
  m.canvasItems.noteIcon=(parent,n)=>glyph(parent,iconFor(n));
  function createEditor(host,parent,done){
    const floating=host!==window;
    let active;
    // Use short Markdown reference labels in the editor. The saved Markdown
    // always carries the stable destination, independent of this editing session.
    let destinations=[];
    function shortLink(type,id,name){
      const uri="kivo:"+type+":"+id;
      if (!destinations.includes(uri)) destinations.push(uri);
      return "["+name.replace(/[\[\]\n]/g," ")+"][ref"+(destinations.indexOf(uri)+1)+"]";
    }
    const dialog=el(parent,"dialog");
    dialog.id="note-editor";
    dialog.setAttribute("aria-label","Edit Markdown note");
    const head=el(dialog,"header");
    const pick=action(head,"",()=>showIcons(palette.hidden),"note-tool");
    const name=el(head,"input");
    const palette=el(dialog,"div",null,"note-palette");
    palette.hidden=true;
    palette.setAttribute("role","group");
    palette.setAttribute("aria-label","Note icon");
    pick.setAttribute("aria-expanded","false");
    function showIcons(open){
      palette.hidden=!open;
      pick.setAttribute("aria-expanded",String(open));
      if(open) palette.querySelector('[aria-pressed="true"]').focus();
    }
    function paintIcon(){
      const key=iconFor(active);
      pick.replaceChildren();
      glyph(pick,key);
      pick.setAttribute("aria-label",pick.title="Change icon · "+choices[key]);
      for(const b of palette.children)b.setAttribute("aria-pressed",String(b.dataset.icon===key));
    }
    for(const [key,label] of Object.entries(choices)){
      const b=action(palette,"",()=>{
        active.icon=key;
        if(floating)m.canvasItems.bodyChanged(active);else persist();
        paintIcon();
        showIcons(false);
        pick.focus();
      },"note-tool");
      b.dataset.icon=key;
      b.setAttribute("aria-label",b.title=label);
      glyph(b,key);
    }
    dialog.addEventListener("pointerdown",e=>{
      if(!pick.contains(e.target)&&!palette.contains(e.target))showIcons(false);
    });
    dialog.addEventListener("cancel",e=>{
      if(!palette.hidden){e.preventDefault();showIcons(false);pick.focus();}
    });
    name.placeholder="Untitled note";name.maxLength=160;name.setAttribute("aria-label","Note title");
    const archive=action(head,"Move to Trash",()=>{trash(active);dialog.close();});
    archive.title="Restore later from Trash";
    const size=action(head,"",()=>editorSize(!dialog.hasAttribute("data-full")),"note-tool note-size");
    function editorSize(full){
      dialog.toggleAttribute("data-full",full);
      size.setAttribute("aria-label",size.title=full?"Restore editor":"Maximize editor");
      size.replaceChildren();
      glyph(size,full?"restore":"expand");
    }
    editorSize(false);
    action(head,"Done",()=>dialog.close(),"note-done");
    const tools=el(dialog,"div",null,"note-toolbar");
    const body=el(dialog,"div",null,"note-columns");
    const source=el(body,"textarea");
    source.setAttribute("aria-label","Markdown");
    source.placeholder="Write in Markdown. Type / for blocks or @ to link a note or card.";
    const preview=el(body,"div",null,"note-markdown");
    const suggestions=el(dialog,"div",null,"note-suggestions");
    suggestions.hidden=true;
    const footer=el(dialog,"footer",null,"note-backlinks");
    let options=[],cursor=0,start=0,end=0;
    function update(render=true){
      if(!active||active.archived)return;
      checkpoint(active);
      active.title=name.value;
      active.body=source.value.replace(/\[([^\]\n]*)\]\[ref(\d+)\]/g,(raw,name,i)=>
        destinations[i-1]?"["+name+"]("+destinations[i-1]+")":raw);
      index.delete(active);
      if(floating)m.canvasItems.bodyChanged(active);else persist();
      if(render) markdown(active,preview);
    }
    function insert(text,offset=0){
      if(!active)return;
      checkpoint(active,true);
      source.focus();
      source.setSelectionRange(start,end);
      // Use the editor's undo stack, including in a detached Float window.
      suggestions.hidden=true;
      if(!host.document.execCommand("insertText",false,text))return;
      if(offset) source.selectionStart=source.selectionEnd=source.selectionEnd-offset;
      suggestions.hidden=true;
    }
    const blocks=[["Heading","# "],["Subheading","## "],["Bullet list","- "],["Numbered list","1. "],["Task","- [ ] "],["Quote","> "],["Code block","\x60\x60\x60\n\n\x60\x60\x60",4]];
    let keepSelection=false,appendReference=false;
    function insertLink(link){
      if(keepSelection&&start!==end){
        start=end;
        link=" "+link;
      }
      if(appendReference && start>0 && source.value[start-1]!=="\n")link="\n"+link;
      insert(link);
    }
    function suggest(kind,query,fromToolbar=false,append=false){
      keepSelection=fromToolbar;
      appendReference=append;
      options=[];
      const add=(text,detail,run)=>{
        if((text+" "+detail).toLowerCase().includes(query.toLowerCase())) options.push({text,detail,run});
      };
      if(kind==="/"){
        add("Link a note or card","@",()=>suggest("@","",fromToolbar));
        if(m.files) for(const embed of [false,true])
          add(embed?"Embed image or file":"Link a file","Attachments",()=>suggest(embed?"embed":"file","",fromToolbar));
        for(const [text,syntax,offset] of blocks) add(text,"Markdown",()=>{
          if(fromToolbar && start!==end){
            // Format the touched lines. Leave the following line alone when
            // the selection ends exactly at its first character.
            const value=source.value;
            start=value.slice(0,start).lastIndexOf("\n")+1;
            if(value[end-1]==="\n")end--;
            else {
              const next=value.indexOf("\n",end);
              end=next<0?value.length:next;
            }
            const selected=value.slice(start,end);
            if(offset)return insert(syntax.slice(0,-offset)+selected+syntax.slice(-offset));
            let number=0;
            return insert(selected.split("\n").map(line=>{
              if(!line.trim())return line;
              return (syntax==="1. "?++number+". ":syntax)+line;
            }).join("\n"));
          }
          const newline=start && source.value[start-1]!=="\n"?"\n":"";
          insert(newline+syntax,offset);
        });
      } else if(kind==="file" || kind==="embed"){
        for(const n of all()) if(n.asset && !n.archived)
          add(title(n),space(n).name,()=>insertLink((kind==="embed"?"!":"")+shortLink("note",n.id,title(n))));
      } else {
        for(const n of all()) if(n!==active&&!n.archived)
          add(title(n),(n.asset?"File":"Note")+" · "+space(n).name,()=>insertLink(shortLink("note",n.id,title(n))));
        for(const t of cards()) add(label(t),"Card · "+m.owner(m.find(t)).name+" / "+m.find(t).name,
          ()=>insertLink(shortLink("card",m.identity(t),label(t))));
      }
      suggestions.replaceChildren();
      cursor=0;
      for(const opt of options){
        const b=action(suggestions,"",opt.run);
        el(b,"span",opt.text);
        el(b,"small",opt.detail);
      }
      if(!options.length) el(suggestions,"small","No matches");
      suggestions.hidden=false;
      mark();
    }
    function mark(){
      for(const [i,b] of [...suggestions.children].entries()) b.toggleAttribute("data-current",i===cursor);
      suggestions.children[cursor]?.scrollIntoView({block:"nearest"});
    }
    source.onbeforeinput=e=>{
      if(active && (source.selectionEnd>source.selectionStart || ["insertFromPaste","insertFromDrop"].includes(e.inputType)))checkpoint(active,true);
    };
    source.oninput=e=>{
      update();
      const before=source.value.slice(0,source.selectionStart);
      const match=before.match(/(?:^|\s)([@/])([^@/\n]{0,60})$/);
      if(!match || e.isComposing || e.inputType==="insertFromPaste"){suggestions.hidden=true;return;}
      end=source.selectionStart;start=end-match[2].length-1;
      suggest(match[1],match[2]);
    };
    name.oninput=update;
    for(const [text,token] of [["Bold","**"],["Italic","*"],["Code","\x60"]]){
      action(tools,text,()=>{
        start=source.selectionStart;end=source.selectionEnd;
        insert(token+source.value.slice(start,end)+token,start===end?token.length:0);
      });
    }
    for(const [text,kind] of [["/ Insert","/"],["@ Link","@"]]) action(tools,text,()=>{
      start=source.selectionStart;end=source.selectionEnd;source.focus();suggest(kind,"",true);
    });
    el(tools,"small",persistent?"Autosaved in this profile":"Private window · temporary");
    function iconButton(key,label,run){
      const b=action(tools,"",run,"note-tool");
      b.setAttribute("aria-label",b.title=label);
      glyph(b,key);
      return b;
    }
    const togglePreview=iconButton("preview","Preview",()=>{
      preview.hidden=!preview.hidden;
      body.toggleAttribute("data-source-only",preview.hidden);
      togglePreview.setAttribute("aria-pressed",String(!preview.hidden));
      source.focus();
    });
    togglePreview.setAttribute("aria-pressed","true");
    let history;
    if(persistent)iconButton("history","History",async()=>{
      if(history||!active)return;
      const note=active;
      const box=history=el(dialog,"dialog",null,"note-history");
      box.setAttribute("aria-label","Note history");
      const top=el(box,"div",null,"history-bar");
      el(top,"strong","Note history");
      const back=action(top,"Back to editor",()=>box.close());
      const status=el(box,"small","Loading saved versions…");
      status.setAttribute("role","status");
      box.onclose=()=>{box.remove();if(history===box)history=null;};
      box.showModal();
      let rows;
      try{rows=await m.database.noteVersions(note.id);}
      catch{status.textContent="Couldn’t read saved versions. Your draft is unchanged.";return;}
      if(!box.open||active!==note)return;
      if(!rows.length){
        status.textContent="No earlier versions yet. Versions are saved as you edit and shared when Sync is on.";
        return;
      }
      status.textContent="Up to 30 recent versions. Sync includes recent history. Restoring saves your current draft first.";
      const select=el(box,"select");
      select.setAttribute("aria-label","Saved version");
      rows.forEach((row,i)=>el(select,"option",new Date(row.time).toLocaleString()+" · "+(row.title||"Untitled note")).value=i);
      const columns=el(box,"div",null,"history-compare");
      function column(label){
        const pane=el(columns,"section");
        el(pane,"small",label);
        return {heading:el(pane,"strong"),text:el(pane,"pre")};
      }
      const prior=column("Saved version \u00b7 Removed"),current=column("Current draft \u00b7 Added");
      const actions=el(box,"div",null,"history-bar");
      const copy=action(actions,"Save as new note",()=>{
        if(note!==active||note.archived)return;
        const row=rows[select.selectedIndex];
        m.newNote(null,null,null,{floating:true,copy:{...row,space:note.space,flow:note.flow,
          icon:iconFor(note),title:((row.title||"Untitled note")+" (copy)").slice(0,160)}});
        status.textContent="Saved a separate note on the canvas.";
        copy.disabled=true;
      });
      const restore=action(actions,"Restore version",async()=>{
        if(note!==active||note.archived)return;
        const row=rows[select.selectedIndex];
        restore.disabled=copy.disabled=select.disabled=back.disabled=true;
        const draft={id:note.id,title:note.title,body:note.body};
        try{
          await m.database.rememberNote(draft.id,draft.title,draft.body);
          if(!box.open||active!==note||note.archived)return;
          if(note.id!==draft.id||note.title!==draft.title||note.body!==draft.body){
            status.textContent="The draft changed. Reopen history to compare again.";
            return;
          }
          note.title=row.title;
          note.body=row.body;
          index.delete(note);
          captions.delete(note);
          loadDraft(note);
          change();
          box.close();
        }catch{status.textContent="Couldn’t restore this version. Check local storage and try again.";}
        finally{back.disabled=false;}
      },"note-done");
      select.onchange=()=>{
        const row=rows[select.selectedIndex];
        prior.heading.textContent=row.title||"Untitled note";
        current.heading.textContent=title(note);
        prior.text.textContent=row.body;
        current.text.textContent=note.body;
        m.highlightNoteChanges([prior.heading,current.heading],prior.heading.textContent,current.heading.textContent);
        m.highlightNoteChanges([prior.text,current.text],row.body,note.body);
        prior.text.scrollTop=current.text.scrollTop=0;
        copy.disabled=false;
        restore.disabled=row.title===note.title&&row.body===note.body;
      };
      select.onchange();
    });
    dialog.addEventListener("pointerdown",e=>{if(!suggestions.contains(e.target)) suggestions.hidden=true;});
    (floating?dialog:host).addEventListener("keydown",e=>{
      if(!dialog.open) return;
      e.stopImmediatePropagation();
      if(history?.open){
        if(e.key==="Escape"){e.preventDefault();history.close();}
        return;
      }
      if(e.isComposing) return;
      if(!suggestions.hidden){
        if(e.key==="Escape"){e.preventDefault();suggestions.hidden=true;return;}
        if(options.length && ["ArrowDown","ArrowUp","Enter"].includes(e.key)){
          e.preventDefault();
          if(e.key==="Enter") options[cursor].run();
          else {cursor=(cursor+options.length+(e.key==="ArrowDown"?1:-1))%options.length;mark();}
          return;
        }
        if(["Tab","ArrowLeft","ArrowRight","Home","End"].includes(e.key)) suggestions.hidden=true;
      }
      if(e.key==="Enter" && e.target===source && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
         source.selectionStart===source.selectionEnd){
        const pos=source.selectionStart,before=source.value.slice(0,pos);
        const line=before.slice(before.lastIndexOf("\n")+1);
        const task=line.match(/^([*-] )\[[ xX]\] /);
        if(task && (before.match(/^\x60{3}/gm)||[]).length%2===0){
          e.preventDefault();
          const empty=!line.slice(task[0].length).trim() && /^(?:\n|$)/.test(source.value.slice(pos));
          if(empty) source.selectionStart=pos-line.length;
          const text=empty?"":"\n"+task[1]+"[ ] ";
          if(!host.document.execCommand(empty?"delete":"insertText",false,text)){
            source.setRangeText(text,source.selectionStart,pos,"end");
            update();
          }
          return;
        }
      }
      if(e.ctrlKey && ["s","w","Enter"].includes(e.key)){e.preventDefault();dialog.close();}
    },true);
    preview.noteEditor={source,update};
    function release(){
      if(!active)return;
      history?.close();
      checkpoints.delete(active);
      editors.delete(active);
      suggestions.hidden=true;
      if(active.archived) selected=null;
      active=null;
      change();
    };
    dialog.onclose=()=>{
      if(!active)return;
      release();
      done?.();
    };
    function edit(n,{link=false}={}){
      if(n.asset) return m.files.open(n);
      if(dialog.open || n.archived) return;
      if(editors.has(n)){editors.get(n).focus();return;}
      if(active)release();
      editors.set(n,host);
      styleItem(dialog,n);
      active=n;
      checkpoints.delete(n);
      showIcons(false);
      loadDraft(n);
      if(floating)dialog.show();else dialog.showModal();
      if(link){
        start=end=source.value.length;
        source.focus();
        source.setSelectionRange(start,end);
        suggest("@","",true,true);
      }else (n.title?source:name).focus();
    }
    function loadDraft(n){
      paintIcon();
      name.value=n.title;
      destinations=[];
      source.value=n.body.replace(/\[([^\]\n]*)\]\(kivo:(note|card):([\w-]+)\)/g,(_,caption,type,id)=>{
        const other=type==="note"?all().find(item=>item.id===id):cards().find(t=>m.identity(t)===id);
        return shortLink(type,id,other?(type==="note"?title(other):label(other)):caption);
      });
      markdown(n,preview);
      backlinks(footer,n);
    }
    return {edit,release};
  }
  m.editNote=createEditor(window,document.documentElement).edit;
  m.canvasItems.renderNote=(n,root)=>{
    styleItem(root,n);
    markdown(n,root);
  };
  m.canvasItems.floatEditor=(host,parent,n,done)=>{
    const editor=createEditor(host,parent,done);
    editor.edit(n);
    return editor.release;
  };

  const expanded=new WeakSet();
  const day=86400000,retentionKey="cardbrowser.trashDays";
  const retention=()=>Services.prefs.getIntPref(retentionKey,30);
  function offerRestore(n){
    const {id,removedAt}=n;
    m.offerUndo("trash",count=>count===1?"Item moved to Trash":count+" items moved to Trash",[
      {name:title(n),restore(){
        const current=all().find(item=>item.id===id);
        if(!current?.archived||current.removedAt!==removedAt||editors.has(current))return false;
        delete current.archived;
        delete current.removedAt;
        change();
        return true;
      }}
    ]);
  }
  function trash(n){
    if(n.archived)return;
    n.archived=true;
    n.removedAt=Date.now();
    offerRestore(n);
    if(selected===n) selected=null;
    if(!editors.has(n)) change();
  }
  // Preserve the full chain of references reachable from a live item.
  function protectedItems(){
    const byKey=new Map(all().map(n=>["note:"+n.id,n]));
    const keep=new Set(all().filter(n=>!n.archived));
    for(const n of keep) for(const key of links(n)){
      const target=byKey.get(key);
      if(target) keep.add(target);
    }
    return keep;
  }
  function purge(candidates){
    const keep=protectedItems();
    const remove=new Set(candidates.filter(n=>n.archived && !editors.has(n) && !keep.has(n)));
    if(!remove.size) return;
    if(persistent)for(const n of remove)if(!n.asset)m.database.forgetNote(n.id).catch(()=>{});
    records=all().filter(n=>!remove.has(n));
    change();
  }
  m.canvasItems.bulk=(items,operation,owners=[m.activeSpace()])=>{
    const current=new Set(all().filter(n=>owners.includes(space(n))));
    const valid=items.filter(n=>current.has(n) && !editors.has(n));
    if(operation==="purge")return purge(valid);
    for(const n of valid){
      if(operation==="restore"){delete n.archived;delete n.removedAt;}
      else if(!n.archived){
        n.archived=true;n.removedAt=Date.now();
        offerRestore(n);
        if(selected===n)selected=null;
      }
    }
    change();
  };
  m.collectTrash=()=>{
    if(!persistent || !m.storageReady || m.storageError || m.database.error || m.applyingStorage) return;
    const now=Date.now(),days=retention(),expired=[];
    let migrated=false;
    for(const n of all()) if(n.archived){
      if(!Number.isSafeInteger(n.removedAt) || n.removedAt<=0){
        n.removedAt=now;migrated=true;
      }
      if(days>0 && now-n.removedAt>=days*day) expired.push(n);
    }
    if(migrated) change();
    if(expired.length) purge(expired);
    if(notesTab==="trash") m.refreshSidebar();
  };
  if(persistent){
    const timer=setInterval(m.collectTrash,3600000);
    const refresh=()=>queueMicrotask(m.collectTrash);
    Services.prefs.addObserver(retentionKey,refresh);
    window.addEventListener("unload",()=>{
      clearInterval(timer);Services.prefs.removeObserver(retentionKey,refresh);
    },{once:true});
  }
  function showTrash(sidebar,owners){
    const list=all().filter(n=>n.archived && owners.includes(space(n))).sort((a,b)=>b.removedAt-a.removedAt);
    const keep=protectedItems(),days=retention();
    const panel=el(sidebar,"div",null,"trash-list");
    const head=el(panel,"div",null,"trash-head");
    el(head,"strong","Trash · "+list.length);
    const discard=entries=>{
      const eligible=entries.filter(n=>!keep.has(n));
      if(eligible.length)m.library.confirmPurge(eligible);
    };
    action(head,"Empty Trash",()=>discard(list)).disabled=!list.some(n=>!keep.has(n));
    el(panel,"p",days?"Unlinked items are deleted after "+days+" days.":"Automatic deletion is off.","note-empty");
    if(!list.length) el(panel,"p","No notes or files in Trash.","note-empty");
    for(const n of list){
      const row=el(panel,"div",null,"trash-row");row.libraryItem=n;
      const info=el(row,"div",null,"trash-info");
      glyph(info,n.asset?"page":iconFor(n));
      const name=el(info,"strong",title(n));name.title=title(n);
      const left=Math.ceil((n.removedAt-Date.now())/day+days);
      const status=keep.has(n)?"Protected by a link":!days?"Kept indefinitely":
        left>0?left+" day"+(left===1?"":"s")+" left":"Pending cleanup";
      el(row,"small",(owners.length>1?space(n).name+" · ":"")+(n.asset?"File":"Note")+" · "+status).title=new Date(n.removedAt).toLocaleString();
      const actions=el(row,"div",null,"trash-actions");
      action(actions,"Restore",()=>{
        delete n.archived;delete n.removedAt;
        change();m.jumpNote(n);
      },"trash-restore").setAttribute("aria-label","Restore "+title(n));
      if(n.asset) action(actions,"Preview",()=>m.files.open(n));
      const del=action(actions,"Delete",()=>discard([n]),"trash-delete");
      del.disabled=keep.has(n);
      del.title=del.disabled?"Remove links to this item before deleting it":"Delete permanently";
    }
  }
  m.noteSidebar=(sidebar,section,owners=[m.activeSpace()])=>{
    if(section) notesTab=section;
    else {
    const nav=el(sidebar,"div",null,"note-tabs");
    for(const [text,value] of [["Cards",false],["Notes",true],...(m.files?[["Files","files"]]:[]),["Trash","trash"]]){
      const b=action(nav,text,()=>{
        notesTab=value;
        sidebar.scrollTop=0;
        m.refreshSidebar();
      });
      b.setAttribute("aria-pressed",String(notesTab===value));
    }
    }
    if(!notesTab) return true;
    if(notesTab==="files"){m.files.sidebar(sidebar,owners);return false;}
    if(notesTab==="trash"){showTrash(sidebar,owners);return false;}
    const visible=all().filter(n=>owners.includes(space(n)) && !n.asset && !n.archived);
    const create=action(sidebar,"",()=>{if(owners.length===1)m.switchSpace(owners[0]);m.newNote();},"new-note");
    glyph(create,"plus");
    el(create,"span","New note");
    if(!visible.length) el(sidebar,"p","Create a note and type @ to link a note or card.","note-empty");

    const targets=new Map(),incoming=new Map();
    for(const n of all()){
      targets.set("note:"+n.id,n);
      if(n.archived) continue;
      for(const key of links(n)){
        if(!key.startsWith("note:") || key==="note:"+n.id) continue;
        if(!incoming.has(key)) incoming.set(key,[]);
        incoming.get(key).push(n);
      }
    }
    for(const t of cards()) targets.set("card:"+m.identity(t),t);
    const count=(n,word)=>n+" "+word+(n===1?"":"s");
    for(const owner of owners)for(const flow of owner.flows){
      const members=visible.filter(n=>itemFlow(n)===flow);
      if(!members.length) continue;
      const group=groupHeading(sidebar,flow,members.length,owners.length>1?owner:null);
      for(const n of members){
      // Keep archived references in the Markdown so restoring a note revives its links.
      const refs=[...links(n)].filter(key=>!targets.get(key)?.archived);
      const back=incoming.get("note:"+n.id)||[];
      const branch=el(group,"div",null,"note-branch");
      const row=el(branch,"div",null,"note-row");row.libraryItem=n;
      const jump=action(row,"",()=>m.jumpNote(n),"note-jump");
      jump.title=title(n);
      jump.setAttribute("aria-current",String(selected===n));
      el(jump,"strong",title(n));
      el(jump,"small",[refs.length && count(refs.length,"link"),back.length && count(back.length,"backlink")].filter(Boolean).join(" · ")||"No links");
      const edit=action(row,"",()=>{m.jumpNote(n);m.editNote(n);},"note-edit");
      glyph(edit,"edit");
      edit.setAttribute("aria-label",edit.title="Edit "+title(n));
      if(!refs.length && !back.length) continue;
      const children=el(branch,"div",null,"note-children");
      const toggle=action(row,"",()=>show(!expanded.has(n)),"note-toggle");
      row.prepend(toggle);
      glyph(toggle,"arrow");
      function destination(key,other,reverse){
        const page=key.startsWith("card:");
        const unavailable=!other;
        const caption=other?(page?label(other):title(other)):captions.get(n)?.get(key)||"Closed card";
        const b=action(children,"",()=>page?m.jumpCard(other):m.jumpNote(other),"note-destination");
        b.disabled=unavailable;
        const kind=reverse?"Backlink":page?"Card":"Note";
        const context=unavailable?"Unavailable":page?m.owner(m.find(other)).name+" / "+m.find(other).name:space(other).name;
        b.title=kind+" · "+caption+" · "+context;
        b.setAttribute("aria-label",b.title);
        if(page && other?.getAttribute("image")) el(b,"img").src=other.getAttribute("image");
        else glyph(b,reverse?"back":page?"page":"note");
        el(b,"span",caption);
        if(unavailable) el(b,"small",context);
      }
      function show(open){
        if(open) expanded.add(n); else expanded.delete(n);
        toggle.setAttribute("aria-expanded",String(open));
        toggle.setAttribute("aria-label",toggle.title=(open?"Collapse":"Expand")+" links for "+title(n));
        children.hidden=!open;
        if(!open || children.childElementCount) return;
        // One hop keeps mutual links finite. Every note has its own branch.
        if(refs.length) el(children,"strong","Links");
        for(const key of refs) destination(key,targets.get(key),false);
        if(back.length) el(children,"strong","Backlinks");
        for(const source of back) destination("note:"+source.id,source,true);
      }
      show(expanded.has(n));
      }
    }
    return false;
  };
  const layer=el(surface,"div");
  layer.id="canvas-notes";
  const plane=el(layer,"div");
  let dirty=true,lastSpace;
  window.addEventListener("CardFlowsChanged",()=>{dirty=true;});
  m.panNotes=offset=>{if(!layer.hidden) plane.style.translate=offset;};
  let moved=false;
  m.dragBounds=(original,n,view,targets,resize,dx,dy,mx,my,p,minWidth=260,minHeight=180)=>{
    function axis(key,size,delta,min,direction){
      if(resize && !direction) return [original[size],null];
      const sign=direction||1;
      const fixed=original[key]+(sign<0?original[size]:0);
      const v=original[resize?size:key]+sign*delta/view.zoom;
      const bound=value=>Math.max(resize?min:-Infinity,Math.round(value));
      if(p.shiftKey || !Services.prefs.getBoolPref("cardbrowser.gridSnap",true)) return [bound(v),null];
      let best=7/view.zoom,result=Math.round(v/32)*32,guide=null;
      for(const other of targets){
        for(const edge of [other[key],other[key]+other[size]]){
          for(const offset of resize?[fixed]:[0,original[size]]){
            const candidate=sign*(edge-offset);
            const distance=Math.abs(candidate-v);
            if(distance<best && (!resize || candidate>=min)){
              best=distance;result=candidate;guide=edge;
            }
          }
        }
      }
      return [bound(result),guide];
    }
    const ratio=n.asset?.ratio,bar=n.frameless?0:44;

    let [x,gx]=axis("x","w",mx,ratio?160:minWidth,dx);
    let [y,gy]=axis("y","h",my,ratio?Math.round(160/ratio)+bar:minHeight,dy);
    if(resize){
      if(ratio){
        // Keep the opposite corner fixed, or the opposite edge's midpoint.
        if(!dx || (dy && Math.abs(my)>Math.abs(mx))){
          x=Math.max(160,Math.round((y-bar)*ratio));
          gx=null;
        } else gy=null;
        y=Math.round(x/ratio)+bar;
      }
      return {w:x,h:y,gx,gy,
      x:original.x+Math.round((original.w-x)*(1-dx)/2),
      y:original.y+Math.round((original.h-y)*(1-dy)/2)};
    }
    return {x,y,gx,gy};
  };
  m.resizeHandles=(node,title,bind)=>{
    for(const side of ["n","ne","e","se","s","sw","w","nw"]){
      const grip=el(node,"div",null,"note-grip");
      grip.dataset.side=side;
      grip.title=title;
      bind(grip,side);
    }
  };
  function resizeHandles(node,n){
    m.resizeHandles(node,n.asset?"Resize file":"Resize note",(grip,side)=>gesture(grip,n,side));
  }
  function gesture(handle,n,side=""){
    const resize=!!side;
    const dx=side.includes("w")?-1:side.includes("e")?1:0;
    const dy=side.includes("n")?-1:side.includes("s")?1:0;
    handle.onpointerdown=e=>{
      // In overview the excerpt is inert. Once readable, leave its text and links alone.
      if(!resize&&!n.asset&&!plane.hasAttribute("data-overview")&&!e.target.closest("header"))return;
      if(handle.closest("[data-full]") || e.button || !e.isPrimary || e.altKey || e.target.closest("button,audio,video") || m.dragging()) return;
      e.preventDefault();e.stopPropagation();
      moved=false;
      const view=m.camera(),original={x:n.x,y:n.y,w:n.w,h:n.h};
      const targets=m.board().filter(b=>!m.cardGroups.hidden(b.t)).concat(m.noteBoxes().filter(b=>b!==n&&!m.cardGroups.hidden(b)),m.cardGroups.frames.filter(r=>r.g!==m.cardGroups.groupOf(n)));
      handle.setPointerCapture(e.pointerId);
      selected=n;
      m.movingNote=true;
      const move=p=>{
        if(p.pointerId!==e.pointerId) return;
        if(!moved && Math.hypot(p.clientX-e.clientX,p.clientY-e.clientY)<4) return;
        moved=true;
        if(!resize)m.cardGroups.hover(p,[{t:n}]);
        const {gx,gy,...bounds}=m.dragBounds(original,n,view,targets,resize,dx,dy,p.clientX-e.clientX,p.clientY-e.clientY,p);
        Object.assign(n,bounds);
        m.resizeGuides(view,gx,gy);
        m.redrawBoard();
      };
      function finish(event){
        if(event.type==="keydown" && event.key!=="Escape") return;
        if(event.type==="keydown"){event.preventDefault();event.stopImmediatePropagation();}
        handle.onpointermove=handle.onpointerup=handle.onlostpointercapture=null;
        window.removeEventListener("keydown",finish,true);
        if(handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
        if(event.type!=="pointerup")Object.assign(n,original);
        if(!resize&&moved){
          const position={x:n.x,y:n.y};
          Object.assign(n,original);
          if(event.type==="pointerup"){
            const card={t:n,item:true,w:n.w,h:n.h};
            m.cardGroups.hover(event,[card]);
            if(!m.cardGroups.drop([card],event,false,[{...card,...position}]))Object.assign(n,position);
          }else m.cardGroups.drop(null);
        }
        m.movingNote=false;
        m.resizeGuides(null);
        persist();
        m.redrawBoard();
      }
      handle.onpointermove=move;
      handle.onpointerup=handle.onlostpointercapture=finish;
      window.addEventListener("keydown",finish,true);
    };
  }
  m.noteCommands=n=>n.asset?m.files.commands(n):[
    ["Edit note",()=>m.editNote(n)],
    ["Link to note or card…",()=>m.editNote(n,{link:true})],
    ["Open in new Float window",()=>m.floatItem(n)],
    ["Move to group...",()=>m.cardGroups.membership(n,deck)],
    ["Focus on canvas",()=>m.jumpNote(n)],
    ["Move to flow…",()=>chooseFlow(n)],
    ["Duplicate note",()=>{
      const copy={...n,id:crypto.randomUUID(),title:title(n)+" (copy)",x:n.x+n.w+32};
      all().push(copy);
      change();
      m.jumpNote(copy);
    }],
    ["Move to Trash",()=>trash(n)]
  ];
  function tile(n){
    const node=el(plane,"article",null,"canvas-note");
    node.note=n;
    node.title=title(n);
    if(n.asset) {
      m.files.tile(node,n);
      gesture(node,n);
      resizeHandles(node,n);
      node.onclick=e=>{if(!moved && !e.target.closest("button,.note-grip,audio,video") && plane.hasAttribute("data-overview")) m.jumpNote(n);};
      return node;
    }
    const bar=el(node,"header");
    glyph(bar,iconFor(n));
    el(bar,"strong",title(n));
    action(bar,"Edit",()=>m.editNote(n));
    const flow=action(bar,"Flow",()=>chooseFlow(n));
    flow.title="Move to flow · "+(itemFlow(n)?.name??"Unassigned");
    flow.setAttribute("aria-label",flow.title);
    action(bar,"Float",()=>m.floatItem(n));
    gesture(node,n);
    const content=el(node,"div",null,"note-markdown");
    // Keep keyboard copy in the reader instead of the last active webpage.
    content.tabIndex=-1;
    content.onpointerdown=startTracking;
    content.onkeydown=readerShortcut;
    markdown(n,content);
    node.onclick=e=>{
      if(!moved && !e.target.closest("button,.note-grip") && plane.hasAttribute("data-overview")) m.jumpNote(n);
    };
    node.ondblclick=e=>{if(!e.target.closest("button,input,.note-grip"))m.editNote(n);};
    backlinks(el(node,"footer",null,"note-backlinks"),n);
    resizeHandles(node,n);
    return node;
  }

  function rebuildTiles(){
    // Preserve players, decoder state and image URLs across unrelated edits.
    // Keep the canvas stacking order even when an earlier item is restored.
    const notes=m.noteBoxes(),pending=new Set(notes),retained=new Map();
    for(const old of [...plane.children]){
      if(pending.has(old.note) && old.refreshFile?.()){
        retained.set(old.note,old);
      }else old.remove();
    }
    let next=plane.firstElementChild;
    for(const n of notes){
      const node=retained.get(n) || tile(n);
      if(node!==next && next) plane.moveBefore(node,next);
      next=node.nextElementSibling;
    }
  }
  function renderMediaControls(node, note, view, inset) {
    const frame = mediaFrame(note, view.zoom, inset);
    node.toggleAttribute("data-small-media", frame.small);
    node.toggleAttribute("data-file-tools", frame.tools);
    node.style.setProperty("--file-bar", frame.bar / view.zoom + "px");
    node.style.setProperty("--file-label", frame.label / view.zoom + "px");
    if (!node.hasAttribute("data-playing")) return;

    const viewport = { width: deck.clientWidth, height: deck.clientHeight };
    const player = playerLayout(note, view, viewport, frame.bar, node.hasAttribute("data-gif"));
    node.toggleAttribute("data-compact-player", player.compact);
    node.dataset.controls = player.position;
    node.style.setProperty("--bar-width", player.width + "px");
    node.style.setProperty("--bar-shift", player.shift / view.zoom + "px");
    node.style.setProperty("--bar-bottom", 8 / view.zoom + "px");
  }

  m.drawNotes=(view,focus)=>{
    if(!view && !layer.hidden) m.files?.pauseCanvas();
    layer.hidden=!view;
    if(!view) return;
    m.styleWorkspace(plane,m.activeSpace());
    const full=focus?.maximized;
    const mode = m.webPanels.noteMode(view.zoom, full);
    const overview = mode !== "readable";
    plane.toggleAttribute("data-overview",overview);
    plane.toggleAttribute("data-map",!m.webPanels.liveAt(view.zoom));
    plane.toggleAttribute("data-full",!!full);
    plane.style.setProperty("--note-border",Math.ceil(1/view.zoom)+"px");
    plane.style.setProperty("--media-scale",1/view.zoom);
    plane.style.setProperty("--note-focus",Math.ceil(2/view.zoom)+"px");
    if(!m.movingNote && (dirty || lastSpace!==m.activeSpace())){
      lastSpace=m.activeSpace();dirty=false;
      rebuildTiles();
    }
    plane.style.removeProperty("translate");
    plane.style.transform="translate("+(-view.x*view.zoom)+"px,"+(-view.y*view.zoom)+"px) scale("+view.zoom+")";
    for(const node of plane.children){
      const n=node.note;
      node.toggleAttribute("data-group-hidden",!full&&m.cardGroups.hidden(n));
      if(overview){
        const w=n.w*view.zoom,h=n.h*view.zoom;
        node.toggleAttribute("data-short",h<58);
        node.toggleAttribute("data-tiny",h<36||w<38);
        node.style.setProperty("--note-title-size",(h<58||w<96?11:12)/view.zoom+"px");
      }
      if(!n.asset){
        const width=(n.w-m.gap)*view.zoom;
        const detail = mode === "excerpt" && (!!n.body?.trim()||width>=160);
        node.toggleAttribute("data-excerpt",detail);
        node.toggleAttribute("data-narrow",width<300);
        node.querySelector(".note-markdown").inert=overview;
      }
      const fitted=full && focus.item===n;
      node.toggleAttribute("data-full",!!fitted);
      if(fitted){
        Object.assign(node.style,{left:view.x+"px",top:view.y+"px",width:deck.clientWidth+"px",height:deck.clientHeight+"px"});
        continue;
      }
      const inset = Math.floor(m.gap / 2);
      if (n.asset) renderMediaControls(node, n, view, inset);
      styleItem(node,n);
      node.toggleAttribute("data-picked",m.itemPicked(n));
      node.toggleAttribute("data-current",selected===n);
      // Match the transparent border inside each web card's layout box.
      // Keep stored geometry, snap coordinates and the full-page view intact.
      Object.assign(node.style,{left:(n.x+inset)+"px",top:(n.y+inset)+"px",
        width:(n.w-2*inset)+"px",height:(n.h-2*inset)+"px"});
    }
  };
})();


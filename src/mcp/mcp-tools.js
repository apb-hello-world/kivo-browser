// Browser-side tool registry. Only return explicitly projected values, never Kivo
// model objects, page contents, credentials, raw disk paths or browser handles.
(()=>{
  const m=window.CardFlows,items=m.canvasItems;
  const registry=new Map();
  // Per-window labels, never page-supplied IDs or saved ownership. "owner"
  // is a fresh opaque object each time a bridge client connects.
  const temporary=new WeakMap();
  function keep(...tabs){
    let changed=false;
    for(const t of tabs)if(temporary.delete(t))changed=true;
    if(changed)m.refreshSidebar();
  }
  gBrowser.tabContainer.addEventListener("TabSelect",e=>keep(e.target));
  function temporaryGroup(t,graph){
    const entry=temporary.get(t);
    if(!entry)return null;
    if(t===gBrowser.selectedTab||m.isPinned(t)||m.group(t)||m.cardGroups.groupOf(t)||
       m.find(t)!==entry.flow||graph.incident(t).length||m.noteEdges(graph).some(e=>e.to===t)){
      temporary.delete(t);
      return null;
    }
    return entry;
  }
  function protectCard(t){
    const entry=temporary.get(t);
    if(entry)entry.edited=true;
  }
  class Refused extends Error {}
  function check(ok,msg="Item unavailable in the authorized scope."){if(!ok)throw new Refused(msg);}
  const str=maxLength=>({type:"string",maxLength});
  const id=str(100),name=str(160),body=str(64000),flag={type:"boolean"};
  const number=(minimum,maximum)=>({type:"integer",minimum,maximum});
  const pos=number(-1000000,1000000),size=number(100,6000);
  const object=(properties,required)=>({type:"object",properties,required,additionalProperties:false});
  function validate(value,s,depth=0){
    const bad="Invalid arguments. Check the tool schema.";
    if(s.type==="object"){
      check(value&&typeof value==="object"&&!Array.isArray(value),bad);
      for(const k of s.required)check(Object.hasOwn(value,k),bad);
      for(const [k,v] of Object.entries(value)){
        check(Object.hasOwn(s.properties,k),bad);
        validate(v,s.properties[k],depth+1);
      }
    }else if(s.type==="array"){
      check(Array.isArray(value)&&value.length&&value.length<=s.maxItems,bad);
      value.forEach(v=>validate(v,s.items,depth+1));
    }else if(s.type==="integer")check(Number.isInteger(value)&&value>=s.minimum&&value<=s.maximum,bad);
    else if(s.type==="string")check(typeof value==="string"&&value.length<=s.maxLength&&!value.includes("\0"),bad);
    else check(typeof value==="boolean",bad);
  }
  function tool(key,permission,description,props,required,execute){
    registry.set(key,{permission,execute,schema:{name:key,description,inputSchema:object(props,required)}});
  }
  function context(grant,valid,owner){
    check(valid()&&m.ready&&m.storageReady&&!m.storageError&&!m.applyingStorage&&!window.closed,"Kivo unavailable or connection paused.");
    const w=m.spaces.find(x=>x.id===grant.space);
    check(w);
    const flows=w.flows.filter(f=>grant.whole||grant.flows.includes(f.id));
    const flow=key=>{const f=flows.find(x=>x.id===key);check(f);return f;};
    const cards=flows.flatMap(f=>f.tabs).filter(t=>t.isConnected&&!t.closing&&!t.kivoTemporary&&!m.mcpSites.hidden(grant,t));
    const notes=items.all().filter(n=>!n.archived&&n.space===w.id&&flows.some(f=>n.flow?n.flow===f.id:f.unassigned));
    const card=key=>{const t=cards.find(t=>m.identity(t)===key);check(t);return t;};
    const note=key=>{const n=notes.find(n=>n.id===key);check(n);return n;};
    const find=key=>notes.find(n=>n.id===key)||card(key);
    const active=()=>check(w===m.activeSpace(),"Open the authorized workspace in Kivo first.");
    return {w,flows,flow,cards,card,notes,note,find,active,refresh:()=>context(grant,valid,owner),grant,owner};
  }
  // Report the same set of cards as list_cards, including for flow edits.
  function brief(f,visible){
    return {id:f.id,name:f.name,accent:m.flowAccent(f),cards:f.tabs.filter(t=>visible.has(t)).length};
  }
  const info=n=>({id:n.id,title:m.noteTitle(n),flowId:items.itemFlow(n)?.id,kind:n.asset?"file":"note",bytes:n.asset?.size});
  function web(text){
    let u;try{u=new URL(text);}catch{}
    check(u&&["https:","http:"].includes(u.protocol)&&!u.username&&!u.password,"Use HTTP or HTTPS without embedded credentials.");
    return u;
  }
  function page(t){
    let origin=null;
    try{origin=web(t.linkedBrowser.currentURI.spec).origin;}catch{}
    return {id:m.identity(t),title:t.label,flowId:m.find(t).id,origin,pinned:m.isPinned(t),sleeping:t.hasAttribute("pending")};
  }
  function clean(text){check(text.trim()&&!/[\r\n]/.test(text),"Enter a single-line name.");return text.trim();}
  function editable(n){check(!items.editing(n),"Finish editing the note in Kivo first.");}
  const flowId=id;
  tool("list_workspaces","view","List granted workspaces.",{},[],({w})=>[{id:w.id,name:w.name}]);
  tool("list_flows","view","List the flows granted to this connection.",{},[],c=>{
    const visible=new Set(c.cards);
    return c.flows.map(f=>brief(f,visible));
  });
  tool("create_flow","flows","Create a flow. Requires whole-workspace access.",{name},["name"],(c,a)=>{
    check(c.grant.whole);const f=m.make(clean(a.name));
    check(!c.flows.some(x=>x.name===f.name),"Choose a unique name.");
    c.w.flows.splice(c.w.flows.findIndex(x=>x.unassigned),0,f);m.save();return brief(f,new Set(c.cards));
  });
  tool("update_flow","flows","Rename a flow or set its #RRGGBB accent.",{flowId,name,accent:str(7)},["flowId"],(c,a)=>{
    const f=c.flow(a.flowId);
    check(!f.unassigned&&(!a.accent||/^#[0-9a-f]{6}$/i.test(a.accent)));
    if(a.name!==undefined)f.name=clean(a.name);
    if(a.accent)f.accent=a.accent;
    m.save();m.refreshOverview();return brief(f,new Set(c.cards));
  });
  tool("switch_flow","focus","Focus the last card in the flow. Changes the visible page.",{flowId},["flowId"],(c,a)=>{
    c.active();const f=c.flow(a.flowId),t=f.tabs.includes(f.last)&&c.cards.includes(f.last)?f.last:f.tabs.find(x=>c.cards.includes(x));check(t,"No available cards.");
    m.jumpCard(t);return page(t);
  });
  tool("save_flow","save","Save web cards and their addresses to the profile Library.",{flowId},["flowId"],async(c,a)=>{
    const lib=ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs");
    const state=await lib.libraryReady,current=c.refresh(),f=current.flow(a.flowId);
    check(f.tabs.every(t=>current.cards.includes(t)),"Flow contains unavailable cards.");
    const pages=[];
    for(const t of f.tabs){
      try{pages.push({title:t.label,url:web(t.linkedBrowser.currentURI.spec).href,pin:m.isPinned(t)});}catch{}
    }
    check(pages.length,"No web cards to save.");
    state.saved.unshift({name:f.name,pages});lib.saveLibrary();return {saved:pages.length};
  });
  tool("list_cards","view","Card metadata including sleeping cards. Origins only.",{flowId},[],(c,a)=>{
    const f=a.flowId===undefined?null:c.flow(a.flowId);
    return c.cards.filter(t=>!f||f.tabs.includes(t)).map(page);
  });
  tool("open_card","open","Open a temporary background web card in a granted flow. Selecting it keeps it. Use close_temporary_card when finished if available.",{flowId,url:str(4096)},["flowId","url"],(c,a)=>{
    c.active();const f=c.flow(a.flowId),url=web(a.url).href;
    check(!m.mcpSites.blocked(c.grant,new URL(url)),"Website blocked by Kivo.");
    const t=gBrowser.addWebTab(url,{userContextId:m.newContext(f),eventDetail:{kivoFlow:f.id},inBackground:true});
    if(m.find(t)!==f)m.insert(t,f);
    if(c.owner&&gBrowser.selectedTab!==t){
      temporary.set(t,{owner:c.owner,flow:f,name:c.grant.name});
      m.refreshSidebar();
    }
    return page(t);
  });
  tool("close_temporary_card","cleanup","Close one unused background card opened by this session. Never close work the user needs. Selected, edited, pinned, connected, grouped and moved cards are protected.",{id},["id"],(c,a)=>{
    c.active();
    const t=c.card(a.id),entry=temporaryGroup(t,m.graph());
    check(entry&&entry.owner===c.owner&&!entry.edited&&gBrowser.tabs.length>1,
      "Only untouched temporary cards opened by this session can be cleaned up.");
    // This dedicated permission applies only to the disposable background
    // tab. Keep Gecko's normal beforeunload and closed-tab recovery.
    m.keepView(()=>gBrowser.removeTab(t,{animate:false,closeWindowWithLastTab:false}),null);
    return {requested:true};
  });
  tool("focus_card","focus","Show a card edge to edge.",{id},["id"],(c,a)=>{
    c.active();const t=c.card(a.id);m.jumpCard(t);return page(t);
  });
  tool("update_card","cards","Pin or unpin a card. Use arrange_canvas for geometry.",{id,pinned:flag},["id","pinned"],(c,a)=>{
    c.active();const t=c.card(a.id);check(!m.group(t));
    if(m.isPinned(t)!==a.pinned)m.togglePin(t);return page(t);
  });
  tool("close_card","close","Request a normal card close. Kivo may require confirmation.",{id},["id"],(c,a)=>{
    c.active();const t=c.card(a.id);check(!m.group(t)&&gBrowser.tabs.length>1&&!m.isPinned(t),"Cannot close pinned, split or last card.");
    m.requestClose(t);return {requested:true};
  });
  tool("create_split","cards","Combine two unpinned cards in the same flow.",{left:id,right:id},["left","right"],(c,a)=>{
    c.active();const l=c.card(a.left),r=c.card(a.right);
    check(l!==r&&m.find(l)===m.find(r)&&[l,r].every(t=>!m.group(t)&&!m.isPinned(t)));
    m.join(r,l,"Split");return {left:a.left,right:a.right};
  });
  for(const file of [false,true]){
    tool(file?"list_files":"list_notes","view","List attachment or note metadata.",{flowId},[],(c,a)=>
      c.notes.filter(n=>!!n.asset===file&&(!a.flowId||items.itemFlow(n)===c.flow(a.flowId))).map(info));
  }
  tool("read_note","read","Read the Markdown of one note.",{id},["id"],(c,a)=>{
    const n=c.note(a.id);check(!n.asset);
    return {...info(n),body:n.body.replace(/\[([^\]\n]*)\]\(kivo:(card|note):([\w-]+)\)/g,(s,_,kind,key)=>
      (kind==="card"?c.cards.some(t=>m.identity(t)===key):c.notes.some(i=>i.id===key))?s:"[outside scope]")};
  });
  function text(value){check(!/kivo:/i.test(value),"Use connect_items to create internal references.");return value;}
  function add(c,a,asset){
    const f=c.flow(a.flowId),space=c.w.id;
    const n={id:crypto.randomUUID(),title:clean(a.title),body:text(a.body||""),space,flow:f.unassigned?null:f.id,
      x:a.x??32,y:a.y??32,w:416,h:300};
    if(asset)n.asset=asset;
    const boxes=items.all().filter(b=>!b.archived&&b.space===space);
    if(m.activeSpace()===c.w)boxes.push(...m.board());
    for(const b of boxes.sort((a,b)=>a.y-b.y)){
      if(n.x<b.x+b.w&&b.x<n.x+n.w&&n.y<b.y+b.h&&b.y<n.y+n.h)n.y=Math.ceil(b.y+b.h+32);
    }
    items.all().push(n);items.change();return info(n);
  }
  tool("create_note","notes","Create a Markdown note. Use connect_items for Kivo links.",{title:name,body,flowId,x:pos,y:pos},["title","flowId"],addNote);
  function addNote(c,a){return add(c,a,null);}
  tool("update_note","edit","Edit title or Markdown. Append by default. Replacement requires the previous text.",{id,title:name,append:body,replace:body,previous:body},["id"],(c,a)=>{
    const n=c.note(a.id);check(!n.asset);editable(n);
    check(a.replace===undefined||a.previous===n.body&&a.append===undefined,"Note changed. Read it again.");
    const next=a.replace===undefined?n.body+text(a.append||""):text(a.replace);
    check(next.length<=64000,"Note is too long.");
    if(a.title!==undefined)n.title=clean(a.title);n.body=next;items.bodyChanged(n);return info(n);
  });
  tool("attach_file","attach","Attach up to 1 MiB of base64 content. No local paths.",{flowId,name,base64:str(1398104),x:pos,y:pos},["flowId","name","base64"],async(c,a)=>{
    c.flow(a.flowId);
    const filename=clean(a.name);
    check(/^[^\\/:*?"<>|]+\.(png|jpe?g|webp|gif|txt|md|pdf|json|csv)$/i.test(filename),"Use an image, document or text filename.");
    const bytes=Uint8Array.fromBase64(a.base64);
    check(bytes.length>0&&bytes.length<=1048576,"Attachments must be 1 byte to 1 MiB.");
    const hash=await m.files.store(bytes);
    return add(c.refresh(),{...a,title:filename},{name:filename,size:bytes.length,hash});
  });
  tool("read_file","files","Read up to 1 MiB of an authorized attachment as base64.",{id},["id"],async(c,a)=>{
    const n=c.note(a.id),asset=n.asset;check(asset&&asset.size<=1048576,"Not an attachment or exceeds 1 MiB.");
    const bytes=await m.files.read(asset);
    check(c.refresh().note(a.id).asset?.hash===asset.hash);
    return {name:asset.name,base64:bytes.toBase64()};
  });
  function board(c){
    c.active();
    const list=m.board().filter(b=>c.cards.includes(b.t));
    return {list,boxes:[...list,...c.notes]};
  }
  function identity(b){return b.t?m.identity(b.t):b.id;}
  tool("get_canvas","view","Positions and links within the grant in workspace pixels.",{},[],c=>{
    const {boxes}=board(c);
    const graph=m.graph(),edges=[];
    const key=x=>c.notes.includes(x)?x.id:c.cards.includes(x)?m.identity(x):null;
    for(const e of [...graph.edges,...m.noteEdges(graph)]){
      const from=key(e.from),to=key(e.to);
      if(from&&to)edges.push({from,to,kind:e.note?"reference":e.branch?"parent":"related"});
    }
    return {items:boxes.map(b=>({id:identity(b),x:b.x,y:b.y,width:b.w,height:b.h,locked:!!b.locked})),edges};
  });
  const batch=s=>({type:"array",items:s,minItems:1,maxItems:60});
  tool("arrange_canvas","layout","Set absolute positions and optional dimensions. Validate every item before moving.",{
    placements:batch(object({id,x:pos,y:pos,width:size,height:size},["id","x","y"]))},["placements"],(c,a)=>{
    const {boxes}=board(c);
    const seen=new Set();
    const changes=a.placements.map(p=>{
      const b=boxes.find(b=>identity(b)===p.id);
      check(b&&!seen.has(b)&&!b.locked&&(!b.t||!m.group(b.t)));
      check(!b.t||(!p.width||p.width>=280)&&(!p.height||p.height>=240),"Minimum card size is 280 × 240.");
      seen.add(b);return {p,b};
    });
    if(changes.some(x=>x.b.t))m.freezeLayout(m.board());
    for(const {b,p} of changes){
      if(b.t){
        m.placeResizedCard({...b,x:p.x,y:p.y});
        if(p.width||p.height)m.sizeCard(b.t,p.width??b.w,p.height??b.h);
      }else Object.assign(b,{x:p.x,y:p.y,w:p.width??b.w,h:p.height??b.h});
    }
    items.change();m.save();return {arranged:changes.length};
  });
  tool("show_canvas","focus","Fit a flow's cards and notes on screen.",{flowId},["flowId"],(c,a)=>{
    const f=c.flow(a.flowId),list=board(c).boxes.filter(b=>(b.t?m.find(b.t):items.itemFlow(b))===f);
    check(list.length,"Nothing to show.");m.library.minimize();m.fitItems(list);return {shown:list.length};
  });
  tool("move_items","move","Move items between authorized flows in this workspace.",{ids:batch(id),flowId},["ids","flowId"],(c,a)=>{
    c.active();const f=c.flow(a.flowId),list=[...new Set(a.ids)].map(c.find);
    for(const x of list)if(c.cards.includes(x))check(!m.group(x)&&m.newContext(f)===m.context(x),"Move requires a matching container and an unsplit card.");
    for(const x of list){
      if(c.cards.includes(x))m.insert(x,f,null,false);
      else x.flow=f.unassigned?null:f.id;
    }
    items.change();m.save();return {moved:list.length};
  });
  function link(c,a,remove=false){
    c.active();check(a.from!==a.to);
    const src=c.find(a.from),dst=c.find(a.to);
    if(c.cards.includes(src)&&c.cards.includes(dst)){
      check(!m.group(src)&&!m.group(dst));
      if(remove){
        const e=m.graph().incident(src).find(e=>e.from===dst||e.to===dst);
        check(e);m.unlink(e);
      }else check(m.connect(src,dst),"Cards already connected or unavailable.");
    }else{
      const n=c.notes.includes(src)?src:dst,other=n===src?dst:src;
      editable(n);
      const type=c.notes.includes(other)?"note":"card",key=n===src?a.to:a.from;
      const ref=items.reference(type,key,type==="note"?m.noteTitle(other):other.label||"Card");
      if(remove){
        const next=n.body.replace(/\[[^\]\n]*\]\(kivo:(note|card):([\w-]+)\)/g,(s,t,id)=>t===type&&id===key?"":s);
        check(next!==n.body,"Reference not found. Use the source note as from.");n.body=next;
      }else if(!items.links(n).has(type+":"+key)){
        check(n.body.length+ref.length<64000);
        n.body+=(n.body?"\n":"")+ref;
      }
      items.bodyChanged(n);
    }
    return {from:a.from,to:a.to};
  }
  tool("connect_items","links","Connect cards or add a reference to a note or file.",{from:id,to:id},["from","to"],link);
  tool("link_attachment","links","Connect an attachment to a card or note.",{from:id,to:id},["from","to"],(c,a)=>{
    check(c.note(a.from).asset);return link(c,a);
  });
  tool("disconnect_items","unlink","Remove a connection or the matching inline reference.",{from:id,to:id},["from","to"],(c,a)=>link(c,a,true));
  m.mcpTools={registry,Refused,context,validate,tool,check,str,number,web,temporaryGroup,keep,protectCard};
})();

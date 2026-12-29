// Hybrid Library, normal browser windows only. Never parse page data as chrome markup.
(() => {
const icons={
desktop:"M3 4h18v13H3zM12 17v4M8 21h8",laptop:"M4 5h16v12H4zM2 20h20",device:"M6 2h12v20H6zM11 19h2",
send:"M3 10 21 3l-7 18-3-8zM11 13 21 3",
settings:"M4 7h4m4 0h8M4 17h8m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M12 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
rows:'M4 4h16M4 9h6v4H4zM14 9h6v4h-6zM4 18h16',
drawer:'M3 4h18v16H3zM10 4v16M6 9h1M6 13h1',
pin:'M15 3l6 6-3 1-4 5v4l-9-9h4l5-4zM10 14l-7 7',
home:'M3 10l9-7 9 7v10h-7v-6h-4v6H3z',back:'M20 12H4m7-7-7 7 7 7',next:'M4 12h16m-7-7 7 7-7 7',
plus:'M5 12h14M12 5v14',x:'M6 6l12 12M6 18 18 6',down:'M6 9l6 6 6-6',right:'M9 6l6 6-6 6',
page:'M3 4h18v16H3zM3 9h18',flow:'M3 6h18M3 12h12M3 18h7',
out:'M6 18 18 6M7 6h11v11',reset:'M4 10a8 8 0 1 1 1 7M4 4v6h6',
help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 3c-1 0-1 1-1 2M12 17h.01',
branch:'M6 4v8q0 4 4 4h9m-4-4 4 4-4 4',minus:'M5 12h14',arrows:'M7 3l5 5 5-5M7 21l5-5 5 5',
map:'M19 10q0 5-7 12-7-7-7-12a7 7 0 1 1 14 0M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
canvas:'M3 4h7v9H3zM14 4h7v5h-7zM14 13h7v7h-7zM3 17h7v3H3z',circle:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 8v.2m0 3v5'}

Object.assign(icons,{
 library:'M4 4v16M9 4v16M14 5l6 14',bookmark:'M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',media:'M3 4h18v16H3zM3 17l5-5 4 3 4-5 5 6M9 8h.1',
 route:'M5 19v-2a5 5 0 0 1 5-5h4a5 5 0 0 0 5-5V4m-4 4 4-4 4 4M5 12V4M1 8l4-4 4 4',folder:'M3 5h7l2 3h9v11H3z',note:'M5 3h10l4 4v14H5zM9 11h6M9 15h4',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',dots:'M5 12h.1M12 12h.1M19 12h.1',expand:'M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5',check:'M4 13l5 5L20 6',pause:'M8 5v14M16 5v14',play:'M6 4v16l13-8z',list:'M4 6h16M4 12h16M4 18h16',trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',edit:'M4 16 16 4l4 4L8 20H4ZM13 7l4 4'
})
const m=window.CardFlows,{el,action}=m,deck=gBrowser.tabpanels,host=deck.parentElement;
const {libraryReady,saveLibrary,libraryFor,namedBookmarks,containerHistory,removeVisits}=ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs");
const {PageThumbs}=ChromeUtils.importESModule("resource://gre/modules/PageThumbs.sys.mjs");
const {PlacesUtils:P}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
const sections={Bookmarks:"bookmark","Read later":"clock",Received:"send",Downloads:"download",Media:"media",History:"reset","Saved flows":"flow",Routing:"route",Notes:"note",Files:"folder",Trash:"trash"};
const colors=["#76e5d1","#b39aff","#ffb46a","#7bbcff","#f18e94"];
const panel=el(host,"section",null,"kl");
panel.id="kivo-library";panel.hidden=true;
let profile,scope=-1;
const currentContext=()=>m.context(gBrowser.selectedTab);
const bookmarks=data=>data.books?namedBookmarks(data):P.bookmarks;
let state,active=false,expanded=true,section="Bookmarks",collection="",filter="All",query="",sort="Recent",view="Grid";
let received=[],books=[],history=[],downloads=[],list,sidebar,area,epoch=0,timer,drag,refreshTimer;
let workspaceFilter=null;
const workspaces=()=>workspaceFilter===null?m.spaces:m.spaces.filter(w=>w.id===workspaceFilter);
function workspaceItems(){
  const owners=new Set(workspaces());
  return m.canvasItems.all().filter(n=>owners.has(m.canvasItems.space(n)));
}
function inDestination(run){
  const target=workspaceFilter===null?m.activeSpace():workspaces()[0];
  if(!target)return;
  minimize();
  if(target!==m.activeSpace())m.switchSpace(target);
  run();
}
const web=url=>{try{const u=new URL(url);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}};
const spec=t=>web(t.linkedBrowser?.currentURI?.spec);
// Browsing remains attached to the selected tab. Only Library results
// aggregate containers, and every operation follows the item's owner.
let containerFilter=null;
const folded=new Set();
const targetContext=()=>containerFilter??scope;
const shelf=x=>libraryFor(profile,x.owner??scope);
const meta=x=>shelf(x).meta[x.guid]||{};
const included=id=>containerFilter===null||containerFilter===id;
const transferOwner=d=>d.source?.userContextId??-1;
const stores=()=>[0,...m.identities().map(i=>i.userContextId)];
const nameOf=id=>id<0||id&&!m.validContext(id)?"Unspecified":m.contextName(id);
function byOwner(items,owner=x=>x.owner){
  const result=new Map();
  for(const item of items){
    const id=owner(item);
    if(!result.has(id))result.set(id,[]);
    result.get(id).push(item);
  }
  return result;
}
function groups(root,items,render,owner){
  for(const [id,group] of byOwner(items,owner)){
    const block=el(root,"section",null,"kl-container");
    const color=m.identities().find(i=>i.userContextId===id)?.color;
    if(color)block.classList.add("identity-color-"+color);
    block.dataset.container=id;
    const key=section+"/"+id;
    if(containerFilter===null){
      const collapsed=!query&&folded.has(key);
      const head=button(block,"down",nameOf(id),()=>{
        if(folded.has(key))folded.delete(key);else folded.add(key);
        draw();
      },"kl-container-heading");
      head.setAttribute("aria-expanded",String(!collapsed));
      head.disabled=!!query;
      el(head,"small",group.length);
      if(collapsed)continue;
    }
    render(block,group);
  }
}
const matches=(...values)=>values.join(" ").toLowerCase().includes(query.trim().toLowerCase());
function icon(parent,name){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const path=document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d",icons[name]);svg.append(path);parent.prepend(svg);
}
function button(parent,name,text,fn,cls="",hint=text){
  const b=action(parent,"",async e=>{try{await fn(e);}catch(err){failure(err);}},cls);
  if(text)el(b,"span",text);
  if(name)icon(b,name);
  if(hint)b.setAttribute("aria-label",b.title=hint);
  return b;
}
function failure(err){
  console.error("Kivo Library",err);
  const parent=document.getElementById("library-form")||area||panel;
  parent.querySelector(".kl-error")?.remove();
  parent.prepend(el(parent,"p",err.message||"Library operation failed","kl-error"));
}
function select(parent,options,value,change){
  const s=el(parent,"select");
  for(const [id,title] of options)el(s,"option",title).value=id;
  s.value=value;s.onchange=()=>change(s.value);return s;
}
function input(parent,label,value="",type="text"){
  const row=el(parent,"label",label);
  if(type==="checkbox")return m.checkbox(row);
  const i=el(row,"input");
  i.type=type;i.value=value;i.maxLength=4096;return i;
}
function dialog(title,build){
  const context=scope;
  const box=el(document.documentElement,"dialog",null,"kl");
  box.id="library-form";box.setAttribute("aria-label",title);
  box.onclose=()=>box.remove();
  const head=el(box,"div",null,"kl-row");
  el(head,"h2",title,"kl-grow");
  button(head,"x","",()=>box.close(),"","Close");
  const submit=(label,fn)=>button(box,null,label,async e=>{
    e.currentTarget.disabled=true;
    try{if(context!==scope)throw Error("Container changed. Close this dialog and try again.");await fn();box.close();}finally{if(box.isConnected)box.querySelector(".kl-primary").disabled=false;}
  },"kl-primary");
  build(box,submit);box.showModal();
}
function collectionFields(box,initial,state){
  const heading=el(box,"h3","Collections","kl-section");
  icon(heading,"folder");
  const list=el(box,"div",null,"kl-groups");
  const checks=state.collections.map(name=>{
    const check=input(list,name,"","checkbox");
    check.checked=initial.includes(name);
    return {name,check};
  });
  const extra=input(box,"New collection");
  extra.placeholder="Enter a name to create one";
  return {extra,values(){
    const chosen=checks.filter(({check,name})=>check.checked&&state.collections.includes(name)).map(c=>c.name);
    const name=extra.value.trim();
    if(name&&!state.collections.includes(name))state.collections.push(name);
    if(name&&!chosen.includes(name))chosen.push(name);
    return chosen;
  }};
}
function organize(x){
  const state=shelf(x);
  dialog("Manage collections",(box,submit)=>{
    box.classList.add("kl-editor");
    el(box,"p",x.title||x.url,"kl-summary");
    const fields=collectionFields(box,meta(x).groups||[],state);
    submit("Apply changes",async()=>{
      if(!await bookmarks(state).fetch(x.guid))throw Error("This bookmark no longer exists.");
      state.meta[x.guid]={...state.meta[x.guid],groups:fields.values()};
      saveLibrary();await reload();
    });
  });
}
function editBookmark(x,later=false,seed=null,groups=false,context=x?.owner??seed?.owner??targetContext()){
  const state=libraryFor(profile,context),B=bookmarks(state);
  dialog(groups?"Add to collection":x?"Edit bookmark":"Save bookmark",(box,submit)=>{
    box.classList.add("kl-editor");
    icon(box.querySelector("h2"),"bookmark");
    el(box,"small",m.contextName(context),"kl-summary");
    const t=context===currentContext()?gBrowser.selectedTab:null,old=state.meta[x?.guid]||{};
    const title=input(box,"Title",x?.title||seed?.title||t?.label||"");
    const url=input(box,"Web address",x?.url||seed?.url||(t&&spec(t))||"","url");
    const details=el(box,"div",null,"kl-fields");
    const tags=input(details,"Tags",old.tags||"");
    tags.placeholder="Add tags";
    const note=input(details,"Personal note",old.note||"");
    note.placeholder="Why save this page?";
    const read=input(box,"Read later","","checkbox");read.checked=later||!!old.later;
    const initial=new Set(old.groups||[]);
    if(seed?.group)initial.add(seed.group);
    else if(!x&&!seed&&context===targetContext()&&collection)initial.add(collection);
    const fields=collectionFields(box,[...initial],state);
    if(groups)requestAnimationFrame(()=>fields.extra.focus());
    submit("Save bookmark",async()=>{
      const href=web(url.value);
      if(!href)throw Error("Enter an HTTP or HTTPS address without credentials.");
      const values={title:title.value.trim()||href,url:href};
      const result=x?await B.update({...values,guid:x.guid}):
        await B.insert({...values,parentGuid:B.unfiledGuid});
      const chosen=fields.values();
      state.meta[result.guid]={groups:chosen,tags:tags.value,note:note.value,later:read.checked,read:!!old.read};
      saveLibrary();await reload();
      const group=chosen.find(n=>!old.groups?.includes(n));
      if(included(context))saved(group?"Added to "+group:x?"Bookmark updated":"Bookmark saved",values.title,read.checked&&!group?"Read later":"Bookmarks",group);
    });
  });
}
async function removeBookmarks(items){
  const entries=[];
  for(const [context,batch] of byOwner(items)){
    await removeBatch(batch,context,entries);
  }
  m.offerUndo("bookmarks",n=>n===1?"Bookmark removed":n+" bookmarks removed",entries.sort((a,b)=>b.index-a.index));
}
async function removeBatch(items,context,entries){
  const state=libraryFor(profile,context),B=bookmarks(state);
  const groups=new Map(state.collectionIds);
  for(const item of items){
    const saved=await B.fetch(item.guid);
    if(!saved||saved.url?.href!==item.url)throw Error("A bookmark changed. Refresh the Library and try again.");
    const {guid,parentGuid,title,dateAdded,index,url}=saved;
    const metadata=structuredClone(state.meta[guid]);
    entries.push({name:title||url.href,index,async restore(){
      if(await B.fetch(guid)||(!state.books&&!await B.fetch(parentGuid)))return false;
      await B.insert({guid,parentGuid,title,dateAdded,index,url:url.href});
      if(metadata){
        const now=new Map(state.collectionIds.map(([n,id])=>[id,n]));
        metadata.groups=(metadata.groups||[]).map(n=>now.get(groups.get(n))).filter(Boolean);
        state.meta[guid]=metadata;
      }
      saveLibrary();schedule();
      return true;
    }});
  }
  await B.remove(items.map(x=>({guid:x.guid})));
  for(const x of items)delete state.meta[x.guid];
  saveLibrary();

}
function manageCollection(name,remove=false,owner=targetContext()){
  const state=libraryFor(profile,owner);
  const apply=next=>{
    if(!state.collections.includes(name))throw Error("This collection has changed.");
    const index=state.collections.indexOf(name),id=new Map(state.collectionIds).get(name);
    const members=[];
    for(const [guid,item] of Object.entries(state.meta)){
      if(!next&&item.groups?.includes(name))members.push(guid);
      if(item.groups?.includes(name))item.groups=item.groups.flatMap(v=>v===name?(next?[next]:[]):[v]);
    }
    if(next)state.collectionIds=state.collectionIds.map(([n,id])=>[n===name?next:n,id]);
    state.collections=state.collections.flatMap(v=>v===name?(next?[next]:[]):[v]);
    if(collection===name)collection=next;
    saveLibrary();draw();
    if(!next)m.offerUndo("collections",n=>n===1?"Collection removed":n+" collections removed",[
      {name,restore(){
        if(state.collections.includes(name)||state.collectionIds.some(([,value])=>value===id))return false;
        state.collections.splice(index,0,name);
        state.collectionIds.push([name,id]);
        for(const guid of members){
          const item=state.meta[guid];
          if(item&&!item.groups?.includes(name))(item.groups??=[]).push(name);
        }
        saveLibrary();schedule();
        return true;
      }}
    ]);
  };
  const confirmRemoval=()=>dialog("Remove collection?",(root,confirm)=>{
    el(root,"p",name+" will be removed. All bookmarks will stay in your Library.");
    confirm("Remove collection",()=>apply(""));
  });
  if(remove)return confirmRemoval();
  dialog("Edit collection",(box,submit)=>{
    const inputName=input(box,"Name",name);
    button(box,"trash","Remove collection and keep bookmarks",()=>{
      box.close();box.remove();confirmRemoval();
    });
    submit("Rename",()=>{
      const value=inputName.value.trim();
      if(!value||value!==name&&state.collections.includes(value))throw Error("Choose a unique name.");
      apply(value);
    });
  });
}
function collectionForm(){
  const owner=targetContext(),state=libraryFor(profile,owner);
  dialog("New collection",(box,submit)=>{
    const name=input(box,"Name");
    submit("Create collection",()=>{
      const n=name.value.trim();
      if(!n||state.collections.includes(n))throw Error("Choose a unique name.");
      state.collections.push(n);saveLibrary();choose("Bookmarks",n,owner);
    });
  });
}
// The start page only needs a few links. Avoid loading History and Downloads.
m.startLinks=async()=>{
  const context=currentContext(),data=libraryFor(await libraryReady,context);
  const ids=Object.keys(data.meta).filter(id=>data.meta[id]?.later);
  const later=[];
  if(context){
    later.push(...data.books.filter(b=>data.meta[b.guid]?.later).slice(0,3));
  }else if(ids.length){
    const db=await P.promiseDBConnection();
    const rows=await db.executeCached(`SELECT b.title,p.url FROM moz_bookmarks b
      JOIN moz_places p ON p.id=b.fk WHERE b.guid IN (SELECT value FROM json_each(:ids))
      ORDER BY b.dateAdded DESC LIMIT 3`,{ids:JSON.stringify(ids)});
    for(const r of rows){
      const url=web(r.getResultByName("url"));
      if(url)later.push({title:r.getResultByName("title")||new URL(url).hostname,url});
    }
  }
  return {later,inbox:(await delivery.received()).filter(x=>web(x.url)).slice(0,3)};
};
function openPage(url,f=m.defaultFlow()||m.current(),background=false,context=m.newContext(f),temporary=false){
  const href=web(url);
  if(!href||!m.owner(f))throw Error("Page or flow unavailable.");
  const tab=gBrowser.addWebTab(href,{userContextId:context,eventDetail:{kivoFlow:f.id,kivoReceived:temporary}});
  if(context!==m.newContext(f))m.setExplicitContext(tab,true);
  if(m.find(tab)!==f)m.insert(tab,f);
  if(!background){close();m.refreshSidebar();m.jumpCard(tab);}
  return tab;
}
function place(x,point,f=m.current(),context=x.owner??scope){
  const before=m.board(),camera=m.camera();
  let t=f.tabs.find(t=>m.context(t)===context&&spec(t)===x.url);
  f.collapsed=false;
  if(!t)m.keepView(()=>{t=openPage(x.url,f,true,context);});
  if(!t)return;
  if(point){
    m.freezeLayout(before);
    const box=m.board().find(b=>b.t===m.representative(t));
    if(box){
      const next={...box,x:Math.round(point.x-box.w/2),y:Math.round(point.y-box.h/2)};
      const obstacles=before.filter(b=>b.t!==box.t).concat(m.noteBoxes());
      for(;;){
        const hit=obstacles.find(b=>next.x<b.x+b.w&&next.x+next.w>b.x&&next.y<b.y+b.h&&next.y+next.h>b.y);
        if(!hit)break;
        next.y=hit.y+32+hit.h;
      }
      m.placeResizedCard(next);
    }
  }
  m.save();m.restoreCamera(camera);minimize();
  if(!point)m.jumpCard(t);
  else m.redrawBoard();
}
function detail(x){
  const state=shelf(x);
  dialog(x.title,(box,submit)=>{
    box.classList.add("kl-detail");
    icon(box.querySelector("h2"),"bookmark");
    el(box,"p",x.url,"kl-summary");const data=meta(x);
    if(data.note)el(box,"p",data.note);
    if(data.tags)el(box,"small",data.tags);
    const actions=el(box,"div",null,"kl-menu");
    const act=(i,label,fn)=>button(actions,i,label,()=>{box.close();box.remove();return fn();});
    act("out","Open page",()=>{state.meta[x.guid]={...data,read:true};saveLibrary();openPage(x.url,undefined,false,x.owner);});
    if(m.portableURL(x.url)&&delivery)act("send","Send to device…",()=>sendLink(x));
    act("edit","Edit bookmark",()=>editBookmark(x));
    act("folder","Manage collections",()=>organize(x));
    act("clock",data.later?"Remove from Read later":"Read later",()=>{state.meta[x.guid]={...data,later:!data.later};saveLibrary();});
    act("check",data.read?"Mark unread":"Mark read",()=>{state.meta[x.guid]={...data,read:!data.read};saveLibrary();});
    act("trash","Remove bookmark",()=>dialog("Remove bookmark?",(p,confirm)=>{
      el(p,"p",x.title+" will be removed from this container and its collections. Open cards stay in place.");
      confirm("Remove",async()=>{await removeBookmarks([x]);await reload();});
    }));
    flowDestination(box,submit,x);
  });
}
function flowDestination(box,submit,x){
    const context=x.owner;
    let space=m.activeSpace(),flow=m.current();
    el(box,"h3","Workspace and flow","kl-section");
    const destinations=el(box,"div",null,"kl-fields");
    select(destinations,m.spaces.map(w=>[w.id,w.name]),space.id,id=>{
      space=m.spaces.find(w=>w.id===id);flow=space.flows[0];flows.remove();flows=flowSelect();
    });
    const flowSelect=()=>select(destinations,space.flows.map(f=>[f.id,f.name]),flow.id,id=>flow=space.flows.find(f=>f.id===id));
    let flows=flowSelect();
    submit("Add to canvas",()=>{if(space!==m.activeSpace())m.switchSpace(space);place(x,null,flow,context);});
}
function saveFlow(f=m.current()){
  const pages=f.tabs.map(t=>({title:t.label,url:spec(t),pin:m.isPinned(t),pinHidden:m.cardGroups.pinHidden(t)})).filter(p=>p.url);
  dialog("Save current flow",(box,submit)=>{
    const name=input(box,"Flow name",f.name);
    el(box,"p",`${pages.length} of ${f.tabs.length} cards have web addresses. Notes and files stay in your workspace.`);
    if(pages.length)submit("Save flow",()=>{
      profile.saved.unshift({name:name.value.trim()||f.name,pages,localOnly:!!m.owner(f).localOnly});saveLibrary();
    });
  });
}
function restore(saved){
  const f=m.make(saved.name);
  for(let i=2;m.flows.some(other=>other.name===f.name);i++)f.name=`${saved.name} (${i})`;
  m.flows.push(f);
  m.keepView(()=>{for(const page of saved.pages){
    const t=openPage(page.url,f,true);
    if(page.pin&&!m.isPinned(t))m.togglePin(t,{restore:true,hidden:page.pinHidden});
  }});
  m.save();close();m.refreshSidebar();m.jumpCard(f.tabs[0]);
}
function resolve(rule){
  const w=m.spaces.find(w=>w.id===rule.workspace),f=w?.flows.find(f=>rule.flow==="@unassigned"?f.unassigned:f.id===rule.flow);
  if(!f||rule.context < -1||rule.context>0&&!m.validContext(rule.context))return null;
  const context=rule.context===-1?m.newContext(f):rule.context;
  return {f,context,label:[w.name,f.name,m.contextName(context)].join(" / ")};
}
const routeDomain=/^(\*\.)?[\w-]+(\.[\w-]+)*$/;
function covers(pattern,host){
  return pattern.startsWith("*.")?host.endsWith(pattern.slice(1)):host===pattern;
}
let routeCatalog;
function relatedDomains(box,domain,rule){
  const group=el(box,"div",null,"kl-related");
  const search=el(group,"div"),options=el(group,"div");
  const custom=el(group,"div",null,"kl-row");
  const field=input(custom,"Additional domain");
  field.placeholder="Another domain or wildcard";
  let selected=new Set(rule?.aliases||[]),services=[];
  const pattern=()=>domain.value.trim().toLowerCase();
  const valid=x=>x.length<=255&&routeDomain.test(x);
  const add=()=>{
    const value=field.value.trim().toLowerCase();
    if(!valid(value)||value===pattern())throw Error("Enter another domain or wildcard.");
    if(selected.size>=32)throw Error("Use up to 32 additional domains per rule.");
    selected.add(value);field.value="";render();
  };
  button(custom,null,"Add",add);
  field.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();try{add();}catch(err){failure(err);}}};
  function render(){
    const p=pattern(),lookup=p.replace(/^\*\./,"");
    search.replaceChildren();options.replaceChildren();
    const service=services.find(s=>s.domains.includes(lookup));
    const suggestions=service?.domains.filter(x=>!covers(p,x))||[];
    if(service){
      el(search,"strong",service.name);
      if(suggestions.length){
        const all=input(search,"Include related domains","","checkbox");
        all.checked=suggestions.every(x=>selected.has(x));
        all.indeterminate=!all.checked&&suggestions.some(x=>selected.has(x));
        all.onchange=()=>{
          for(const x of suggestions)all.checked?selected.add(x):selected.delete(x);
          render();
        };
      }
    }else if(lookup.length>=2){
      const hits=services.filter(s=>[s.name,...s.domains].some(x=>x.toLowerCase().includes(lookup))).slice(0,4);
      for(const s of hits)button(search,null,s.name+" · "+s.domains[0],()=>{
        domain.value=s.domains[0];domain.oninput();
      });
    }
    const list=el(options,"div",null,"kl-groups");
    for(const x of new Set([...suggestions,...selected])){
      if(x===p)continue;
      const check=input(list,x,"","checkbox");
      check.checked=selected.has(x);
      check.onchange=()=>{
        if(check.checked)selected.add(x);else selected.delete(x);
        const all=search.querySelector("input");
        if(all){
          all.checked=suggestions.every(v=>selected.has(v));
          all.indeterminate=!all.checked&&suggestions.some(v=>selected.has(v));
        }
      };
    }
  }
  domain.oninput=render;
  render();
  routeCatalog??=fetch("chrome://browser/content/routing-services.json").then(r=>r.json());
  routeCatalog.then(data=>{
    if(!box.isConnected||data.version!==1)return;
    services=data.services;render();
  }).catch(()=>el(group,"small","Suggestions unavailable. You can still add domains manually."));
  return ()=>{
    if(field.value.trim())add();
    const aliases=[...selected].filter(x=>x!==pattern()).sort();
    if(aliases.length>32||!aliases.every(valid))throw Error("Check the additional domains. A rule can have up to 32.");
    return aliases;
  };
}
function matchRoute(url){
  if(!m.ready||!web(url))return null;
  const host=new URL(url).hostname;
  const rule=profile?.rules.find(r=>r.enabled&&(covers(r.pattern,host)||r.aliases?.some(a=>covers(a,host))));
  const matched=rule&&resolve(rule);
  if(matched)return matched;
  const f=m.defaultFlow();
  return f&&resolve({workspace:m.owner(f).id,flow:f.id,context:-1});
}
function ruleForm(rule){
  dialog(rule?"Edit routing rule":"New routing rule",(box,submit)=>{
    const domain=input(box,"Domain or wildcard",rule?.pattern||"");domain.placeholder="*.example.org";
    box.classList.add("kl-routing");
    const readAliases=relatedDomains(box,domain,rule);
    let space=m.spaces.find(w=>w.id===rule?.workspace)||m.activeSpace();
    let flow=space.flows.find(f=>f.id===rule?.flow)||space.flows[0];
    select(el(box,"label","Workspace"),m.spaces.map(w=>[w.id,w.name]),space.id,id=>{
      space=m.spaces.find(w=>w.id===id);flow=space.flows[0];flowInput.remove();flowInput=selectFlow();
    });
    const row=el(box,"label","Flow");
    const selectFlow=()=>select(row,space.flows.map(f=>[f.id,f.name]),flow.id,id=>flow=space.flows.find(f=>f.id===id));
    let flowInput=selectFlow();
    const context=select(el(box,"label","Container"),[[-1,"Use flow setting"],[0,"No container"],...m.identities().map(i=>[i.userContextId,m.contextName(i.userContextId)])],rule?.context??-1,()=>{});
    submit("Save rule",()=>{
      const pattern=domain.value.trim().toLowerCase();
      if(!/^(\*\.)?[\w-]+(\.[\w-]+)*$/.test(pattern)||!context.value)throw Error("Check the domain and container.");
      const data={pattern,workspace:space.id,flow:flow.id,context:Number(context.value),enabled:rule?.enabled??true};
      const aliases=readAliases();
      if(aliases.length)data.aliases=aliases;
      if(rule)delete rule.aliases;
      if(space.localOnly)data.localOnly=true;
      if(rule&&!!m.spaces.find(w=>w.id===rule.workspace)?.localOnly!==!!space.localOnly)delete rule.id;
      if(rule)delete rule.localOnly;
      if(rule){delete rule.pendingContainer;Object.assign(rule,data);}else profile.rules.push(data);
      saveLibrary();
    });
  });
}
function routing(root){
  const test=el(root,"div",null,"kl-box");
  const url=input(test,"Test an external link");url.placeholder="https://example.org";
  const result=el(test,"p","The first matching rule applies to external web links opening a new tab.");
  button(test,"route","Test",()=>result.textContent=matchRoute(url.value.includes("://")?url.value:"https://"+url.value)?.label||"No matching destination");
  profile.rules.forEach((r,i)=>{
    const dest=resolve(r)?.label||"Destination unavailable";
    if(!matches(r.pattern,dest,...(r.aliases||[])))return;
    const box=el(root,"div",null,"kl-box");box.libraryItem=r;el(box,"strong",r.pattern);
    if(r.aliases?.length)el(box,"p",r.aliases.join(" · "),"kl-domains");
    el(box,"p",dest);
    const row=el(box,"div",null,"kl-row");
    button(row,"arrows","",()=>{profile.rules.splice(i,1);profile.rules.splice(i-1,0,r);saveLibrary();},"","Move up").disabled=!i;
    button(row,null,r.enabled?"On":"Off",()=>{r.enabled=!r.enabled;saveLibrary();},r.enabled?"chosen":"");
    button(row,"edit","",()=>ruleForm(r),"","Edit");
    button(row,"trash","",()=>{profile.rules.splice(i,1);saveLibrary();},"","Remove rule");
  });
}
function blocked(d){return !!(d.hasBlockedData||d.error?.becauseBlocked);}
function transferState(d){
  if(blocked(d))return d.error?.reputationCheckVerdict==="Insecure"?"Insecure download blocked":"Download blocked";
  if(d.succeeded)return "Download complete";
  if(d.error)return "Download failed";
  if(d.stopped)return !d.canceled||d.hasPartialData||paused.has(d)?"Paused":"Download canceled";
  return "Downloading";
}
function blockActions(row,d){
  const error=d.error;
  const insecure=error?.reputationCheckVerdict==="Insecure";
  const canAllow=()=>d.error===error&&d.hasBlockedData&&error?.becauseBlockedByReputationCheck&&
    !error.becauseBlockedByParentalControls&&!error.becauseBlockedByContentAnalysis&&
    Services.prefs.getBoolPref("browser.safebrowsing.allowOverride",true);
  const reason=insecure?"An insecure connection could let someone change this file.":error?.becauseBlockedByParentalControls?
    "Blocked by parental controls.":error?.becauseBlockedByContentAnalysis?"Blocked by your organization.":
    "This file may be unsafe. "+(error?.reputationCheckVerdict||"");
  el(row,"small",reason,"kl-warning");
  const remove=async()=>{
    if(d.error!==error||!blocked(d))return;
    if(d.hasBlockedData)await d.confirmBlock();
    await list.remove(d);
    await d.finalize(true);
  };
  button(row,null,"Remove file",remove);
  if(canAllow())button(row,null,insecure?"Allow download":"Review warning…",async()=>{
    if(!canAllow())return;
    if(!insecure){
      const {DownloadsCommon}=ChromeUtils.importESModule("moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs");
      const choice=await DownloadsCommon.confirmUnblockDownload({window,dialogType:"chooseUnblock",
        verdict:error.reputationCheckVerdict,becauseBlockedByReputationCheck:true});
      if(choice==="confirmBlock")return remove();
      if(choice!=="unblock"||!canAllow())return;
    }
    await d.unblock();
  });
}
// Keep Gecko's public download history as the durable record. Removing a
// transfer must not also remove normal page visits to the same URL.
const {DownloadHistory}=ChromeUtils.importESModule("resource://gre/modules/DownloadHistory.sys.mjs");
const removing=new WeakSet();
const downloadMessage=n=>n===1?"Download removed from list":n+" downloads removed from list";
async function removeTransfer(d,undoable=true){
  if(!d.stopped||blocked(d)||removing.has(d))return;
  removing.add(d);
  try{
    const url=web(d.source.url);
    const session=!!d.start;
    const record={source:d.source,target:{path:d.target.path,size:d.target.size},deleted:d.deleted,
      startTime:d.startTime||new Date(d.endTime),endTime:d.endTime,stopped:true,succeeded:true};
    const peers=downloads.filter(x=>x!==d&&x.source.url===d.source.url&&x.succeeded);
    if(url&&!peers.some(x=>!removing.has(x)))await P.history.removeVisitsByFilter({url,transition:P.history.TRANSITIONS.DOWNLOAD});
    if(session)await list.remove(d);
    if(!d.succeeded)await d.finalize(true);
    schedule();
    if(!undoable||!d.succeeded||(!session&&!url))return;
    m.offerUndo("downloads",downloadMessage,[{name:PathUtils.filename(record.target.path),async restore(){
      // Restoring a record must never start a transfer or overwrite a later
      // download's Places metadata. Session duplicates can share a URL.
      const current=await (await DownloadHistory.getList()).getAll();
      const matching=current.filter(x=>x.source.url===d.source.url);
      if(matching.some(x=>x===d||(!peers.includes(x)&&
        (x.target.path===record.target.path||!session))))return false;
      if(url&&!matching.length){
        await DownloadHistory.addDownloadToHistory(record);
        await DownloadHistory.updateMetaData(record);
      }
      if(session){
        finished.add(d);
        await list.add(d);
      }
      schedule();
      return true;
    }}]);
  }finally{removing.delete(d);}
}
function deleteFile(d){
  const path=d.target.path;
  dialog("Delete downloaded file?",(box,submit)=>{
    el(box,"p","This permanently deletes the file from this computer.","kl-warning");
    el(box,"p",path,"kl-summary");
    const remove=input(box,"Also remove from Downloads","","checkbox");
    el(box,"small","Leave unchecked to keep the download record. Web links may expire or require signing in again.");
    submit("Delete file",async()=>{
      if(!d.succeeded||d.deleted||d.target.path!==path)throw Error("This download has changed.");
      const file=await IOUtils.stat(path);
      if(file.type!=="regular"||file.size!==d.target.size)
        throw Error("The file has changed. Check it in its folder before deleting.");
      await d.manuallyRemoveData();
      await DownloadHistory.updateMetaData(d);
      if(remove.checked)await removeTransfer(d,false);
      schedule();
    });
  });
}
function showInFolder(path){
  const file=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  file.reveal();
}
// Use Gecko's Downloads UI path for both live transfers and history entries.
// It restores serialized downloads and applies the usual file handler policy.
const openingDownloads=new WeakSet();
function openFileButton(parent,d){
  const path=d.target.path;
  const ready=()=>d.succeeded&&d.stopped&&!d.deleted&&!d.error&&!blocked(d)&&d.target.path===path;
  const openFile=button(parent,"out","Open",async()=>{
    if(!ready()||openingDownloads.has(d))return;
    openingDownloads.add(d);
    openFile.disabled=true;
    try{
      const file=await IOUtils.stat(path);
      if(!ready()||!openFile.isConnected)return;
      if(file.type!=="regular"||(Number.isFinite(d.target.size)&&file.size!==d.target.size)){
        saved("File changed","Check the file in its folder before opening it.","Downloads");
        return;
      }
      const {DownloadsCommon}=ChromeUtils.importESModule("moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs");
      await DownloadsCommon.openDownload(d);
    }catch(err){
      if(err.name==="NotFoundError"){
        openFile.hidden=true;
        saved("File missing",PathUtils.filename(path),"Downloads");
        schedule();
      }else saved("Couldn’t open file",PathUtils.filename(path),"Downloads");
    }finally{
      openingDownloads.delete(d);
      openFile.disabled=false;
    }
  },"","Open file");
  return openFile;
}
function downloadRow(parent,d){
  const box=el(parent,"article",null,"kl-box");
  box.libraryItem=d;
  el(box,"strong",PathUtils.filename(d.target.path)).title=d.target.path;
  const status=el(box,"p");
  const bar=el(box,"progress");bar.max=100;
  function update(){
    const bytes=d.currentBytes??d.target.size;
    status.textContent=(d.deleted?"File deleted":d.succeeded?"Completed":!d.stopped&&d.hasProgress?d.progress+"%":transferState(d))+
      (Number.isFinite(bytes)?" · "+(bytes/1048576).toFixed(1)+" MB":"");
    bar.hidden=d.succeeded;if(d.hasProgress)bar.value=d.progress;
  }
  update();update.state=transferState(d);progress.set(d,update);
  const row=el(box,"div",null,"kl-row");
  if(blocked(d)){
    bar.hidden=true;
    row.classList.add("kl-blocked");
    blockActions(row,d);
    return;
  }
  if(d.succeeded){
    const name=PathUtils.filename(d.target.path);
    const again=button(row,"download","Download again",()=>window.DownloadURL(d.source.url,name,document));
    again.disabled=!web(d.source.url);
    if(again.disabled)again.title="This download has no reusable web address";
    const launch=openFileButton(row,d);
    const folder=button(row,"folder","Show in folder",()=>showInFolder(d.target.path));
    const canvas=button(row,"plus","Add to canvas",async()=>{
      const file=await File.createFromFileName(d.target.path);
      minimize();await m.files.add([file]);
    });
    const del=button(row,"trash","Delete file…",()=>deleteFile(d));
    const show=exists=>{
      again.hidden=exists!==false;
      launch.hidden=folder.hidden=canvas.hidden=del.hidden=!exists;
      if(exists===false&&!d.deleted)status.textContent="File missing";
    };
    show(d.deleted?false:null);
    if(!d.deleted)IOUtils.exists(d.target.path).then(show,()=>show(false));
  }else if(d.stopped){
    button(row,"play",d.error?"Retry":"Resume",()=>resumeDownload(d));
  }else button(row,"pause","Pause",()=>pauseDownload(d));
  if(d.stopped)button(row,"x","",()=>removeTransfer(d),"",d.hasPartialData?"Remove from list and discard partial download":"Remove from list");
}
const progress=new Map();
// Keep the same notice nodes when the card tree refreshes. In particular,
// progress events must not reset another message's dismissal deadline.
const stack=document.createElement("div");
stack.className="kl-notices";
stack.setAttribute("aria-label","Activity");
const delivery=m.folderSync;
const alerts=new Map();
const messageKey=x=>x.from+"/"+x.id;
async function queueLink(x,device){
  const ok=await delivery.send(device,x.url,x.title,x.card);
  saved(ok?"Link queued for sync":"Could not queue link",ok?new URL(x.url).hostname:"Check Sync and available devices","Received");
  return ok;
}
function sendLink(x){
  if(!m.portableURL(x.url))return;
  dialog("Send to device",box=>{
    el(box,"strong",x.title||new URL(x.url).hostname);
    el(box,"p",x.url,"kl-summary");
    const devices=delivery.devices();
    if(!devices.length){
      el(box,"p",delivery.deliveryHelp(),"kl-delivery-help");
      button(box,"settings","Open Sync settings",()=>{
        box.close();
        document.getElementById("sync-indicator").click();
      },"kl-primary");
      return;
    }
    const target=(label,id)=>button(box,"send",label,()=>{
      box.close();return queueLink(x,id);
    },"kl-send");
    for(const d of devices)target(d.name+" · "+d.platform,d.device);
    if(devices.length>1)target("All other devices","all");
    el(box,"small","Links travel through your encrypted sync vault. Offline devices can receive them for up to 30 days.");
  });
}
async function saveReceived(x,later=false){
  const context=scope,found=await bookmarks(state).fetch({url:x.url});
  editBookmark(found?{...found,url:x.url}:null,later,x,false,context);
}
function receivedCard(x){
  if(!x.card || m.folderSync.pendingClose(x.card))return null;
  for(const w of m.spaces)if(!w.localOnly)for(const flow of w.flows){
    const tab=flow.tabs.find(t=>!t.closing && m.identity(t)===x.card);
    if(tab)return tab;
  }
  return null;
}
function openReceived(x,done=()=>{}){
  const tab=receivedCard(x);
  dialog("Open received link",box=>{
    el(box,"strong",x.title);
    el(box,"p",x.url,"kl-summary");
    const open=fresh=>{
      if(receivedCard(x)!==tab || (!fresh && spec(tab)!==x.url && m.protectRemoteClose(tab))){
        box.close();openReceived(x,done);return;
      }
      box.close();close();
      if(!fresh && spec(tab)===x.url)m.jumpCard(tab);
      else m.openDestination(tab,x.url,fresh);
      done();
    };
    button(box,"out","Preview on this device",()=>{
      const source=receivedCard(x),flow=source?m.find(source):m.current();
      box.close();
      openPage(x.url,flow,false,source?m.context(source):m.newContext(flow),true);
      done();
    });
    if(!tab){
      button(box,"out","Open as new card",()=>{box.close();openPage(x.url);done();});
      return;
    }
    const active=m.protectRemoteClose(tab) && spec(tab)!==x.url;
    if(active)el(box,"p","This card has active work. Open a new card to keep it intact.");
    button(box,"out","Open existing card",()=>open(false),"kl-primary").disabled=active;
    button(box,"out","Open as new card",()=>open(true));
  });
}
function notifyReceived(x){
  const key=messageKey(x);
  if(alerts.has(key))return;
  const clear=()=>{row.remove();alerts.delete(key);};
  const {row}=notice("Received from "+x.name,new URL(x.url).hostname+" · "+x.title,()=>{
    openReceived(x,clear);
  });
  row.classList.add("kl-delivery");
  alerts.set(key,row);
  const buttons=el(row,"div",null,"kl-row");
  button(buttons,"out","Open",()=>{openReceived(x,clear);});
  button(buttons,"drawer","",()=>{clear();open("Received",false,"");},"","View Received");
  button(buttons,"clock","Read later",()=>{clear();return saveReceived(x,true);});
  button(buttons,"x","",clear,"","Dismiss");
}
function receivedRow(root,x){
  const row=el(root,"article",null,"kl-box kl-received");
  el(row,"small",x.name+" · "+new Date(x.at).toLocaleString());
  el(row,"strong",x.title||new URL(x.url).hostname);
  el(row,"p",x.url);
  const tools=el(row,"div",null,"kl-row");
  button(tools,"out","Open",()=>openReceived(x));
  button(tools,"bookmark","Bookmark",()=>saveReceived(x));
  button(tools,"clock","Read later",()=>saveReceived(x,true));
  button(tools,"flow","Add to flow",()=>dialog("Add to flow",(box,submit)=>flowDestination(box,submit,x)));
  button(tools,"x","",()=>delivery.dismiss(x),"","Remove from Received");
}
function mailChanged(){
  if(alerts.size)delivery.received().then(items=>{
    const keys=new Set(items.map(messageKey));
    for(const [key,row] of alerts)if(!keys.has(key)){row.remove();alerts.delete(key);}
  });
  schedule();
}
Services.obs.addObserver(mailChanged,"kivo-handoff-changed");
window.addEventListener("unload",()=>Services.obs.removeObserver(mailChanged,"kivo-handoff-changed"),{once:true});
function mountNotices(parent){
  if(stack.parentNode!==parent)parent.append(stack);
  else if(stack.nextSibling)parent.moveBefore(stack,null);
}
function addNotice(row){
  if(row.parentNode===stack)return;
  stack.prepend(row);
  // Animate the arrival, never a layout change or a sidebar reopening.
  if(!row.classList.contains("kl-update")&&stack.isConnected&&!stack.parentNode.hidden&&
     matchMedia("(prefers-reduced-motion: no-preference)").matches){
    row.animate([{opacity:0,transform:"translateY(12px)"},{opacity:1,transform:"none"}],
      {duration:200,easing:"ease-out"});
  }
}

// Native Places commands would save into, or open, the default Library.
// Use the source browser for links on a background or split card.
window.addEventListener("command",event=>{
  const id=event.target.id;
  const menu=id?.startsWith("context-")?window.gContextMenu:null;
  const tab=menu?.browser?gBrowser.getTabForBrowser(menu.browser):gBrowser.selectedTab;
  if(!tab||!m.context(tab))return;
  let perform;
  switch(id){
    case "Browser:ShowAllBookmarks":case "bookmarksShowAll":case "viewBookmarksSidebarKb":
    case "appMenu-bookmarks-button":perform=()=>open("Bookmarks",false,"");break;
    case "Browser:ShowAllHistory":case "menu_showAllHistory":case "appMenu-history-button":
      perform=()=>open("History",false,"");break;
    case "Browser:AddBookmarkAs":case "menu_bookmarkThisPage":case "context-bookmarkpage":
      perform=()=>bookmarkCard(tab);break;
    case "context-bookmarklink":
      perform=()=>saveURL(web(menu.linkURL),menu.linkTextStr,m.context(tab));break;
    case "context-bookmarkframe":
      perform=()=>saveURL(web(menu.contentData.documentURIObject.spec),"",m.context(tab));break;
    default:return;
  }
  event.preventDefault();event.stopImmediatePropagation();
  if(id.startsWith("appMenu-"))PanelUI.hide();
  perform();
},true);

// macOS menu items and keyboard equivalents can dispatch to either the
// menuitem or its XUL command. Keep native editing and navigation intact.
if(Services.appinfo.OS==="Darwin" && !PrivateBrowsingUtils.isWindowPrivate(window)){
  const settings=()=>document.getElementById("card-settings").click();
  const sectionsByCommand=new Map([
    ["Browser:ShowAllHistory","History"],["menu_showAllHistory","History"],
    ["menu_searchHistory","History"],["Browser:ShowAllBookmarks","Bookmarks"],
    ["bookmarksShowAll","Bookmarks"],["menu_searchBookmarks","Bookmarks"],
    ["Tools:Downloads","Downloads"],["menu_openDownloads","Downloads"]
  ]);
  const routes=new Map([
    ["menu_preferences",settings],["menu_settings",settings],["key_preferencesCmdMac",settings],
    ["menu_openFirefoxView",()=>open("Received",false,"")],
    ["menu_showAllTabs",()=>document.getElementById("flow-picker")?.click()],
    ["Browser:AddBookmarkAs",()=>bookmarkCard(gBrowser.selectedTab)],
    ["menu_bookmarkThisPage",()=>bookmarkCard(gBrowser.selectedTab)]
  ]);
  for(const [id,target] of sectionsByCommand)routes.set(id,()=>open(target,false,""));
  window.addEventListener("command",event=>{
    const route=routes.get(event.target.id);
    if(!route || !m.ready || !state)return;
    event.preventDefault();event.stopImmediatePropagation();route();
  },true);
  function rename(id,label){
    const item=document.getElementById(id);
    if(!item)return;
    item.removeAttribute("data-l10n-id");item.setAttribute("label",label);
  }
  const tools=document.getElementById("menu_ToolsPopup");
  if(tools){
    const sync=document.createXULElement("menuitem");
    sync.setAttribute("label","Kivo Sync…");
    sync.addEventListener("command",()=>{
      settings();
      document.querySelector('[aria-controls="settings-sync"]')?.click();
    });
    tools.insertBefore(sync,document.getElementById("menu_openFirefoxView"));
    // Gecko updates the visibility of these items after startup.
    tools.addEventListener("popupshowing",()=>{
      for(const item of tools.querySelectorAll(".sync-ui-item"))item.hidden=true;
    });
  }
  rename("menu_openFirefoxView","Received in Kivo");
  rename("menu_showAllTabs","Show Flows");
  rename("menu_newNavigatorTab","New Card");
  rename("menu_showAllHistory","Open Kivo History");
  rename("bookmarksShowAll","Open Kivo Bookmarks");
  rename("menu_openDownloads","Kivo Downloads");
  rename("menu_bookmarkThisPage","Save or Edit Bookmark…");
  for(const id of ["historyRemoteTabsPromo","bookmarksRemoteTabsPromo","sync-tabs-menuitem",
                   "menu_searchHistory","menu_searchBookmarks","menu_searchTabs","menu_referralsPage"]){
    const item=document.getElementById(id);
    if(item)item.hidden=true;
  }
}
function notice(label,description,go,classes=""){
  const row=document.createElement("div");
  row.className=("kl-notice "+classes).trim();
  const link=button(row,null,"",go,"kl-link",description);
  const title=el(link,"strong",label);
  el(link,"small",description);
  addNotice(row);
  return {row,title};
}
if(!PrivateBrowsingUtils.isWindowPrivate(window)){
  let updateRow;
  const updates=ChromeUtils.importESModule("chrome://browser/content/KivoUpdate.sys.mjs");
  updates.installedNotice().then(info=>{
    if(!info||window.closed)return;
    const show=()=>{
      const tab=gBrowser.tabs.find(t=>!t.closing&&spec(t)===info.url);
      if(tab){close();m.jumpCard(tab);}
      else {
        close();
        m.closeOverview();
        if(m.openPeek(gBrowser.selectedBrowser,info.url,{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({})})){
          m.peek.bar.classList.add("release-peek");
          m.peek.bar.querySelector("strong").textContent="What’s new";
        }else openPage(info.url);
      }
      row.remove();
    };
    const {row}=notice("Kivo updated","You’re running Kivo "+info.label+".",show);
    row.classList.add("kl-delivery","kl-installed");
    const actions=el(row,"div",null,"kl-row");
    button(actions,"out","What’s new",show);
    button(actions,"x","Dismiss",()=>row.remove());
  }).catch(err=>console.warn("Kivo release notice unavailable",err.name));
  updates.observeUpdates(window,(info,restart,dismiss)=>{
    updateRow?.remove();
    if(!info)return;
    const reason=Services.env.get("KIVO_UPDATE_DEFERRED");
    const message={
      busy:"Kivo is still in use. Close all profiles, then launch Kivo again.",
      cancel:"Installation was canceled. Approve the Windows prompt on your next launch.",
      setup:"Setup could not finish. Close all Kivo windows and launch again."
    }[reason];
    const {row}=notice(message?"Kivo update pending":"Kivo update ready",
      message||"Installs the next time you start Kivo.",message?dismiss:restart,"kl-delivery kl-update");
    updateRow=row;
    const actions=el(row,"div",null,"kl-row");
    if(!message)button(actions,"reset","Restart now",restart);
    button(actions,"x","Dismiss",dismiss);
  });
}
function expire(row){
  row.classList.add("kl-timed");
  button(row,"x","",()=>row.remove(),"","Dismiss");
  m.noticeTimer(row,5500,()=>row.remove());
}
function saved(label,text,key,group=""){
  const {row}=notice(label,text,()=>{row.remove();open(key,false,group);});
  expire(row);
}
function notifySavedCopy(path){
  const reveal=()=>showInFolder(path);
  const {row}=notice("Copy saved",PathUtils.filename(path),reveal);
  button(row,"folder","",reveal,"","Show in folder");
  button(row,"x","",()=>row.remove(),"","Dismiss");
}
async function bookmarkCard(tab,groups=false,later=false,group=null){
  return saveURL(spec(tab),tab.label,m.context(tab),groups,later,group);
}
async function saveURL(url,title,context,groups=false,later=false,group=null){
  if(!url)return;
  try{
    const existing=await bookmarks(libraryFor(await libraryReady,context)).fetch({url});
    if(!document.getElementById("library-form"))
      editBookmark(existing?{...existing,url}:null,later,{title,url,group},groups,context);
  }catch(err){failure(err);}
}
const transfers=new Map();
const paused=new WeakSet(),finished=new WeakSet();
function pauseDownload(d){
  paused.add(d);
  return d.cancel();
}
async function resumeDownload(d){
  if(blocked(d))return;
  paused.delete(d);
  // Gecko reports both failed and canceled transfers to our list observer.
  try{await d.start();}catch(error){if(!d.canceled&&!d.error)throw error;}
}
function transfer(d,initial=false){
  if(d.deleted){
    transfers.get(d)?.row.remove();transfers.delete(d);finished.add(d);
    return;
  }
  const state=transferState(d);
  if(!d.stopped||blocked(d))finished.delete(d);
  const done=d.stopped&&!blocked(d)&&(d.succeeded||d.error||state==="Download canceled");
  let item=transfers.get(d);
  if(!item&&done&&(initial||finished.has(d))){finished.add(d);return;}
  if(!item){
    item=notice("",PathUtils.filename(d.target.path),()=>{open("Downloads",false,"");});
    transfers.set(d,item);
  }
  const {title,row}=item;
  title.textContent=state+(!d.stopped&&d.hasProgress?" · "+d.progress+"%":"");
  if(item.state!==state||item.blockedData!==d.hasBlockedData){
    item.state=state;item.blockedData=d.hasBlockedData;
    const link=row.querySelector(".kl-link");
    row.replaceChildren(link);
    row.classList.toggle("kl-blocked",blocked(d));
    row.classList.toggle("kl-delivery",done&&d.succeeded);
    item.bar=null;
    if(blocked(d)){
      blockActions(row,d);
    }else{
      if(!done){
        item.bar=el(row,"progress");item.bar.max=100;
        button(row,d.stopped?"play":"pause","",()=>d.stopped?resumeDownload(d):pauseDownload(d),"",d.stopped?"Resume":"Pause");
      }else{
        const actions=d.succeeded?el(row,"div",null,"kl-row"):row;
        if(d.succeeded){
          openFileButton(actions,d);
          button(actions,"folder","Show in folder",()=>d.showContainingDirectory());
        }
        if(d.error)button(row,"play","",()=>resumeDownload(d),"","Retry");
        button(actions,"x","",()=>{finished.add(d);transfers.delete(d);row.remove();},"","Dismiss");
      }
    }
  }
  if(item.bar){
    if(d.hasProgress)item.bar.value=d.progress;
    else item.bar.removeAttribute("value");
  }
}
let initializing=true;
const observer={
  onDownloadAdded(d){
    if(!downloads.includes(d))downloads.push(d);
    transfer(d,initializing);
    if(!initializing)schedule();
  },
  onDownloadRemoved(d){
    transfers.get(d)?.row.remove();transfers.delete(d);
    downloads=downloads.filter(item=>item!==d);
    schedule();
  },
  onDownloadChanged(d){
    transfer(d);
    if(d.deleted){schedule();return;}
    if(!active||section!=="Downloads")return;
    const update=progress.get(d);
    if(update&&update.state!==transferState(d))schedule();
    else update?.();
  }
};
async function observeDownloads(){
  const {Downloads}=ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
  list=await Downloads.getList(Downloads.PUBLIC);
  if(window.closed)return;
  await list.addView(observer);initializing=false;
  document.documentElement.setAttribute("kivo-downloads","");
}
const downloadsReady=observeDownloads().catch(failure);
async function defaultItems(){
  const db=await P.promiseDBConnection();
  const records=await db.executeCached(`SELECT b.guid, p.url, coalesce(nullif(b.title,''),p.title,p.url) AS title,b.dateAdded AS stamp
    FROM moz_bookmarks b JOIN moz_places p ON p.id=b.fk
    JOIN moz_bookmarks folder ON b.parent=folder.id
    WHERE b.type=1 AND folder.parent<>(SELECT id FROM moz_bookmarks WHERE guid=:tags)
    ORDER BY b.dateAdded DESC`,{tags:P.bookmarks.tagsGuid});
  const map=rows=>rows.map(r=>Object.fromEntries(["guid","url","title","stamp"].map(k=>[k,r.getResultByName(k)]))).filter(x=>web(x.url));
  const past=await db.executeCached(`SELECT guid,url,coalesce(title,url) AS title,last_visit_date AS stamp FROM moz_places
    WHERE hidden=0 AND last_visit_date IS NOT NULL AND (url LIKE :https OR url LIKE :http)
    ORDER BY last_visit_date DESC LIMIT 500`,{https:"https://%",http:"http://%"});
  return [map(records),map(past)];
}
function setContainer(id){
  if(id!==null&&id!==0&&!m.validContext(id))return;
  containerFilter=id;
  books=[];history=[];downloads=[];collection="";drag=null;
  clearSelection();draw();reload().catch(failure);
}
function changeScope(){
  const next=currentContext();
  if(next===scope)return false;
  scope=next;epoch++;
  state=profile&&libraryFor(profile,scope);
  books=[];history=[];query=collection="";filter="All";drag=null;
  clearSelection();resetViews();
  document.documentElement.toggleAttribute("kivo-container",!!scope);
  document.getElementById("library-picker")?.hidePopover();
  gURLBar.view?.invalidateResults?.();
  return true;
}
async function reload(){
  const id=++epoch;
  await libraryReady;
  if(!active||id!==epoch)return;
  if(containerFilter&&!m.validContext(containerFilter))containerFilter=null;
  if(collection&&!libraryFor(profile,targetContext()).collections.includes(collection))collection="";
  const saved=[],visits=[];
  for(const id of stores().filter(included)){
    const [items,past]=id?[libraryFor(profile,id).books,await containerHistory(id)]:await defaultItems();
    for(const x of items)saved.push({...x,owner:id});
    for(const x of past)visits.push({...x,owner:id});
  }
  saved.sort((a,b)=>b.stamp-a.stamp);
  await downloadsReady;
  const historyList=await DownloadHistory.getList();
  const files=(await historyList.getAll()).filter(d=>d.start||d.succeeded&&d.target.path);
  const inbox=await delivery.received();
  if(!active||id!==epoch)return;
  received=inbox;books=saved;history=visits;downloads=files.filter(d=>included(transferOwner(d))).reverse();draw();
}
function schedule(){
  if(!active)return;
  clearTimeout(timer);timer=setTimeout(()=>reload().catch(failure),120);
}
function bookmark(parent,x){
  const state=shelf(x);
  const tile=el(parent,"article",null,"kl-tile"),data=meta(x);
  tile.libraryItem=x;tile.draggable=!expanded;
  tile.ondragstart=e=>{
    if(expanded)return e.preventDefault();
    drag=x;e.dataTransfer.setData("application/x-kivo-library",x.guid);e.dataTransfer.effectAllowed="copy";
  };
  tile.ondragend=()=>{drag=null;host.removeAttribute("data-kl-drop");};
  const cover=button(tile,null,"",()=>detail(x),"kl-cover",x.title);
  const domain=new URL(x.url).hostname;
  const hue=Array.from(domain).reduce((h,c)=>(h*31+c.charCodeAt(0))%360,0);
  const art=el(cover,"span",domain.replace(/^www\./,"")[0].toUpperCase(),"kl-art");
  art.style.setProperty("--h",hue);
  const image=el(art,"img");image.draggable=false;image.alt="";image.loading="lazy";
  if(x.owner)image.remove();else{image.onerror=()=>image.remove();image.src=PageThumbs.getThumbnailURL(x.url);}
  const body=el(cover,"span",null,"kl-body");
  el(body,"strong",x.title||domain);
  const line=el(body,"span",null,"kl-meta");
  const fav=el(line,"img");fav.draggable=false;fav.alt="";if(x.owner)fav.remove();else fav.src="page-icon:"+x.url;
  el(line,"span",domain);el(line,"time",new Date(x.stamp/1000).toLocaleDateString());
  const footer=el(tile,"div",null,"kl-actions");
  if(expanded){
    const group=collection||data.groups?.[0];
    button(footer,"folder",group?group+(data.groups.length>1?" +"+(data.groups.length-1):""):"Add to collection",
      ()=>organize(x),"kl-group",group?"Manage collections · "+data.groups.join(", "):"Add to collection");
    const later=button(footer,"clock","",()=>{state.meta[x.guid]={...meta(x),later:!data.later};saveLibrary();},
      data.later?"chosen":"",data.later?"Remove from Read later":"Save for later");
    later.setAttribute("aria-pressed",String(!!data.later));
    button(footer,"check","",()=>{state.meta[x.guid]={...meta(x),read:!data.read};saveLibrary();},
      data.read?"chosen":"",data.read?"Mark unread":"Mark read");
  }
  button(footer,"dots","",()=>detail(x),"","Bookmark actions");
}
function media(){return workspaceItems().filter(n=>!n.archived&&n.asset&&/\.(png|jpe?g|webp|gif|avif|mp4|webm|mov|ogg|mp3|wav)$/i.test(n.asset.name));}
function counts(){
  const items=workspaceItems();
  return {Bookmarks:books.length,"Read later":books.filter(x=>meta(x).later).length,
    Received:received.length,Downloads:downloads.length,History:history.length,Media:media().length,
    Notes:items.filter(n=>!n.archived&&!n.asset).length,Files:items.filter(n=>!n.archived&&n.asset).length,
    Trash:items.filter(n=>n.archived).length,"Saved flows":profile.saved.length,Routing:profile.rules.length};
}
function choose(key,group="",owner=targetContext()){
  if(key!==section||group!==collection)rememberView();
  if(group&&containerFilter!==owner)setContainer(owner);
  clearSelection();section=key;collection=group;filter="All";query="";draw();
}
function navigation(parent){
  const nums=counts();
  el(parent,"h3","Library");
  function entry(key,group,index,total,owner){
    const b=button(parent,group?null:sections[key],group||key,()=>{if(parent.hasAttribute("popover"))parent.hidePopover();choose(key,group,owner);},"kl-entry");
    b.libraryEntry={key,group,owner};
    if(group){
      const dot=el(b,"i");dot.style.background=colors[index%colors.length];b.prepend(dot);
    }
    b.classList.toggle("chosen",section===key&&collection===group);
    el(b,"small",total);
  }
  for(const key of Object.keys(sections)){
    if(key==="Trash")continue;
    entry(key,"",0,nums[key]);
  }
  const head=el(parent,"h3","Collections");
  button(head,"plus","",()=>{if(parent.hasAttribute("popover"))parent.hidePopover();collectionForm();},"","New collection");
  let any=false;
  for(const owner of stores().filter(included)){
    const names=libraryFor(profile,owner).collections;
    if(!names.length)continue;
    any=true;
    if(containerFilter===null)el(parent,"small",nameOf(owner),"kl-collection-owner");
    names.forEach((name,i)=>entry("Bookmarks",name,i,books.filter(x=>x.owner===owner&&meta(x).groups?.includes(name)).length,owner));
  }
  if(!any)button(parent,"folder","Create a collection",collectionForm);
  entry("Trash","",0,nums.Trash);
  parent.lastElementChild.classList.add("kl-trash-entry");
}
// Selection is scoped to the displayed results. Use Places GUIDs across
// asynchronous refreshes and object identity for workspace items/transfers.
const selected=new Set();
let anchor,bar,selecting=false;
function clearSelection(){
  selected.clear();anchor=null;selecting=false;
}
function rows(){
  return [...area.querySelectorAll("[data-kl-item]")].filter(row=>!row.closest("[hidden]"));
}
function identify(row){
  const x=row.libraryItem;
  return x.guid!=null&&x.owner!=null?x.owner+"/"+x.guid:x.guid??x;
}
function selectAll(){
  selecting=true;
  for(const row of rows())selected.add(identify(row));
  updateSelection();
}
function bindSelection(){
  for(const row of area.querySelectorAll(".kl-tile,.kl-box,.kl-media,.note-row,.file-row,.trash-row")){
    if(row.libraryItem)row.dataset.klItem="";
  }
  updateSelection();
}
function updateSelection(){
  const shown=rows(),keys=new Set(shown.map(identify));
  for(const id of selected)if(!keys.has(id))selected.delete(id);
  bar.replaceChildren();bar.hidden=!shown.length;
  for(const row of shown)row.toggleAttribute("data-kl-selected",selected.has(identify(row)));
  if(!shown.length)return;
  if(!selecting){
    button(bar,"check","Select",()=>{selecting=true;updateSelection();},"",Services.appinfo.OS==="Darwin"?"Select items · Command+click or Shift+click":"Select items · Ctrl+click or Shift+click");
    return;
  }
  el(bar,"small",selected.size+" selected");
  button(bar,null,"Select all",selectAll);
  if(selected.size){
    if(section==="Trash")button(bar,"reset","Restore",()=>bulk("restore"));
    if(section==="Read later")button(bar,"clock","Remove from queue",()=>bulk("queue"));
    const label=section==="Downloads"?"Clear completed":section==="Trash"?"Delete forever":
      ["Notes","Files","Media"].includes(section)?"Move to Trash":section==="Read later"?"Delete bookmarks":"Delete";
    button(bar,"trash",label,()=>bulk("delete"),"kl-danger");
  }
  button(bar,"x","",()=>{clearSelection();updateSelection();},"","Exit selection");
}
function selectClick(e){
  const row=e.target.closest?.("[data-kl-item]");
  if(!row||!(selecting||e.ctrlKey||e.metaKey||e.shiftKey))return;
  e.preventDefault();e.stopImmediatePropagation();
  const id=identify(row),ids=rows().map(identify),start=ids.indexOf(anchor),end=ids.indexOf(id);
  selecting=true;
  if(e.shiftKey&&start>=0){
    if(!e.ctrlKey&&!e.metaKey)selected.clear();
    for(const key of ids.slice(Math.min(start,end),Math.max(start,end)+1))selected.add(key);
  }else{
    if(selected.has(id))selected.delete(id);else selected.add(id);
    anchor=id;
  }
  updateSelection();
}
function bulk(op){
  const kind=section,items=rows().filter(row=>selected.has(identify(row))).map(row=>row.libraryItem);
  confirmBulk(kind,items,op);
}
function confirmPurge(items){
  const snapshot=items.filter(n=>n.archived).map(n=>({n,time:n.removedAt,owner:m.canvasItems.space(n)}));
  if(!snapshot.length)return;
  const owners=[...new Set(snapshot.map(x=>x.owner))];
  dialog("Delete permanently?",(box,submit)=>{
    box.classList.add("kl-purge");
    const name=snapshot.length===1?"“"+(snapshot[0].n.title||"Untitled")+"”":snapshot.length+" items";
    const scope=owners.length===1?owners[0].name:owners.length+" workspaces";
    el(box,"p",name+" will be deleted from "+scope+" and its Trash. This includes saved note versions.");
    el(box,"p","Shared items will also be removed on synced devices. Linked items and existing backups are kept. This can’t be undone.","kl-summary");
    const actions=el(box,"div",null,"kl-row");
    const cancel=button(actions,null,"Cancel",()=>box.close());
    cancel.autofocus=true;
    const remove=submit("Delete permanently",async()=>{
      const current=new Set(m.canvasItems.all());
      if(snapshot.some(({n,time,owner})=>!current.has(n)||!n.archived||n.removedAt!==time||m.canvasItems.space(n)!==owner))
        throw Error("Trash changed. Close this dialog and review it again.");
      m.canvasItems.bulk(snapshot.map(x=>x.n),"purge",owners);
      clearSelection();draw();
    });
    actions.append(remove);
  });
}
function confirmBulk(kind,items,op){
  if(kind==="Trash"&&op==="delete")return confirmPurge(items);
  const ids=new Set(items);
  if(!items.length)return;
  const descriptions={
    History:"Remove visits to the selected addresses in their respective containers. Synced history will also be removed on other devices.",
    Bookmarks:"Delete these bookmarks from all collections. Open cards stay in place.",
    Downloads:"Remove completed transfers from the list. Files, paused and active downloads stay in place.",
    Routing:"Remove the selected routing rules.",
    "Saved flows":"Remove saved copies. Open flows stay in place."
  };
  const description=op==="restore"?"Restore selected items to their workspace.":op==="queue"?"Keep these bookmarks and remove them from Read later.":
    descriptions[kind==="Read later"?"Bookmarks":kind]||"Move the selected items to workspace Trash.";
  dialog(`${kind} · ${items.length} selected`,(box,submit)=>{
    el(box,"p",description);
    submit(op==="restore"?"Restore":op==="queue"?"Remove from queue":kind==="Downloads"?"Clear completed":"Confirm",async()=>{
      if(kind==="History"){
        for(const [owner,group] of byOwner(items)){
          if(owner)await removeVisits(owner,group.map(x=>x.url));
          else await P.history.remove(group.map(x=>x.guid));
        }
      }
      else if(op==="queue")for(const x of items)shelf(x).meta[x.guid]={...meta(x),later:false};
      else if(kind==="Bookmarks"||kind==="Read later"){
        await removeBookmarks(items);
      }else if(kind==="Downloads"){
        for(const d of items)if(d.succeeded)await removeTransfer(d);
      }else if(kind==="Routing")profile.rules=profile.rules.filter(x=>!ids.has(x));
      else if(kind==="Saved flows")profile.saved=profile.saved.filter(x=>!ids.has(x));
      else m.canvasItems.bulk(items,op,workspaces());
      clearSelection();saveLibrary();await reload();
    });
  });
}
function contents(root){
  root.replaceChildren();
  progress.clear();
  const has=x=>m.flows.some(f=>f.tabs.some(t=>m.context(t)===x.owner&&spec(t)===x.url));
  if(["Bookmarks","Read later"].includes(section)){
    let rows=books.filter(x=>{
      const a=meta(x);
      return (!collection||a.groups?.includes(collection))&&(section==="Bookmarks"||a.later)&&
        (filter==="All"||(filter==="On canvas"?has(x):filter==="Unread"?!a.read:a.read))&&
        matches(x.url,x.title,a.note,a.tags,a.groups);
    });
    if(sort==="A–Z")rows.sort((a,b)=>a.title.localeCompare(b.title));
    if(sort==="Oldest")rows.reverse();
    groups(root,rows,(block,group)=>{
      const grid=el(block,"div",null,"kl-grid");grid.dataset.view=expanded?view:"Sidebar";
      for(const x of group)bookmark(grid,x);
    });
    if(!rows.length)el(root,"p",filter==="On canvas"&&!query?"No bookmarks are open in this workspace with the same container. Use Bookmark actions → Add to canvas.":query||filter!=="All"?"No matching bookmarks.":collection?"Save a bookmark here or use the folder button on a bookmark to add it.":section==="Bookmarks"?"Save a web page here without adding a card.":"Use the clock on a bookmark to save it for later.","kl-empty");
    return;
  }
  if(section==="Received"){
    for(const x of received.filter(x=>matches(x.name,x.title,x.url)))receivedRow(root,x);
    if(!root.children.length)el(root,"p",query?"No matching links.":"Links sent from other devices will appear here.","kl-empty");
    return;
  }
  if(section==="Routing")routing(root);
  if(section==="Downloads")groups(root,downloads.filter(d=>matches(d.target.path)&&
    (filter==="All"||(filter==="Completed"?d.succeeded:!d.succeeded))),
    (block,items)=>items.forEach(d=>downloadRow(block,d)),transferOwner);
  if(section==="History")groups(root,history.filter(x=>matches(x.title,x.url)),(block,items)=>items.forEach(x=>{
    const row=el(block,"div",null,"kl-box kl-row kl-history");row.libraryItem=x;
    const b=button(row,"out",x.title||x.url,()=>openPage(x.url,undefined,false,x.owner),"kl-grow",x.url);
    el(row,"small",new Date(x.stamp/1000).toLocaleString());
    button(row,"bookmark","",()=>editBookmark(null,false,x),"","Save bookmark");
  }));
  if(section==="Saved flows")for(const s of profile.saved.filter(s=>matches(s.name,...s.pages.map(p=>p.title)))){
    const box=el(root,"article",null,"kl-box");
    box.libraryItem=s;el(box,"strong",s.name+" · "+s.pages.length);
    el(box,"p",s.pages.map(p=>p.title).join(" · "));
    const row=el(box,"div",null,"kl-row");
    button(row,"flow","Restore as new flow",()=>restore(s));
    button(row,"trash","",()=>dialog("Remove saved flow?",(box,submit)=>{
      el(box,"p",s.name);submit("Remove",()=>{profile.saved=profile.saved.filter(x=>x!==s);saveLibrary();});
    }),"","Remove saved flow");
  }
  if(section==="Media"){
    const grid=el(root,"div",null,"kl-grid");
    for(const n of media().filter(n=>matches(n.title,n.asset.name))){
      const tile=button(grid,null,"",()=>m.files.open(n),"kl-media",n.title);
      tile.libraryItem=n;m.files.picture(tile,n.asset);el(tile,"strong",n.title);
      if(workspaces().length>1)el(tile,"small",m.canvasItems.space(n).name);
    }
    if(!grid.children.length)el(root,"p","No matching media.","kl-empty");
  }
  if(["Notes","Files","Trash"].includes(section)){
    m.noteSidebar(root,section==="Notes"?true:section.toLowerCase(),workspaces());
    if(section==="Trash"){
      const empty=root.querySelector(".trash-head button");
      if(empty)empty.hidden=true;
    }
    return;
  }
  if(!root.children.length)el(root,"p","Nothing here yet.","kl-empty");
}
function draw(){
  if(!active||!sidebar||!state)return;
  if(workspaceFilter!==null&&!workspaces().length)workspaceFilter=null;
  const key=[containerFilter,workspaceFilter,section,collection,expanded,view,filter,query].join("|");
  const scroll=area?.dataset.key===key?area.scrollTop:0;
  const side=sidebar.querySelector(".kl");
  if(!side)return;
  const old=side.querySelector(".kl-nav")?.scrollTop||0;
  side.replaceChildren();panel.replaceChildren();panel.hidden=!expanded;
  button(side,expanded?"canvas":"expand",expanded?"Show canvas":"Expand Library",()=>{
    rememberView();
    if(expanded){minimize();m.closeOverview();m.showLibraryCanvas();}
    else{expanded=true;m.closeOverview();m.files.pauseCanvas();draw();}
  },"kl-switch");
  if(expanded){
    const nav=el(side,"nav",null,"kl-nav");navigation(nav);nav.scrollTop=old;
  }else{
    const pick=button(side,collection?"folder":sections[section],collection||section,()=>{
      const menu=m.popup("library-picker",pick);
      menu.classList.add("kl","kl-nav");
      menu.setAttribute("aria-label","Library sections and collections");
      const r=pick.getBoundingClientRect();
      menu.style.width=r.width+"px";
      menu.style.left=r.left+"px";
      navigation(menu);
      menu.querySelector(".chosen")?.focus();
    },"kl-switch kl-picker");
    icon(el(pick,"b"),"down");
  }
  const target=expanded?panel:side;
  const head=el(target,"div",null,"kl-row");
  if(expanded){
    const heading=el(head,"div",null,"kl-grow kl-heading");
    el(heading,"h1",collection||section).title=collection||section;
    if(collection)button(heading,"edit","",()=>manageCollection(collection),"","Edit collection");
  }
  if(["Bookmarks","Read later","History","Downloads"].includes(section)){
    const picker=select(head,[["all","All Containers"],...stores().map(id=>[id,nameOf(id)])],
      containerFilter??"all",v=>setContainer(v==="all"?null:Number(v)));
    picker.className="kl-identity";
    picker.setAttribute("aria-label","Filter Library by container");
    picker.title="Filter Library without switching accounts";
  }
  if(["Notes","Files","Media","Trash"].includes(section)){
    const picker=select(head,[["","All Workspaces"],...m.spaces.map(w=>[w.id,w.name])],
      workspaceFilter??"",id=>{clearSelection();workspaceFilter=id||null;draw();});
    picker.className="kl-identity";
    picker.setAttribute("aria-label","Filter Library by workspace");
  }
  const search=el(head,"input",null,"kl-search");
  search.type="search";search.placeholder="Search "+(collection||section);search.value=query;
  const workspaceItems=["Notes","Files","Trash"].includes(section);
  if(workspaceItems)search.remove();
  const filters=section==="Downloads"?["All","Active","Completed"]:section==="Read later"?["All","Unread","Read"]:section==="Bookmarks"?["All","Unread","On canvas"]:[];
  if(filters.length){
    const tools=el(target,"div",null,"kl-row kl-tools");
    for(const v of filters)button(tools,null,v,()=>{clearSelection();filter=v;draw();},filter===v?"chosen":"",v==="On canvas"?"Pages open in this workspace in the same container":v);
    if(expanded&&section!=="Downloads"){
      select(tools,["Recent","Oldest","A–Z"].map(v=>[v,v]),sort,v=>{sort=v;draw();});
      for(const [v,i] of [["Grid","grid"],["List","rows"],["Compact","list"]])button(tools,i,"",()=>{view=v;draw();},view===v?"chosen":"",v);
    }
  }
  bar=el(target,"div",null,"kl-row kl-selection");
  area=el(target,"div",null,"kl-items");area.dataset.key=key;
  area.addEventListener("click",selectClick,true);
  area.addEventListener("input",()=>{clearSelection();bindSelection();});
  contents(area);bindSelection();area.scrollTop=scroll;
  search.oninput=()=>{query=search.value;clearSelection();contents(area);bindSelection();area.scrollTop=0;};
  const [label,fn,i]=sectionActions()[section];
  const footer=sidebar.querySelector(".kl-footer");
  footer.replaceChildren();
  const cta=button(footer,i||"plus",label,fn,"kl-primary");
  if(section==="Received")cta.disabled=!m.portableURL(spec(gBrowser.selectedTab));
  if(section==="Trash")cta.disabled=area.querySelector(".trash-head button")?.disabled??true;
}
function sectionActions(){
  return {
    Bookmarks:["Save bookmark",()=>editBookmark()],"Read later":["Save for later",()=>editBookmark(null,true)],
    Received:["Send current page…",()=>sendLink({url:spec(gBrowser.selectedTab),title:gBrowser.selectedTab.label,card:m.identity(gBrowser.selectedTab)}),"send"],
    Downloads:["Open downloads folder",async()=>{
      const {Downloads}=ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
      const dir=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      dir.initWithPath(await Downloads.getPreferredDownloadsDirectory());dir.launch();
    },"folder"],
    Media:["Add images",()=>inDestination(()=>m.files.pick(true))],
    History:containerFilter===null?["Filter by container",()=>area.parentElement.querySelector(".kl-identity")?.focus(),"reset"]:
      containerFilter?["Clear container history…",clearHistory,"reset"]:["Manage history",()=>PlacesCommandHook.showPlacesOrganizer("History"),"reset"],
    Routing:["New rule",()=>ruleForm()],"Saved flows":["Save current flow",()=>saveFlow(),"flow"],
    Files:["Add files",()=>inDestination(()=>m.files.pick())],Notes:["New note",()=>inDestination(()=>m.newNote())],
    Trash:["Empty Trash",()=>area.querySelector(".trash-head button")?.click(),"trash"]
  };
}
function clearHistory(){
  const context=containerFilter;
  if(context===null)return;
  dialog("Clear browsing history?",(box,submit)=>{
    el(box,"p","Remove all visits in "+m.contextName(context)+", including older visits outside this list. If history sync is on, the same visits will be removed on other devices. Other containers and open cards stay in place.");
    submit("Clear history",async()=>{
      if(context)await removeVisits(context);else await P.history.clear();
      await reload();
    });
  });
}
async function bookmarkFile(exporting){
  const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  fp.init(window.browsingContext,exporting?"Export bookmarks":"Import bookmarks",
    exporting?Ci.nsIFilePicker.modeSave:Ci.nsIFilePicker.modeOpen);
  fp.appendFilters(Ci.nsIFilePicker.filterHTML);
  if(exporting)fp.defaultString="bookmarks.html";
  if(await new Promise(resolve=>fp.open(resolve))===Ci.nsIFilePicker.returnCancel)return;
  const {BookmarkHTMLUtils}=ChromeUtils.importESModule("resource://gre/modules/BookmarkHTMLUtils.sys.mjs");
  if(exporting)await BookmarkHTMLUtils.exportToFile(fp.file.path);
  else {await BookmarkHTMLUtils.importFromURL(fp.fileURL.spec);await reload();}
}
function context({key,group,owner},item,divider){
  const [title,perform]=sectionActions()[key];
  const add=(id,label,fn,enabled=true)=>{
    item(id,label,async()=>{try{await fn();}catch(e){failure(e);}}).disabled=!enabled;
  };
  const current=gBrowser.selectedTab;
  if(group){
    add("rename","Rename collection…",()=>manageCollection(group,false,owner));
    add("save","Add current page…",()=>bookmarkCard(current,false,false,group),!!spec(current)&&owner===scope);
    divider();
    add("delete","Delete collection…",()=>manageCollection(group,true,owner));
    return;
  }
  if(key==="Bookmarks"){
    add("save","Save current page…",()=>bookmarkCard(current),!!spec(current));
    add("new","New collection…",collectionForm);
    divider();
    if(containerFilter!==0)return;
    add("import","Import bookmarks from HTML…",()=>bookmarkFile(false));
    add("export","Export bookmarks to HTML…",()=>bookmarkFile(true));
  }else if(key==="Received"){
    add("send",title,perform,m.portableURL(spec(current)));
  }else if(key==="Read later"){
    const queue=books.filter(x=>meta(x).later);
    add("save","Save current page for later…",()=>bookmarkCard(current,false,true),!!spec(current));
    add("default","Mark all as read",()=>{
      for(const x of queue)if(meta(x).later)shelf(x).meta[x.guid]={...meta(x),read:true};
      saveLibrary();draw();
    },queue.some(x=>!meta(x).read));
    const read=queue.filter(x=>meta(x).read);
    add("clear","Clear read items…",()=>confirmBulk(key,read,"queue"),!!read.length);
  }else if(key==="Trash"){
    const trash=workspaceItems().filter(n=>n.archived);
    add("clear","Empty Trash…",()=>confirmBulk(key,trash,"delete"),!!trash.length);
    add("settings","Trash retention…",()=>{
      document.getElementById("card-settings").click();
      document.querySelector('[aria-controls="settings-backups"]').click();
      document.getElementById("trash-days").focus();
    },!!document.getElementById("trash-days"));
  }else{
    add(key==="History"?"history":key==="Downloads"?"attach":"new",title,perform);
    if(key==="History"&&containerFilter===0){
      add("reset","Clear recent data across all containers…",()=>Sanitizer.showUI(window));
      add("clear","Clear all history…",clearHistory);
    }else if(key==="Downloads"){
      const resumable=d=>!blocked(d)&&d.stopped&&d.canceled&&!d.succeeded&&!d.error&&(d.hasPartialData||paused.has(d));
      const batch=async(test,fn)=>Promise.all((await list.getAll()).filter(test).map(fn));
      add("pause","Pause all downloads",()=>batch(d=>!d.stopped,pauseDownload),downloads.some(d=>!d.stopped));
      add("resume","Resume all downloads",()=>batch(resumable,resumeDownload),downloads.some(resumable));
      const done=downloads.filter(d=>d.succeeded);
      add("clear","Clear completed downloads…",()=>confirmBulk(key,done,"delete"),!!done.length);
    }else if(["Files","Notes","Media"].includes(key)){
      const boxes=key==="Media"?media().filter(n=>m.canvasItems.space(n)===m.activeSpace()):m.noteBoxes().filter(n=>!!n.asset===(key==="Files"));
      add("canvas","Show on canvas",()=>{minimize();m.fitItems(boxes);},!!boxes.length);
    }
  }
}
// Library visits belong to this window and this card. Null is the Cards
// boundary. Never insert Library locations into Gecko's page session history.
const pastViews=[],futureViews=[];
let originTab,originURL;
function snapshot(){
  return active?{section,collection,expanded,query,filter,sort,view,containerFilter,workspaceFilter,scroll:area?.scrollTop||0}:null;
}
function resetViews(){
  pastViews.length=futureViews.length=0;
  originTab=null;
}
function rememberView(){
  futureViews.length=0;
  if(!active){
    resetViews();
    originTab=gBrowser.selectedTab;
  }
  pastViews.push(snapshot());
  if(pastViews.length>100)pastViews.splice(1,1);
}
function navigate(direction){
  if(!active){
    if(!futureViews.length)return false;
    if(originTab!==gBrowser.selectedTab||originURL!==gBrowser.selectedBrowser.currentURI.spec||direction<0){
      resetViews();return false;
    }
  }
  if(document.querySelector("dialog[open],#card-options:popover-open,.card-popup:popover-open"))return true;
  const [from,to]=direction<0?[pastViews,futureViews]:[futureViews,pastViews];
  // Even at the end of the list a visible Library owns Forward.
  if(!from.length)return active;
  to.push(snapshot());
  const entry=from.pop();
  if(!entry){
    originURL=gBrowser.selectedBrowser.currentURI.spec;
    close(true);m.refreshSidebar();
    gBrowser.selectedBrowser.focus();
    return true;
  }
  clearSelection();
  ({section,collection,expanded,query,filter,sort,view,containerFilter,workspaceFilter}=entry);
  books=[];history=[];downloads=[];
  showView();
  if(area)area.scrollTop=entry.scroll;
  return true;
}
function minimize(){if(active&&expanded){expanded=false;draw();}}
function close(traversing=false){
  if(!traversing)resetViews();
  if(containerFilter!==null){containerFilter=null;books=[];history=[];downloads=[];collection=query="";}
  workspaceFilter=null;
  active=false;panel.hidden=true;panel.replaceChildren();drag=null;progress.clear();
  sidebar?.removeAttribute("data-library");area=null;
  clearTimeout(timer);clearTimeout(refreshTimer);epoch++;
  clearSelection();
}
function open(key=section,compact=false,group=key===section?collection:""){
  const changed=key!==section||group!==collection;
  if(!active||changed||expanded===compact)rememberView();
  if(changed){clearSelection();section=key;collection=group;query="";filter="All";}
  expanded=!compact;
  showView();
}
function showView(){
  active=true;m.closeOverview();m.files.pauseCanvas();m.showLibrarySidebar();
  if(state)draw();
  reload().catch(failure);
}
function render(parent){
  sidebar=parent;
  parent.toggleAttribute("data-library",active);
  const tabs=el(parent,"div",null,"note-tabs kl-tabs");
  const cards=button(tabs,"drawer","Cards",()=>{close();m.refreshSidebar();});
  const library=button(tabs,"library","Library",()=>{if(!active)open(section,!expanded);});
  for(const [b,on] of [[cards,!active],[library,active]])b.setAttribute("aria-pressed",String(on));
  if(active){
    el(parent,"div",null,"kl");
    // Keep activity outside the section redraw so live controls retain focus.
    mountNotices(parent);
    el(parent,"div",null,"kl kl-footer");
    draw();
  }
  return !active;
}
function reuse(parent){
  if(!active||!parent.hasAttribute("data-library"))return false;
  const heading=parent.querySelector(".side-heading strong");
  if(heading)heading.textContent=m.activeSpace().name;
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(()=>{
    if(!active||document.activeElement?.closest?.(".kl input,.kl select"))return;
    if(["Notes","Files","Trash","Media"].includes(section)||filter==="On canvas")draw();
  },180);
  return true;
}
m.library={confirmPurge,navigate,get handlesDownloads(){return !initializing;},sendLink,notifyReceived,notifySavedCopy,icon,context,saveFlow,mountNotices,activityStack:stack,addNotice,bookmarkCard,canBookmark:t=>!!spec(t),render,reuse,open,close,minimize,get active(){return active;},get expanded(){return active&&expanded;},
  openStartupLinks(){
    libraryReady.then(window.kivoOpenExternal,window.kivoOpenExternal);
  },
  externalFloat(url,options){
    if(m.openCloudInvitation?.(url))return true;
    if(!m.ready||!m.openFloat||window.kivoOpeningList||options.inBackground||!web(url)||
       !Services.prefs.getBoolPref("cardbrowser.float.external",true))return false;
    const route=matchRoute(url);
    const flow=route?.f||m.current();
    const context=route?.context??(options.userContextId||m.newContext(flow));
    // Never discard a busy Float or switch an existing page's cookie jar.
    const w=m.floatWindow;
    if(w&&!w.closed&&(!w.gBrowser?.selectedBrowser||
        m.context(w.gBrowser.selectedTab)!==context))return false;
    m.openFloat(url,{...options,userContextId:context},flow);
    return true;
  },
  route(url,options){
    const result=matchRoute(url);if(!result)return;
    options.eventDetail={kivoFlow:result.f.id};options.userContextId=result.context;
  }
};
changeScope();
libraryReady.then(s=>{profile=s;state=libraryFor(s,scope);}).catch(failure);
gBrowser.tabContainer.addEventListener("TabSelect",()=>{
  if(changeScope()&&active){
    draw();
    reload().catch(failure);
  }
  if(m.keepingView)return;
  resetViews();
  if(active){originTab=gBrowser.selectedTab;pastViews.push(null);}
  minimize();
});
Services.obs.addObserver(schedule,"kivo-library-changed");
const historyChanged=()=>{if(section==="History")schedule();};
const placesChanged=events=>{
  if(active&&included(0)&&events.some(e=>section==="History"||e.type.startsWith("bookmark-")))schedule();
};
const changes=["bookmark-added","bookmark-removed","bookmark-title-changed","bookmark-url-changed","page-visited","page-removed","history-cleared"];
P.observers.addListener(changes,placesChanged);
window.addEventListener("unload",()=>P.observers.removeListener(changes,placesChanged),{once:true});
Services.obs.addObserver(historyChanged,"kivo-container-history-changed");
window.addEventListener("unload",()=>{close();list?.removeView(observer);Services.obs.removeObserver(schedule,"kivo-library-changed");Services.obs.removeObserver(historyChanged,"kivo-container-history-changed");},{once:true});
window.addEventListener("keydown",e=>{
  if(m.ready&&!e.isComposing&&e.altKey&&!e.ctrlKey&&!e.shiftKey&&!e.metaKey&&
      (e.key==="ArrowLeft"||e.key==="ArrowRight")&&navigate(e.key==="ArrowLeft"?-1:1)){
    e.preventDefault();e.stopImmediatePropagation();return;
  }
  if(!m.ready||e.isComposing||document.querySelector("dialog[open],#card-options:popover-open,.card-popup:popover-open"))return;
  const ctrl=e.ctrlKey&&!e.altKey&&!e.shiftKey&&!m.shortcut(e);
  const key=e.key.toLowerCase();
  if(active&&area&&!e.target.closest?.("input,textarea,select,[contenteditable]")&&
     (expanded||e.target.closest?.(".kl"))){
    if((ctrl||e.metaKey&&!e.altKey&&!e.shiftKey)&&key==="a"||selecting&&["Escape","Delete"].includes(e.key)){
      e.preventDefault();e.stopImmediatePropagation();
      if(key==="a")selectAll();
      else if(e.key==="Escape"){clearSelection();updateSelection();}
      else if(!e.repeat)bulk("delete");
      return;
    }
  }
  const shortcuts={b:"Bookmarks",h:"History",j:"Downloads"};
  if(ctrl&&Object.hasOwn(shortcuts,key)){
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat){open(shortcuts[key],false,"");}
  }else if(ctrl&&key==="d"&&state){
    e.preventDefault();e.stopImmediatePropagation();
    const url=spec(gBrowser.selectedTab);
    if(!url)return editBookmark();
    bookmarkCard(gBrowser.selectedTab);
  }else if(active&&e.key==="Escape"){
    e.preventDefault();e.stopImmediatePropagation();
    if(expanded)minimize();else{close();m.refreshSidebar();}
  }
},true);
for(const event of ["dragover","drop"])host.addEventListener(event,e=>{
  if(!drag||expanded||!active||e.target.closest?.("#pins-sidebar")||
     !e.dataTransfer.types.includes("application/x-kivo-library"))return;
  e.preventDefault();e.stopImmediatePropagation();e.dataTransfer.dropEffect="copy";
  if(event==="dragover"){host.setAttribute("data-kl-drop","");return;}
  const rect=deck.getBoundingClientRect(),c=m.camera(),x=drag;drag=null;host.removeAttribute("data-kl-drop");
  place(x,{x:c.x+(e.clientX-rect.left)/c.zoom,y:c.y+(e.clientY-rect.top)/c.zoom});
},true);
})();

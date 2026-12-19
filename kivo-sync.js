// Preview 31. Each independent profile owns one encrypted replica. The folder
// never contains a live SQLite database, Firefox session or plaintext manifest.
(()=>{
  const m=window.CardFlows,db=m.database,{el,action}=m;
  const id=()=>crypto.randomUUID(),uuid=/^[a-f0-9-]{36}$/;
  const encode=new TextEncoder(),decode=new TextDecoder("utf-8",{fatal:true});
  const json=JSON.stringify;
  const canonical=v=>json(v,(_,x)=>x && typeof x==="object" && !Array.isArray(x)
    ?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
  const same=(a,b)=>canonical(a)===canonical(b);
  const marker="kivo-sync-31.vault";
  const signature=encode.encode("KIVOS31");
  const metaLimit=64*1024*1024;
  const file=(folder,name)=>PathUtils.join(folder,name);
  let lastCheckpoint,parsed;
  function checkpoint(){
    if(lastCheckpoint!==db.syncState){
      lastCheckpoint=db.syncState;
      parsed=JSON.parse(lastCheckpoint||"null");
    }
    return parsed;
  }
  const fail=message=>{throw Object.assign(Error(message),{notice:message});};
  const retry="Workspace changed. Retrying on the next pass.";
  let session,busy=false,notice="",review,ui;
  async function read(path,limit){
    const bytes=await IOUtils.read(path,{maxBytes:limit+1});
    if(bytes.length>limit) fail("Sync file exceeds the preview limit.");
    return bytes;
  }
  async function put(path,bytes,create=false){
    const tmpPath=path+"."+id()+".tmp";
    try{
      await IOUtils.write(tmpPath,bytes,{flush:true});
      await IOUtils.move(tmpPath,path,{noOverwrite:create});
    }finally{await IOUtils.remove(tmpPath,{ignoreAbsent:true});}
  }
  async function crypt(key,label,bytes,encrypt){
    const iv=encrypt?crypto.getRandomValues(new Uint8Array(12)):bytes.slice(0,12);
    const options={name:"AES-GCM",iv,additionalData:encode.encode("Kivo folder 31/"+label)};
    if(!encrypt) return new Uint8Array(await crypto.subtle.decrypt(options,key,bytes.subarray(12)));
    const result=await crypto.subtle.encrypt(options,key,bytes);
    const packed=new Uint8Array(12+result.byteLength);
    packed.set(iv);packed.set(new Uint8Array(result),12);
    return packed;
  }
  async function unlock(folder,password,create){
    const path=file(folder,marker);
    if(!password || (create && password.length<12)) fail("Use at least 12 characters for a new sync passphrase.");
    if(create && (await IOUtils.getChildren(folder)).length) fail("Choose an empty folder when creating sync.");
    const bytes=create?crypto.getRandomValues(new Uint8Array(23)):await read(path,256);
    if(create) bytes.set(signature);
    if(signature.some((v,i)=>bytes[i]!==v)) fail("This folder does not contain a Preview 31 vault.");
    const material=await crypto.subtle.importKey("raw",encode.encode(password),"PBKDF2",false,["deriveKey"]);
    const key=await crypto.subtle.deriveKey({name:"PBKDF2",salt:bytes.slice(7,23),hash:"SHA-256",iterations:600000},
      material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    let vault,header=bytes;
    if(create){
      vault=id();
      const check=await crypt(key,marker,encode.encode(vault),true);
      header=new Uint8Array(23+check.length);header.set(bytes);header.set(check,23);
      await put(path,header,true);
    }else{
      try{vault=decode.decode(await crypt(key,marker,bytes.slice(23),false));}
      catch{fail("Could not unlock this folder. Check your passphrase and the vault file.");}
    }
    if(!uuid.test(vault)) fail("Invalid sync vault.");
    return {folder,key,vault,header};
  }

  // Flatten hierarchy so unrelated moves, additions and edits merge independently.
  // Order lists are separate so a removed sibling doesn't modify every card.
  function project(state){
    const records=new Map(),local=new Set();
    for(const w of state.spaces){
      if(!w.localOnly) continue;
      local.add(w.id);
      for(const f of w.flows){local.add(f.id);for(const p of f.pages)local.add(p.id);}
    }
    const putOrder=(key,list)=>records.set("order/"+key,list.map(x=>x.id));
    putOrder("root",state.spaces.filter(w=>!w.localOnly));
    for(const {flows,localOnly,...w} of state.spaces){
      if(localOnly) continue;
      records.set("space/"+w.id,w);
      putOrder(w.id,flows);
      for(const {pages,...f} of flows){
        records.set("flow/"+f.id,{parent:w.id,item:f});
        putOrder(f.id,pages);
        for(const p of pages) records.set("page/"+p.id,{parent:f.id,item:p});
      }
    }
    for(const n of state.notes){
      if(local.has(n.space)){local.add(n.id);continue;}
      records.set("note/"+n.id,n);
    }
    const privateRoute=pair=>pair[0].split("/").some(k=>local.has(k));
    for(const pair of state.bends) if(!privateRoute(pair)) records.set("bend/"+pair[0],pair);
    // Older history events have no workspace provenance. Never send local recovery history.
    const privateEvent=e=>{
      if(e.localOnly) return true;
      if(!local.size) return false;
      const text=json(e);
      return !e.syncId || [...local].some(k=>text.includes(k));
    };
    for(const e of state.history) if(!privateEvent(e)) records.set("event/"+(e.syncId||e.time+"-"+(e.token||e.title)),e);
    return {records,local,privateEvent,privateRoute};
  }
  function materialize(state,rows,scope){
    const get=key=>rows.get(key)?.data;
    const spaces=new Map(),flows=new Map(),notes=[],bends=[],history=[];
    const sort=(key,list)=>{
      const order=new Map((get("order/"+key)||[]).map((k,i)=>[k,i]));
      return list.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity)||a.id.localeCompare(b.id));
    };
    for(const [k,{data:v}] of rows){
      if(v===null) continue;
      if(k.startsWith("space/")) spaces.set(v.id,{...v,flows:[]});
      if(k.startsWith("flow/")) flows.set(v.item.id,{...v.item,pages:[]});
      if(k.startsWith("note/")) notes.push(v);
      if(k.startsWith("bend/")) bends.push(v);
      if(k.startsWith("event/")) history.push(v);
    }
    for(const [k,{data:v}] of rows){
      if(!v || !(k.startsWith("page/")||k.startsWith("flow/"))) continue;
      const page=k.startsWith("page/");
      const parent=(page?flows:spaces).get(v.parent);
      if(!parent) fail("A destination was deleted while another profile was editing it. Restore it from Card History, then retry.");
      if(page) parent.pages.push(v.item);
      else parent.flows.push(flows.get(v.item.id));
    }
    for(const w of spaces.values()) sort(w.id,w.flows);
    for(const f of flows.values()) sort(f.id,f.pages);
    const result={...state,spaces:sort("root",[...spaces.values()]).concat(state.spaces.filter(w=>w.localOnly)),
      notes:notes.concat(state.notes.filter(n=>scope.local.has(n.space))),
      history:history.concat(state.history.filter(scope.privateEvent)).sort((a,b)=>b.time-a.time).slice(0,150),
      bends:bends.concat(state.bends.filter(scope.privateRoute))};
    db.validateSync(json(result));
    return result;
  }
  const covers=(a,b)=>Object.entries(b).every(([k,n])=>(a[k]||0)>=n);
  function union(a,b){
    const result={...a};
    for(const [k,n] of Object.entries(b)){
      if(!uuid.test(k)||!Number.isSafeInteger(n)||n<1) fail("Invalid sync revision.");
      result[k]=Math.max(result[k]||0,n);
    }
    return result;
  }
  const edit=(old,data,device)=>{
    const clock={...old?.clock};
    clock[device]=(clock[device]||0)+1;
    return {clock,data};
  };
  function merge(rows,other,device,conflicts){
    for(const [k,incoming] of other){
      const own=rows.get(k);
      const clock=union(own?.clock||{},incoming.clock);
      if(!own || !covers(own.clock,incoming.clock) && covers(incoming.clock,own.clock)){
        rows.set(k,incoming);continue;
      }
      if(covers(own.clock,incoming.clock) && !covers(incoming.clock,own.clock)) continue;
      if(same(own.data,incoming.data)){rows.set(k,{...own,clock});continue;}
      // Both changed. Preserve two drafts with a stable ID even if both devices
      // discover the conflict before seeing the other's reconciliation.
      const [first,last]=[own,incoming].sort((a,b)=>canonical(a)<canonical(b)?-1:1);
      if(k.startsWith("note/") && first.data && last.data){
        const n=last.data;
        const suffix=Object.entries(last.clock).sort().find(([d,v])=>v>(first.clock[d]||0));
        if(!suffix) fail("Duplicate profile identity. Connect a fresh profile.");
        const copyId=n.id.slice(0,36)+"-"+suffix.join("-");
        if(!rows.has("note/"+copyId)) rows.set("note/"+copyId,{...last,clock,data:{...n,id:copyId,
          title:(n.title||"Untitled note")+" (conflict copy)",x:n.x+32,y:n.y+32}});
        conflicts.add(copyId);
        rows.set(k,{...first,clock});
      }else if(k.startsWith("order/") || k.startsWith("event/") || k.startsWith("bend/")){
        rows.set(k,{...first,clock});
      }else{
        const item=own.data?.item||own.data||incoming.data?.item||incoming.data;
        const label=item.title||item.name||"item";
        const choice=decision(k,own,incoming,"Both profiles changed “"+label+"”. Which version should sync?");
        rows.set(k,edit({clock},choice?own.data:incoming.data,device));
      }
    }
  }

  const choices=new Map();
  function decision(key,a,b,message){
    const token=canonical([key,a,b]);
    if(choices.has(token)) return choices.get(token);
    review={token,message};
    fail("Sync paused for review.");
  }
  function guard(state,rows,device){
    const protect=new Set();
    for(const w of Services.wm.getEnumerator("navigator:browser")){
      const model=w.CardFlows;
      if(model?.database!==db || !model.storageReady) continue;
      if(model.movingNote || w.document.querySelector("#note-editor[open]")) fail("Sync will resume when editing finishes.");
      for(const space of model.spaces) for(const flow of space.flows) for(const t of flow.tabs)
        if(t.selected || !t.hasAttribute("pending")) protect.add(model.identity(t));
    }
    for(const w of state.spaces) if(!w.localOnly) for(const f of w.flows) for(const p of f.pages){
      const key="page/"+p.id,next=rows.get(key);
      if(!protect.has(p.id) || next?.data?.item.url===p.url) continue;
      const reason=next?.data?"changed address":"closed";
      if(!decision("live/"+key,p,next,"“"+p.title+"” is open here and "+reason+" on another profile. Keep this page everywhere or apply that change here?")) continue;
      rows.set(key,edit(next,{parent:f.id,item:p},device));
      const {flows,...space}=w,{pages,...flow}=f;
      if(!rows.get("flow/"+f.id)?.data) rows.set("flow/"+f.id,edit(rows.get("flow/"+f.id),{parent:w.id,item:flow},device));
      if(!rows.get("space/"+w.id)?.data) rows.set("space/"+w.id,edit(rows.get("space/"+w.id),space,device));
    }
  }
  async function attachments(s,rows){
    const known=new Map();
    const referenced=new Set();
    for(const {data,blob} of rows.values()) if(data?.asset && blob) known.set(data.asset.hash,blob);
    for(const [k,r] of rows){
      if(!k.startsWith("note/") || !r.data?.asset) continue;
      const a=r.data.asset;
      r.blob??=known.get(a.hash)||id();
      if(!uuid.test(r.blob)) fail("Invalid attachment identifier.");
      const name=r.blob+".asset",path=file(s.folder,name);
      referenced.add(name);
      if(!s.verified.has(name)){
        if(await IOUtils.exists(path)){
          const bytes=await crypt(s.key,s.vault+"/"+name,await read(path,m.files.limit+28),false);
          await m.files.store(bytes,a.hash);
        }else{
          const bytes=await m.files.read(a);
          await put(path,await crypt(s.key,s.vault+"/"+name,bytes,true),true);
        }
        s.verified.add(name);
      }
      known.set(a.hash,r.blob);
    }
    s.verified=referenced;
  }
  function localChanges(base,state,device){
    const rows=new Map(base);
    for(const k of new Set([...rows.keys(),...state.keys()])){
      const before=rows.get(k),data=state.get(k)??null;
      if(same(before?.data,data)) continue;
      const record=edit(before,data,device);
      if(data?.asset && before?.data?.asset?.hash===data.asset.hash) record.blob=before.blob;
      rows.set(k,record);
    }
    return rows;
  }
  const summary=state=>state.spaces.filter(w=>!w.localOnly).map(w=>({
    id:w.id,name:w.name,pages:w.flows.reduce((n,f)=>n+f.pages.length,0),
    items:state.notes.filter(n=>n.space===w.id).length
  }));
  async function pass(s,approve,automatic=false){
    const {folder,key,vault}=s;
    if(!same([...await read(file(folder,marker),256)],[...s.header])) fail("The sync folder changed. Unlock it again.");
    await db.flush();
    const prior=checkpoint();
    if(prior && prior.vault!==vault) fail("Disconnect the current folder before joining another one.");
    const original=db.data;
    const device=prior?.device||s.device;
    const names=(await IOUtils.getChildren(folder)).map(p=>PathUtils.filename(p)).filter(n=>/^[a-f0-9-]{36}\.replica$/.test(n)).sort();
    const stats=await Promise.all(names.map(name=>IOUtils.stat(file(folder,name))));
    const tags=stats.map(stat=>stat.lastModified+"/"+stat.size);
    if(automatic && s.stable===original && s.cache.size===names.length && names.every((n,i)=>s.cache.get(n)?.tag===tags[i])){
      s.last=new Date().toLocaleTimeString();
      return;
    }
    s.stable=null;
    const state=JSON.parse(original),scope=project(state);
    const rows=localChanges(prior?.rows||[],scope.records,device);
    const copies=new Set();
    let own;
    for(const [i,name] of names.entries()){
      const path=file(folder,name),tag=tags[i];
      let cached=s.cache.get(name);
      if(!automatic || !cached || cached.tag!==tag){
        const data=JSON.parse(decode.decode(await crypt(key,vault+"/"+name,await read(path,metaLimit),false)));
        if(data.version!==1 || data.device+".replica"!==name || !Array.isArray(data.rows))
          fail("Unsupported sync data. No changes applied.");
        cached={tag,rows:data.rows};
        s.cache.set(name,cached);
      }
      if(name===device+".replica") own=cached.rows;
      merge(rows,cached.rows,device,copies);
    }
    // Upgrade existing replicas after reading peers, so an established
    // reference wins over the joining profile's viewport.
    const deck=gBrowser.tabpanels;
    for(const w of state.spaces){
      const key="space/"+w.id,row=rows.get(key);
      if(!row?.data?.free || row.data.canvasBasis || w.localOnly) continue;
      if(deck.clientWidth && deck.clientHeight)
        rows.set(key,edit(row,{...row.data,canvasBasis:[deck.clientWidth,deck.clientHeight]},device));
    }
    guard(state,rows,device);
    const next=materialize(state,rows,scope);
    if(!prior){
      if(!approve || !await approve(summary(state),summary(next))) fail("Connection canceled. Your workspace has not changed.");
      await db.snapshot();
    }
    if(original!==db.data || window.closed) fail(retry);
    await attachments(s,rows);
    if(original!==db.data || window.closed) fail(retry);
    guard(state,rows,device);
    const list=[...rows].sort(([a],[b])=>a.localeCompare(b));
    const target=device+".replica";
    const update=!same(list,own);
    const bytes=update?encode.encode(json({version:1,device,rows:list})):null;
    if(bytes && bytes.length+28>metaLimit) fail("Workspace exceeds the metadata limit. Sync paused.");
    const nextState=same(next,state)?original:json(next);
    const saved=json({folder,vault,device,rows:list});
    if(saved!==db.syncState || original!==nextState) await db.applySync(original,nextState,saved);
    if(update){
      const encrypted=await crypt(key,vault+"/"+target,bytes,true);
      await put(file(folder,target),encrypted);
      s.cache.delete(target);
    }
    s.stable=nextState;
    s.last=new Date().toLocaleTimeString();
    s.count=names.length+(own?0:1);
    s.copies+=copies.size;
    choices.clear();review=null;
  }
  function render(){
    if(!ui) return;
    const saved=checkpoint(),running=!!session;
    ui.status.textContent=notice || (busy?"Syncing…":running?"Last synced "+session.last+" · "+session.count+" profiles":saved?"Locked · Unlock to resume":"Not connected");
    ui.path.textContent=saved?.folder||"";
    ui.detail.textContent=review?.message || (session?.copies?"Conflicting edits preserved as separate copies. Search for “conflict copy” to review.":"");
    document.getElementById("card-settings")?.toggleAttribute("data-sync-review",!!review);
    ui.connect.hidden=!!saved;
    ui.unlock.hidden=!saved || running;
    ui.pause.hidden=!running;
    ui.now.hidden=!running;
    ui.disconnect.hidden=!saved;
    ui.keep.hidden=ui.accept.hidden=!review;
    for(const b of ui.section.querySelectorAll("button")) b.disabled=busy;
  }
  async function job(fn){
    if(busy) return;
    busy=true;notice="";render();
    try{
      if(!m.storageReady || m.storageError || db.error) fail("Workspace storage unavailable.");
      if(db.syncOwner && db.syncOwner!==window) fail("Sync is running in another Kivo window.");
      await fn();
      return true;
    }catch(error){
      notice=error.notice||"Sync unavailable. Check folder access and encrypted files, then retry.";
      if(!error.notice) console.warn("Kivo Sync",error.name);
      return false;
    }finally{busy=false;render();}
  }
  function connect(folder,password,create,approve=reviewMerge){
    return job(async()=>{
      if(session) fail("Pause the current session first.");
      db.syncOwner=window;
      try{
        const unlocked=await unlock(folder,password,create);
        const next={...unlocked,device:id(),cache:new Map(),verified:new Set(),copies:0};
        session=next;
        await pass(next,approve);
      }catch(error){
        if(!checkpoint() || !session){session=null;db.syncOwner=null;review=null;}
        throw error;
      }
    });
  }
  function sync(){return job(()=>pass(session));}
  function pause(){
    session=null;review=null;notice="";choices.clear();
    if(db.syncOwner===window) db.syncOwner=null;
    render();
  }
  function resolve(keep){
    choices.set(review.token,keep);review=null;
    return sync();
  }
  m.folderSync={connect,sync,pause,resolve,get status(){return notice;},get review(){return review?.message;}};
  const poll=setInterval(()=>{if(session && !busy && !review) job(()=>pass(session,null,true));},10000);
  window.addEventListener("unload",()=>{clearInterval(poll);pause();},{once:true});

  function confirmation(title,label,content){
    return new Promise(resolve=>{
      const dialog=el(document.documentElement,"dialog");
      dialog.id="sync-review";
      dialog.setAttribute("aria-labelledby","sync-review-title");
      el(dialog,"h2",title).id="sync-review-title";
      content(dialog);
      const footer=el(dialog,"footer");
      const cancel=action(footer,"Cancel",()=>dialog.close());
      action(footer,label,()=>dialog.close("yes")).classList.add("primary");
      dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==="yes");};
      dialog.showModal();
      cancel.focus();
    });
  }
  function reviewMerge(before,after){
    return confirmation("Review Kivo Sync","Merge and sync",dialog=>{
      const ids=new Set(before.map(w=>w.id));
      const added=after.filter(w=>!ids.has(w.id));
      el(dialog,"p",added.length?"New workspaces will appear in the workspace switcher. Your current view stays open.":"Share these workspaces with profiles connected to this folder.");
      const list=el(dialog,"div");
      list.className="sync-list";
      for(const w of after){
        const row=el(list,"div");
        el(row,"strong",w.name);
        el(row,"span",ids.has(w.id)?"This profile":"From folder");
        el(row,"div",w.pages+(w.pages===1?" page":" pages")+" · "+w.items+" notes and files");
      }
      if(new Set(after.map(w=>w.name)).size<after.length)
        el(dialog,"p","Workspaces with the same name stay separate. You can rename them in the workspace switcher.");
      el(dialog,"p","Attachments, Trash and Card History are included. Edits and closures sync both ways.");
    });
  }
  async function setup(){
    const saved=checkpoint();
    let folder=saved?.folder;
    if(!folder){
      const picker=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
      picker.init(window.browsingContext,"Choose a dedicated Kivo Sync folder",Ci.nsIFilePicker.modeGetFolder);
      if(await new Promise(done=>picker.open(done))===Ci.nsIFilePicker.returnCancel) return;
      folder=picker.file.path;
    }
    const create=!saved && !await IOUtils.exists(file(folder,marker));
    const dialog=el(document.documentElement,"dialog");
    dialog.id="sync-password";
    dialog.setAttribute("aria-labelledby","sync-heading");
    const form=el(dialog,"form");
    form.autocomplete="off";
    el(form,"h2",create?"Create encrypted folder":"Unlock folder sync").id="sync-heading";
    el(form,"p",create?"Choose a shared passphrase of at least 12 characters. Save it somewhere safe. It cannot be reset.":"Enter the passphrase you chose on the first profile. Kivo will ask again after restart.");
    el(form,"small",folder);
    function field(label){
      const input=el(el(form,"label",label),"input");
      input.type="password";input.required=true;input.autocomplete="off";
      input.minLength=12;
      return input;
    }
    const first=field("Sync passphrase"),second=create?field("Confirm passphrase"):null;
    const error=el(form,"small");error.setAttribute("role","alert");
    const footer=el(form,"footer");
    action(footer,"Cancel",()=>dialog.close());
    el(footer,"button",saved?"Unlock":"Review merge").type="submit";
    dialog.onclose=()=>{form.reset();dialog.remove();};
    form.onsubmit=e=>{
      e.preventDefault();
      if(second && first.value!==second.value){error.textContent="Passphrases don’t match.";return;}
      const password=first.value;
      dialog.close();
      connect(folder,password,create);
    };
    dialog.showModal();first.focus();
  }
  m.syncSettings=section=>{
    section.className="preferences";
    el(section,"h3","Encrypted folder sync");
    el(section,"small","Use a dedicated folder shared by your profiles. Keep the rest of your browser profile outside that folder.");
    const status=el(section,"strong");status.setAttribute("role","status");
    const path=el(section,"small"),detail=el(section,"p");
    const button=(name,fn)=>action(section,name,fn);
    const configure=()=>setup().catch(()=>{notice="Could not open that folder.";render();});
    ui={section,status,path,detail,
      keep:button("Keep this profile’s version everywhere",()=>resolve(true)),
      accept:button("Apply the other version here",()=>resolve(false)),
      connect:button("Choose sync folder…",configure),unlock:button("Unlock sync…",configure),
      now:button("Sync now",sync),pause:button("Pause and lock",pause),
      disconnect:button("Disconnect folder…",()=>job(async()=>{
        if(!await confirmation("Disconnect sync?","Disconnect",dialog=>
          el(dialog,"p","Local workspaces and encrypted files in the folder will stay in place. Reconnecting will merge them again."))) return;
        pause();await db.applySync(db.data,db.data,"null");
      }))};
    el(section,"h3","What gets shared");
    el(section,"small","Workspaces, flows, cards, pins, connections, notes, files, Trash and Card History. Local recovery copies, device settings and sign-ins stay here.");
    el(section,"small","Checks every 10 seconds while unlocked. This preview downloads all attachments and keeps encrypted file copies in the folder after deletion.");
    document.getElementById("card-options").addEventListener("beforetoggle",render);
    render();
  };
})();

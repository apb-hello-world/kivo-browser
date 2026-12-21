// Preview 39, compatible with Preview 31 vaults. Each independent profile owns one encrypted replica. The folder
// never contains a live SQLite database, Firefox session or plaintext manifest.
(()=>{
  const m=window.CardFlows,db=m.database,{el,action}=m;
  const library=ChromeUtils.importESModule("chrome://browser/content/LibrarySync.sys.mjs");
  const id=()=>crypto.randomUUID(),uuid=/^[a-f0-9-]{36}$/;
  const encode=new TextEncoder(),decode=new TextDecoder("utf-8",{fatal:true});
  const json=JSON.stringify;
  const canonical=v=>json(v,(_,x)=>x && typeof x==="object" && !Array.isArray(x)
    ?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
  // Compare plain JSON without allocating sorted copies of every note and
  // attachment descriptor. Missing optional properties serialize as undefined.
  // Keep canonical encoding for deterministic ordering and decision tokens.
  function same(a,b){
    if(a===b)return true;
    if(!a || !b || typeof a!=="object" || typeof b!=="object")return false;
    if(Array.isArray(a)){
      if(!Array.isArray(b)||a.length!==b.length)return false;
      for(let i=0;i<a.length;i++)if(!same(a[i],b[i]))return false;
      return true;
    }
    if(Array.isArray(b))return false;
    for(const k of Object.keys(a))if(!same(a[k],Object.hasOwn(b,k)?b[k]:undefined))return false;
    for(const k of Object.keys(b))if(!Object.hasOwn(a,k)&&b[k]!==undefined)return false;
    return true;
  }
  const marker="kivo-sync-31.vault";
  const signature=encode.encode("KIVOS31");
  const metaLimit=64*1024*1024;
// Only a URL entered into the local storage picker can select a remote vault.
  const remote=p=>p.startsWith("https://");
  function validEndpoint(value){
    try{
      const u=new URL(value);
      return u.protocol==="https:" && !u.username && !u.password && !u.search && !u.hash &&
        u.origin+u.pathname===value && /^\/v1\/[a-z0-9-]{1,48}$/.test(u.pathname);
    }catch{return false;}
  }
  const file=(folder,name)=>remote(folder)?folder+"/"+name:PathUtils.join(folder,name);
  const tagsByPath=new Map();
  async function request(path,method="GET",body,optional=false,create=false){
    if(!validEndpoint(path.split("/").slice(0,5).join("/"))||path.includes(".."))fail("Invalid cloud path.");
    const headers={"X-Kivo-Storage":"1"};
    if(method==="PUT"){
      if(create)headers["If-None-Match"]="*";
      else{
        if(!tagsByPath.has(path))fail("Refresh the vault before writing.");
        headers["If-Match"]=tagsByPath.get(path);
      }
    }
    let r;
    try{
      r=await fetch(path,{method,headers,body,credentials:"omit",cache:"no-store",
        redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(60000)});
    }catch{fail("Kivo Cloud is unreachable. Check your connection and the vault address.");}
    if(optional&&r.status===404)return null;
    if(r.status===412)fail("The cloud copy changed. Sync again before continuing.");
    if(!r.ok)fail("Kivo Cloud returned "+r.status+". Check access and available space.");
    return r;
  }
  async function cloudBytes(path,limit){
    const r=await request(path);
    const n=Number(r.headers.get("Content-Length"));
    if(!r.headers.has("Content-Length")||!Number.isSafeInteger(n)||n<0||n>limit||r.headers.has("Content-Encoding"))
      fail("Unexpected cloud object size.");
    const data=new Uint8Array(await r.arrayBuffer());
    if(data.length!==n)fail("Incomplete cloud object.");
    if(r.headers.has("ETag"))tagsByPath.set(path,r.headers.get("ETag"));
    return data;
  }
  async function listing(folder){
    const rows=JSON.parse(decode.decode(await cloudBytes(folder+"/",8<<20)));
    if(!Array.isArray(rows)||rows.some(([name,n,tag])=>!(/^[a-z0-9.-]+$/).test(name)||
        !Number.isSafeInteger(n)||!/^"[a-f0-9]{64}"$/.test(tag)))fail("Invalid cloud inventory.");
    return rows;
  }
  async function namesIn(folder){
    return remote(folder)?(await listing(folder)).map(r=>r[0]):
      (await IOUtils.getChildren(folder)).map(p=>PathUtils.filename(p));
  }
  async function statOf(path){
    if(!remote(path))return IOUtils.stat(path);
    const r=await request(path,"HEAD",undefined,true);
    return r?{size:Number(r.headers.get("Content-Length")),tag:r.headers.get("ETag")}:{size:0};
  }
  const exists=async path=>remote(path)?!!await request(path,"HEAD",undefined,true):IOUtils.exists(path);
  const discard=path=>remote(path)?request(path,"DELETE"):IOUtils.remove(path,{ignoreAbsent:true});
  async function cloudAddress(){
    let input;
    if(!await confirmation("Self-hosted Kivo Cloud","Continue",d=>{
      el(d,"p","Enter the HTTPS address of your trusted Kivo Cloud vault. Use the same address on each device.");
      input=el(d,"input");
      input.type="url";input.placeholder="https://sync.example.com/v1/home";
      input.setAttribute("aria-label","Vault URL");
      input.style.width="100%";
    }))return;
    const url=input.value.trim().replace(/\/$/,"");
    if(!validEndpoint(url))fail("Use an HTTPS address ending in /v1/ followed by a lowercase vault name.");
    return url;
  }
  async function migrateStorage(){
    const s=session;
    if(!s?.started||review)fail("Finish syncing before copying your vault.");
    const dest=remote(s.folder)?await chooseFolder(true):await cloudAddress();
    if(!dest)return;
    if((await namesIn(dest)).length)fail("Choose an empty destination. Existing data will not be overwritten.");
    if(!await confirmation("Copy and switch storage?","Copy and switch",d=>{
      el(d,"p","Pause sync on your other devices first. Kivo will copy and verify the current encrypted vault, then switch only this profile.");
      el(d,"strong",dest);
      el(d,"p","Your original stays in place. Reconnect other devices to the new destination before editing.");
    }))return;
    await pass(s);
    await db.snapshot();
    if(review||session!==s)fail("Resolve changes before switching storage.");
    const before=await inventory(s.store);
    const store=s.store===s.folder?dest:file(dest,"generation-"+hex(s.header.slice(7,23)));
    if(store!==dest&&!remote(store))await IOUtils.makeDirectory(store,{ignoreExisting:false});
    const items=[...before.entries].filter(n=>/^[a-f0-9-]{36}\.(asset|replica)$/.test(n));
    async function copy(path,bytes){
      await put(path,bytes,true);
      const check=await read(path,bytes.length);
      if(bytes.length!==check.length||!check.every((v,i)=>bytes[i]===v))fail("Copy verification failed. Original storage is still selected.");
    }
    for(const [i,name] of items.entries()){
      progress="Verifying copy · "+(i+1)+" of "+items.length;render();
      const limit=name.endsWith(".asset")?m.files.limit+28:metaLimit;
      const bytes=await read(file(s.store,name),limit);
      await crypt(s.key,s.vault+"/"+name,bytes,false);
      await copy(file(store,name),bytes);
    }
    await verifyFolder(s);
    const after=await inventory(s.store);
    if(!same(before.names,after.names)||!same(before.tags,after.tags))fail("Source changed. Pause all devices and retry in an empty destination.");
    await copy(file(dest,marker),s.header);
    const original=db.data;
    await db.applySync(original,original,json({...checkpoint(),folder:dest}));
    clearPairNotice();stopWatching();
    Object.assign(s,{folder:dest,store,cache:new Map(),verified:new Set(),stable:null});
    record("Storage switched · original retained");
    await pass(s);
  }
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
  const windows=Services.appinfo.OS==="WINNT";
  const pref="kivo.localSync.";
  const prefs=Services.prefs;
  const keyStore=()=>Cc["@mozilla.org/security/oskeystore;1"].getService(Ci.nsIOSKeyStore);
  const keyLabel=c=>"Kivo Sync "+c.vault+" "+c.device;
  const aes=bytes=>crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"]);
  // The wrapped vault key is local to this profile. Neither the passphrase
  // nor the Windows wrapping secret goes into preferences or synced records.
  function remembered(){
    const c=checkpoint();
    if(!windows || !c) return "";
    return prefs.getStringPref(pref+keyLabel(c),"");
  }
  async function remember(bytes){
    const c=checkpoint(),label=keyLabel(c),store=keyStore();
    const fresh=!await store.asyncSecretAvailable(label);
    if(fresh) await store.asyncGenerateSecret(label);
    try{
      const wrapped=await store.asyncEncryptBytes(label,Array.from(bytes));
      if(window.closed || checkpoint()?.device!==c.device) fail(retry);
      prefs.setStringPref(pref+label,wrapped);
      prefs.setBoolPref(pref+"paused",false);
    }catch(e){
      if(fresh) await store.asyncDeleteSecret(label);
      throw e;
    }
  }
  async function forget(){
    if(!remembered()) return;
    const label=keyLabel(checkpoint()),store=keyStore();
    prefs.setBoolPref(pref+"paused",true);
    if(await store.asyncSecretAvailable(label)) await store.asyncDeleteSecret(label);
    prefs.clearUserPref(pref+label);
  }
  const activity=[];
  let progress="", failures=0, nextRetry=0;
  function record(message){
    if(activity[0]?.message===message) activity.shift();
    activity.unshift({message,time:new Date().toLocaleTimeString()});
    activity.length=Math.min(activity.length,5);
  }
  function deviceName(device){
    return prefs.getStringPref(pref+"name","").trim().slice(0,40)||"Profile "+device.slice(0,6);
  }
  async function read(path,limit){
    if(remote(path))return cloudBytes(path,limit);
    const bytes=await IOUtils.read(path,{maxBytes:limit+1});
    if(bytes.length>limit) fail("Sync file exceeds the preview limit.");
    return bytes;
  }
  async function put(path,bytes,create=false){
    if(remote(path))return request(path,"PUT",bytes,false,create);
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
  const rotated=encode.encode("KIVOS43"),headerLimit=65536;
  const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  const group=str=>str.toUpperCase().match(/.{1,4}/g).join("-");
  function recoveryBytes(value){
    const str=value.toLowerCase().replace(/[\s-]/g,"");
    if(!/^k43[a-f0-9]{64}$/.test(str))fail("Enter the full K43 recovery key.");
    return Uint8Array.from(str.slice(3).match(/../g),v=>parseInt(v,16));
  }
  async function derive(password,bytes){
    const material=await crypto.subtle.importKey("raw",encode.encode(password),"PBKDF2",false,["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",salt:bytes.slice(7,23),hash:"SHA-256",iterations:600000},material,256));
  }
  async function unlock(folder,password,create,saveKey=false,storedKey=null){
    const path=file(folder,marker);
    if(!storedKey && (!password || (create && password.length<12))) fail("Use at least 12 characters for a new sync passphrase.");
    if(create && (await namesIn(folder)).length) fail("Choose an empty folder when creating sync.");
    const bytes=create?crypto.getRandomValues(new Uint8Array(23)):await read(path,headerLimit);
    if(create) bytes.set(signature);
    const modern=rotated.every((v,i)=>bytes[i]===v);
    if(!modern && signature.some((v,i)=>bytes[i]!==v)) fail("This folder does not contain a Kivo vault.");
    let key=storedKey,secret;
    if(!key){
      const raw=await derive(password,bytes);
      try{key=await aes(raw);if(saveKey) secret=raw.slice();}finally{raw.fill(0);}
    }
    try{
      let vault,header=bytes,epoch=0,required=[],store=folder;
      if(create){
        vault=id();
        const check=await crypt(key,marker,encode.encode(vault),true);
        header=new Uint8Array(23+check.length);header.set(bytes);header.set(check,23);
        await put(path,header,true);
      }else{
        try{vault=decode.decode(await crypt(key,marker,bytes.slice(23),false));}
        catch{fail("Could not unlock this folder. Check your passphrase or recovery key. If access changed, pair again.");}
        if(modern){
          ({vault,epoch,required}=JSON.parse(vault));
          if(!Number.isSafeInteger(epoch)||epoch<1||!Array.isArray(required))fail("Invalid vault generation.");
          store=file(folder,"generation-"+hex(bytes.slice(7,23)));
        }
      }
      if(!uuid.test(vault)) fail("Invalid sync vault.");
      const saved=checkpoint();
      if(saved?.vault===vault && (saved.epoch>epoch || saved.epoch===epoch && saved.generation && saved.generation!==hex(bytes.slice(7,23))))
        fail("Older or conflicting vault generation. Check the folder before continuing.");
      return {folder,store,key,vault,epoch,required,header,secret};
    }catch(error){secret?.fill(0);throw error;}
  }

  // Flatten hierarchy so unrelated moves, additions and edits merge independently.
  // Order lists are separate so a removed sibling doesn't modify every card.
  // Only the home address belongs to the shared page revision. A visit is
  // published solely by its originating profile, never copied into peer rows.
  const platform=({WINNT:"Windows",Darwin:"macOS",Linux:"Linux"})[Services.appinfo.OS]||"Desktop";
  const blankHome={url:"about:blank",title:"New card"};
  function homeOf(p){
    if(!m.portableURL(p?.url)) return blankHome;
    return {url:p.url,title:p.url};
  }
  function sharedPage(p){
    const {home,visitedAt,url,title,icon,...layout}=p;
    return {...layout,...homeOf(home||p)};
  }
  function visit(p){
    if(!m.portableURL(p.url) || p.visitedAt===null) return null;
    return {url:p.url,title:String(p.title||p.url).slice(0,512),at:p.visitedAt||0};
  }
  function readVisits(data){
    const list=data.visits??data.rows.filter(([k,r])=>k.startsWith("page/") && r.data)
      .map(([,r])=>[r.data.item.id,visit(r.data.item)]).filter(([,v])=>v);
    if(!Array.isArray(list)) fail("Unsupported device destinations.");
    const result=new Map();
    for(const [key,v] of list){
      if(typeof key==="string" && m.portableURL(v?.url) && Number.isSafeInteger(v.at) &&
          v.at>=0 && typeof v.title==="string") result.set(key,v);
    }
    return result;
  }
  function destinations(peers,key){
    return peers.filter(peer=>peer.visits.has(key)).map(peer=>({
      device:peer.device,name:peer.name,platform:peer.platform,...peer.visits.get(key)
    })).sort((a,b)=>b.at-a.at||a.device.localeCompare(b.device));
  }
  function localPage(item,scope){
    const page=localAddress(item,scope);
    const here=scope.pages.get(item.id);
    if(here?.icon) page.icon=here.icon;
    else if(m.portableURL(page.url)){
      const origin=new URL(page.url).origin;
      const icon=scope.icons.get(origin);
      if(icon) page.icon=icon;
    }
    return page;
  }
  function localAddress(item,scope){
    const home=m.portableURL(item.url)?homeOf(item):null,here=scope.pages.get(item.id);
    const awaitingHome=home && here?.visitedAt===null && here.url==="about:blank" &&
      m.spaces.some(w=>w.flows.some(f=>f.tabs.some(t=>m.identity(t)===item.id && t.hasAttribute("pending"))));
    if(here && !awaitingHome) return {...item,home,url:here.url,title:here.title,visitedAt:here.visitedAt};
    const options=destinations(scope.peers,item.id);
    const start=(scope.start==="home"?home:options.find(v=>v.device===scope.start)||options[0]||home)||blankHome;
    return {...item,home,url:start.url,title:start.title,visitedAt:null};
  }
  // Preview 31–33 stored navigation inside the page. Agree on a baseline
  // before comparing revisions, retaining each existing local browser URL.
  function upgradeNavigation(prior,replicas,scope){
    const homes=new Map();
    function collect(list){
      for(const [k,r] of list) if(k.startsWith("page/") && r.data && !homes.has(k) &&
          m.portableURL(r.data.item.url)) homes.set(k,homeOf(r.data.item));
    }
    for(const r of replicas) if(!r.legacy) collect(r.rows);
    if(prior?.navigation===34) collect(prior.rows);
    for(const r of replicas) if(r.legacy) collect(r.rows);
    if(prior) collect(prior.rows);
    function upgrade(list){
      return list.map(([k,r])=>{
        if(!k.startsWith("page/") || !r.data) return [k,r];
        const item={...r.data.item,...(homes.get(k)||blankHome)};
        return [k,{...r,data:{...r.data,item}}];
      });
    }
    if(prior && prior.navigation!==34){
      for(const [k,r] of prior.rows) if(k.startsWith("page/") && r.data && scope.records.has(k)){
        const {item}=scope.records.get(k);
        if(!scope.pages.get(item.id)?.home?.chosen && homes.has(k)) Object.assign(item,homes.get(k));
      }
    }
    return upgrade;
  }
  function project(state){
    const pagesById=new Map();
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
        for(const p of pages){
          pagesById.set(p.id,p);
          records.set("page/"+p.id,{parent:f.id,item:sharedPage(p)});
        }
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
      if(e.localOnly || e.closed?.some(p=>!m.portableURL(p.url))) return true;
      if(!local.size) return false;
      const text=json(e);
      return !e.syncId || [...local].some(k=>text.includes(k));
    };
    for(const e of state.history) if(!privateEvent(e)) records.set("event/"+(e.syncId||e.time+"-"+(e.token||e.title)),e);
    return {records,local,privateEvent,privateRoute,pages:pagesById,peers:[]};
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
      if(page) parent.pages.push(localPage(v.item,scope));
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
    return old?.conflictOf && data?{clock,data,conflictOf:old.conflictOf}:{clock,data};
  };
  // Store the relationship in the encrypted replica and SQLite checkpoint.
  // Card titles remain editable and are never the sole conflict identifier.
  const suffixText=" (conflict copy)";
  function conflictsIn(rows){
    const result=[];
    for(const [key,b] of rows){
      if(!key.startsWith("note/") || !b.data) continue;
      let parent=b.conflictOf;
      if(!parent && b.data.title.endsWith(suffixText)){
        // Pre-review copies have a deterministic ID ending in device + revision.
        const match=/^(.{1,36})-([a-f0-9-]{36})-([1-9]\d*)$/.exec(b.data.id);
        if(match && b.clock[match[2]]>=Number(match[3])){
          const candidates=[...rows.keys()].filter(k=>k.startsWith("note/"+match[1]) &&
            k!==key && k.slice(5,41)===match[1] && rows.get(k).data);
          if(candidates.length===1) parent=candidates[0];
        }
      }
      const a=rows.get(parent);
      if(!a?.data || parent===key || !parent.startsWith("note/")) continue;
      result.push({parent,key,a,b});
    }
    return result;
  }
  function cleanCopy(n){
    return n.title.endsWith(suffixText)?n.title.slice(0,-suffixText.length):n.title;
  }
  function copyVersion(b){
    const n={...b.data,title:cleanCopy(b.data)};
    if(b.displaced){n.x-=32;n.y-=32;}
    return n;
  }
  function resolveDraft(rows,device,{pair,mode,title,body}){
    const {parent,key,a,b}=pair;
    if(!same(rows.get(parent),a) || !same(rows.get(key),b)) return false;
    // Preserve IDs for backlinks. Keep the unused version recoverable in Trash.
    const left=a.data,right={...b.data,title:cleanCopy(b.data)};
    let kept=left,extra=right;
    if(mode==="copy"){
      kept={...copyVersion(b),id:left.id};
      extra={...left,id:right.id,x:right.x,y:right.y};
    }else if(mode==="merge"){
      if(left.asset || right.asset) fail("Files cannot be merged.");
      kept={...left,title,body};
      delete kept.archived;delete kept.removedAt;
    }else if(mode!=="both" && mode!=="original") fail("Choose a version to keep.");
    if(mode!=="both") extra={...extra,archived:true,removedAt:Date.now()};
    else if(extra.title===left.title) extra.title=(extra.title||"Untitled")+" (copy)";
    const main=edit(a,kept,device),copy=edit(b,extra,device);
    delete copy.conflictOf;
    main.writer=copy.writer=device;
    if(kept.asset) main.blob=(mode==="copy"?b:a).blob;
    if(extra.asset) copy.blob=(mode==="copy"?a:b).blob;
    if(mode!=="both") rows.set(parent,main);
    rows.set(key,copy);
    return true;
  }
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
      const note=k.startsWith("note/") && own.data && incoming.data;
      // An intermediate merge changes the clock, not the winning draft.
      // Rank only the payload for notes so every merge order picks the same
      // original. A third writer must never reuse a sibling's copy ID.
      const rank=r=>canonical(note?r.data:r);
      const [first,last]=rank(own)<rank(incoming)?[own,incoming]:[incoming,own];
      if(note){
        const n=last.data;
        const newer=Object.entries(last.clock).sort().find(([d,v])=>v>(first.clock[d]||0));
        if(!newer) fail("Duplicate profile identity. Connect a fresh profile.");
        const suffix=uuid.test(last.writer)&&Object.hasOwn(last.clock,last.writer)
          ?[last.writer,last.clock[last.writer]]:newer;
        const copyId=n.id.slice(0,36)+"-"+suffix.join("-");
        if(!rows.has("note/"+copyId)) rows.set("note/"+copyId,{...last,clock,conflictOf:k,displaced:true,data:{...n,id:copyId,
          title:(n.title||"Untitled note")+" (conflict copy)",x:n.x+32,y:n.y+32}});
        conflicts.add(copyId);
        rows.set(k,{...first,clock});
      }else if(k.startsWith("order/") || k.startsWith("event/") || k.startsWith("bend/")){
        rows.set(k,{...first,clock});
      }else{
        const item=own.data?.item||own.data||incoming.data?.item||incoming.data;
        const label=item.title||item.name||"item";
        const choice=decision(k,own,incoming,"Both profiles changed “"+label+"”. Which version should sync?");
        if(choice==="both" && k.startsWith("page/") && own.data && incoming.data){
          duplicatePage(rows,incoming.data,device);
        }
        if(choice==="both"&&k.startsWith("place/")&&own.data?.url&&incoming.data?.url){
          rows.set("place/"+library.newGuid(),edit(null,incoming.data,device));
        }
        rows.set(k,edit({clock},choice?own.data:incoming.data,device));
      }
    }
  }

  function duplicatePage(rows,data,device){
    const item={...data.item,id:id(),group:null,pin:0,favorite:false};
    if(item.xy) item.xy={...item.xy,x:item.xy.x+40,y:item.xy.y+40};
    rows.set("page/"+item.id,edit(null,{...data,item},device));
  }
  const choices=new Map();
  function decision(key,a,b,message){
    const token=canonical([key,a,b]);
    if(choices.has(token)) return choices.get(token);
    review={token,message,key,a,b};
    fail("Sync paused for review.");
  }
  function guard(state,rows,device){
    const protect=new Set();
    for(const w of Services.wm.getEnumerator("navigator:browser")){
      const model=w.CardFlows;
      if(model?.database!==db || !model.storageReady) continue;
      if(model.movingNote || model.placing?.() || w.document.querySelector("#note-editor[open]")) fail("Sync will resume when editing finishes.");
      for(const space of model.spaces) for(const flow of space.flows) for(const t of flow.tabs)
        if(t.selected || !t.hasAttribute("pending")) protect.add(model.identity(t));
    }
    for(const w of state.spaces) if(!w.localOnly) for(const f of w.flows) for(const p of f.pages){
      const key="page/"+p.id,next=rows.get(key);
      if(!protect.has(p.id) || next?.data) continue;
      const choice=decision("live/"+key,p,next,"“"+p.title+"” is open here and closed on another profile. Keep this page everywhere or apply that change here?");
      if(!choice) continue;
      rows.set(key,edit(next,{parent:f.id,item:sharedPage(p)},device));
      const {flows,...space}=w,{pages,...flow}=f;
      if(!rows.get("flow/"+f.id)?.data) rows.set("flow/"+f.id,edit(rows.get("flow/"+f.id),{parent:w.id,item:flow},device));
      if(!rows.get("space/"+w.id)?.data) rows.set("space/"+w.id,edit(rows.get("space/"+w.id),space,device));
    }
  }
  async function attachments(s,rows){
    const known=new Map();
    const referenced=new Set();
    for(const {data,blob} of rows.values()) if(data?.asset && blob) known.set(data.asset.hash,blob);
    const total=[...rows.values()].filter(r=>r.data?.asset).length;
    let index=0;
    for(const [k,r] of rows){
      if(!k.startsWith("note/") || !r.data?.asset) continue;
      const a=r.data.asset;
      r.blob??=known.get(a.hash)||id();
      if(!uuid.test(r.blob)) fail("Invalid attachment identifier.");
      const name=r.blob+".asset",path=file(s.store,name);
      index++;
      referenced.add(name);
      if(!s.verified.has(name)){
        const present=await exists(path);
        progress=(present?"Checking file ":"Uploading file ")+index+" of "+total;
        render();
        if(present){
          const bytes=await crypt(s.key,s.vault+"/"+name,await read(path,m.files.limit+28),false);
          if(await m.files.store(bytes,a.hash)!==a.hash) fail("Attachment verification failed.");
        }else{
          let bytes;
          try{bytes=await m.files.read(a);}catch{fail("An attachment is missing. Let the other profile finish uploading, then retry.");}
          await verifyFolder(s);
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
      if(k.startsWith("note/") && data){
        record.writer=device;
        if(before?.displaced && data.x===before.data.x && data.y===before.data.y)
          record.displaced=true;
      }
      if(data?.asset && before?.data?.asset?.hash===data.asset.hash) record.blob=before.blob;
      rows.set(k,record);
    }
    return rows;
  }
  const summary=state=>state.spaces.filter(w=>!w.localOnly).map(w=>({
    id:w.id,name:w.name,pages:w.flows.reduce((n,f)=>n+f.pages.length,0),
    items:state.notes.filter(n=>n.space===w.id).length
  }));
  // Folder providers can replace a replica while preserving size and mtime.
  // Each Kivo write starts with a fresh 12-byte IV. Use it only for cache
  // invalidation. Changed replicas still require full authenticated decoding.
  async function replicaTag(path,stat){
    if(remote(path))return stat.tag;
    const header=await IOUtils.read(path,{maxBytes:12});
    return stat.lastModified+"/"+stat.size+"/"+header.join(".");
  }
  async function inventory(folder){
    const rows=remote(folder)?await listing(folder):null;
    const entries=rows?rows.map(r=>r[0]):await namesIn(folder);
    const names=entries.filter(n=>/^[a-f0-9-]{36}\.replica$/.test(n)).sort();
    const valid=new Set(names);
    if(entries.some(n=>/\.replica\b/i.test(n) && !/\.tmp$/i.test(n) && !valid.has(n)))
      fail("Unexpected replica copy found. Keep both files and review the folder before syncing.");
    const listed=new Map(rows?.map(([name,size,tag])=>[name,{size,tag}])||[]);
    const stats=rows?names.map(n=>listed.get(n)):await Promise.all(names.map(name=>statOf(file(folder,name))));
    const tags=await Promise.all(names.map((name,i)=>replicaTag(file(folder,name),stats[i])));
    return {names,stats,tags,entries:new Set(entries)};
  }
  async function verifyFolder(s){
    const path=file(s.folder,marker);
    if(!await exists(path)) fail("Sync folder unavailable. Reconnect the drive or restore the folder. Local changes are safe.");
    if(!same([...await read(path,headerLimit)],[...s.header])) fail("Vault changed. Pause and lock, then pair again or enter the new passphrase.");
  }
  async function reviewLibrary(local,remote,joining){
    const {aliases,duplicates}=joining?library.matches(local,remote):{aliases:[],duplicates:[]};
    const describe=list=>{
      const count=(kind,label)=>{
        const n=list.filter(([k,v])=>k.startsWith(kind+"/")&&!v.folder).length;
        return n+" "+label+(n===1?"":"s");
      };
      return [count("place","bookmark"),count("collection","collection"),count("saved","saved flow")].join(" · ");
    };
    const ok=await confirmation("Review Library sync","Merge and sync",box=>{
      box.classList.add("library-review");
      const summary=el(box,"div",null,"library-summary");
      for(const [name,list] of [["This profile",local],["Encrypted folder",remote]]){
        el(summary,"strong",name);el(summary,"span",describe(list));
      }
      if(joining)el(summary,"strong","After merging");
      const total=joining?el(summary,"span",null,"library-total"):null;
      const preview=()=>{
        const chosen=duplicates.filter(d=>d.input?.checked).map(d=>[d.key,d.other]);
        const combined=new Map([...remote,...library.translate(local,[...aliases,...chosen])]);
        total.textContent=describe([...combined]);
      };
      if(joining)preview();
      el(box,"p","Kivo will save a local snapshot first. Changes and deletions sync both ways, including Read later, tags and bookmark notes. Browsing history stays local.");
      if(!joining)el(box,"p","Reconnecting will reconcile edits and deletions since the last sync.");
      if(!duplicates.length)return;
      el(box,"strong","Matching bookmarks · "+duplicates.length);
      el(box,"p","These addresses match in the same folder. Check to merge using the local title or uncheck to keep both.");
      const list=el(box,"div",null,"extension-list");
      for(const d of duplicates){
        const row=el(list,"label",null,"extension-option");
        d.input=m.checkbox(row);
        d.input.checked=d.title===(d.remote.title||d.remote.url);
        d.input.onchange=preview;
        row.append(d.title);
        if(!d.input.checked)el(row,"span","Other title · "+d.remote.title);
        el(row,"span",d.url);
      }
      preview();
    });
    if(!ok)throw Object.assign(Error("Library review canceled"),{canceled:true});
    for(const d of duplicates)if(d.input.checked)aliases.push([d.key,d.other]);
    return aliases;
  }
  async function planLibrary(local,previous,replicas,device,enable){
    // Start with local changes so conflict review always labels the two
    // versions correctly, including when an old replica is still in the folder.
    const remote=previous?localChanges(previous.rows,new Map(library.translate(local,previous.aliases)),device):new Map();
    for(const peer of replicas){
      if(!peer.library)continue;
      library.validateLibrary(peer.library);
      merge(remote,peer.library,device,new Set());
    }
    const aliases=enable?await reviewLibrary(local,library.liveEntries(remote),!previous):[];
    const mapping=previous?.aliases||aliases;
    const rows=remote;
    if(!previous){
      // Absence on a newly paired profile never counts as a deletion.
      const records=new Map(library.translate(local,mapping));
      for(const [k,v] of records){
        const other=rows.get(k),r=other?.data;
        let next=v;
        if(r?.url&&v.url&&r.url===v.url){
          next={...v,later:v.later||r.later,read:v.read||r.read,
            groups:[...new Set([...v.groups,...r.groups])].sort(),
            tags:[...new Set([v.tags,r.tags].filter(Boolean))].join(", "),
            note:[...new Set([v.note,r.note].filter(Boolean))].join("\n\n")};
        }
        if(!same(next,r))rows.set(k,edit(other,next,device));
      }
    }
    // A concurrent addition survives deletion of its parent folder. Never
    // revive the whole folder or interpret a missing record as a deletion.
    for(const [k,r] of rows){
      if(!k.startsWith("place/")||!r.data)continue;
      if(rows.get("place/"+r.data.parent)?.data===null)
        rows.set(k,edit(r,{...r.data,parent:library.unfiled},device));
    }
    const after=library.translate(library.liveEntries(rows),mapping.map(([a,b])=>[b,a]));
    const changed=!same(Object.fromEntries(local),Object.fromEntries(after));
    return {after,changed,checkpoint:{aliases:mapping,rows:[...rows].sort(([a],[b])=>a.localeCompare(b))}};
  }
  const {mailbox,saveMailbox,mailboxDirty}=ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs");
  const lifetime=30*86400000;
  function visiblePeers(s){
    return (s?.peers||[]).filter(p=>!s.mail.hidden.includes(p.device));
  }
  function ownerSync(){return other()?db.syncOwner.CardFlows?.folderSync:null;}
  async function localMailbox(){
    const c=checkpoint();
    return c?mailbox(c.vault,c.device):null;
  }
  async function send(to,url,title){
    if(other())return ownerSync()?.send(to,url,title);
    const s=session;
    if(!s?.started || !m.portableURL(url))return false;
    const targets=visiblePeers(s).filter(p=>to==="all"||p.device===to);
    if(!targets.length || s.mail.outgoing.length+targets.length>200)return false;
    const at=Date.now();
    for(const p of targets)s.mail.outgoing.push({id:id(),to:p.device,url,title:String(title||url).slice(0,300),at});
    await saveMailbox(s.mail);
    schedule(150);
    return true;
  }
  // Receipts are scoped to one sender. Retain them through the delivery
  // lifetime even if the user immediately dismisses the local copy.
  async function exchange(s,peers){
    const box=s.mail,now=Date.now(),cutoff=now-lifetime;
    const old=json([box.outgoing,box.seen]);
    const delivered=new Set();
    for(const p of peers)for(const ack of p.mail.receipts)
      if(ack?.from===s.device && uuid.test(ack.id))delivered.add(p.device+"/"+ack.id);
    box.outgoing=box.outgoing.filter(x=>x.at>cutoff&&!delivered.has(x.to+"/"+x.id));
    box.seen=box.seen.filter(x=>x.at>cutoff);
    const seen=new Set(box.seen.map(x=>x.from+"/"+x.id));
    const fresh=[];
    for(const p of peers){
      for(const x of p.mail.outgoing){
        if(x?.to!==s.device || typeof x.id!=="string" || !uuid.test(x.id) ||
           !Number.isSafeInteger(x.at) || x.at<=cutoff || x.at>now+300000 ||
           !m.portableURL(x.url) || typeof x.title!=="string" || seen.has(p.device+"/"+x.id))continue;
        seen.add(p.device+"/"+x.id);
        box.seen.push({from:p.device,id:x.id,at:x.at});
        if(box.hidden.includes(p.device))continue;
        const entry={id:x.id,from:p.device,name:p.name,url:x.url,title:x.title.slice(0,300),at:x.at};
        fresh.push(entry);
        box.received.unshift(entry);
      }
    }
    if(mailboxDirty(box)||old!==json([box.outgoing,box.seen])){
      await saveMailbox(box);
      for(const entry of fresh)m.library?.notifyReceived(entry);
    }
    return {outgoing:box.outgoing,receipts:box.seen};
  }
  async function forgetPeer(peer){
    const s=session;
    if(!s||!await confirmation("Forget "+peer.name+"?","Forget",dialog=>
      el(dialog,"p","Hide this profile from Send to device and Continue from here. Pending links to it will be dropped. It can still access the shared folder and sync workspaces."))||session!==s)return;
    s.mail.hidden.push(peer.device);
    s.mail.outgoing=s.mail.outgoing.filter(x=>x.to!==peer.device);
    await saveMailbox(s.mail);
    render();schedule(200);
  }
  function readMail(data){
    const {outgoing=[],receipts=[]}=data.mail||{};
    if(!Array.isArray(outgoing)||outgoing.length>200||!Array.isArray(receipts))
      fail("Unsupported link delivery data.");
    return {outgoing,receipts};
  }
  async function pass(s,approve,automatic=false,resolution=null,enableLibrary=false){
    const {store:folder,key,vault}=s;
    await verifyFolder(s);
    await db.flush();
    const prior=checkpoint();
    if(prior && prior.vault!==vault) fail("Disconnect the current folder before joining another one.");
    const original=db.data;
    const device=prior?.device||s.device;
    const {names,stats,tags,entries}=await inventory(folder);
    if(s.started)checkRequests(s,entries).catch(()=>{});
    if(s.required.some(n=>!entries.has(n)))fail("Waiting for all rotated profiles to arrive.");
    const label=deviceName(device);
    const options=m.syncOptions;
    const enabled=options.enabled();
    const extensions=await options.inventory().catch(()=>undefined);
    const share=enableLibrary||options.booksEnabled()&&!!prior?.library;
    if(enableLibrary&&(!prior||options.fxBooks()))fail("Unlock sync and turn off Firefox bookmark sync first.");
    const profileTag=json([s.mail.revision,enabled,extensions,share?library.revision:null]);
    // A file can be replaced in place without changing the directory entry.
    // Bound trust in cached bytes even during a long uninterrupted session.
    const fullCheck=!automatic || !s.checkedAt || Date.now()-s.checkedAt>=300000;
    if(fullCheck)s.verified.clear();
    for(const name of s.verified) if(!entries.has(name)) s.verified.delete(name);
    if(!fullCheck && Date.now()-s.published<300000 && s.profileTag===profileTag && s.stable===original && s.label===label && s.verified.size===s.assets &&
        s.cache.size===names.length && names.every((n,i)=>s.cache.get(n)?.tag===tags[i])){
      s.last=Date.now();
      return;
    }
    s.stable=null;
    const local=share?await library.captureLibrary():null;
    const state=JSON.parse(original),scope=project(state);
    const replicas=[];
    const copies=new Set();
    let own;
    const peers=[];
    for(const [i,name] of names.entries()){
      const path=file(folder,name),tag=tags[i];
      let cached=s.cache.get(name);
      if(fullCheck || !cached || cached.tag!==tag){
        let data;
        try{data=JSON.parse(decode.decode(await crypt(key,vault+"/"+name,await read(path,metaLimit),false)));}
        catch{fail("A profile file could not be verified. Wait for the folder to finish updating or restore a known good copy.");}
        if(data.version!==1 || data.device+".replica"!==name || !Array.isArray(data.rows))
          fail("Unsupported sync data. No changes applied.");
        cached={tag,retired:!!data.retired,mail:readMail(data),last:data.lastSync,library:data.library,preferences:data.preferences,extensions:data.extensions,icons:data.icons,rows:data.rows,legacy:!data.visits,visits:readVisits(data),
          platform:typeof data.platform==="string"?data.platform.slice(0,24):"",label:typeof data.label==="string"?data.label.slice(0,40):""};
        s.cache.set(name,cached);
      }
      if(name===device+".replica") own=cached;
      else if(!cached.retired)peers.push({device:name.slice(0,-8),mail:cached.mail,last:cached.last,platform:cached.platform,visits:cached.visits,name:cached.label||"Profile "+name.slice(0,6),time:stats[i].lastModified??cached.last});
      replicas.push(cached);
    }
    scope.peers=peers.filter(p=>!s.mail.hidden.includes(p.device));
    const preferences=options.preferences(state,prior,replicas,device);
    scope.icons=new Map();
    const icons=new Map();
    for(const p of scope.pages.values()) if(m.portableURL(p.url) && m.safeIcon(p.icon))
      icons.set(new URL(p.url).origin,p.icon);
    for(const r of replicas) if(Array.isArray(r.icons)) for(const pair of r.icons)
      if(Array.isArray(pair) && m.safeIcon(pair[1])) scope.icons.set(pair[0],pair[1]);
    for(const [origin,icon] of icons) scope.icons.set(origin,icon);
    const iconList=[...icons].sort(([a],[b])=>a.localeCompare(b)).slice(0,300);
    const upgrade=upgradeNavigation(prior,replicas,scope);
    const base=prior?.rows||[];
    const rows=localChanges(prior?.navigation===34?base:upgrade(base),scope.records,device);
    for(const replica of replicas) merge(rows,replica.legacy?upgrade(replica.rows):replica.rows,device,copies);
    // Upgrade existing replicas after reading peers, so an established
    // reference wins over the joining profile's viewport.
    const deck=gBrowser.tabpanels;
    for(const w of state.spaces){
      const key="space/"+w.id,row=rows.get(key);
      if(!row?.data?.free || row.data.canvasBasis || w.localOnly) continue;
      if(deck.clientWidth && deck.clientHeight)
        rows.set(key,edit(row,{...row.data,canvasBasis:[deck.clientWidth,deck.clientHeight]},device));
    }
    const resolved=resolution && resolveDraft(rows,device,resolution);
    guard(state,rows,device);
    let next=materialize(state,rows,scope);
    if(!prior){
      const start=approve && await approve(summary(state),summary(next),peers);
      if(!start) fail("Connection canceled. Your workspace has not changed.");
      if(typeof start==="string"){
        scope.start=start;
        next=materialize(state,rows,scope);
      }
      await db.snapshot();
    }
    if(original!==db.data || window.closed) fail(retry);
    if(resolved) await db.snapshot();
    let plan;
    if(share){
      try{plan=await planLibrary(local,prior.library,replicas,device,enableLibrary);}
      catch(error){
        if(review&&enableLibrary)review.enableLibrary=true;
        throw error;
      }
    }
    if(enableLibrary)await db.snapshot();
    await attachments(s,rows);
    progress="Finishing sync…";
    await verifyFolder(s);
    const latest=await inventory(folder);
    if(!same(names,latest.names) || !same(tags,latest.tags)) fail("Another profile updated the folder. Retrying shortly.");
    if(original!==db.data || window.closed) fail(retry);
    guard(state,rows,device);
    const list=[...rows].sort(([a],[b])=>a.localeCompare(b));
    const target=device+".replica";
    const visits=[];
    for(const [key,p] of scope.pages){
      const v=visit(p);
      if(v && rows.get("page/"+key)?.data) visits.push([key,v]);
    }
    visits.sort(([a],[b])=>a.localeCompare(b));
    const published=extensions===undefined?own?.extensions:extensions;
    const books=plan?.checkpoint.rows;
    const mail=await exchange(s,peers);
    const lastSync=Date.now();
    const update=!own || own.retired || !Number.isSafeInteger(own.last) || lastSync-own.last>=300000 ||
      !same(mail,own.mail)||!same(books,own?.library)||!same(preferences,own?.preferences)||!same(published,own?.extensions)||!same(iconList,own?.icons)||!same(list,own?.rows)||own?.label!==label||own?.legacy||
      own?.platform!==platform||!same(visits,[...own.visits]);
    const bytes=update?encode.encode(json({version:1,device,label,platform,lastSync,mail,visits,preferences,extensions:published,icons:iconList,library:books,rows:list})):null;
    if(bytes && bytes.length+28>metaLimit) fail("Workspace exceeds the metadata limit. Sync paused.");
    const nextState=same(next,state)?original:json(next);
    const saved=json({folder:s.folder,vault,epoch:s.epoch,generation:hex(s.header.slice(7,23)),device,navigation:34,preferences,library:plan?.checkpoint??prior?.library,rows:list});
    const allowed=()=>!window.closed&&same(enabled,options.enabled())&&original===db.data;
    if(!allowed())fail(retry);
    if(plan&&(plan.changed||enableLibrary)){
      for(const w of Services.wm.getEnumerator("navigator:browser")){
        if(w.document.querySelector("#library-form[open]"))fail("Finish editing your Library before syncing.");
      }
      if(!same(local,await library.captureLibrary()))fail("Library changed during review. Retry sync.");
      if(plan.changed)await library.applyLibrary(local,plan.after,allowed);
      if(!allowed())fail(retry);
    }
    if(saved!==db.syncState || original!==nextState) await db.applySync(original,nextState,saved);
    if(enableLibrary)prefs.setStringPref(pref+"library","kivo");
    options.apply(state.settings,preferences);
    if(update){
      const encrypted=await crypt(key,vault+"/"+target,bytes,true);
      await verifyFolder(s);
      const path=file(folder,target);
      if(own && await replicaTag(path,await statOf(path))!==own.tag)
        fail("This profile changed elsewhere. Retry sync.");
      await put(path,encrypted,!own);
      s.cache.delete(target);
    }
    await options.scan(replicas.filter(r=>r!==own)).catch(()=>{});
    if(fullCheck)s.checkedAt=lastSync;
    s.published=update?lastSync:own.last;
    s.profileTag=profileTag;
    s.stable=nextState;
    s.last=Date.now();
    s.assets=s.verified.size;
    s.label=label;s.peers=peers;
    const files=new Map(list.filter(([,r])=>r.data?.asset).map(([,r])=>[r.blob,r.data.asset.size]));
    s.size=[...files.values()].reduce((sum,n)=>sum+Number(n||0),0);
    if(update || original!==nextState || !s.started) record(copies.size?"Conflict copies saved":update?"Changes shared":"Profiles checked");
    if(!s.started)Services.obs.notifyObservers(null,"kivo-handoff-changed");
    s.started=true;watch(s);
    if(resolved){resolution.applied=true;record("Conflict resolved");}
    if(resolution && !resolved) notice="These versions changed. Review the latest copies before choosing again.";
    choices.clear();review=null;
  }
  const paused=()=>prefs.getBoolPref(pref+"paused",false);
  const other=()=>db.syncOwner && db.syncOwner!==window;
  const time=t=>new Date(t).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"});
  const size=n=>n<1024?n+" B":n<1048576?Math.ceil(n/1024)+" KB":(n/1048576).toFixed(1)+" MB";
  function render(){
    if(!ui || window.closed) return;
    const saved=checkpoint(),running=!!session,auto=!!remembered();
    const last=session?.last||Number(prefs.getStringPref(pref+"last","0"));
    const pairs=running && saved && !other()?conflictsIn(new Map(saved.rows)):[];
    const state=other()?"Managed in another window":review?"Review changes":busy?"Syncing…":notice?"Needs attention":
      pairs.length?"Review conflicts":running?"In sync":saved?paused() && auto?"Paused":"Locked":"Not connected";
    ui.status.textContent=state;
    ui.section.dataset.state=other()?"other":review||notice||pairs.length?"warning":running?"active":"idle";
    ui.path.textContent=saved?.folder||"Choose one way to get started. Use a shared folder or your private Kivo Cloud server.";
    ui.detail.textContent=other()?"":review?.message||notice||progress||
      (pairs.length?"Both versions are saved. Sync continues while you decide.":"");
    ui.conflicts.hidden=!pairs.length || !!review;
    ui.conflicts.replaceChildren();
    if(!ui.conflicts.hidden){
      el(ui.conflicts,"h3","Conflicts · "+pairs.length);
      for(const pair of pairs){
        const n=pair.a.data;
        const row=el(ui.conflicts,"div",null,"sync-row");
        el(row,"span",(n.asset?"File":"Note")+" · "+(n.title||"Untitled"));
        action(row,"Review",()=>reviewDraft(pair));
      }
    }
    ui.last.textContent=last?time(last):"No sync yet";
    ui.size.textContent=session?.started?size(session.size)+" · "+session.assets+" files":"—";
    const hideBadge=!saved && !notice;
    if(ui.badge.hidden!==hideBadge){
      ui.badge.hidden=hideBadge;
      m.fitFavorites?.();
    }
    ui.badge.dataset.state=ui.section.dataset.state;
    ui.badge.title="Kivo Sync · "+state;
    ui.badge.setAttribute("aria-label",ui.badge.title);
    ui.wizard.hidden=!!saved||!!other();
    ui.switchStorage.hidden=!session?.started||!!other()||!!review;
    ui.switchStorage.textContent=saved&&remote(saved.folder)?"Copy to folder…":"Copy to Kivo Cloud…";
    ui.heading.textContent=saved?(remote(saved.folder)?"Kivo Cloud":"Encrypted folder"):ui.wizard.dataset.storage==="cloud"?"Set up Kivo Cloud":"Set up Kivo Sync";
    ui.pair.hidden=ui.recover.hidden=!saved||running||!!other();
    ui.trust.hidden=!session?.started||!!other();
    ui.unlock.hidden=!saved || running || !!other();
    ui.resume.hidden=ui.unlock.hidden || !auto;
    ui.pause.hidden=ui.now.hidden=!running;
    ui.manage.hidden=!saved;
    ui.disconnect.hidden=!!other();
    ui.forget.hidden=!auto || !!other();
    ui.remember.hidden=!windows || !running || auto;
    ui.memory.textContent=auto?"Remembered on this Windows account":"Unlock or pair again after restart";
    ui.compare.hidden=!review;
    for(const b of ui.section.querySelectorAll("button")) b.disabled=busy || (b===ui.now && !!review);
    m.syncOptions.render(running,busy || !!other());
    ui.name.disabled=!!other();
    if(saved && document.activeElement!==ui.name) ui.name.value=deviceName(saved.device);
    const peerKey=json([visiblePeers(session).map(p=>[p.device,p.name,p.platform,p.time,p.last]),
      session?.mail?.hidden,session?.mail?.outgoing.length,busy,!!review]);
    if(ui.peerKey!==peerKey){
      ui.peerKey=peerKey;
      renderPeers();
    }
    const logKey=json(activity);
    if(ui.logKey===logKey)return;
    ui.logKey=logKey;
    renderLog();
  }
  function renderPeers(){
    ui.peers.replaceChildren();
    for(const peer of visiblePeers(session)){
      const row=el(ui.peers,"div",null,"sync-device");
      const icon=el(row,"span");
      m.library?.icon(icon,peer.platform==="macOS"?"laptop":peer.platform==="Windows"?"desktop":"device");
      const text=el(row,"div");
      el(text,"b",peer.name);
      el(text,"small",(peer.platform||"Desktop")+" · Last seen "+time(peer.time));
      if(Number.isSafeInteger(peer.last))el(text,"small","Last reported sync "+time(peer.last));
      const controls=el(row,"div",null,"sync-controls");
      action(controls,"Send test link",async()=>{
        if(await send(peer.device,"https://example.com/","Kivo test link")){
          record("Test link queued");render();
        }
      },"sync-test-link").disabled=busy;
      action(controls,"Forget…",()=>forgetPeer(peer),"sync-hide-peer").disabled=busy;
      action(controls,"Remove access…",()=>job(()=>rotate(session,peer)),"sync-revoke").disabled=busy||!!review;
    }
    if(session?.mail?.hidden.length){
      action(ui.peers,"Show forgotten devices ("+session.mail.hidden.length+")",async()=>{
        session.mail.hidden=[];
        await saveMailbox(session.mail);
        render();schedule(300);
      }).disabled=busy;
    }
    if(session?.mail?.outgoing.length)el(ui.peers,"small","Links awaiting delivery · "+session.mail.outgoing.length);
  }
  function renderLog(){
    ui.log.replaceChildren();
    for(const event of activity){
      const row=el(ui.log,"div",null,"sync-row");
      el(row,"span",event.message);el(row,"small",event.time);
    }
    ui.count.textContent=String(activity.length);
    ui.recent.hidden=!activity.length;
  }
  async function job(fn,quiet=false){
    if(busy || window.closed) return false;
    busy=true;notice="";progress="";if(!quiet)render();
    try{
      if(!m.storageReady || m.storageError || db.error) fail("Workspace storage unavailable.");
      if(other()) fail("Sync is running in another Kivo window.");
      await fn();
      failures=nextRetry=0;
      if(session?.last && session.last-Number(prefs.getStringPref(pref+"last","0"))>=60000)
        prefs.setStringPref(pref+"last",String(session.last));
      return true;
    }catch(error){
      if(error.canceled){record("Library review canceled");return false;}
      notice=error.notice||"Sync unavailable. Check folder access and encrypted files, then retry.";
      if(!review){
        const transient=notice===retry||notice.includes("Retrying shortly");
        nextRetry=Date.now()+(transient?1800:Math.min(60000,4000*2**Math.min(failures++,4)));
        schedule(500);
        if(session) session.stable=null;
      }
      record(review?"Review requested":notice);
      if(!error.notice) console.warn("Kivo Sync",error.name);
      return false;
    }finally{busy=false;progress="";render();}
  }
  async function resumeKey(raw=false){
    try{
      const bytes=await keyStore().asyncDecryptBytes(keyLabel(checkpoint()),remembered());
      try{return raw?new Uint8Array(bytes):await aes(new Uint8Array(bytes));}finally{bytes.fill(0);}
    }catch{
      prefs.setBoolPref(pref+"paused",true);
      fail("Windows could not unlock sync. Enter the passphrase or forget this device.");
    }
  }
  async function connect(folder,password,create,approve=reviewMerge,saveKey=false,resuming=false,provided=null){
    let includeAll=false;
    const merge=approve===reviewMerge?(...args)=>reviewMerge(...args,on=>includeAll=on):approve;
    const ok=await job(async()=>{
      if(session) fail("Pause the current session first.");
      db.syncOwner=window;
      let secret;
      try{
        if(!create && !await exists(file(folder,marker))) fail("Sync folder unavailable. Reconnect the drive or restore the folder.");
        const stored=provided?await aes(provided):resuming?await resumeKey():null;
        const unlocked=await unlock(folder,password,create,windows && saveKey,stored);
        secret=provided&&saveKey&&windows?provided.slice():unlocked.secret;delete unlocked.secret;
        if(checkpoint() && unlocked.vault!==checkpoint().vault) fail("Different vault found. Restore the original sync folder.");
        if(window.closed) fail(retry);
        if(!resuming && !secret && remembered()) await forget();
        session={...unlocked,device:checkpoint()?.device||id(),cache:new Map(),verified:new Set()};
        session.mail=await mailbox(session.vault,session.device);
        await pass(session,merge);
        if(secret){
          try{await remember(secret);}
          catch{fail("Sync connected, but Windows could not save the key. Try Remember this device again.");}
        }
        prefs.setBoolPref(pref+"paused",false);
        record(resuming?"Unlocked on this device":"Connected to folder");
      }catch(error){
        if(!checkpoint() || !session){session=null;db.syncOwner=null;review=null;}
        throw error;
      }finally{secret?.fill(0);}
    });
    if(ok && includeAll && session?.started)await m.syncOptions.finishSetup();
    return ok;
  }
  let backgroundPass;
  async function sync(){
    const current=session;
    if(backgroundPass)await backgroundPass;
    return !!current && current===session && !review && job(()=>pass(current));
  }
  function pause(){
    if(busy || other()) return;
    prefs.setBoolPref(pref+"paused",true);
    clearPairNotice();stopWatching();session=null;review=null;notice="";choices.clear();
    if(db.syncOwner===window) db.syncOwner=null;
    record("Paused and locked");render();
  }
  function resolve(keep){
    if(!review || busy) return false;
    const {token,enableLibrary}=review;
    choices.set(token,keep);review=null;
    return enableLibrary?m.folderSync.enableLibrary():sync();
  }
  function resume(){return connect(checkpoint().folder,null,false,null,false,true);}
  function tick(){
    if(!m.storageReady || busy || review || document.querySelector(".sync-compare[open]") || Date.now()<nextRetry) return;
    if(other()){render();return;}
    if(session) backgroundPass=job(()=>pass(session,null,true),true).finally(()=>{backgroundPass=null;});
    else if(remembered() && !paused()) resume();
    else render();
  }
  m.confirmSync=confirmation;
  m.folderSync={connect,sync,pause,resolve,resume,send,recover,
    devices:()=>other()?ownerSync()?.devices()||[]:visiblePeers(session).map(({device,name,platform})=>({device,name,platform})),
    async received(){return (await localMailbox())?.received||[];},
    async dismiss(x){
      const box=await localMailbox();
      if(!box)return;
      box.received=box.received.filter(v=>v.id!==x.id||v.from!==x.from);
      await saveMailbox(box);
    },
    enableLibrary:()=>job(()=>pass(session,null,false,null,true)),
    destinations(key){
      if(other()) return db.syncOwner.CardFlows?.folderSync?.destinations(key)||[];
      return destinations(visiblePeers(session),key);
    },
    start:()=>{render();if(remembered()) tick();},
    get watching(){return !!stopWatch;},
    get status(){return notice;},get review(){return review?.message;}};
  // Coalesce bursts but bound the wait even while the user continues editing.
  let pending,deadline=0,stopWatch=null;
  function schedule(delay=3200){
    if(window.closed || other() || !session && (!remembered()||paused()))return;
    const now=Date.now();
    deadline ||= now+5000;
    if(delay<1000)deadline=Math.min(deadline,now+delay);
    clearTimeout(pending);
    pending=setTimeout(()=>{
      deadline=0;
      if(busy){schedule(500);return;}
      tick();
    },Math.max(0,Math.max(nextRetry,Math.min(deadline,now+delay))-now));
  }
  function stopWatching(){
    stopWatch?.();stopWatch=null;
    clearTimeout(pending);deadline=0;
  }
  function watch(s){
    // Directory notifications on local Windows drives. Never block the UI
    // waiting for a change. Network paths and other platforms retain polling.
    if(window.closed||stopWatch||!windows||!(/^[A-Z]:/i.test(s.folder)))return;
    let dll,handle,close,timer;
    const dispose=()=>{
      clearInterval(timer);
      if(handle)close(handle);
      dll?.close();
      stopWatch=null;
    };
    try{
      const {ctypes:c}=ChromeUtils.importESModule("moz-src:///toolkit/components/ctypes/ctypes.sys.mjs");
      dll=c.open("kernel32.dll");
      const fn=(name,ret,...args)=>dll.declare(name,c.winapi_abi,ret,...args);
      const ptr=c.voidptr_t,u=c.uint32_t,str=c.char16_t.ptr;
      if(fn("GetDriveTypeW",u,str)(s.folder.slice(0,3))!==3)return dispose();
      const wait=fn("WaitForSingleObject",u,ptr,u);
      const next=fn("FindNextChangeNotification",c.int,ptr);
      close=fn("FindCloseChangeNotification",c.int,ptr);
      const h=fn("FindFirstChangeNotificationW",ptr,str,c.int,u)(s.store,0,0x19);
      if(h.isNull()||c.cast(h,c.intptr_t).value.toString()==="-1")return dispose();
      handle=h;
      stopWatch=dispose;
      timer=setInterval(()=>{
        const result=wait(handle,0);
        if(result===258)return; // WAIT_TIMEOUT
        if(result!==0 || !next(handle))dispose();
        schedule(450);
      },500);
    }catch{dispose();}
  }
  function edited(){if(session)schedule();}
  function libraryEdited(){if(session && m.syncOptions.booksEnabled())schedule();}
  function foreground(){schedule(400);}
  function wake(){nextRetry=0;schedule(700);}
  const observers=[["kivo-library-snapshot-needed",libraryEdited],["kivo-workspace-edited",edited],
    ["wake_notification",wake],["network:offline-status-changed",foreground]];
  for(const [topic,fn] of observers)Services.obs.addObserver(fn,topic);
  window.addEventListener("activate",foreground);
  const {AddonManager}=ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const addons={onInstalled:edited,onEnabled:edited,onDisabled:edited,onUninstalled:edited};
  AddonManager.addAddonListener(addons);
  const poll=setInterval(()=>{if(!deadline)tick();},10000);
  window.addEventListener("unload",()=>{
    for(const [topic,fn] of observers)Services.obs.removeObserver(fn,topic);
    window.removeEventListener("activate",foreground);
    AddonManager.removeAddonListener(addons);
    stopWatching();
    clearInterval(poll);
    if(db.syncOwner===window) db.syncOwner=null;
    session=null;
  },{once:true});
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
  function compareDialog(title,versions){
    const dialog=el(document.documentElement,"dialog",null,"sync-compare");
    dialog.id="sync-review";
    dialog.setAttribute("aria-labelledby","sync-review-title");
    el(dialog,"h2",title).id="sync-review-title";
    const explanation=el(dialog,"p");
    const columns=el(dialog,"div",null,"versions");
    for(const [label,name,details,body] of versions){
      const column=el(columns,"section");
      el(column,"span",label);
      el(column,"strong",name);
      if(details) el(column,"div",details);
      if(body){
        const text=el(column,"pre",body);
        text.tabIndex=0;
      }
    }
    const options=el(dialog,"div",null,"decisions");
    const hint=el(dialog,"p",null,"decision-hint");
    hint.setAttribute("aria-live","polite");
    const footer=el(dialog,"footer");
    const cancel=action(footer,"Cancel",()=>dialog.close());
    let choice;
    const apply=action(footer,"Apply to all profiles",async()=>{
      if(!choice || busy) return;
      apply.disabled=cancel.disabled=true;
      dialog.oncancel=e=>e.preventDefault();
      for(const control of dialog.querySelectorAll(".decisions button, input, textarea")) control.disabled=true;
      const success=await choice();
      if(success!==false){dialog.close();return;}
      dialog.oncancel=null;
      cancel.disabled=false;
      cancel.textContent="Close";
      for(const field of dialog.querySelectorAll("input, textarea")){
        field.disabled=false;
        field.readOnly=true;
      }
      hint.textContent=(notice||"Review the latest versions before trying again.")+
        (dialog.querySelector(".merge-fields:not([hidden])")?" Copy your draft before closing.":"");
      hint.scrollIntoView({block:"nearest"});
    },"primary");
    apply.disabled=true;
    dialog.onclose=()=>dialog.remove();
    function option(label,description,fn,select){
      const button=action(options,label,()=>{
        for(const b of options.children) b.setAttribute("aria-pressed",String(b===button));
        hint.textContent=description;
        choice=fn;
        apply.disabled=false;
        select?.();
      });
      button.setAttribute("aria-pressed","false");
    }
    return {dialog,explanation,hint,option,show(){
      dialog.showModal();
      cancel.focus({preventScroll:true});
    }};
  }
  function reviewDraft(pair){
    const a=pair.a.data,b=copyVersion(pair.b);
    function source(row){
      if(!row.writer) return "";
      return row.writer===checkpoint().device?deviceName(row.writer):
        session.peers?.find(p=>p.device===row.writer)?.name||"";
    }
    const map=new Map(checkpoint().rows);
    const version=(label,n)=>{
      const where=[map.get("space/"+n.space)?.data?.name,map.get("flow/"+n.flow)?.data?.item?.name,
        n.archived?"In Trash":"",n.asset?size(n.asset.size):"", "Position "+n.x+", "+n.y].filter(Boolean);
      const profile=source(n===a?pair.a:pair.b);
      return [[label,profile].filter(Boolean).join(" · "),n.title||"Untitled",where.join(" · "),
        n.asset?n.asset.name:n.body||"(Empty note)"];
    };
    const view=compareDialog(a.asset?"Review file conflict":"Review note conflict",
      [version("Version A",a),version("Version B",b)]);
    view.explanation.textContent="Both copies are saved. Choose what to sync across your profiles.";
    const editor=el(view.dialog,"div",null,"merge-fields");
    view.hint.before(editor);
    editor.hidden=true;
    let title,body;
    function add(label,description,mode){
      view.option(label,description,()=>{
        const resolution={pair,mode,title:title?.value,body:body?.value};
        return job(()=>pass(session,null,false,resolution)).then(ok=>ok && !!resolution.applied);
      },()=>{
        editor.hidden=mode!=="merge";
        if(!editor.hidden) body.focus();
      });
    }
    add("Keep A","Version B will move to Trash.","original");
    add("Keep B","Version B takes A’s place, keeping its links. The previous content of A moves to Trash.","copy");
    add("Keep both","Keep two independent items and clear this conflict.","both");
    if(!a.asset && !b.asset){
      title=el(el(editor,"label","Merged title"),"input");
      title.value=a.title||b.title;
      body=el(el(editor,"label","Merged note"),"textarea");
      body.value=a.body===b.body?a.body:[a.body,b.body].filter(Boolean).join("\n\n");
      add("Merge","Edit the combined text above. Kivo saves a snapshot, replaces A with your merge and moves B to Trash.","merge");
    }
    view.show();
  }
  function reviewChange(current){
    const live=current.key.startsWith("live/");
    const left=live?current.a:current.a.data,right=current.b.data;
    const page=live || current.key.startsWith("page/");
    const describe=(label,value)=>{
      if(!value) return [label,page?"Closed":"Deleted"];
      const item=value.item||value;
      const parent=checkpoint()?.rows.find(([k])=>k==="flow/"+value.parent)?.[1].data?.item?.name;
      const details=[parent,item.pin?"Pinned":"",item.accent,item.layout,
        item.xy?"Position "+item.xy.x+", "+item.xy.y:"",
        item.width||item.height?(item.width||"Auto")+" × "+(item.height||"Auto"):""].filter(Boolean);
      if(current.key.startsWith("place/")){
        details.push(item.tags,item.note,item.later?"Read later":"",item.read?"Read":"Unread");
      }
      return [label,item.title||item.name||"Untitled",details.filter(Boolean).join(" · "),item.url||item.body];
    };
    const view=compareDialog(live?"Protect an open card":"Review changes",
      [describe("This profile",left),describe("Other profile",right)]);
    view.explanation.textContent=current.message;
    function add(label,hint,value){
      view.option(label,hint,()=>{if(review===current) resolve(value);});
    }
    add("Keep this version","Use this profile’s version everywhere.",true);
    add(right?"Use other version":page?"Accept closure":"Accept deletion",
      "Apply the other profile’s change here.",false);
    if(page && left && right) add("Keep both","Add the other page as a separate unpinned card.","both");
    if(current.key.startsWith("place/")&&left?.url&&right?.url)
      add("Keep both","Keep both bookmarks and their notes as separate entries.","both");
    view.show();
  }
  async function reviewMerge(before,after,peers,include){
    let start="latest";
    const approved=await confirmation("Review Kivo Sync","Merge and sync",dialog=>{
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
      if(peers.length){
        const field=el(dialog,"fieldset",null,"starting-pages");
        el(field,"legend","Starting pages");
        function option(value,name,detail){
          const label=el(field,"label");
          const radio=el(label,"input");
          radio.type="radio";radio.name="start";radio.value=value;radio.checked=start===value;
          radio.onchange=()=>{if(radio.checked) start=value;};
          const text=el(label,"div");
          el(text,"strong",name);el(text,"div",detail);
        }
        option("latest","Most recent per card","Use the latest visit across all profiles.");
        for(const peer of peers)
          option(peer.device,peer.name,[peer.platform,"Synced "+time(peer.time)].filter(Boolean).join(" · "));
        option("home","Saved home pages","Start each new card at its home address.");
        el(dialog,"p","One-time choice for imported cards. Missing destinations use the latest visit, then home. Your open pages stay here.");
      }
      if(include && m.syncOptions.canIncludeAll()){
        const label=el(dialog,"label",null,"remember-device");
        const box=m.checkbox(label);
        label.append("Also sync Kivo settings, Library and extensions");
        box.onchange=()=>include(box.checked);
        el(dialog,"small","Review bookmark merges and choose extensions before installing. Sign-ins stay local.");
      }
      if(m.syncOptions.enabled()[0]) el(dialog,"p","Kivo settings are shared. Existing shared preferences take priority on this device.");
      el(dialog,"p","Attachments, Trash and Card History are included. Edits and closures sync both ways.");
    });
    return approved && start;
  }
  // A recovery key is a paper copy of this generation's key. Never put
  // the formatted value in sync state, activity, or the shared directory.
  async function accessBytes(s){
    await verifyFolder(s);
    let bytes;
    if(remembered())bytes=await resumeKey(true);
    else{
      const r=await m.passwordDialog({id:"sync",title:"Confirm access",
        description:"Unlock sensitive device controls for this operation.",
        label:"Current passphrase or K43 recovery key",submit:"Continue"});
      if(!r)return;
      bytes=/^K43-[a-f0-9-]{79}$/i.test(r.password)?recoveryBytes(r.password):await derive(r.password,s.header);
    }
    try{
      const check=await unlock(s.folder,null,false,false,await aes(bytes));
      if(check.vault!==s.vault||!same([...check.header],[...s.header]))fail(retry);
      return bytes;
    }catch(e){bytes.fill(0);throw e;}
  }
  async function recover(folder,code,save=false,approve=reviewMerge){
    const raw=recoveryBytes(code);
    try{return await connect(folder,null,false,approve,save,false,raw);}
    finally{raw.fill(0);}
  }
  async function saveSheet(s,code){
    const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext,"Save printable recovery key outside sync",Ci.nsIFilePicker.modeSave);
    fp.defaultString="Kivo recovery key.txt";
    fp.appendFilter("Text file","*.txt");
    if(await new Promise(done=>fp.open(done))===Ci.nsIFilePicker.returnCancel)return "";
    const dir=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    if(!remote(s.folder)){dir.initWithPath(s.folder);dir.normalize();}
    const parent=fp.file.parent;parent.normalize();
    if((!remote(s.folder)&&(parent.equals(dir)||dir.contains(parent)))||!fp.file.leafName.toLowerCase().endsWith(".txt"))
      return "Choose a .txt file outside your sync folder.";
    await verifyFolder(s);
    const sheet=["Kivo Sync recovery key",new Date().toISOString().slice(0,10),"",
      code,"","Keep private. Anyone with this key and the encrypted folder can read your data.",
      "In Kivo Settings > Sync, choose Recover with key and select the encrypted folder.",
      "Replace this sheet after rotating the key. Keep a separate backup of the folder."];
    await IOUtils.write(fp.file.path,encode.encode(sheet.join("\r\n")),{mode:"create",flush:true});
    return "Saved. Print the file and keep it somewhere private.";
  }
  async function recovery(s,provided){
    const bytes=provided||await accessBytes(s);
    if(!bytes)return;
    try{
      const code="K43-"+group(hex(bytes));
      if(!await confirmation("Save your recovery key","Verify saved copy",d=>{
        el(d,"p","This key unlocks the whole vault. Write it down or save it in a password manager outside this folder. Never share it with support.");
        el(d,"strong",code,"sync-code");
        el(d,"p","Keep a separate backup of the encrypted folder. Losing the folder cannot be fixed with this key.");
        const save=action(d,"Save printable key (.txt)…",async()=>{
          save.disabled=true;
          try{status.textContent=await saveSheet(s,code);}
          catch{status.textContent="Could not save. Choose a new file in a private folder.";}
          finally{save.disabled=false;}
        });
        const status=el(d,"small","This saves an unencrypted file. Choose a private location.");
        status.setAttribute("role","status");
      }))return;
      const result=await m.passwordDialog({id:"sync",title:"Verify recovery key",
        description:"Enter the key from your saved copy to check that it unlocks this vault.",
        label:"Recovery key",submit:"Verify key"});
      if(!result)return;
      const check=recoveryBytes(result.password);
      try{
        await verifyFolder(s);
        await unlock(s.folder,null,false,false,await aes(check));
        record("Recovery key verified");
        await confirmation("Recovery key verified","Done",d=>el(d,"p","Your saved copy unlocks the current vault. Replace it after any key rotation."));
      }finally{check.fill(0);}
    }finally{if(!provided)bytes.fill(0);}
  }
  const rsa={name:"RSA-OAEP",hash:"SHA-256"};
  const fingerprint=async data=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",data))).slice(0,32);
  function showMatch(d,code){
    const box=el(d,"div",null,"pair-match");
    el(box,"div","Pairing code");
    el(box,"strong",group(code.slice(0,8)),"pair-short");
    el(box,"div","Check all six groups on both screens");
    el(box,"strong",group(code.slice(8)),"pair-check");
  }
  // Only surface a live request. Approval still requires the code from
  // the other screen and an explicit comparison of the full fingerprint.
  let pairingNotice, checkingRequests=false;
  function clearPairNotice(){
    if(!pairingNotice)return;
    const {popup,row,timer}=pairingNotice;
    pairingNotice=null;
    clearTimeout(timer);popup.remove();row.remove();
  }
  async function checkRequests(s,entries){
    if(checkingRequests || !m.library?.addNotice || !s.started)return;
    checkingRequests=true;
    try{
      const names=s.store===s.folder?entries:new Set(await namesIn(s.folder));
      if(s!==session || window.closed)return;
      const pending=[...names].filter(n=>/^[a-f0-9]{32}\.request$/.test(n)&&!names.has(n.slice(0,32)+".answer"));
      if(pairingNotice && pending.includes(pairingNotice.name))return;
      clearPairNotice();
      for(const name of pending.slice(-8)){
        if(name===s.dismissedRequest)continue;
        const data=await read(file(s.folder,name),2048);
        const {expires,header}=JSON.parse(decode.decode(data));
        if(!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+660000||
           header!==hex(s.header.slice(0,23))||await fingerprint(data)!==name.slice(0,32))continue;
        if(s!==session||window.closed||review)return;
        const popup=el(document.documentElement,"section",null,"mc-dialog");
        popup.id="sync-request";popup.setAttribute("popover","manual");popup.setAttribute("role","status");
        el(popup,"h2","Pair a new device?");
        el(popup,"p","Only continue if you started pairing. Have the other screen ready to compare codes.");
        const controls=el(popup,"div",null,"mc-line");
        const row=document.createElement("div");row.className="kl-notice mc-pending";
        async function open(){
          if(backgroundPass)await backgroundPass;
          if(busy||review||s!==session||pairingNotice?.name!==name)return;
          clearPairNotice();
          await job(()=>approvePair(s));
        }
        action(controls,"Dismiss",()=>{s.dismissedRequest=name;clearPairNotice();});
        action(controls,"Review pairing",open,"mc-primary");
        const link=action(row,"",open,"kl-link");
        el(link,"strong","Device pairing requested");
        el(link,"small","Review and compare codes");
        m.library.addNotice(row);
        pairingNotice={name,popup,row,timer:setTimeout(clearPairNotice,Math.max(1,expires-Date.now()))};
        if(!document.querySelector("dialog[open],#mcp-request"))popup.showPopover();
        try{window.getAttention();}catch{}
        return;
      }
    }finally{checkingRequests=false;}
  }
  async function pairingLookup(folder){
    const d=el(document.documentElement,"dialog");
    d.id="sync-password";
    const form=el(d,"form");
    el(form,"h2","Find your new device").id="pair-title";
    d.setAttribute("aria-labelledby","pair-title");
    el(form,"p","On the new device, choose Pair with device. Enter the eight characters shown there, or paste the full code.");
    const input=el(el(form,"label","Pairing code"),"input",null,"pair-entry");
    input.placeholder="ABCD-EF12";input.maxLength=48;
    input.oninput=e=>{
      const digits=input.value.replace(/[\s-]/g,"").toUpperCase();
      if(!/^[0-9A-F]{1,32}$/.test(digits))return;
      const caret=input.value.slice(0,input.selectionStart).replace(/[\s-]/g,"").length;
      const extra=digits.length===4 && e.inputType==="insertText";
      input.value=digits.match(/.{1,4}/g).join("-")+(extra?"-":"");
      const pos=caret+Math.floor(caret/4);
      input.setSelectionRange(pos,pos);
      error.textContent="";
    };
    input.autocomplete="off";input.spellcheck=false;
    const error=el(form,"small");error.setAttribute("role","alert");
    const footer=el(form,"footer");
    action(footer,"Cancel",()=>d.close());
    const find=el(footer,"button","Check code");find.type="submit";
    let selected;
    form.onsubmit=async e=>{
      e.preventDefault();
      const prefix=input.value.toLowerCase().replace(/[\s-]/g,"");
      if(!/^(?:[a-f0-9]{8}|[a-f0-9]{32})$/.test(prefix)){
        error.textContent="Enter eight characters or paste the full pairing code.";return;
      }
      find.disabled=input.disabled=true;
      try{
        // The short prefix is only a locator. Verify the whole fingerprint below.
        const names=(await namesIn(folder))
          .filter(n=>/^[a-f0-9]{32}\.request$/.test(n)&&n.startsWith(prefix));
        if(!d.open)return;
        if(names.length!==1){
          error.textContent=names.length?"Multiple requests match. Paste the full code.":"No match yet. Check the folder and try again after it syncs.";
          return;
        }
        selected=names[0].slice(0,32);
        d.close();
      }catch{error.textContent="Cannot read the sync folder. Check its connection.";}
      finally{find.disabled=input.disabled=false;}
    };
    return new Promise(resolve=>{
      d.onclose=()=>{d.remove();resolve(selected);};
      d.showModal();input.focus();
    });
  }
  async function approvePair(s){
    clearPairNotice();
    const code=await pairingLookup(s.folder);
    if(!code)return;
    const path=file(s.folder,code+".request");
    if(!await exists(path))fail("Pairing request missing. Wait for the shared folder to update and retry.");
    const data=await read(path,2048);
    if(await fingerprint(data)!==code)fail("Pairing code mismatch.");
    const request=JSON.parse(decode.decode(data));
    const valid=()=>request.expires>Date.now() && request.expires<=Date.now()+660000 &&
      request.header===hex(s.header.slice(0,23));
    if(!valid())fail("Pairing expired or belongs to another vault. Request a new code.");
    const pub=await crypto.subtle.importKey("spki",Uint8Array.from(request.key),rsa,false,["encrypt"]);
    if(pub.algorithm.modulusLength!==3072)fail("Invalid pairing key.");
    if(!await confirmation("Do both screens match?","Match and approve",d=>{
      el(d,"p","Compare directly with your other device. Only approve if every group matches. This grants access to the entire vault.");
      showMatch(d,code);
    }))return;
    const bytes=await accessBytes(s);
    if(!bytes)return;
    try{
      const wrapped=await crypto.subtle.encrypt({name:rsa.name,label:s.header},pub,bytes);
      await verifyFolder(s);
      if(!valid()||!await exists(path)||await fingerprint(await read(path,2048))!==code)
        fail("Pairing expired or was cancelled. Start again on the new device.");
      await put(file(s.folder,code+".answer"),new Uint8Array(wrapped),true);
      record("Pairing approved");
    }finally{bytes.fill(0);}
  }
  async function pair(folder){
    const header=await read(file(folder,marker),headerLimit);
    const keys=await crypto.subtle.generateKey({...rsa,modulusLength:3072,publicExponent:new Uint8Array([1,0,1])},false,["encrypt","decrypt"]);
    const key=Array.from(new Uint8Array(await crypto.subtle.exportKey("spki",keys.publicKey)));
    const expires=Date.now()+600000;
    const data=encode.encode(json({key,expires,header:hex(header.slice(0,23))}));
    const code=await fingerprint(data);
    const request=file(folder,code+".request"),answer=file(folder,code+".answer");
    await put(request,data,true);
    try{
      let save,dialog,status;
      const result=confirmation("Pair with a trusted device","Finish pairing",d=>{
        dialog=d;
        el(d,"p","On your unlocked device, open Settings → Sync → Approve device. Enter the pairing code, then compare the groups below.");
        showMatch(d,code);
        const line=el(d,"div",null,"pair-progress");
        status=el(line,"span","Expires in 10:00");
        const copy=action(line,"Copy full code",()=>{
          Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(group(code));
          copy.textContent="Copied";
        });
        const label=el(d,"label",null,"remember-device");
        save=m.checkbox(label);save.checked=windows;label.hidden=!windows;
        label.append("Remember this device on this Windows account");
      });
      const finish=dialog.querySelector(".primary");
      finish.disabled=true;finish.textContent="Waiting for approval…";
      let checking=false;
      const poll=setInterval(async()=>{
        const left=Math.ceil((expires-Date.now())/1000);
        if(left<=0){dialog.close();return;}
        status.textContent=(finish.disabled?"Expires in ":"Approved · ")+Math.floor(left/60)+":"+String(left%60).padStart(2,"0");
        if(checking||!finish.disabled)return;
        checking=true;
        try{
          if((await statOf(answer)).size===384){
            finish.disabled=false;finish.textContent="Finish pairing";
            status.textContent="Approved · ready to finish";
          }
        }catch{}finally{checking=false;}
      },1000);
      const yes=await result;
      clearInterval(poll);
      if(Date.now()>=expires)fail("Pairing expired. Choose Pair with device to start again.");
      if(!yes)return;
      if(Date.now()>=expires||!await exists(answer))fail("Approval unavailable. Start pairing again after the folder syncs.");
      const raw=new Uint8Array(await crypto.subtle.decrypt({name:rsa.name,label:header},keys.privateKey,await read(answer,384)));
      return {raw,save:save.checked};
    }finally{
      for(const path of [request,answer])await discard(path).catch(()=>{});
    }
  }
  // Publish the new header last. Readers see the old vault until every
  // replica and encrypted attachment has been copied and checked.
  async function rotate(s,peer){
    if(!await confirmation(peer?"Remove "+peer.name+"?":"Rotate vault key?","Continue",d=>{
      el(d,"p","Pause all other profiles and let folder replication finish first. Make a backup. Only rotate from one device.");
      el(d,"p","All other profiles must pair again. Existing copies stay readable with the old key. Remove lost devices from your storage provider too.");
      el(d,"p","This creates another encrypted copy in the same folder. Use a new passphrase and save a new recovery key.");
    }))return;
    const r=await m.passwordDialog({id:"sync",title:"Choose a new passphrase",
      description:"Use a unique passphrase of at least 12 characters. Older versions of Kivo cannot join this vault afterward.",
      label:"New passphrase",confirm:"Confirm passphrase",minLength:12,submit:"Rotate key"});
    if(!r)return;
    const old=await derive(r.password,s.header);
    try{
      let reused=false;
      try{await crypt(await aes(old),marker,s.header.slice(23),false);reused=true;}catch{}
      if(reused)fail("Choose a different passphrase.");
    }finally{old.fill(0);}
    await pass(s);
    await db.snapshot();
    const before=await inventory(s.store);
    if(peer&&!before.names.includes(peer.device+".replica"))fail(retry);
    const prefix=crypto.getRandomValues(new Uint8Array(23));prefix.set(rotated);
    const store=file(s.folder,"generation-"+hex(prefix.slice(7)));
    const raw=await derive(r.password,prefix);
    try{
      const key=await aes(raw);
      const info={vault:s.vault,epoch:s.epoch+1,required:before.names};
      const check=await crypt(key,marker,encode.encode(json(info)),true);
      const header=new Uint8Array(23+check.length);header.set(prefix);header.set(check,23);
      if(header.length>headerLimit)fail("Too many profiles to rotate.");
      if(!remote(store))await IOUtils.makeDirectory(store,{ignoreExisting:false});
      const files=before.names.concat([...before.entries].filter(n=>/^[a-f0-9-]{36}\.asset$/.test(n)));
      for(const [i,name] of files.entries()){
        progress="Rotating key · "+(i+1)+" of "+files.length;render();
        const label=s.vault+"/"+name,limit=name.endsWith(".asset")?m.files.limit+28:metaLimit;
        let bytes=await crypt(s.key,label,await read(file(s.store,name),limit),false);
        // Keep historical rows for merging, but only show peers that have
        // actually unlocked and published in the new generation.
        if(name.endsWith(".replica")&&name!==s.device+".replica"){
          const data=JSON.parse(decode.decode(bytes));
          data.retired=true;bytes=encode.encode(json(data));
        }
        const dest=file(store,name);
        await put(dest,await crypt(key,label,bytes,true),true);
        await crypt(key,label,await read(dest,limit),false);
      }
      const after=await inventory(s.store);
      if(!same(before.names,after.names)||!same(before.tags,after.tags)||window.closed)fail(retry);
      await put(file(s.folder,"previous-"+id()+".header"),s.header,true);
      await verifyFolder(s);
      await put(file(s.folder,marker),header);
      stopWatching();
      Object.assign(s,info,{key,header,store,verified:new Set(),cache:new Map(),stable:null,peers:[]});
      if(remembered())await remember(raw);
      await pass(s);
      record("Key rotated · pair remaining devices again");
      await recovery(s,raw);
    }finally{raw.fill(0);}
  }
  async function chooseFolder(create){
    const picker=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(window.browsingContext,create?"Choose an empty folder":"Choose your existing Kivo Sync folder",Ci.nsIFilePicker.modeGetFolder);
    if(await new Promise(done=>picker.open(done))!==Ci.nsIFilePicker.returnCancel)return picker.file.path;
  }
  async function setup(rememberOnly=false,mode="password",cloud=false){
    const saved=checkpoint();
    const folder=saved?.folder||(cloud?await cloudAddress():await chooseFolder(mode==="create"));
    if(!folder)return;
    const create=mode==="create";
    if(create && (saved||(await namesIn(folder)).length))fail("Choose an empty folder for a new vault. To join an existing vault, use Connect another device.");
    if(!create&&!await exists(file(folder,marker)))fail("Choose the folder containing your existing Kivo vault. Wait for the folder to finish syncing first.");
    if(create)mode="password";
    if(mode!=="password"){
      if(create)fail("Choose an existing encrypted folder.");
      let access;
      if(mode==="pair"){
        if(!await job(async()=>{access=await pair(folder);})||!access)return;
      }else{
        const r=await m.passwordDialog({id:"sync",title:"Recover access",label:"Saved recovery key",
          description:"Enter the long key starting with K43 from your saved recovery sheet. For normal setup, use pairing or your passphrase instead.",
          submit:"Unlock",extra(form){
            const label=el(form,"label",null,"remember-device"),auto=m.checkbox(label);
            label.hidden=!windows;label.append("Remember this device");
            return ()=>({save:auto.checked});
          }});
        if(!r)return;
        return recover(folder,r.password,r.save);
      }
      try{await connect(folder,null,false,reviewMerge,access.save,false,access.raw);}
      finally{access.raw.fill(0);}
      return;
    }
    const result=await m.passwordDialog({
      id:"sync",title:rememberOnly?"Remember this device":create?"Create encrypted folder":"Unlock folder sync",
      description:create?"Use at least 12 characters. After setup, save the recovery key separately in case you forget this passphrase.":"Enter the vault passphrase. No pairing code or recovery key is needed.",
      detail:folder,label:"Sync passphrase",confirm:create?"Confirm passphrase":null,minLength:12,
      submit:rememberOnly?"Remember":saved?"Unlock":"Review merge",
      extra(form){
        const choice=el(form,"label",null,"remember-device");
        const auto=m.checkbox(choice);
        choice.append("Remember this device");
        choice.hidden=!windows || rememberOnly;
        auto.checked=rememberOnly || !!remembered();
        const info=el(form,"p","Anyone using this Windows account can resume sync. Keep your passphrase for other devices.","sync-info");
        info.hidden=!windows;
        return ()=>({save:auto.checked});
      }
    });
    if(!result)return;
    const {password,save}=result;
    if(rememberOnly) job(async()=>{
      const unlocked=await unlock(folder,password,false,true);
      try{
        if(unlocked.vault!==session?.vault) fail("The sync folder changed.");
        await remember(unlocked.secret);
        record("Automatic unlock enabled");
      }finally{unlocked.secret.fill(0);}
    });
    else if(await connect(folder,password,create,reviewMerge,save)&&create){
      await job(async()=>{
        const bytes=await derive(password,session.header);
        try{await recovery(session,bytes);}finally{bytes.fill(0);}
      });
    }
  }
  m.syncSettings=section=>{
    const configure=(mode="password")=>setup(false,mode).catch(e=>{notice=e.notice||"Could not open that folder.";render();});
    const badge=action(document.getElementById("flow-dock"),"",()=>{
      const menu=document.getElementById("card-options");
      if(!menu.matches(":popover-open")) menu.showPopover();
      menu.querySelector("[aria-controls=settings-sync]").click();
    });
    badge.id="sync-indicator";
    document.getElementById("pins-button").after(badge);
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    const arrows=document.createElementNS(svg.namespaceURI,"path");
    arrows.setAttribute("d","M20 10a8 8 0 0 0-14-3L3 10m0-6v6h6M4 14a8 8 0 0 0 14 3l3-3m0 6v-6h-6");
    svg.append(arrows);badge.append(svg);
    const box=el(section,"div",null,"sync-box");
    const head=el(box,"div",null,"sync-row");
    const heading=el(head,"b","Set up Kivo Sync");
    const status=el(head,"span",null,"sync-state");status.setAttribute("role","status");
    const path=el(box,"small"),detail=el(box,"p");
    const wizard=el(box,"div",null,"sync-wizard");
    function setupChoice(icon,title,hint,mode){
      const b=action(wizard,"",()=>typeof mode==="function"?mode():configure(mode));
      m.library?.icon(b,icon);
      const copy=el(b,"div");
      el(copy,"b",title);
      el(copy,"small",hint);
      return b;
    }
    function startSetup(cloud=false){
      wizard.dataset.storage=cloud?"cloud":"folder";
      const select=mode=>()=>setup(false,mode,cloud).catch(e=>{notice=e.notice||"Storage unavailable.";render();});
      wizard.replaceChildren();
      setupChoice("folder","Create a new vault",cloud?"Start at an empty cloud address.":"Start in an empty shared folder and save a recovery key once.",select("create"));
      setupChoice("laptop","Connect another device","Join an existing vault by pairing or entering your passphrase.",()=>{
        wizard.replaceChildren();
        setupChoice("device","Pair with device","Approve the code on a device where sync is unlocked.",select("pair"));
        setupChoice("edit","Use passphrase","Unlock directly. No other device required.",select("password"));
        action(wizard,"Back",()=>startSetup(cloud),"sync-back");
        wizard.firstChild.focus();
      });
      setupChoice("note","Recover access","Use the long recovery key you saved when setting up the vault.",select("recover"));
      action(wizard,cloud?"Use shared folder":"Use self-hosted Kivo Cloud",()=>{startSetup(!cloud);render();},"sync-back");
    }
    startSetup();
    const controls=el(box,"div",null,"sync-controls");
    const button=(name,fn)=>action(controls,name,fn);
    const conflicts=el(box,"div",null,"sync-conflicts");
    const manage=el(section,"div");
    const metrics=el(manage,"div",null,"sync-row sync-metrics");
    const metric=name=>{const col=el(metrics,"div");el(col,"small",name);return el(col,"b");};
    const last=metric("Last successful sync"),size=metric("Linked attachments");
    el(manage,"h3","Trusted devices and recovery");
    const trust=el(manage,"div",null,"sync-trust");
    el(trust,"small","Pair only devices you control. Forget hides a profile locally. Remove access rotates the key for everyone.");
    const tools=el(trust,"div",null,"sync-controls");
    action(tools,"Approve device…",()=>job(()=>approvePair(session)),"sync-approve");
    action(tools,"Recovery key…",()=>job(()=>recovery(session)),"sync-recovery");
    action(tools,"Rotate key…",()=>job(()=>rotate(session)),"sync-rotate");
    const local=el(manage,"label",null,"sync-row");
    el(local,"span","This profile’s name");
    const name=el(local,"input");name.maxLength=40;name.placeholder="Profile name";
    el(manage,"small","This name appears in Send to device and Continue from. Active profiles report their status about every five minutes.");
    name.onkeydown=e=>{if(e.key==="Enter") name.blur();};
    name.onchange=()=>{
      prefs.setStringPref(pref+"name",name.value.trim());
      if(session && !busy && !review) sync();
    };
    const peers=el(manage,"div");
    el(manage,"h3","Automatic unlock");
    const memory=el(manage,"small");
    const access=el(manage,"div",null,"sync-controls");
    const {recent,count,log}=m.activityPanel(manage);
    ui={section,conflicts,badge,status,path,detail,name,manage,memory,peers,last,size,recent,log,count,
      compare:button("Review changes",()=>reviewChange(review)),
      trust,wizard,heading,
      pair:button("Pair with device…",()=>configure("pair")),
      recover:button("Recover with key…",()=>configure("recover")),
      resume:button("Resume sync",resume),unlock:button("Use passphrase…",()=>configure()),
      now:button("Sync now",sync),pause:button("Pause and lock",pause),
      remember:action(access,"Remember this device…",()=>setup(true)),
      forget:action(access,"Forget saved key",()=>job(async()=>{
        await forget();record("Automatic unlock disabled");
      })),
      switchStorage:action(access,"Copy to Kivo Cloud…",()=>job(migrateStorage)),
      disconnect:action(access,"Disconnect storage…",()=>job(async()=>{
        if(!await confirmation("Disconnect sync?","Disconnect",dialog=>
          el(dialog,"p","Local workspaces and encrypted files stay in place. Kivo will forget the saved key."))) return;
        await forget();
        await db.applySync(db.data,db.data,"null");
        startSetup();
        prefs.clearUserPref(pref+"library");
        clearPairNotice();stopWatching();session=null;review=null;choices.clear();activity.length=0;
        prefs.clearUserPref(pref+"last");
        Services.obs.notifyObservers(null,"kivo-handoff-changed");
        if(db.syncOwner===window) db.syncOwner=null;
      }))};
    m.syncOptions.setup(section,confirmation,sync,()=>!!session && !other() && !window.closed);
    el(section,"h3","What gets shared");
    el(section,"small","Workspaces, flows, cards, pins, connections, notes, files, Trash and Card History. Saved website icons can appear without waking cards. Recovery copies and sign-ins stay here.");
    el(section,"small","Browsing stays independent. Each profile shares its latest eligible web address per card. Right-click a card and choose Continue from to switch destinations.");
    el(section,"small","Syncs after edits and checks every 10 seconds while unlocked. All attachments download in full. Deleted files can still occupy encrypted storage.");
    document.getElementById("card-options").addEventListener("beforetoggle",render);
    render();
  };
})();

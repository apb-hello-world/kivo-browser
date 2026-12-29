// Each profile owns one encrypted replica. The folder never contains a
// live SQLite database, Firefox session or plaintext manifest.
(()=>{
  const m=window.CardFlows,db=m.database,{el,action}=m;
  const containers=ChromeUtils.importESModule("chrome://browser/content/ContainerSync.sys.mjs");
  const library=ChromeUtils.importESModule("chrome://browser/content/LibrarySync.sys.mjs");
  const id=()=>crypto.randomUUID(),uuid=/^[a-f0-9-]{36}$/;
  const encode=new TextEncoder(),decode=new TextDecoder("utf-8",{fatal:true});
  const json=JSON.stringify;
  const { canonical, same, mergeRows } =
    ChromeUtils.importESModule("chrome://browser/content/SyncMerge.sys.mjs");
  const { incomingHistories, publishedHistories } =
    ChromeUtils.importESModule("chrome://browser/content/NoteHistory.sys.mjs");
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
  async function request(path,method="GET",body,{optional=false,create=false,ifNoneMatch}={}){
    const endpoint=path.split("/").slice(0,5).join("/");
    if(!validEndpoint(endpoint)||path.includes(".."))fail("Invalid cloud path.");
    const headers={"X-Kivo-Storage":"1"};
    const token=await cloudToken(endpoint);
    if(token)headers.Authorization="Bearer "+token;
    if(ifNoneMatch)headers["If-None-Match"]=ifNoneMatch;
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
    if(ifNoneMatch && r.status===304 && r.headers.get("ETag")===ifNoneMatch)return r;
    if(r.status===401)accessDenied(endpoint);
    if(r.status===507)fail("Cloud storage limit reached. Check your account quota before retrying.");
    if(r.status===412)fail("The cloud copy changed. Sync again before continuing.");
    if(!r.ok)fail("Kivo Cloud returned "+r.status+". Check access and available space.");
    return r;
  }
  async function responseBytes(r,limit){
    const n=Number(r.headers.get("Content-Length"));
    if(!r.headers.has("Content-Length")||!Number.isSafeInteger(n)||n<0||n>limit||r.headers.has("Content-Encoding"))
      fail("Unexpected cloud object size.");
    const data=new Uint8Array(await r.arrayBuffer());
    if(data.length!==n)fail("Incomplete cloud object.");
    return data;
  }
  async function cloudBytes(path,limit,optional=false){
    const r=await request(path,"GET",undefined,{optional});
    if(!r)return null;
    const data=await responseBytes(r,limit);
    if(path.endsWith(".replica") || path.endsWith(".vault")){
      if(r.headers.has("ETag"))tagsByPath.set(path,r.headers.get("ETag"));
      else tagsByPath.delete(path);
    }
    return data;
  }
  async function listing(folder,session,conditional){
    // Keep a single validated listing per unlocked session. Earlier servers
    // omit the validator and always send a full listing.
    const prior=conditional && session?.listing?.folder===folder ? session.listing : null;
    const response=await request(folder+"/","GET",undefined,{ifNoneMatch:prior?.tag});
    if(response.status===304)return prior.rows;
    const rows=JSON.parse(decode.decode(await responseBytes(response,8<<20)));
    if(!Array.isArray(rows)||rows.some(([name,n,tag])=>!(/^[a-z0-9.-]+$/).test(name)||
        !Number.isSafeInteger(n)||!/^"[a-f0-9]{64}"$/.test(tag)))fail("Invalid cloud inventory.");
    const tag=response.headers.get("ETag");
    if(session)session.listing=/^"[a-f0-9]{64}"$/.test(tag)?{folder,tag,rows}:null;
    return rows;
  }
  async function namesIn(folder){
    return remote(folder)?(await listing(folder)).map(r=>r[0]):
      (await IOUtils.getChildren(folder)).map(p=>PathUtils.filename(p));
  }
  async function statOf(path){
    if(!remote(path))return IOUtils.stat(path);
    const r=await request(path,"HEAD",undefined,{optional:true});
    return r?{size:Number(r.headers.get("Content-Length")),tag:r.headers.get("ETag")}:{size:0};
  }
  const exists=async path=>remote(path)?!!await request(path,"HEAD",undefined,{optional:true}):IOUtils.exists(path);
  const discard=path=>remote(path)?request(path,"DELETE"):IOUtils.remove(path,{ignoreAbsent:true});
  // Device access and vault decryption are independent. Never sync either key.
  const credentialPref=url=>pref+"cloud."+encodeURIComponent(url);
  const signedOutMessage="This device was signed out. Sign in to resume sync. Your local data is still here.";
  function credential(url){
    try{return JSON.parse(prefs.getStringPref(credentialPref(url),"null"));}catch{return null;}
  }
  // Older clients could sign in with a device invitation without replacing its token.
  function markAccount(url){
    const saved=credential(url);
    if(saved&&!saved.account)prefs.setStringPref(credentialPref(url),json({...saved,account:true}));
  }
  function accessDenied(url){
    const notice="Device access required. Renew access with an invitation or sign in to your account.";
    throw Object.assign(Error(notice),{notice,deniedFolder:url});
  }
  function handleSignOut(error){
    const url=error.deniedFolder;
    if(!url||other()||url!==checkpoint()?.folder||!credential(url)?.label)return false;
    prefs.clearUserPref(pref+"dismissedSignOut");
    prefs.setStringPref(pref+"signedOut",credential(url).label);
    lockSession();
    notice=credential(url).account?signedOutMessage:"Device access required. Sign in to resume sync. For invitation-only access, choose Storage and access → Renew device access.";
    record("Signed out of Kivo Cloud");
    return true;
  }
  const validToken=value=>typeof value==="string" && /^[\w-]{43}$/.test(value);
  async function cloudToken(url){
    const saved=prefs.getStringPref(credentialPref(url),"");
    if(!saved)return "";
    try{
      const {label,wrapped}=JSON.parse(saved);
      const bytes=await keyStore().asyncDecryptBytes(label,wrapped);
      const value=JSON.parse(decode.decode(Uint8Array.from(bytes)));
      if(value.url===url && validToken(value.token))return value.token;
    }catch{}
    fail("Cannot read the device credential. Unlock your system key store or use a new invitation.");
  }
  async function removeCredential(url){
    const name=credentialPref(url),saved=prefs.getStringPref(name,"");
    if(!saved)return;
    prefs.clearUserPref(name);
    try{await keyStore().asyncDeleteSecret(JSON.parse(saved).label);}catch{}
  }
  async function saveToken(url,token){
    if(!validToken(token)||!validEndpoint(url)||!canRemember)fail("Secure account storage is unavailable.");
    const store=keyStore(),label="Kivo Cloud "+id(),name=credentialPref(url);
    const previous=prefs.getStringPref(name,"");
    await store.asyncGenerateSecret(label);
    try{
      const wrapped=await store.asyncEncryptBytes(label,Array.from(encode.encode(json({url,token}))));
      if(prefs.getStringPref(name,"")!==previous)fail("Device access changed in another window.");
      prefs.setStringPref(name,json({label,wrapped,account:true}));
    }catch(error){
      await store.asyncDeleteSecret(label);throw error;
    }
    if(previous)try{await store.asyncDeleteSecret(JSON.parse(previous).label);}catch{}
  }
  async function enroll(url,invite){
    if(!validToken(invite))fail("Enter the 43-character invitation from your server administrator.");
    if(!validEndpoint(url)||!canRemember)fail("Secure device storage is unavailable.");
    const store=keyStore(),label="Kivo Cloud "+id(),name=credentialPref(url);
    const previous=prefs.getStringPref(name,"");
    try{await store.asyncGenerateSecret(label);}
    catch{fail("Unlock your system key store and try again. Your invitation has not been sent.");}
    let saved=false;
    try{
      let response;
      try{
        response=await fetch(new URL(url).origin+"/v1/session",{method:"POST",credentials:"omit",
          redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(20000),
          headers:{"X-Kivo-Storage":"1",Authorization:"Bearer "+invite}});
      }catch{fail("Cannot reach the server. Check the HTTPS address before retrying.");}
      if(response.status===401)fail("Invitation expired or already used. Request a fresh device invitation.");
      if(response.status!==201)fail("This server did not accept device enrollment.");
      const {token}=await response.json();
      if(!validToken(token))fail("Invalid enrollment response.");
      const wrapped=await store.asyncEncryptBytes(label,Array.from(encode.encode(json({url,token}))));
      if(prefs.getStringPref(name,"")!==previous)fail("Device access changed in another window.");
      prefs.setStringPref(name,json({label,wrapped}));
      saved=true;
      if(previous)try{await store.asyncDeleteSecret(JSON.parse(previous).label);}catch{}
    }catch(error){
      if(error.notice)throw error;
      fail("Could not save access. Revoke this device on the server and issue a new invitation.");
    }finally{
      if(!saved)try{await store.asyncDeleteSecret(label);}catch{}
    }
  }
  async function cloudAddress(existing=""){
    let input,invite;
    if(!await confirmation(existing?"Renew device access":"Self-hosted Kivo Cloud",existing?"Renew access":"Continue",d=>{
      el(d,"p",existing?"Use a new invitation for the same account and vault.":"Enter your trusted server address. Add /v1/name to use a vault other than home.");
      input=el(el(d,"label","Server or vault URL"),"input");
      input.type="url";input.placeholder="https://sync.example.com";
      input.value=existing;input.readOnly=!!existing;
      invite=el(el(d,"label","Device invitation"),"input");
      invite.type="password";invite.autocomplete="off";invite.placeholder="One-time invitation";
      el(d,"p","Use a separate invitation for each device. Leave blank for saved access or a legacy server. Vault pairing happens separately.");
    }))return;
    let url=input.value.trim().replace(/\/$/,"");
    if(/^https:\/\/[^/]+$/.test(url))url+="/v1/home";
    if(!validEndpoint(url))fail("Use an HTTPS server address or an HTTPS address ending in /v1/vault-name.");
    const secret=invite.value.trim();invite.value="";
    if(!existing&&checkpoint()?.folder===url)fail("Choose a different destination. Use Renew device access for this vault.");
    if(existing&&!secret)fail("A new device invitation is required.");
    if(secret){
      if(!existing&&prefs.getStringPref(credentialPref(url),"")&&
         !await confirmation("Replace saved access?","Replace",d=>el(d,"p","This profile already has access saved for "+url+". Leave the invitation blank to reuse it.")))return;
      await enroll(url,secret);
    }
    return url;
  }
  async function enterInvitation(){
    let field;
    if(!await confirmation("Enter invitation","Continue",d=>{
      el(d,"p","On a connected device, go to Settings → Sync → Cloud devices → Add device. Paste a device code or a family invitation link below.");
      field=el(el(d,"label","One-time invitation"),"input");
      field.type="password";field.autocomplete="off";field.placeholder="KIVO48 …";
    }))return;
    const account=m.accountLink(field.value.trim());
    if(account){
      field.value="";
      return {server:account[1],invitation:account[2]};
    }
    const parts=/^KIVO48 (https:\/\/[^#\s]+)#([\w-]{43})$/.exec(field.value.trim());
    field.value="";
    if(!parts||!validEndpoint(parts[1]))fail("Paste the complete Kivo invitation, including the server address.");
    const [,url,invite]=parts;
    if(!await confirmation("Connect to this server?","Connect and pair",d=>{
      el(d,"strong",url);
      el(d,"p","Continue only if you generated this invitation on your other device. You’ll compare codes before unlocking the vault.");
      if(prefs.getStringPref(credentialPref(url),""))el(d,"p","This will replace saved server access for this vault.");
    }))return;
    await enroll(url,invite);
    return url;
  }
  async function migrateStorage(cloud){
    const s=session;
    if(!s?.started||review)fail("Finish syncing before copying your vault.");
    const dest=cloud?await cloudAddress():await chooseFolder(true);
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
    const original=db.data,source=s.folder;
    await db.applySync(original,original,json({...checkpoint(),folder:dest}));
    clearSecurityNotice();clearPairNotice();stopWatching();
    Object.assign(s,{folder:dest,store,cache:new Map(),verified:new Map(),stable:null});
    if(remote(source))await removeCredential(source);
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
  let extensionRevision=0;
  const windows=Services.appinfo.OS==="WINNT";
  const canRemember=windows||Services.appinfo.OS==="Darwin";
  const pref="kivo.localSync.";
  const prefs=Services.prefs;
  const keyStore=()=>Cc["@mozilla.org/security/oskeystore;1"].getService(Ci.nsIOSKeyStore);
  const keyLabel=c=>"Kivo Sync "+c.vault+" "+c.device;
  const aes=bytes=>crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"]);
  // The wrapped vault key is local to this profile. Neither the passphrase
  // nor the OS wrapping secret goes into preferences or synced records.
  function remembered(){
    const c=checkpoint();
    if(!canRemember || !c) return "";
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
    if(remote(path))return request(path,"PUT",bytes,{create});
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
    if(!/^k43[a-f0-9]{64}$/.test(str))fail("Paste the entire recovery key, including the K43- at the start.");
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
      for(const f of w.flows){
        local.add(f.id);
        for(const p of f.pages)local.add(p.id);
        for(const g of f.cardGroups||[])local.add(g.id);
      }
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
  function materialize(state,rows,scope,original){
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
    // Keep the comparison input immutable. Marking it local in place would
    // make an otherwise unchanged result reuse the pre-deletion JSON.
    const localSpaces=state.spaces.filter(w=>w.localOnly || scope.keptSpaces?.has(w.id))
      .map(w=>w.localOnly?w:{...w,localOnly:true});
    const result={...state,spaces:sort("root",[...spaces.values()]).concat(localSpaces),
      notes:notes.concat(state.notes.filter(n=>scope.local.has(n.space))),
      history:history.concat(state.history.filter(scope.privateEvent)).sort((a,b)=>b.time-a.time).slice(0,150),
      bends:bends.concat(state.bends.filter(scope.privateRoute))};
    // Keep the exact validated workspace string for an unchanged merge.
    // For a changed one, commit the same bytes that passed validation.
    if(same(result,state))return {state,raw:original};
    const raw=json(result);
    db.validateWorkspace(raw);
    return {state:result,raw};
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
  function merge(rows, other, device, conflicts) {
    mergeRows(rows, other, conflicts, (key, own, incoming, clock) => {
      // Concurrent navigation or movement must not revive a closed web card.
      // guardedRows preserves active work locally until its owner decides.
      if(key.startsWith("page/") && (own.data===null || incoming.data===null))return {clock,data:null};
      const item = own.data?.item || own.data || incoming.data?.item || incoming.data;
      const label = item.title || item.name || "item";
      const choice = decision(key, own, incoming,
        `Both profiles changed “${label}”. Which version should sync?`);
      if (choice === "both" && key.startsWith("page/") && own.data && incoming.data) {
        duplicatePage(rows, incoming.data, device);
      }
      if (choice === "both" && key.startsWith("place/") && own.data?.url && incoming.data?.url) {
        rows.set("place/" + library.newGuid(), edit(null, incoming.data, device));
      }
      return edit({ clock }, choice ? own.data : incoming.data, device);
    });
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
  async function workspaceRemovals(state,base,rows,scope,original){
    let prior;
    for(const w of state.spaces){
      const key="space/"+w.id;
      if(w.localOnly || rows.get(key)?.data!==null)continue;
      prior??=new Map(base);
      if(!prior.get(key)?.data)continue;
      const pages=w.flows.flatMap(f=>f.pages);
      const notes=state.notes.filter(n=>n.space===w.id);
      // Desktop can dissolve a workspace by moving its contents elsewhere.
      // Those records must follow their new owner, never appear in two places.
      if(w.flows.some(f=>rows.get("flow/"+f.id)?.data) ||
         pages.some(p=>rows.get("page/"+p.id)?.data) ||
         notes.some(n=>rows.get("note/"+n.id)?.data))continue;
      if(original!==db.data || window.closed || document.querySelector("#sync-review[open],#note-editor[open]"))fail(retry);
      const keep=await reviewWorkspaceRemoval(w,pages.length,notes.length);
      if(original!==db.data || window.closed)fail(retry);
      // One answer covers every open page in this workspace on both guard
      // passes. Never undo the other device's tombstones in the outgoing rows.
      (scope.removedSpaces??=new Set()).add(w.id);
      if(!keep)continue;
      (scope.keptSpaces??=new Set()).add(w.id);
      // Preserve the same live tabs, note links and layout. Leave the original
      // history predicate alone so shared events are not duplicated on import.
      scope.local=new Set([...scope.local,w.id]);
      const ids=new Set([...pages,...notes,...w.flows.flatMap(f=>f.cardGroups||[])].map(x=>x.id));
      const previous=scope.privateRoute;
      scope.privateRoute=pair=>previous(pair) || (!rows.get("bend/"+pair[0])?.data && pair[0].split("/").some(id=>ids.has(id)));
    }
  }
  // A pending close is a tombstone in the shared rows. Overlay the local
  // card and its edges for display only. Reverse this projection before
  // detecting local edits so unrelated edits keep their own clocks.
  function cardParts(key,value,source,ids){
    const matches=id=>ids.has(id);
    const combine=(list=[],original=[],test=matches)=>{
      const result=(list??[]).filter(id=>!test(id));
      original?.forEach((id,i)=>{if(test(id))result.splice(i,0,id);});
      return result;
    };
    if(key.startsWith("page/") && matches(key.slice(5)) ||
       key.startsWith("bend/") && key.slice(5).split("/").some(matches))return source??null;
    if(!value)return value;
    if(key.startsWith("order/"))return combine(value,source??[]);
    if(key.startsWith("note/")){
      const test=id=>id.startsWith("card:") && matches(id.slice(5));
      if(value.canvasLinks?.some(test)||source?.canvasLinks?.some(test))
        return {...value,canvasLinks:combine(value.canvasLinks,source?.canvasLinks,test)};
    }
    if(key.startsWith("page/")){
      const links=value.item.links||{},old=source?.item.links||{};
      if(matches(links.parent)||matches(old.parent)||links.related?.some(matches)||old.related?.some(matches)){
        const next={...links,related:combine(links.related,old.related)};
        if(matches(links.parent)||matches(old.parent))next.parent=old.parent;
        return {...value,item:{...value.item,links:next}};
      }
    }
    if(key.startsWith("flow/")){
      const test=id=>id.startsWith("p:") && matches(id.slice(2));
      const original=source?.item.cardGroups||[];
      const groups=(value.item.cardGroups||[]).map(g=>{
        const prev=original.find(v=>v.id===g.id);
        if(!g.ids?.some(test)&&!prev?.ids?.some(test)&&!g.links?.some(test)&&!prev?.links?.some(test))return g;
        return {...g,ids:combine(g.ids,prev?.ids,test),links:combine(g.links,prev?.links,test)};
      }).filter(g=>g.ids.length);
      for(const group of original)if(group.ids.some(test)&&!groups.some(g=>g.id===group.id))
        groups.push({...group,ids:group.ids.filter(test)});
      if(groups.length||value.item.cardGroups?.length)return {...value,item:{...value.item,cardGroups:groups}};
    }
    return value;
  }
  function sharedRecords(scope,base,prior){
    const held=new Set(prior?.heldCards);
    if(!held.size)return scope.records;
    const visible=new Map(scope.records),previous=new Map(base);
    for(const [key,value] of scope.records){
      const data=cardParts(key,value,previous.get(key)?.data,held);
      if(data==null)visible.delete(key);else visible.set(key,data);
    }
    return visible;
  }
  function withCards(rows,scope,ids,device){
    if(!ids.size)return rows;
    const result=new Map(rows);
    for(const key of new Set([...scope.records.keys(),...rows.keys()])){
      if(!/^(page|flow|order|note|bend)\//.test(key))continue;
      const old=rows.get(key);
      const data=cardParts(key,old?.data,scope.records.get(key),ids);
      if(data!=null&&!same(data,old?.data??null))result.set(key,device?edit(old,data,device):{data});
    }
    return result;
  }
  let closeAnswer;
  async function guardedRows(state,rows,device,scope,prior){
    const active=new Set(),held=new Set(),keep=new Set();
    for(const w of Services.wm.getEnumerator("navigator:browser")){
      const model=w.CardFlows;
      if(model?.database!==db || !model.storageReady)continue;
      if(model.movingNote || model.placing?.() || w.document.querySelector("#note-editor[open]"))fail("Sync will resume when editing finishes.");
      for(const space of model.spaces)for(const flow of space.flows)for(const t of flow.tabs){
        const id=model.identity(t);
        if(rows.get("page/"+id)?.data!==null || prior?.heldCards?.includes(id))continue;
        if(model.protectRemoteClose(t,true)){active.add(id);continue;}
        // A passive beforeunload listener alone should not generate a notice.
        // Ask Gecko without a prompt, at most once for this document per pass.
        const browser=t.linkedBrowser;
        if(!t.hasAttribute("pending") && browser?.hasBeforeUnload){
          const page=browser.browsingContext?.currentWindowGlobal;
          if(!page || scope.held){
            if(!page || !scope.leaveAllowed?.has(page))active.add(id);
            continue;
          }
          try{
            const result=await browser.asyncPermitUnload("dontUnload");
            if(result.permitUnload && page===browser.browsingContext?.currentWindowGlobal)
              (scope.leaveAllowed??=new Set()).add(page);
            else active.add(id);
          }catch{active.add(id);}
        }
      }
    }
    for(const w of state.spaces)if(!w.localOnly&&!scope.removedSpaces?.has(w.id))for(const f of w.flows)for(const p of f.pages){
      const key="page/"+p.id,next=rows.get(key);
      if(next?.data!==null || !(active.has(p.id)||prior?.heldCards?.includes(p.id)))continue;
      if(closeAnswer?.id===p.id && closeAnswer.url===p.url && same(closeAnswer.clock,next.clock)){
        if(closeAnswer.keep)keep.add(p.id);
      }else held.add(p.id);
      const parent="flow/"+f.id;
      if(!rows.get(parent)?.data && (held.has(p.id)||keep.has(p.id))){
        if(!decision("live/"+key,p,next,"This card’s Flow was also removed. Restore the Flow and card?")){
          held.delete(p.id);keep.delete(p.id);continue;
        }
        held.delete(p.id);keep.add(p.id);
        rows.set(parent,edit(rows.get(parent),scope.records.get(parent),device));
      }
    }
    scope.held=held;
    if(keep.size)for(const [key,row] of withCards(rows,scope,keep,device))rows.set(key,row);
    return withCards(rows,scope,held);
  }
  async function attachments(s,rows,listed,checkLocal){
    const known=new Map();
    const referenced=new Map();
    for(const {data,blob} of rows.values()) if(data?.asset && blob) known.set(data.asset.hash,blob);
    const total=[...rows.values()].filter(r=>r.data?.asset).length;
    let index=0;
    for(const [k,r] of rows){
      if(!k.startsWith("note/") || !r.data?.asset) continue;
      const a=r.data.asset;
      m.files.validateAsset(a);
      r.blob??=known.get(a.hash)||id();
      if(!uuid.test(r.blob)) fail("Invalid attachment identifier.");
      const name=r.blob+".asset",path=file(s.store,name);
      index++;
      const cached=s.verified.get(name);
      if(cached && (cached.hash!==a.hash || cached.size!==a.size+28))fail("Attachment verification failed.");
      if(!cached || (checkLocal && !referenced.has(name) && !await m.files.verifiedLocal(a))){
        const present=listed ? listed.has(name) : await exists(path);
        progress=(present?"Checking file ":"Uploading file ")+index+" of "+total;
        render();
        let tag;
        if(present){
          const encrypted=await read(path,a.size+28);
          if(encrypted.length!==a.size+28)fail("Attachment verification failed.");
          const bytes=await crypt(s.key,s.vault+"/"+name,encrypted,false);
          await m.files.store(bytes,a.hash);
          tag=listed?.get(name)?.tag;
        }else{
          let bytes;
          try{bytes=await m.files.read(a);}catch{fail("An attachment is missing. Let the other profile finish uploading, then retry.");}
          await verifyFolder(s);
          const response=await put(path,await crypt(s.key,s.vault+"/"+name,bytes,true),true);
          tag=response?.headers.get("ETag");
        }
        s.verified.set(name,{hash:a.hash,tag,size:a.size+28});
      }
      referenced.set(name,s.verified.get(name));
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
  async function inventory(folder,session,conditional=false){
    const rows=remote(folder)?await listing(folder,session,conditional):null;
    const entries=rows?rows.map(r=>r[0]):await namesIn(folder);
    const names=entries.filter(n=>/^[a-f0-9-]{36}\.replica$/.test(n)).sort();
    const valid=new Set(names);
    if(entries.some(n=>/\.replica\b/i.test(n) && !/\.tmp$/i.test(n) && !valid.has(n)))
      fail("Unexpected replica copy found. Keep both files and review the folder before syncing.");
    const listed=rows ? new Map(rows.map(([name,size,tag])=>[name,{size,tag}])) : null;
    const stats=rows?names.map(n=>listed.get(n)):await Promise.all(names.map(name=>statOf(file(folder,name))));
    const tags=await Promise.all(names.map((name,i)=>replicaTag(file(folder,name),stats[i])));
    return {names,stats,tags,entries:new Set(entries),listed};
  }
  async function verifyFolder(s){
    const path=file(s.folder,marker);
    const bytes=remote(path) ? await cloudBytes(path,headerLimit,true) :
      await exists(path) ? await read(path,headerLimit) : null;
    if(!bytes) fail("Sync folder unavailable. Reconnect the drive or restore the folder. Local changes are safe.");
    if(!same([...bytes],[...s.header])) fail("Vault changed. Pause and lock, then pair again or enter the new passphrase.");
  }
  async function reviewLibrary(local,remote,joining,guided){
    const {aliases,duplicates}=joining?library.matches(local,remote):{aliases:[],duplicates:[]};
    // The user already opted into Library sync on the setup screen.
    // Keep explicit provider reviews and any ambiguous matches interactive.
    if(guided && joining){
      const mapping=[...aliases,...duplicates.map(d=>[d.key,d.other])];
      const incoming=new Map(remote);
      const exact=library.translate(local,mapping).every(([key,item])=>
        !incoming.has(key)||same(item,incoming.get(key)));
      if(exact)return mapping;
    }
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
      el(box,"p","Kivo will save a local snapshot first. Changes and deletions sync both ways, including Read Later, tags and bookmark notes. Browsing history has a separate sync setting.");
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
  async function planLibrary(local,previous,replicas,device,enable,approval){
    // Start with local changes so conflict review always labels the two
    // versions correctly, including when an old replica is still in the folder.
    const remote=previous?localChanges(previous.rows,new Map(library.translate(local,previous.aliases)),device):new Map();
    for(const peer of replicas){
      if(!peer.library)continue;
      library.validateLibrary(peer.library);
      merge(remote,peer.library,device,new Set());
    }
    let aliases=[];
    if(enable){
      const entries=library.liveEntries(remote);
      // An unrelated write (for example, another device's last-seen time)
      // must not require a second approval of identical Library data.
      if(approval?.aliases && same(local,approval.local) && same(entries,approval.entries)){
        aliases=approval.aliases;
      }else{
        aliases=await reviewLibrary(local,entries,!previous,approval?.guided);
        if(approval)Object.assign(approval,{local,entries,aliases});
      }
    }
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
  async function send(to,url,title,card){
    if(other())return ownerSync()?.send(to,url,title,card);
    const s=session;
    if(!s?.started || !m.portableURL(url))return false;
    const targets=visiblePeers(s).filter(p=>to==="all"||p.device===to);
    if(!targets.length || s.mail.outgoing.length+targets.length>200)return false;
    const at=Date.now();
    if(!card || checkpoint()?.heldCards?.includes(card) ||
       !m.spaces.some(w=>!w.localOnly && w.flows.some(f=>f.tabs.some(t=>m.identity(t)===card))))card=undefined;
    for(const p of targets)s.mail.outgoing.push({id:id(),to:p.device,card,url,title:String(title||url).slice(0,300),at});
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
        const entry={id:x.id,from:p.device,name:p.name,card:typeof x.card==="string" && x.card.length<=128?x.card:undefined,url:x.url,title:x.title.slice(0,300),at:x.at};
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
  async function replicaData(s, name) {
    let data;
    try {
      const encrypted = await read(file(s.store, name), metaLimit);
      const bytes = await crypt(s.key, s.vault + "/" + name, encrypted, false);
      data = JSON.parse(decode.decode(bytes));
    } catch {
      fail("A profile file could not be verified. Wait for the folder to finish updating or restore a known good copy.");
    }
    if (![1,2].includes(data.version) || data.device + ".replica" !== name || !Array.isArray(data.rows)) {
      fail("Unsupported sync data. No changes applied.");
    }
    return data;
  }
  async function readReplica(s, name, tag) {
    const data=await replicaData(s,name);
    return {
      tag, version: data.version,
      histories: data.histories,
      retired: !!data.retired,
      mail: readMail(data),
      last: data.lastSync,
      library: data.library,
      scopedLibrary: data.scopedLibrary,
      routing: data.routing,
      preferences: data.preferences,
      extensions: data.extensions,
      icons: data.icons,
      rows: data.rows,
      legacy: !data.visits,
      visits: readVisits(data),
      platform: typeof data.platform === "string" ? data.platform.slice(0, 24) : "",
      label: typeof data.label === "string" ? data.label.slice(0, 40) : ""
    };
  }

  async function loadReplicas(s, device, { names, tags, stats }, fullCheck) {
    const replicas = [];
    const peers = [];
    let own;
    for (const [i, name] of names.entries()) {
      let cached = s.cache.get(name);
      if (fullCheck || !cached || cached.tag !== tags[i]) {
        cached = await readReplica(s, name, tags[i]);
        s.cache.set(name, cached);
      }
      // Retired profiles still participate in merging, but cannot receive mail.
      replicas.push(cached);
      if (name === device + ".replica") {
        own = cached;
      } else if (!cached.retired) {
        peers.push({
          device: name.slice(0, -8),
          mail: cached.mail,
          last: cached.last,
          platform: cached.platform,
          visits: cached.visits,
          name: cached.label || "Profile " + name.slice(0, 6),
          time: stats[i].lastModified ?? cached.last
        });
      }
    }
    return { replicas, peers, own };
  }

  function needsPublication(own, payload) {
    if (!own || own.version !== payload.version || own.retired || own.legacy) return true;
    if (!Number.isSafeInteger(own.last) || payload.lastSync - own.last >= 300_000) return true;
    if (own.label !== payload.label || own.platform !== payload.platform) return true;
    if (!same(payload.histories || [], own.histories || [])) return true;
    for (const key of ["mail", "library", "scopedLibrary", "routing", "preferences", "extensions", "icons", "rows"]) {
      if (!same(payload[key], own[key])) return true;
    }
    return !same(payload.visits, [...own.visits]);
  }

  async function publishReplica(s, device, own, bytes) {
    const target = device + ".replica";
    const encrypted = await crypt(s.key, s.vault + "/" + target, bytes, true);
    await verifyFolder(s);
    const path = file(s.store, target);
    if (own) {
      // Cloud enforces If-Match atomically. Use the exact tag from the read.
      const tag = remote(path) ? tagsByPath.get(path) : await replicaTag(path, await statOf(path));
      if (tag !== own.tag) fail("This profile changed elsewhere. Retry sync.");
    }
    await put(path, encrypted, !own);
    s.cache.delete(target);
  }

  const bindingKey="kivo.containerIdentities";
  const containerSnapshot=()=>json([prefs.getStringPref(bindingKey,"[]"),m.identities().map(
    i=>[i.userContextId,m.contextName(i.userContextId),i.color,i.icon])]);
  const reviewRequired="Choose Sync now to review containers. No pages have been opened.";
  const upgradeRequired="Sync this vault on the original desktop first to upgrade its containers.";
  async function prepareContainers(scope,base,prior,replicas,quiet,routeContexts=[]){
    const {bindings,numericRefs,encodeRecord,catalogEntry,covers,standard}=containers;
    const before=containerSnapshot();
    const [saved,identities]=JSON.parse(before);
    const map=bindings(JSON.parse(saved));
    const available=new Map(identities.map(([n,name,color,icon])=>[n,{name,color,icon}]));
    const legacy=prior?.version!==2;
    const original=new Map(base);
    const catalog=new Map(),portable=new Map(),review=new Set();
    function inspect(rows){
      for(const [key,row] of rows){
        if(key.startsWith("container/")){
          const v=catalogEntry(key,row.data);
          catalog.set(v.id,v);
        }
        if(!portable.has(key) || covers(row,portable.get(key)))portable.set(key,row);
      }
    }
    if(!legacy)inspect(base);
    for(const r of replicas)if(r.version===2)inspect(r.rows);

    const source=scope.records;
    const used=new Set();
    const superseded=new Set();
    if(prior && legacy){
      for(const [key,row] of base){
        const refs=numericRefs(key,row.data);
        // A second upgraded desktop must not re-export an unchanged old
        // assignment as a new edit from its own Firefox profile.
        if(covers(portable.get(key),row) && same(row.data,source.get(key))){
          superseded.add(key);
          continue;
        }
        for(const n of refs)review.add(n);
      }
    }
    for(const [key,data] of source)if(!superseded.has(key))
      for(const n of numericRefs(key,data))used.add(n);
    for(const n of routeContexts)used.add(n);
    // Keep default-only vaults compatible. The first named assignment in
    // an existing vault is also an upgrade, even if it was just created.
    if(legacy && (prior || replicas.length) && !replicas.some(r=>r.version===2))
      for(const n of used)review.add(n);
    const version=used.size||review.size||prior?.version===2||replicas.some(r=>r.version===2)?2:1;
    const incoming=replicas.map(r=>{
      if(r.version===2)return r.rows;
      const records=new Map(r.rows.map(([key,row])=>[key,row.data]));
      const result=[];
      for(const [key,row] of r.rows){
        if(numericRefs(key,row.data).size){
          if(covers(portable.get(key),row) || legacy && covers(original.get(key),row))continue;
          fail(upgradeRequired);
        }
        if(version===1)result.push([key,row]);
        else if(!covers(portable.get(key),row) && !(legacy && covers(original.get(key),row))){
          // No Firefox number from a peer may select an account here.
          const data=encodeRecord(key,row.data,n=>{if(n!==0)fail(upgradeRequired);return standard;},records);
          result.push([key,{...row,data}]);
        }
      }
      return result;
    });
    if(version===1)return {version,base,incoming,view:rows=>rows,valid:()=>before===containerSnapshot()};
    if(!m.containersEnabled())fail("Enable Firefox containers before syncing this vault.");
    const pending=[],fields=[];
    for(const [key,v] of catalog){
      const local=map.byID.get(key);
      if(local==null)pending.push(v);
      else if(!available.has(local))fail("A linked Firefox container is missing. Restore its mapping before syncing.");
    }
    for(const n of used)if(!available.has(n))fail("A container is missing. Review this profile’s assignments before syncing.");
    if(review.size||pending.length){
      if(quiet)fail(reviewRequired);
      const ok=await confirmation("Review containers","Continue",dialog=>{
        dialog.classList.add("container-review");
        if(review.size){
          el(dialog,"p","Upgrade this vault using this profile’s current assignments. Check the accounts below. Older versions of Kivo will need updating.");
          const list=el(dialog,"div",null,"sync-list");
          for(const n of review){
            const names=new Set();
            for(const [key,record] of source){
              if(!/^(space|flow|page)\//.test(key))continue;
              const value=record.item||record;
              if(value.context===n)names.add(value.name||value.title||"Card");
            }
            const row=el(list,"div");
            el(row,"strong",available.get(n)?.name||"Removed");
            el(row,"span","Firefox "+n);
            el(row,"div",[...names].slice(0,4).join(", ")||"Card History");
          }
        }
        if(pending.length)el(dialog,"p","Create separate containers or link each to an existing account on this device. Linking uses its local sign-ins. Cookies and sign-ins stay on this device.");
        const list=el(dialog,"div",null,"sync-list");
        for(const entry of pending){
          const label=el(list,"label",entry.name+" · "+entry.id.slice(0,8));
          const select=el(label,"select");
          el(select,"option","Create separate container").value="";
          for(const [n,item] of available)if(!map.byLocal.has(n))
            el(select,"option","Link to "+item.name+" ("+n+")").value=n;
          fields.push([entry,select]);
          select.onchange=()=>{
            const chosen=new Set(fields.map(([,field])=>field.value).filter(Boolean));
            for(const [,field] of fields)for(const option of field.options)
              option.disabled=option.value!==field.value && chosen.has(option.value);
          };
        }
      });
      if(!ok)fail("Container review canceled. No changes applied.");
      if(before!==containerSnapshot())fail(retry);
    }
    const create=[];
    for(const [entry,field] of fields){
      if(field.value)map.bind(Number(field.value),entry.id);
      else create.push(entry);
    }
    const previous=new Map(prior?.containerLabels||[]);
    if(!legacy && pending.some(v=>original.has("container/"+v.id)))
      fail("This profile lost a saved container link. Restore its bindings before syncing.");
    const records=new Map();
    function lookup(n){
      if(n===0)return standard;
      if(!available.has(n))fail("A linked container is unavailable. Review containers before syncing.");
      if(!map.byLocal.has(n))map.bind(n,id());
      const key=map.byLocal.get(n),data={id:key,...available.get(n)};
      const old=original.get("container/"+key)?.data;
      // Only publish the fields edited here. Keep local aliases and precise
      // iOS artwork when a desktop changes just the name.
      if(!catalog.has(key) || old){
        const priorLabel=previous.get(key);
        const next=old && priorLabel?{...old}:data;
        if(old && priorLabel){
          for(const field of ["name","color","icon"])if(data[field]!==priorLabel[field]){
            next[field]=data[field];
            if(field==="color")delete next.iosTint;
            if(field==="icon")delete next.iosIcon;
          }
        }
        records.set("container/"+key,catalogEntry("container/"+key,next));
      }
      return key;
    }
    for(const n of routeContexts)lookup(n);
    for(const [key,row] of base)if(key.startsWith("container/") && row.data)lookup(map.byID.get(row.data.id));
    for(const [key,data] of source)if(!superseded.has(key))
      records.set(key,encodeRecord(key,data,lookup,source));
    scope.records=records;
    scope.retain=key=>records.get(key)??encodeRecord(key,source.get(key),lookup,source);
    let snapshot=before;
    const valid=()=>containerSnapshot()===snapshot;
    const temporary=new Map(create.map((v,i)=>[v.id,Number.MAX_SAFE_INTEGER-i]));
    const view=rows=>containers.localRows(rows,key=>map.byID.get(key)??temporary.get(key));
    function commit(rows){
      if(!valid())fail(retry);
      const {ContextualIdentityService:ids}=ChromeUtils.importESModule(
        "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs");
      const names=new Set(identities.map(([,name])=>name.toLowerCase()));
      for(const entry of create){
        const v=catalogEntry("container/"+entry.id,rows.get("container/"+entry.id)?.data);
        let name=v.name.slice(0,48),i=1;
        while(names.has(name.toLowerCase()))name=v.name.slice(0,36)+" ("+(++i)+")";
        names.add(name.toLowerCase());
        const icon=ids.containerIcons.includes(v.icon)?v.icon:"circle";
        const color=ids.containerColors.includes(v.color)?v.color:ids.containerColors[0];
        const n=ids.create(name,icon,color)?.userContextId;
        if(!m.validContext(n))fail("Could not create a separate Firefox container.");
        map.bind(n,v.id);
        available.set(n,{name,icon,color});
      }
      // Refresh labels in place. A manually linked account or duplicate
      // name can have a deliberate local label. Never change its binding.
      for(const [id,local] of previous){
        const n=map.byID.get(id),here=available.get(n);
        const was=original.get("container/"+id)?.data, row=rows.get("container/"+id);
        if(!here || !was || !row?.data)continue;
        const v=catalogEntry("container/"+id,row.data);
        const follow=field=>here[field]===local[field] && local[field]===was[field] && was[field]!==v[field];
        const name=follow("name") && v.name.length<=48 && !names.has(v.name.toLowerCase())?v.name:here.name;
        const color=follow("color") && ids.containerColors.includes(v.color)?v.color:here.color;
        const icon=follow("icon") && ids.containerIcons.includes(v.icon)?v.icon:here.icon;
        if(name===here.name && color===here.color && icon===here.icon)continue;
        if(!ids.update(n,name,icon,color))fail("Could not update a linked container’s appearance.");
        names.add(name.toLowerCase());
        available.set(n,{name,icon,color});
      }
      temporary.clear();
      if(json(map.save())!==saved){
        prefs.setStringPref(bindingKey,json(map.save()));
        Services.prefs.savePrefFile(null);
      }
      snapshot=containerSnapshot();
      return [...rows].filter(([k])=>k.startsWith("container/")).map(([,r])=>{
        const id=r.data.id;
        return [id,{id,...available.get(map.byID.get(id))}];
      }).sort(([a],[b])=>a.localeCompare(b));
    }
    return {base:base.filter(([key])=>!superseded.has(key)),version,incoming,valid,view,commit,byID:map.byID,byLocal:map.byLocal};
  }

  function libraryStores(rows,mapping){
    const stores=new Map();
    for(const [key,{data}] of rows){
      if(!data||!/^(space|flow|page)\//.test(key))continue;
      const item=key.startsWith("space/")?data:data.item;
      const id=item.containerId??(key.startsWith("space/")&&!item.context?containers.standard:null);
      if(!id)continue;
      const context=id===containers.standard?0:mapping.byID?.get(id);
      // A newly created local container is available on the next pass.
      if(context!==undefined)stores.set(id,context);
    }
    return stores;
  }

  async function reviewReopening(scope,next,quiet){
    const changes=[];
    for(const w of next.spaces)if(!w.localOnly)for(const f of w.flows)for(const p of f.pages){
      const old=scope.pages.get(p.id);
      if(old && (old.context??0)!==(p.context??0))changes.push([old,p]);
    }
    if(!changes.length)return;
    if(quiet)fail(reviewRequired);
    if(!await confirmation("Reopen cards in different containers?","Reopen and sync",dialog=>{
      el(dialog,"p","Save any unfinished work first. Reopened pages lose their navigation history. Your previous sign-ins stay in their original containers.");
      const list=el(dialog,"div",null,"sync-list");
      for(const [old,p] of changes)el(list,"div",old.title+" · "+m.contextName(old.context)+" → "+
        (p.context && !m.validContext(p.context)?"New separate container":m.contextName(p.context)));
    }))fail("Container change canceled. No cards reopened.");
  }

  // A first connection asks for a decision. Library retries may reuse an
  // existing decision only while the reviewed inputs still match.
  async function pass(s, {
    reviewConnection,
    automatic = false,
    resolution = null,
    libraryApproval = null
  } = {}) {
    const enableLibrary = libraryApproval !== null;
    const { store: folder, vault } = s;
    await verifyFolder(s);
    await db.flush();
    const prior=checkpoint();
    if(prior && prior.vault!==vault) fail("Disconnect the current folder before joining another one.");
    const original=db.data;
    const device=prior?.device||s.device;
    const fullCheck=!automatic || !s.checkedAt || Date.now()-s.checkedAt>=300000;
    const inventoryBefore = await inventory(folder,s,!fullCheck);
    const { names, tags, entries, listed } = inventoryBefore;
    if(s.started)checkRequests(s,entries).catch(()=>{});
    if(s.required.some(n=>!entries.has(n)))fail("Waiting for all rotated profiles to arrive.");
    const label=deviceName(device);
    const options=m.syncOptions;
    const enabled=options.enabled();
    const share=enableLibrary||options.booksEnabled()&&!!prior;
    const history=options.historyEnabled()&&!!prior;
    if(enableLibrary&&(!prior||options.fxBooks()))fail("Unlock sync and turn off Firefox bookmark sync first.");
    // An unchanged poll can skip AddonManager. Capture the revision before
    // awaiting inventory so changes during this pass invalidate the next one.
    const engine=await options.search();
    const profileTag=json([engine,containerSnapshot(),db.historyGeneration,s.mail.revision,enabled,extensionRevision,
      share?library.revision:null,history?library.historyRevision:null]);
    // Cloud assets are immutable. Reuse verified copies only within this
    // session while their ciphertext tag and size match. Manual checks still
    // read every remote object. Folder storage has no reliable change tags.
    if(!automatic || (fullCheck && !listed))s.verified.clear();
    for(const [name,asset] of s.verified){
      const current=listed?.get(name);
      if(!entries.has(name) || (listed && (!asset.tag || asset.tag!==current.tag || asset.size!==current.size)))
        s.verified.delete(name);
    }
    if(!fullCheck && Date.now()-s.published<300000 && s.profileTag===profileTag && s.stable===original && s.label===label && s.verified.size===s.assets &&
        s.cache.size===names.length && names.every((n,i)=>s.cache.get(n)?.tag===tags[i])){
      s.last=Date.now();
      return;
    }
    s.stable=null;
    const extensions=await options.inventory().catch(()=>undefined);
    const state=JSON.parse(original),scope=project(state);
    const { replicas, peers, own } = await loadReplicas(s, device, inventoryBefore, fullCheck);
    // A pending close decision must not hide already authenticated devices.
    if(prior && own && !own.retired)s.peers=peers;
    const copies = new Set();
    scope.peers=peers.filter(p=>!s.mail.hidden.includes(p.device));
    const preferences=options.preferences(state,prior,replicas,device,engine);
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
    const quiet=automatic || reviewConnection===null;
    const routeSource=share?await library.routeSource(scope):null;
    const mapping=await prepareContainers(scope,prior?.navigation===34?base:upgrade(base),prior,
      replicas.map(r=>r.legacy?{...r,rows:upgrade(r.rows)}:r),quiet,routeSource?.contexts);
    const rows=localChanges(mapping.base,sharedRecords(scope,mapping.base,prior),device);
    for(const incoming of mapping.incoming)merge(rows,incoming,device,copies);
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
    if(prior)await workspaceRemovals(state,mapping.base,rows,scope,original);
    const guarded=await guardedRows(state,rows,device,scope,prior);
    let next=materialize(state,mapping.view(guarded),scope,original);
    if(!prior){
      const start = await reviewConnection?.(summary(state), summary(next.state), peers);
      if(!start) fail("Connection canceled. Your workspace has not changed.");
      if(typeof start==="string"){
        scope.start=start;
        next=materialize(state,mapping.view(rows),scope,original);
      }
      await db.snapshot();
    }
    if(original!==db.data || window.closed) fail(retry);
    await reviewReopening(scope,next.state,quiet);
    if(resolved || (prior && prior.version!==2 && mapping.version===2)) await db.snapshot();
    const stores=libraryStores(rows,mapping);
    const contexts=new Map();
    for(const [id,context] of stores){
      if(share&&context)contexts.set("b/"+id+"/",context);
      if(history)contexts.set("h/"+id+"/",context);
    }
    const scoped=await library.planScoped(contexts,prior?.scopedLibrary,replicas,device,localChanges,
      async url=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",encode.encode(url)))));
    const routes=share?library.planRoutes(routeSource,prior?.routing,replicas,mapping,device,localChanges):null;
    // Saved flows are profile-wide, even when no shared workspace uses Places.
    // Freeze the Places baseline while that container is out of scope.
    let plan,local;
    const onlySaved=!stores.has(containers.standard);
    const capture=onlySaved?library.captureSaved:library.captureLibrary;
    if(share){
      local=await capture();
      const saved=([k])=>k.startsWith("saved/");
      const priorBooks=prior?.library;
      const previous=onlySaved&&priorBooks?{aliases:[],rows:priorBooks.rows.filter(saved)}:priorBooks;
      const sources=onlySaved?replicas.map(r=>({...r,library:r.library?.filter(saved)})):replicas;
      try{plan=await planLibrary(local,previous,sources,device,enableLibrary||!previous,libraryApproval??{guided:true});}
      catch(error){
        if(review&&enableLibrary)review.enableLibrary=true;
        throw error;
      }
    }
    if(enableLibrary)await db.snapshot();
    await attachments(s,rows,listed,fullCheck && automatic && !!listed);
    progress="Finishing sync…";
    await verifyFolder(s);
    const latest=await inventory(folder,s,!fullCheck);
    if(!same(names,latest.names) || !same(tags,latest.tags)){
      if (libraryApproval?.retries > 0 && session === s && !window.closed && original === db.data) {
        libraryApproval.retries--;
        return pass(s, { libraryApproval });
      }
      fail("Another profile updated the folder. Retrying shortly.");
    }
    if(original!==db.data || window.closed) fail(retry);
    const firstHeld=scope.held;
    await guardedRows(state,rows,device,scope,prior);
    if(!same([...firstHeld],[...scope.held]))fail(retry);
    const list=[...rows].sort(([a],[b])=>a.localeCompare(b));
    const visits=[];
    for(const [key,p] of scope.pages){
      const v=visit(p);
      if(v && rows.get("page/"+key)?.data) visits.push([key,v]);
    }
    visits.sort(([a],[b])=>a.localeCompare(b));
    const published=extensions===undefined?own?.extensions:extensions;
    const books=plan?.checkpoint.rows;
    if(plan&&onlySaved){
      const frozen=prior?.library;
      plan.checkpoint={aliases:frozen?.aliases??[],rows:[...(frozen?.rows??[]).filter(([k])=>!k.startsWith("saved/")),...books]};
    }
    const mail=await exchange(s,peers);
    const lastSync=Date.now();
    const payload = {
      version: mapping.version, device, label, platform, lastSync, mail, visits, preferences,
      extensions: published, icons: iconList, library: books, routing: routes?.entries, scopedLibrary: scoped.published, rows: list
    };
    // Reserve space for the history field and encryption overhead. The
    // final serialized length below remains authoritative.
    const room = metaLimit - 64 - encode.encode(json(payload)).length;
    const incoming = incomingHistories(rows, replicas);
    const merged = await db.syncHistories(incoming);
    const histories = publishedHistories(rows, merged, room);
    if (histories.length) payload.histories = histories;
    const update = needsPublication(own, payload);
    const bytes = update ? encode.encode(json(payload)) : null;
    if (bytes && bytes.length + 28 > metaLimit) {
      fail("Workspace exceeds the metadata limit. Sync paused.");
    }

    if(original!==db.data || window.closed || !mapping.valid())fail(retry);
    const containerLabels=mapping.commit?.(rows);
    const nextState = mapping.commit ? materialize(state,mapping.view(guarded),scope,original).raw : next.raw;
    const saved = json({
      folder: s.folder, vault, epoch: s.epoch, generation: hex(s.header.slice(7, 23)),
      device, version:mapping.version, containerLabels, navigation: 34, preferences, library: plan?.checkpoint ?? prior?.library,
      routing:routes?.entries??prior?.routing, scopedLibrary:scoped.saved, heldCards:scope.held.size?[...scope.held]:undefined, rows: list
    });
    const allowed = () => !window.closed && mapping.valid() && same(enabled, options.enabled()) && original === db.data;
    if (!allowed()) fail(retry);
    if(plan&&(plan.changed||enableLibrary||!same(routes.entries,prior?.routing??[]))){
      for(const w of Services.wm.getEnumerator("navigator:browser")){
        if(w.document.querySelector("#library-form[open]"))fail("Finish editing your Library before syncing.");
      }
      if(!same(local,await capture()))fail("Library changed during review. Retry sync.");
      if(plan.changed)await (onlySaved?library.applySaved:library.applyLibrary)(local,plan.after,allowed);
      if(!allowed())fail(retry);
    }
    await routes?.apply(allowed);
    await scoped.apply(allowed);
    if(!allowed())fail(retry);
    // Persist the local checkpoint before publishing. An interrupted
    // upload must be retryable without replaying an accepted merge.
    if (saved !== db.syncState || original !== nextState) {
      await db.applySync(original, nextState, saved);
    }
    closeAnswer=null;
    // A remote permanent deletion has the same revision lifetime as a
    // local one. A missing row, ordinary Trash or workspace removal does not.
    const purged = state.notes.filter(n => !n.asset && !scope.local.has(n.space) &&
      rows.get("space/" + n.space)?.data && rows.get("note/" + n.id)?.data === null);
    if (purged.length) await db.forgetPurgedNotes(purged.map(n => n.id));
    if (incoming.size) await db.importHistories(incoming);
    if (enableLibrary) prefs.setStringPref(pref + "library", "kivo");
    await options.apply(state.settings, preferences,engine);
    if (update) await publishReplica(s, device, own, bytes);
    await options.scan(replicas.filter(r=>r!==own)).catch(()=>{});
    if(fullCheck)s.checkedAt=lastSync;
    s.published=update?lastSync:own.last;
    // Retry a failed inventory even when nothing else changes.
    s.profileTag=extensions===undefined?null:profileTag;
    s.stable=nextState;
    s.last=Date.now();
    s.assets=s.verified.size;
    s.label = label;
    s.peers = peers;
    const files=new Map(list.filter(([,r])=>r.data?.asset).map(([,r])=>[r.blob,r.data.asset.size]));
    s.size=[...files.values()].reduce((sum,n)=>sum+Number(n||0),0);
    if (update || original !== nextState || !s.started) {
      record(copies.size ? "Conflict copies saved" : update ? "Changes shared" : "Profiles checked");
    }
    if (!s.started) Services.obs.notifyObservers(null, "kivo-handoff-changed");
    s.started = true;
    watch(s);
    if (resolved) {
      resolution.applied = true;
      record("Conflict resolved");
    } else if (resolution) {
      notice = "These versions changed. Review the latest copies before choosing again.";
    }
    choices.clear();
    review = null;
  }
  const paused=()=>prefs.getBoolPref(pref+"paused",false);
  const other=()=>db.syncOwner && db.syncOwner!==window;
  const time=t=>new Date(t).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"});
  const size=n=>n<1024?n+" B":n<1048576?Math.ceil(n/1024)+" KB":n<1073741824?(n/1048576).toFixed(1)+" MB":(n/1073741824).toFixed(1)+" GB";
  // Revoked credentials cannot fetch security history. Keep this local notice
  // separate from the authenticated activity feed, even across restarts.
  let signOutNotice;
  function showSignOutNotice(cloud){
    const label=cloud?.label;
    if(!label||prefs.getStringPref(pref+"dismissedSignOut","")===label){
      signOutNotice?.remove();
      signOutNotice=null;
      return;
    }
    if(!m.library?.addNotice||signOutNotice?.credentialLabel===label)return;
    signOutNotice?.remove();
    const row=signOutNotice=document.createElement("div");
    row.id="cloud-signout-notice";
    row.className="kl-notice mc-pending";
    row.credentialLabel=label;
    row.setAttribute("role","status");
    const link=action(row,"",()=>{
      if(row!==signOutNotice||busy||session||other())return;
      ui.badge.click();
      if(cloud.account)ui.accountLogin.click();
    },"kl-link");
    el(link,"strong","Signed out of Kivo Cloud");
    el(link,"small",cloud.account?"Sign in to resume sync":"Open Sync to renew access");
    action(row,"Dismiss",()=>{
      prefs.setStringPref(pref+"dismissedSignOut",label);
      showSignOutNotice(null);
    });
    m.library.addNotice(row);
  }
  let securityNotice;
  function clearSecurityNotice(){
    securityNotice?.remove();
    securityNotice=null;
  }
  function checkSecurity(s,info){
    if(!info.signedIn||!Array.isArray(info.events)||!m.library?.addNotice)return;
    const entries=m.securityEvents(info);
    const cursor=pref+"security."+credential(s.folder).label;
    const latest=entries[0]?.id||0;
    const previous=Number(prefs.getStringPref(cursor,"-1"));
    const acknowledge=()=>{
      prefs.setStringPref(cursor,String(latest));
      clearSecurityNotice();
    };
    // Establish a baseline on upgrade. Never replay the account's previous history.
    if(previous<0||latest<previous){acknowledge();return;}
    if(latest===previous||securityNotice?.eventId===latest)return;
    const changes=entries.filter(e=>e.id>previous&&e.device!==info.current);
    if(!changes.length){acknowledge();return;}
    clearSecurityNotice();
    const entry=changes[0];
    const row=securityNotice=document.createElement("div");
    row.className="kl-notice mc-pending";
    row.id="cloud-security-notice";row.eventId=latest;row.setAttribute("role","status");
    row.acknowledge=acknowledge;
    const link=action(row,"",async()=>{
      if(backgroundPass)await backgroundPass;
      if(session!==s||busy||securityNotice!==row)return;
      ui.badge.click();
      ui.history.click();
    },"kl-link");
    el(link,"strong",entry.kind==="login"?"New Kivo Cloud sign-in":entry.title);
    el(link,"small",[entry.device,changes.length>1?"+"+(changes.length-1)+" more":"","View activity"].filter(Boolean).join(" · "));
    action(row,"Dismiss",acknowledge);
    m.library.addNotice(row);
  }
  async function refreshRole(s){
    if(s.rolePending||Date.now()-(s.roleChecked||0)<30000)return;
    s.rolePending=true;
    try{
      const info=await m.cloudDevices({url:s.folder,cloudToken,fail,accessDenied,infoOnly:true});
      if(s!==session||window.closed)return;
      s.admin=!!info.admin;
      s.compat=m.cloudWarning(info);
      checkSecurity(s,info);
      s.username=info.signedIn?info.username:"";
      if(s===session&&info.signedIn)markAccount(s.folder);
    }catch(error){
      s.admin=false;
      if(s===session&&!busy&&handleSignOut(error)){render();return;}
    }
    finally{s.roleChecked=Date.now();s.rolePending=false;}
    if(s===session&&ui)render();
  }
  let closeNotice;
  function showCloseNotice(){
    const saved=checkpoint(),id=session && saved?.heldCards?.[0];
    const tab=id && m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs)).find(t=>m.identity(t)===id);
    const title=tab?.label||"Untitled card";
    if(tab && closeNotice?.tab===tab && closeNotice.title===title)return;
    closeNotice?.remove();
    closeNotice=null;
    if(!tab || !m.library?.addNotice)return;
    const row=closeNotice=document.createElement("div");
    row.id="sync-close-notice";
    row.className="kl-notice kl-blocked";
    row.setAttribute("role","status");
    row.tab=tab;row.title=title;
    const link=action(row,"",()=>m.jumpCard(tab),"kl-link");
    el(link,"strong","Card closed on another device");
    el(link,"small",title);
    const answer=async keep=>{
      if(backgroundPass)await backgroundPass;
      if(row!==closeNotice||!tab.isConnected||busy||review)return;
      const clock=checkpoint().rows.find(([key])=>key==="page/"+id)?.[1].clock;
      const page=project(JSON.parse(db.data)).pages.get(id);
      if(!clock||!page)return;
      closeAnswer={id,url:page.url,clock,keep};
      try{await sync();}finally{closeAnswer=null;}
    };
    action(row,"Close here",()=>answer(false));
    action(row,"Keep everywhere",()=>answer(true));
    m.library.addNotice(row);
  }
  function render(){
    if(!ui || window.closed) return;
    showCloseNotice();
    const saved=checkpoint(),running=!!session,auto=!!remembered();
    const cloud=saved&&remote(saved.folder)?credential(saved.folder):null;
    const expired=!other()&&!running&&!!cloud?.label&&prefs.getStringPref(pref+"signedOut","")===cloud.label;
    const last=session?.last||Number(prefs.getStringPref(pref+"last","0"));
    const pairs=running && saved && !other()?conflictsIn(new Map(saved.rows)):[];
    const state=other()?"Managed in another window":review?"Review changes":expired?"Sign in required":busy?"Syncing…":notice?"Needs attention":
      pairs.length?"Review conflicts":running?"In sync":saved?paused() && auto?"Paused":"Locked":"Not connected";
    ui.status.textContent=state;
    ui.section.dataset.state=other()?"other":expired||review||notice||pairs.length?"warning":running?"active":"idle";
    ui.path.textContent=saved?.folder||"Choose one way to get started. Use a shared folder or your private Kivo Cloud server.";
    ui.detail.textContent=other()?"":review?.message||notice||progress||(expired?signedOutMessage:"")||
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
    ui.copyFolder.hidden=ui.switchStorage.hidden||!saved||!remote(saved.folder);
    ui.cloudDevices.hidden=!session?.started||!!other()||!!review||!remote(saved.folder)||
      !prefs.getStringPref(credentialPref(saved.folder),"");
    ui.account.hidden=ui.cloudDevices.hidden;
    ui.security.hidden=ui.account.hidden||!(session?.username||cloud?.account);
    ui.history.hidden=ui.security.hidden;
    ui.compat.textContent=session?.compat||"";
    ui.compat.hidden=!session?.compat;
    ui.vaultHealth.textContent=saved?"Vault backup on this device · "+backups.status(saved.vault):"";
    ui.identity.textContent=session?.username?"Signed in as "+session.username:"Kivo Cloud";
    ui.admin.hidden=ui.cloudDevices.hidden||!session?.admin;
    if(!ui.cloudDevices.hidden&&!busy)refreshRole(session);
    ui.renew.hidden=!!cloud?.account||!saved||!remote(saved.folder)||!!other()||!!review;
    ui.switchStorage.textContent=saved&&remote(saved.folder)?"Copy to another server…":"Copy to Kivo Cloud…";
    ui.heading.textContent=saved?(remote(saved.folder)?"Kivo Cloud":"Encrypted folder"):ui.wizard.dataset.storage==="cloud"?"Set up Kivo Cloud":"Set up Kivo Sync";
    ui.pair.hidden=ui.recover.hidden=expired||!saved||running||!!other();
    ui.trust.hidden=!session?.started||!!other();
    ui.unlock.hidden=expired||!saved || running || !!other();
    ui.accountLogin.hidden=running||!!other()||!cloud;
    ui.resetPassword.hidden=ui.accountLogin.hidden;
    showSignOutNotice(expired?cloud:null);
    ui.resume.hidden=ui.unlock.hidden || !auto;
    ui.pause.hidden=ui.now.hidden=!running;
    ui.manage.hidden=!saved;
    if(ui.backupVault!==saved?.vault){
      ui.backupVault=saved?.vault;backups.refresh();
    }
    ui.backupWarning.hidden=!backups.failed(saved?.vault);
    ui.disconnect.hidden=!!other();
    ui.forget.hidden=!auto || !!other();
    ui.remember.hidden=!canRemember || !running || auto;
    ui.memory.textContent=auto?(windows?"Remembered on this Windows account":"Saved in macOS Keychain"):"Unlock or pair again after restart";
    ui.compare.hidden=!review;
    for(const b of ui.section.querySelectorAll("button")) b.disabled=busy || (b===ui.now && !!review);
    m.syncOptions.render(running,busy || !!other());
    ui.providerHint.hidden=document.getElementById("sync-review-extensions").hidden;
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
      if(handleSignOut(error))return false;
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
      fail("Unlock your system key store or enter your passphrase.");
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
        const unlocked=await unlock(folder,password,create,canRemember && saveKey,stored);
        secret=provided&&saveKey&&canRemember?provided.slice():unlocked.secret;delete unlocked.secret;
        if(checkpoint() && unlocked.vault!==checkpoint().vault) fail("Different vault found. Restore the original sync folder.");
        if(window.closed) fail(retry);
        if(!resuming && !secret && remembered()) await forget();
        session={...unlocked,device:checkpoint()?.device||id(),cache:new Map(),verified:new Map()};
        session.mail=await mailbox(session.vault,session.device);
        // A reconnect has no checkpoint yet. Keep this unlock and device ID
        // alive while reviewing differences, then rebuild against fresh inputs.
        for(;;){
          try{await pass(session, { reviewConnection: merge });break;}
          catch(error){
            if(checkpoint() || !review || !merge)throw error;
            const pending=review;
            review=null;
            const answer=await new Promise(done=>reviewChange(pending,done));
            if(answer===undefined)fail("Review canceled. Reconnect to review changes. Your workspace has not changed.");
            choices.set(pending.token,answer);
          }
        }
        if(secret){
          try{await remember(secret);}
          catch{fail("Sync connected, but the system key store could not save the key. Try Remember this device again.");}
        }
        prefs.setBoolPref(pref+"paused",false);
        record(resuming?"Unlocked on this device":"Connected to vault");
      }catch(error){
        if(!checkpoint() || !session){session=null;db.syncOwner=null;review=null;choices.clear();}
        throw error;
      }finally{secret?.fill(0);}
    });
    if(ok && includeAll && session?.started)await m.syncOptions.finishSetup(includeAll);
    return ok;
  }
  let backgroundPass;
  // A quiet check can start just before a conflict dialog opens. Wait for
  // that pass, then resolveDraft checks both versions against fresh rows.
  async function manualPass(resolution){
    const current=session;
    if(backgroundPass)await backgroundPass;
    if(!current || current!==session || review || window.closed)return false;
    if(!resolution)current.roleChecked=0;
    return job(()=>pass(current,{resolution}));
  }
  function sync(){return manualPass(null);}
  function pause(){
    if(busy || other()) return;
    lockSession();
    record("Paused and locked");render();
  }
  function lockSession(){
    prefs.setBoolPref(pref+"paused",true);
    closeAnswer=null;clearSecurityNotice();clearPairNotice();stopWatching();session=null;review=null;notice="";choices.clear();
    if(db.syncOwner===window) db.syncOwner=null;
  }
  async function resolve(keep){
    const pending=review;
    if(backgroundPass)await backgroundPass;
    if(review!==pending)return false;
    if(!review || busy) return false;
    const {token,enableLibrary}=review;
    choices.set(token,keep);review=null;
    return enableLibrary?m.folderSync.enableLibrary():sync();
  }
  function resume(){return connect(checkpoint().folder,null,false,null,false,true);}
  const backups=m.vaultBackups=m.installVaultBackups({
    inventory,verifyFolder,read,file,crypt,headerLimit,metaLimit,job,pass,chooseFolder,checkpoint,
    getSession:()=>session?.started&&!other()&&!review?session:null,
    async unlockKey(header,password){
      const bytes=/^K43-[a-f0-9-]{79}$/i.test(password)?recoveryBytes(password):await derive(password,header);
      try{return await aes(bytes);}finally{bytes.fill(0);}
    }
  });
  function tick(){
    if(!m.storageReady || busy || document.querySelector(".sync-compare[open]") || Date.now()<nextRetry) return;
    if(other()){render();return;}
    if(review)return;
    if(session) backgroundPass=job(async()=>{await pass(session, { automatic: true });await backups.daily(session);},true).finally(()=>{backgroundPass=null;});
    else if(remembered() && !paused()) resume();
    else render();
  }
  const confirmation=m.confirmSync;
  m.folderSync={connect,sync,pause,resolve,resume,send,recover,
    pendingClose:id=>!!checkpoint()?.heldCards?.includes(id),
    deliveryHelp(){
      if(other())return ownerSync()?.deliveryHelp()||"Check Sync in the main Kivo window.";
      if(!checkpoint())return "Set up Kivo Sync on this device and another device using the same vault.";
      if(!session)return "Sync is disconnected. Open Sync settings to sign in or unlock it.";
      if(review||notice)return "Sync needs attention. Check Sync settings and try again.";
      if(session.mail?.hidden.length)return "Some devices are hidden. In Sync settings, open Profiles and vault recovery and choose Show forgotten devices.";
      return "No other devices found yet. Open Kivo on the other device, sync both devices with the same vault, then try again.";
    },
    devices:()=>other()?ownerSync()?.devices()||[]:visiblePeers(session).map(({device,name,platform})=>({device,name,platform})),
    async received(){return (await localMailbox())?.received||[];},
    async dismiss(x){
      const box=await localMailbox();
      if(!box)return;
      box.received=box.received.filter(v=>v.id!==x.id||v.from!==x.from);
      await saveMailbox(box);
    },
    enableLibrary:(guided=false)=>job(()=>pass(session, { libraryApproval: { guided, retries: 2 } })),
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
  function libraryEdited(){if(session && (m.syncOptions.booksEnabled()||m.syncOptions.historyEnabled()))schedule();}
  function foreground(){schedule(400);}
  function wake(){nextRetry=0;schedule(700);}
  const observers=[["kivo-library-snapshot-needed",libraryEdited],["kivo-workspace-edited",edited],
    ["wake_notification",wake],["network:offline-status-changed",foreground]];
  for(const [topic,fn] of observers)Services.obs.addObserver(fn,topic);
  window.addEventListener("activate",foreground);
  const {AddonManager}=ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  function extensionChanged(addon){
    if(addon.type!=="extension" || !session || !m.syncOptions.extensionsEnabled())return;
    // Removing a disabled extension changes what can be offered for review
    // even though the list of enabled IDs stays the same.
    extensionRevision++;
    schedule();
  }
  const addons={
    onInstalled:extensionChanged,onEnabled:extensionChanged,
    onDisabled:extensionChanged,onUninstalled:extensionChanged,
    onPropertyChanged(addon,properties){
      if(properties.some(p=>["appDisabled","userDisabled","isSyncable","signedState"].includes(p)))
        extensionChanged(addon);
    }
  };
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
  // Keep the dialogs independent of replica storage. Check the current
  // review at submission time because a newer edit can supersede it.
  const { reviewDraft, reviewChange, reviewMerge, reviewWorkspaceRemoval } = m.createSyncReview({
    checkpoint, copyVersion, confirmation, size, time,
    busy: () => busy && !backgroundPass,
    notice: () => notice,
    writerName(writer) {
      if (!writer) return "";
      if (writer === checkpoint().device) return deviceName(writer);
      return session.peers?.find(peer => peer.device === writer)?.name || "";
    },
    async applyDraft(resolution) {
      const ok = await manualPass(resolution);
      return ok && !!resolution.applied;
    },
    applyChange(current, value) {
      if (review === current) resolve(value);
    }
  });

  // A recovery key is a paper copy of this generation's key. Never put
  // the formatted value in sync state, activity, or the shared directory.
  async function accessBytes(s,steps){
    await verifyFolder(s);
    let bytes;
    if(remembered())bytes=await resumeKey(true);
    else{
      const r=await m.passwordDialog({id:"sync",title:"Confirm access",steps,
        description:"Unlock sensitive device controls for this operation.",
        label:"Vault passphrase or recovery key",submit:"Continue"});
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
  async function recovery(s,provided,steps){
    if(!steps)return m.dialogSteps(flow=>recovery(s,provided,flow));
    const bytes=provided||await accessBytes(s,steps);
    if(!bytes)return;
    try{
      const code="K43-"+group(hex(bytes));
      let result;
      do{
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
        },steps))return;
        result=await m.passwordDialog({id:"sync",steps,allowBack:true,title:"Verify recovery key",
          description:"Enter the key from your saved copy to check that it unlocks this vault.",
          label:"Recovery key",submit:"Verify key"});
        if(!result)return;
      }while(result.back);
      const check=recoveryBytes(result.password);
      try{
        await verifyFolder(s);
        await unlock(s.folder,null,false,false,await aes(check));
        record("Recovery key verified");
        await confirmation("Recovery key verified","Done",d=>el(d,"p","Your saved copy unlocks the current vault. Save a new copy if you rotate the key."),steps);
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
        save=m.checkbox(label);save.checked=canRemember;label.hidden=!canRemember;
        label.append("Remember this device");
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
  const accounts=m.cloudAccounts({cloudToken,fail,crypt,hex,accessBytes,validEndpoint,saveToken,recoveryBytes,confirmation});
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
    let updateAccount;
    if(remote(s.folder)){
      const data=await m.cloudDevices({url:s.folder,cloudToken,fail,infoOnly:true});
      if(data.username){
        if(!data.signedIn)fail("Sign in to the Cloud account before rotating its key.");
        updateAccount=await accounts.manage(s,data.username,"rotate");
        if(!updateAccount)return;
      }
    }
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
      if(updateAccount){
        await updateAccount(raw,hex(header));
      }else await put(file(s.folder,marker),header);
      stopWatching();
      Object.assign(s,info,{key,header,store,verified:new Map(),cache:new Map(),stable:null,peers:[]});
      if(remembered())await remember(raw);
      await pass(s);
      record("Key rotated · pair remaining devices again");
      await recovery(s,raw);
    }finally{raw.fill(0);}
  }
  async function chooseFolder(create,title){
    const picker=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(window.browsingContext,title||(create?"Choose an empty folder":"Choose your existing Kivo Sync folder"),Ci.nsIFilePicker.modeGetFolder);
    if(await new Promise(done=>picker.open(done))!==Ci.nsIFilePicker.returnCancel)return picker.file.path;
  }
  async function setup(rememberOnly=false,mode="password",destination=null){
    const saved=checkpoint();
    const folder=saved?.folder||destination||await chooseFolder(mode==="create");
    if(!folder)return;
    const create=mode==="create";
    if(create && (saved||(await namesIn(folder)).length))fail("Choose an empty vault location. To join an existing vault, use Connect another device.");
    if(!create&&!await exists(file(folder,marker)))fail("Vault not found. Check the storage location or create a new vault.");
    if(create)mode="password";
    if(mode!=="password"){
      if(create)fail("Choose an existing encrypted folder.");
      let access;
      if(mode==="pair"){
        if(!await job(async()=>{access=await pair(folder);})||!access)return;
      }else{
        const r=await m.passwordDialog({id:"sync",title:"Recover access",label:"Saved recovery key",
          description:"Enter the recovery key you saved when you set up Sync or last changed your vault key. For normal setup, use pairing or your passphrase instead.",
          submit:"Unlock",extra(form){
            const label=el(form,"label",null,"remember-device"),auto=m.checkbox(label);
            label.hidden=!canRemember;label.append("Remember this device");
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
      id:"sync",title:rememberOnly?"Remember this device":create?"Create encrypted vault":"Unlock Kivo Sync",
      description:create?"Use at least 12 characters. After setup, save the recovery key separately in case you forget this passphrase.":"Enter the vault passphrase. No pairing code or recovery key is needed.",
      detail:folder,label:"Sync passphrase",confirm:create?"Confirm passphrase":null,minLength:12,
      submit:rememberOnly?"Remember":saved?"Unlock":"Review merge",
      extra(form){
        const choice=el(form,"label",null,"remember-device");
        const auto=m.checkbox(choice);
        choice.append("Remember this device");
        choice.hidden=!canRemember || rememberOnly;
        auto.checked=rememberOnly || !!remembered();
        const info=el(form,"p","Anyone using this OS account can resume sync. Keep your passphrase for other devices.","sync-info");
        info.hidden=!canRemember;
        return ()=>({save:auto.checked});
      }
    });
    if(!result)return;
    const {password,save}=result;
    if(rememberOnly) job(async()=>{
      const unlocked=await unlock(folder,password,false,true);
      try{
        if(unlocked.vault!==session?.vault) fail("The vault changed.");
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
    async function resetPassword(){
      await job(async()=>{
        await m.dialogSteps(async steps=>{
          if(await accounts.reset(checkpoint()?.folder,steps)){
            await confirmation("Password reset","Done",d=>el(d,"p","Sign in with your new password on each device."),steps);
          }
        });
      });
    }
    async function signIn(options){
      if((checkpoint()&&!options?.resume)||session){
        notice="This profile already has sync storage. Use a separate profile to join another account.";render();return;
      }
      let result,found;
      try{
        if(!await job(async()=>{
          result=await accounts.authenticate(options);
          if(result)found=await exists(file(result.url,marker));
        })||!result)return;
        const {url,raw,save,password,username}=result;
        markAccount(url);
        prefs.clearUserPref(pref+"signedOut");
        storageSetup(url,found);render();
        if(raw&&!found){notice="The linked vault is missing. Check your server backup.";render();return;}
        if(!found && password.length<12){
          return setup(false,"create",url);
        }
        if(await connect(url,password,!found,reviewMerge,save,false,raw)){
          record("Signed in as "+username);
          if(!found)await job(async()=>{
            const bytes=await derive(password,session.header);
            try{await recovery(session,bytes);}finally{bytes.fill(0);}
          });
        }else if(!found&&!checkpoint()&&!session){
          // Creation writes the vault header before merge approval.
          const screen=wizard.firstChild;
          const created=await exists(file(url,marker)).catch(()=>false);
          if(created&&wizard.firstChild===screen&&!checkpoint()&&!session){
            storageSetup(url,true);render();
          }
        }
      }finally{result?.raw?.fill(0);}
    }
    m.openCloudInvitation=text=>{
      const link=m.accountLink(text);
      if(!link)return false;
      if(!busy){
        m.handlingCloudInvitation=true;
        Promise.resolve(m.betaReady).then(()=>{
          badge.click();
          return signIn({server:link[1],invitation:link[2]});
        }).finally(()=>{
          m.handlingCloudInvitation=false;
          if(m.pendingCloudTour){
            m.pendingCloudTour=false;
            document.querySelector("#card-options:popover-open")?.hidePopover();
            m.showTour(true);
          }
        });
      }
      return true;
    };
    function startSetup(previous){
      wizard.replaceChildren();
      wizard.dataset.storage="choose";
      if(previous)setupChoice("device","Resume setup",previous.url||"Shared folder",()=>{
        storageSetup(previous.url,previous.found);render();
      });
      setupChoice("device","Sign in to Kivo Cloud","Use your server address, username and password.",()=>signIn());
      setupChoice("device","Set up a new server","Check your HTTPS connection and create the first administrator account.",()=>signIn({firstServer:true}));
      setupChoice("device","Forgot account password?","Use your saved recovery key if you enabled password recovery.",resetPassword);
      setupChoice("device","Self-hosted Kivo Cloud","Enter your server address. Kivo will check for existing data.",async()=>{
        let url,found;
        if(!await job(async()=>{
          url=await cloudAddress();
          if(url)found=await exists(file(url,marker));
        })||!url)return;
        storageSetup(url,found);
        render();
      });
      setupChoice("laptop","Enter invitation","Create an account with a family link or connect using a device code.",async()=>{
        let url;
        if(!await job(async()=>{url=await enterInvitation();})||!url)return;
        if(typeof url==="object")return signIn(url);
        storageSetup(url,true);render();
        try{await setup(false,"pair",url);}
        catch(e){notice=e.notice||"Could not start pairing. Choose another unlock method.";render();}
      });
      setupChoice("folder","Shared folder","Use an encrypted vault on a local drive or NAS.",()=>{storageSetup();render();});
    }
    function storageSetup(url=null,found=false){
      wizard.dataset.storage=url?"cloud":"folder";
      const select=mode=>()=>setup(false,mode,url).catch(e=>{notice=e.notice||"Storage unavailable.";render();});
      const back=()=>{notice="";startSetup({url,found});render();};
      const join=()=>{
        wizard.replaceChildren();
        if(url)el(wizard,"small","Vault found at "+url+". Choose how to unlock it.");
        setupChoice("edit","Use passphrase","Enter your sync passphrase. No other device needed.",select("password"));
        setupChoice("device","Pair with device","Approve a code on a device where sync is unlocked.",select("pair"));
        setupChoice("note","Recover access","Use your saved recovery key if you cannot unlock another way.",select("recover"));
        action(wizard,"Back",url?back:()=>storageSetup(),"sync-back");
      };
      wizard.replaceChildren();
      if(found)return join();
      if(url)el(wizard,"small","No vault found at "+url+". If you expected existing data, check the address before creating a vault.");
      setupChoice("folder","Create a new vault",url?"Start here with a new sync passphrase.":"Start in an empty shared folder and save a recovery key once.",select("create"));
      if(!url)setupChoice("laptop","Connect another device","Join an existing vault.",join);
      action(wizard,url?"Change server":"Change storage",back,"sync-back");
    }
    startSetup();
    const controls=el(box,"div",null,"sync-controls");
    const button=(name,fn)=>action(controls,name,fn);
    const conflicts=el(box,"div",null,"sync-conflicts");
    const manage=el(section,"div");
    function group(parent,title){
      const panel=el(parent,"details",null,"sync-activity sync-group");
      el(panel,"summary",title);
      return el(panel,"div");
    }
    const account=el(manage,"div",null,"sync-account");
    const identity=el(account,"h3");
    const compat=el(account,"small",null,"cloud-compat");
    const accountTools=el(account,"div",null,"sync-controls");
    const backupWarning=el(manage,"small","Vault backup needs attention. Check Settings → Backups.");
    const metrics=el(manage,"div",null,"sync-row sync-metrics");
    const metric=name=>{const col=el(metrics,"div");el(col,"small",name);return el(col,"b");};
    const last=metric("Last successful sync"),attachmentSize=metric("Linked attachments");
    const devices=group(manage,"Profiles and vault recovery");
    const trust=el(devices,"div",null,"sync-trust");
    el(trust,"small","Pair only devices you control. Forget hides a profile locally. Remove access rotates the key for everyone.");
    const tools=el(trust,"div",null,"sync-controls");
    action(tools,"Approve device…",()=>job(()=>approvePair(session)),"sync-approve");
    action(tools,"Recovery key…",()=>job(()=>recovery(session)),"sync-recovery");
    action(tools,"Rotate key…",()=>job(()=>rotate(session)),"sync-rotate");
    const local=el(devices,"label",null,"sync-row");
    el(local,"span","This profile’s name");
    const name=el(local,"input");name.maxLength=40;name.placeholder="Profile name";
    el(devices,"small","This name appears in Send to device and Continue from. Active profiles report their status about every five minutes.");
    name.onkeydown=e=>{if(e.key==="Enter") name.blur();};
    name.onchange=()=>{
      prefs.setStringPref(pref+"name",name.value.trim());
      if(session && !busy && !review) sync();
    };
    const peers=el(devices,"div");
    const storage=group(manage,"Storage and access");
    const vaultHealth=el(storage,"small");
    const memory=el(storage,"small");
    const access=el(storage,"div",null,"sync-controls");
    const {recent,count,log}=m.activityPanel(manage);
    ui={section,conflicts,badge,status,path,detail,name,manage,backupWarning,memory,peers,last,size:attachmentSize,recent,log,count,
      account,identity,compat,vaultHealth,
      history:action(accountTools,"Security activity",()=>job(async()=>{
        const notice=securityNotice;
        await m.cloudDevices({url:session.folder,cloudToken,fail,accessDenied,size,accounts,session,activityOnly:true});
        if(notice===securityNotice)notice?.acknowledge();
      })),
      security:action(accountTools,"Account and security",()=>job(()=>m.cloudDevices({
        url:session.folder,cloudToken,confirmation,fail,accessDenied,validToken,size,accounts,session,securityOnly:true
      }))),
      admin:action(accountTools,"Server administration",()=>job(()=>m.cloudDevices({
        url:session.folder,cloudToken,confirmation,fail,accessDenied,validToken,size,accounts,session,adminOnly:true
      }))),
      cloudDevices:action(accountTools,"Cloud devices",()=>job(()=>m.cloudDevices({
        url:session.folder,cloudToken,confirmation,fail,accessDenied,validToken,size,accounts,session,
        claimOwner:async steps=>{
          const result=await accounts.authenticate({link:session,steps});
          if(result?.linked){
            markAccount(session.folder);
            session.roleChecked=0;record("Server owner linked");
            await confirmation("Server owner linked","Done",d=>{
              el(d,"p","Signed in as "+result.username+". Your vault, recovery key and other devices are unchanged.");
              el(d,"p","Use your new account password to sign in on another profile. Keep the original vault passphrase for existing backups.");
            },steps);
          }
        }
      }))),
      compare:button("Review changes",()=>reviewChange(review)),
      trust,wizard,heading,
      pair:button("Pair with device…",()=>configure("pair")),
      recover:button("Recover with key…",()=>configure("recover")),
      resetPassword:button("Forgot account password?",resetPassword),
      accountLogin:button("Sign in to Kivo Cloud",()=>signIn({resume:checkpoint().folder})),
      resume:button("Resume sync",resume),unlock:button("Use passphrase…",()=>configure()),
      now:button("Sync now",sync),pause:button("Pause and lock",pause),
      remember:action(access,"Remember this device…",()=>setup(true)),
      forget:action(access,"Forget saved key",()=>job(async()=>{
        await forget();record("Automatic unlock disabled");
      })),
      switchStorage:action(access,"Copy to Kivo Cloud…",()=>job(()=>migrateStorage(true))),
      copyFolder:action(access,"Copy to folder…",()=>job(()=>migrateStorage(false))),
      renew:action(access,"Renew device access…",()=>job(async()=>{
        if(await cloudAddress(checkpoint().folder))record("Device access renewed");
      })),
      disconnect:action(access,"Disconnect storage…",()=>job(async()=>{
        if(!await confirmation("Disconnect sync?","Disconnect",dialog=>
          el(dialog,"p","Local workspaces and encrypted files stay in place. Kivo will forget the saved key."))) return;
        await forget();
        const source=checkpoint().folder;
        await db.applySync(db.data,db.data,"null");
        if(remote(source)){
          if(prefs.getStringPref(credentialPref(source),"")){
            try{await accounts.request(new URL(source).origin,"logout",{},await cloudToken(source));}
            catch{record("Server session could not be revoked");}
          }
          await removeCredential(source);
        }
        startSetup();
        prefs.clearUserPref(pref+"library");
        prefs.clearUserPref(pref+"history");
        closeAnswer=null;clearSecurityNotice();clearPairNotice();stopWatching();session=null;review=null;choices.clear();activity.length=0;
        prefs.clearUserPref(pref+"last");
        Services.obs.notifyObservers(null,"kivo-handoff-changed");
        if(db.syncOwner===window) db.syncOwner=null;
      }))};
    new MutationObserver(()=>{if(!section.hidden&&session?.started&&remote(session.folder)){
      session.roleChecked=0;refreshRole(session);
    }}).observe(section,{attributes:true,attributeFilter:["hidden"]});
    accountTools.append(ui.history,ui.admin);
    controls.insertBefore(ui.accountLogin,ui.pair);
    controls.insertBefore(ui.resetPassword,ui.pair);
    const providers=group(section,"Sync providers");
    const providerHint=el(providers.previousElementSibling,"span","Review extensions");
    ui.providerHint=providerHint;
    m.syncOptions.setup(providers,confirmation,sync,()=>!!session && !other() && !window.closed);
    const about=group(section,"What gets shared");
    el(about,"small","Workspaces, flows, cards, pins, connections, notes and recent versions, files, Trash and Card History. Saved website icons can appear without waking cards. Recovery copies and sign-ins stay here.");
    el(about,"small","Browsing stays independent. Each profile shares its latest eligible web address per card. Right-click a card and choose Continue from to switch destinations.");
    el(about,"small","Syncs after edits and checks every 10 seconds while unlocked. All attachments download in full. Deleted files can still occupy encrypted storage.");
    document.getElementById("card-options").addEventListener("beforetoggle",render);
    render();
  };
})();

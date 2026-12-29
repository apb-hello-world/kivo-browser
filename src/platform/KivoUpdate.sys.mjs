// Windows and Mac installations. Local previews make no network requests.
const repository="apb-hello-world/kivo-browser";
// Resolve each asset independently. A Mac-only tag cannot displace Windows.
export async function releaseFeed(channel,asset,get){
  if(!["github","preview","beta"].includes(channel))return null;
  const prefix=channel==="github"?"stable-":channel+"-";
  for(let page=1;page<=10;page++){
    const res=await get("https://api.github.com/repos/"+repository+"/releases?per_page=100&page="+page);
    if(!res.ok)return null;
    const releases=await res.json();
    if(!Array.isArray(releases))return null;
    for(const r of releases){
      if(r?.draft!==false||r.prerelease!==(channel!=="github")||
         (channel==="beta"&&r.immutable!==true)||!Array.isArray(r.assets)||
         typeof r.tag_name!=="string"||!r.tag_name.startsWith(prefix)||
         !/^\d+(?:\.\d+){0,3}$/.test(r.tag_name.slice(prefix.length)))continue;
      if([asset,asset+".manifest"].every(name=>r.assets.some(a=>a.name===name&&a.state==="uploaded")))
        return "https://github.com/"+repository+"/releases/download/"+r.tag_name+"/";
    }
    if(releases.length<100)break;
  }
  return null;
}
// This module has no DOM window. Gecko's AbortSignal.timeout needs one.
// Requests are sequential. Keep each deadline active through the body read.
export async function withUpdateRequests(run){
  const timers=ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
  let deadline;
  function request(url){
    if(deadline!==undefined)timers.clearTimeout(deadline);
    const controller=new AbortController();
    deadline=timers.setTimeout(()=>controller.abort(),120000);
    return fetch(url,{credentials:"omit",cache:"no-store",signal:controller.signal});
  }
  try{
    return await run(request);
  }finally{
    if(deadline!==undefined)timers.clearTimeout(deadline);
  }
}
const hex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const windows=new Map();
let current=null, dismissed="", timer, checking=null, nextFetch=0, verified="";
const read=path=>IOUtils.readUTF8(path,{maxBytes:513});
function changed(value){
  current=value;
  for(const show of windows.values())show(value?.version===dismissed?null:value);
}
export async function verifyManifest(crypto,config,text){
  const info=await signedManifest(crypto,config,text);
  return info&&info.version>config.split("|")[3]?info:null;
}
async function signedManifest(crypto,config,text){
  const [format,scope,channel,,publicKey]=config.split("|");
  const [v,s,c,version,length,hash,signature,...extra]=text.split("|");
  if(extra.length||v!==format||s!==scope||c!==channel||!/^\d{14}$/.test(version)||
     !/^[1-9]\d{0,9}$/.test(length)||Number(length)>1073741824||
     !/^[A-F0-9]{64}$/.test(hash)||!/^[A-F0-9]{128}$/.test(signature))return null;
  // Windows ECCPUBLICBLOB has an eight-byte header, followed by X and Y.
  const key=await crypto.subtle.importKey("raw",hex("04"+publicKey.slice(16)),
    {name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  const data=new TextEncoder().encode(text.slice(0,text.lastIndexOf("|")));
  if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,hex(signature),data))return null;
  return {version,size:Number(length),hash};
}
async function valid(path,info,cache=true){
  const file=await IOUtils.stat(path);
  if(file.size!==info.size||file.type!=="regular")return false;
  const tag=info.hash+":"+file.lastModified;
  if(cache&&tag===verified)return true;
  if((await IOUtils.computeHexDigest(path,"sha256")).toUpperCase()!==info.hash)return false;
  verified=tag;
  return true;
}
export async function download(config,folder,get){
  const [,scope,channel]=config.split("|");
  const mac=scope==="macos-arm64";
  const asset=mac?"Kivo-macos-arm64.zip":scope==="machine"?"KivoSetup-AllUsers-Signed.exe":"KivoSetup-Signed.exe";
  const feed=channel==="local"?"":await releaseFeed(channel,asset,get);
  if(feed===null)return;
  const meta=await get(feed+asset+".manifest");
  if(!meta.ok||!meta.body||Number(meta.headers.get("content-length"))>512)return;
  const bytes=new Uint8Array(512);
  let length=0;
  const manifest=meta.body.getReader();
  try{
    for(;;){
      const {done,value}=await manifest.read();
      if(done)break;
      if(value.length>bytes.length-length)return;
      bytes.set(value,length);
      length+=value.length;
    }
  }finally{await manifest.cancel().catch(()=>{});}
  const text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,length));
  const info=await signedManifest(crypto,config,text);
  if(!info)return;
  // A failed fetch or invalid manifest must never read as "up to date".
  if(info.version<=config.split("|")[3])return "current";
  await IOUtils.makeDirectory(folder,{permissions:0o700});
  const target=PathUtils.join(folder,info.hash+".exe");
  const tmp=target+"."+Services.uuid.generateUUID().toString()+".part";
  const marker=PathUtils.join(folder,"pending");
  try{
    const res=await get(feed+asset);
    if(!res.ok)return;
    const reader=res.body.getReader();
    let size=0;
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        size+=value.length;
        if(size>info.size)throw Error("Update too large");
        await IOUtils.write(tmp,value,{mode:size===value.length?"create":"append"});
      }
    }finally{await reader.cancel().catch(()=>{});}
    if(size!==info.size||!await valid(tmp,info,false))throw Error("Incomplete update");
    if(mac)await stageMac(tmp,folder,config,info.version);
    else{
      await IOUtils.move(tmp,target);
      await IOUtils.writeUTF8(marker,text,{tmpPath:tmp,flush:true});
    }
    return "staged";
  }finally{await IOUtils.remove(tmp,{ignoreAbsent:true});}
}
const macConfig=/^KIVO1\|macos-arm64\|(github|preview|beta)\|\d{14}\|[0-9A-F]{144}$/;
// Keep restart notices and extraction in sync with matchingChannel in mac_launcher.m.
// Local developer bundles have no update.conf and use the manual queue only.
export function compatibleMacUpdate(installed,config,version,candidate){
  if(!/^\d{14}$/.test(installed)||!/^\d{14}$/.test(version)||version<=installed)return false;
  if(config===null)return true;
  if(!macConfig.test(config))return false;
  const fields=config.split("|");
  if(fields[3]!==installed)return false;
  fields[3]=version;
  return fields.join("|")===candidate;
}
async function pendingMacVersion(app,config){
  const resources=PathUtils.join(app,"Contents","Resources");
  const stamp=PathUtils.join(resources,"kivo-build");
  if(!await IOUtils.exists(stamp))return null;
  const version=await read(stamp);
  if(version<=Services.appinfo.appBuildID)return null;
  const candidate=config===null?null:await read(PathUtils.join(resources,"update.conf")).catch(()=>null);
  return compatibleMacUpdate(Services.appinfo.appBuildID,config,version,candidate)?version:null;
}
// Extract only after checking the signed channel, size and digest. The
// launcher independently enforces Developer ID and team before swapping.
async function stageMac(zip,folder,config,version){
  const temp=PathUtils.join(folder,Services.uuid.generateUUID().toString()+".noindex");
  const next=PathUtils.join(folder,"Next.app");
  await IOUtils.makeDirectory(temp,{permissions:0o700});
  try{
    const file=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    file.initWithPath("/usr/bin/ditto");
    const proc=Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    proc.init(file);
    await new Promise((resolve,reject)=>proc.runwAsync(["-x","-k",zip,temp],4,{
      observe(_,topic){if(topic==="process-finished"&&proc.exitValue===0)resolve();else reject(Error("Mac extraction failed"));}
    }));
    const app=PathUtils.join(temp,"Kivo.app");
    if(await pendingMacVersion(app,config)!==version)throw Error("Mac release mismatch");
    if(await IOUtils.exists(next)){
      if(await pendingMacVersion(next,config))return;
      await IOUtils.move(next,PathUtils.join(temp,"Previous.app"),{noOverwrite:true});
    }
    await IOUtils.move(app,next,{noOverwrite:true});
  }finally{await IOUtils.remove(temp,{recursive:true,ignoreAbsent:true});}
}
const windowsConfig=/^KIVO1\|(machine|user)\|(github|preview|beta|local)\|\d{14}\|[0-9A-F]{144}$/;
async function installation(){
  const exe=Services.dirsvc.get("XREExeF",Ci.nsIFile);
  if(Services.appinfo.OS==="Darwin"){
    const app=exe.parent.parent.parent;
    const path=PathUtils.join(app.path,"Contents","Resources","update.conf");
    const config=await IOUtils.exists(path)?await read(path):null;
    if(config!==null&&(!macConfig.test(config)||config.split("|")[3]!==Services.appinfo.appBuildID))throw Error("Mac update configuration mismatch");
    return {mac:true,config,channel:config?.split("|")[2]??"local",build:Services.appinfo.appBuildID,
      folder:PathUtils.join(app.parent.path,".KivoUpdates.noindex")};
  }
  const config=await read(PathUtils.join(exe.parent.parent.path,"update.conf"));
  if(!windowsConfig.test(config))throw Error("Invalid update configuration");
  const [,scope,channel,build]=config.split("|");
  const local=Services.dirsvc.get("LocalAppData",Ci.nsIFile).path;
  return {config,channel,build,folder:PathUtils.join(local,"Kivo","Updates",scope+"-"+channel)};
}
export async function versionInfo(){
  const setup=await installation().catch(()=>null);
  const channel=setup?.channel;
  // Local builds preview the next milestone. Keep published release notes
  // tied to the actual release tag until the release is cut.
  return {label:!channel||channel==="local"?"Beta 1.5 · Development":releaseLabel(),
    channel:channel==="github"?"stable":channel,build:setup?.build??Services.appinfo.appBuildID,
    available:!!setup&&!!windows.size,ready:!!current};
}
async function pending({mac,folder,config}){
  if(mac){
    const version=await pendingMacVersion(PathUtils.join(folder,"Next.app"),config);
    return version?{version}:null;
  }
  const file=PathUtils.join(folder,"pending");
  if(!await IOUtils.exists(file))return null;
  const info=await verifyManifest(crypto,config,await read(file));
  if(!info||!await valid(PathUtils.join(folder,info.hash+".exe"),info))throw Error("Invalid pending update");
  return info;
}
async function scan(manual){
  try{
    const setup=await installation();
    // A stale or damaged queue must not block a fresh channel download.
    let result=setup.channel==="local"?"local":"waiting";
    let info=await pending(setup).catch(()=>{result="error";return null;});
    if(!info&&current)changed(null);
    if(!info&&setup.channel!=="local"&&(manual||Date.now()>=nextFetch)){
      nextFetch=Date.now()+4*3600000;
      result=await withUpdateRequests(get=>download(setup.config,setup.folder,get));
      if(result==="staged")info=await pending(setup);
      if(!info&&result!=="current")return "error";
    }
    if(current?.version!==info?.version)changed(info);
    return info?"ready":result;
  }catch(e){
    if(current)changed(null);
    console.warn("Kivo update check deferred",e.name);
    return "error";
  }
}
function check(manual=false){
  if(!windows.size)return Promise.resolve("unavailable");
  if(!checking)checking=scan(manual).finally(()=>{checking=null;});
  return checking;
}
export async function checkForUpdates(){
  // Share an in-flight download. Only retry if a timer just checked the
  // local queue without contacting the configured release feed.
  const result=await check(true);
  return result==="waiting"?check(true):result;
}
export function restart(){
  if(!current)return;
  const cancel=Cc["@mozilla.org/supports-PRBool;1"].createInstance(Ci.nsISupportsPRBool);
  Services.obs.notifyObservers(cancel,"quit-application-requested","restart");
  if(cancel.data)return;
  const launch=()=>{
    const mac=Services.appinfo.OS==="Darwin";
    const dir=Services.dirsvc.get("XREExeF",Ci.nsIFile).parent;
    const file=mac?dir:dir.parent;
    file.append(mac?"Kivo":"Kivo.exe");
    const proc=Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    proc.init(file);
    proc.runw(false,["--restart-update",String(Services.appinfo.processID),Services.dirsvc.get("ProfD",Ci.nsIFile).path],3);
  };
  Services.obs.addObserver(launch,"quit-application-granted");
  try{Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);}
  finally{Services.obs.removeObserver(launch,"quit-application-granted");}
}
// The installed release, independent of the next queued package.
export const installedRelease="beta-1.5";
const releaseLabel=()=>installedRelease.replace("preview-","Preview ").replace("beta-","Beta ").replace("stable-","");

export function recordRelease(prefs,build,tag=installedRelease){
  if(!/^\d{14}$/.test(build))return false;
  const key="cardbrowser.updates.lastInstalled";
  const [last,previous]=prefs.getStringPref(key,"").split("|");
  if(last && build<=last)return false;
  prefs.setStringPref(key,build+"|"+tag);
  // Older profiles predate this marker. A completed tour distinguishes them
  // from new profiles. Never show notes for repackaging the same release.
  return previous!==tag && prefs.getBoolPref("cardbrowser.firstFlight.v1",false);
}

export async function installedNotice(){
  const prefs=Services.prefs,mac=Services.appinfo.OS==="Darwin";
  if(prefs.getBoolPref("cardbrowser.prepareRuntime",false))return null;
  const exe=Services.dirsvc.get("XREExeF",Ci.nsIFile);
  const test=prefs.getBoolPref("cardbrowser.update.test",false);
  let build=Services.appinfo.appBuildID;
  if(!test){
    if(mac){
      if(exe.parent.parent.parent.leafName!=="Kivo.app")return null;
      build=await read(PathUtils.join(exe.parent.parent.path,"Resources","kivo-build"));
    }else{
      if(exe.leafName!=="Kivo.exe"||exe.parent.leafName!=="runtime")return null;
      const config=await read(PathUtils.join(exe.parent.parent.path,"update.conf"));
      build=config.split("|")[3];
    }
  }
  if(!recordRelease(prefs,build))return null;
  const origin=test||prefs.getBoolPref("cardbrowser.updates.localWebsite",false)
    ?"http://127.0.0.1:4173":"https://kivo-browser.app";
  return {label:releaseLabel(),
    url:origin+"/updates#"+installedRelease};
}

export function observeUpdates(w,show){
  // Warm the full browser UI in the launcher's disposable profile. Screenshot
  // mode skips this startup path. Do not check the pending queue recursively.
  if(Services.prefs.getBoolPref("cardbrowser.prepareRuntime",false) &&
     Cc["@mozilla.org/gfx/info;1"].getService(Ci.nsIGfxInfo).isHeadless){
    const deadline=Date.now()+12000;
    const ready=()=>{
      if(Date.now()<deadline && (!w.CardFlows?.storageReady || !w.gBrowserInit?.delayedStartupFinished ||
         w.document.getElementById("kivo-startup"))){
        w.setTimeout(ready,100);
        return;
      }
      Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
    };
    w.setTimeout(ready,300);
    return;
  }
  const exe=Services.dirsvc.get("XREExeF",Ci.nsIFile);
  const mac=Services.appinfo.OS==="Darwin";
  if(mac && (exe.parent.parent.parent.leafName!=="Kivo.app" ||
             exe.parent.parent.parent.parent.leafName!=="Applications"))return;
  if(!mac && (exe.leafName!=="Kivo.exe"||exe.parent.leafName!=="runtime"))return;
  const test=Services.prefs.getBoolPref("cardbrowser.update.test",false);
  if(!mac&&!test&&!/\\Kivo\\runtime\\Kivo\.exe$/i.test(exe.path))return;
  windows.set(w,info=>show(info,restart,()=>{dismissed=info.version;changed(info);}));
  if(current&&current.version!==dismissed)windows.get(w)(current);
  if(!timer){
    timer=Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
    timer.initWithCallback(()=>check(),test?500:15000,Ci.nsITimer.TYPE_REPEATING_SLACK);
    check();
  }
  w.addEventListener("unload",()=>{
    windows.delete(w);
    if(!windows.size){timer.cancel();timer=null;}
  },{once:true});
}

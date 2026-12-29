// Optional profile data lives inside the encrypted replica, outside workspace history.
(()=>{
  const m=window.CardFlows,{el,action}=m,p=Services.prefs;
  const key="kivo.localSync.", prefix="cardbrowser.";
  const values=new Set(["autoConnect","confirmClose","followCard","gridSnap","peek.external","peek.shift",
    "preparePan","showConnections","snap","windowWidth","zoomToFlows"]);
  const enums={"navigation.behavior":["Always open","Shortcut","Auto-hide"],"navigation.side":["Left","Right"]};
  const jsonPrefs=["settings.v1","frameTheme","fly.appearance"];
  const names=[...values,...Object.keys(enums),...jsonPrefs];
  // Use independent clocks for colors. Never expose the desktop settings
  // JSON (which includes keyboard bindings) as a mobile preference.
  const colors={
    themeAccent:["settings.v1","accent","#7AF2DB"],
    themeCanvas:["settings.v1","surface","#080E1A"],
    themeChrome:["frameTheme","base","#121B2E"]
  };
  const engines=["Google","Bing","DuckDuckGo"];
  const syncAppearance=()=>syncPrefs() && p.getBoolPref(key+"appearance",true);
  const appearanceKey=name=>jsonPrefs.includes(name)||Object.hasOwn(colors,name);
  const hex=v=>typeof v==="string" && /^#[0-9a-f]{6}$/i.test(v);
  function object(raw){
    try { const value=JSON.parse(raw); if(value && typeof value==="object" && !Array.isArray(value))return value; } catch {}
    return {};
  }
  function engineName(engine){
    return engine?.loadPath?.startsWith("[app]") && engines.includes(engine.name)?engine.name:null;
  }
  async function search(){
    if(!syncPrefs())return null;
    try {
      const {SearchService}=ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
      return engineName(await SearchService.getDefault());
    } catch { return null; }
  }
  function valid(k,v){
    if(k==="searchEngine")return engines.includes(v);
    if(Object.hasOwn(colors,k))return hex(v);
    if(v===null) return true;
    if(values.has(k)) return typeof v==="boolean";
    if(enums[k]) return enums[k].includes(v);
    if(!jsonPrefs.includes(k) || typeof v!=="string" || v.length>=65536) return false;
    try{return Object.prototype.toString.call(JSON.parse(v))==="[object Object]";}catch{return false;}
  }
  const syncPrefs=()=>p.getBoolPref(key+"settings",true);
  const firefox=()=>!!p.getStringPref("services.sync.username","") &&
    p.getBoolPref("services.sync.engine.addons",true);
  const requestedFx=()=>p.getBoolPref(key+"useFirefox",false);
  const extensions=()=>!requestedFx() && !firefox() && p.getBoolPref(key+"extensions",false);
  const fxBooks=()=>!!p.getStringPref("services.sync.username","") &&
    p.getBoolPref("services.sync.engine.bookmarks",true);
  const booksEnabled=()=>!fxBooks()&&p.getStringPref(key+"library","off")==="kivo";
  const canHistory=()=>p.getBoolPref("places.history.enabled",true)&&
    !(p.getStringPref("services.sync.username","")&&p.getBoolPref("services.sync.engine.history",true));
  // Existing Kivo Library profiles inherit the default once. Keep a later
  // provider change independent of the bookmark switch.
  const historyEnabled=()=>canHistory()&&p.getBoolPref(key+"history",booksEnabled());
  let books,bookInfo,manageBooks,visits,historyInfo;
  function preferences(state,prior,replicas,device,engine){
    if(!syncPrefs()) return null;
    const result={};
    for(const name of [...names,...Object.keys(colors),"searchEngine"]){
      if(!syncAppearance() && appearanceKey(name))continue;
      if(name==="searchEngine" && !engine)continue;
      const k=prefix+name;
      const previous=prior?.preferences?.[name];
      let best=previous;
      for(const replica of replicas){
        const candidate=replica.preferences?.[name];
        if(!candidate || !Number.isSafeInteger(candidate.n) || candidate.n<1 || candidate.n>=Number.MAX_SAFE_INTEGER ||
           typeof candidate.id!=="string" || !valid(name,candidate.v)) continue;
        if(!best || candidate.n>best.n || candidate.n===best.n && candidate.id>best.id) best=candidate;
      }
      let v=state.settings?.[k]??null;
      if(name==="searchEngine")v=engine;
      if(Object.hasOwn(colors,name)){
        const [pref,field,fallback]=colors[name];
        const raw=object(state.settings?.[prefix+pref])[field];
        v=hex(raw)?raw.toUpperCase():fallback;
        // Upgrade an existing desktop theme, including a peer's theme
        // on a fresh install, before creating a new per-color clock.
        if(!best && !previous){
          const legacy=object(result[pref]?.v)[field];
          if(hex(legacy))v=legacy.toUpperCase();
        }
      }
      if(valid(name,v) && (previous?previous.v!==v:!best && v!==null))
        best={v,n:(best?.n||0)+1,id:device};
      if(best) result[name]=best;
    }
    return result;
  }
  async function apply(settings,shared,engine){
    if(!shared || !syncPrefs()) return;
    const changed={};
    for(const [name,{v}] of Object.entries(shared)){
      const k=prefix+name;
      if(!syncAppearance() && appearanceKey(name))continue;
      if(!names.includes(name) || !valid(name,v) || (settings[k]??null)===v || p.prefIsLocked(k)) continue;
      if(v===null) p.clearUserPref(k);
      else changed[k]=v;
    }
    if(syncAppearance())for(const [name,[pref,field,fallback]] of Object.entries(colors)){
      const value=shared[name]?.v;
      if(!hex(value))continue;
      const k=prefix+pref;
      if(p.prefIsLocked(k))continue;
      const data=object(changed[k]??p.getStringPref(k,"{}"));
      if((hex(data[field])?data[field].toUpperCase():fallback)===value.toUpperCase())continue;
      data[field]=value;
      changed[k]=JSON.stringify(data);
    }
    m.importPreferences(changed);
    const requested=shared.searchEngine?.v;
    // Never install an engine, accept a URL or change an extension-provided default.
    if(engine && engines.includes(requested) && requested!==engine){
      try {
        const {SearchService}=ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
        const target=(await SearchService.getVisibleEngines()).find(e=>engineName(e)===requested);
        if(target && syncPrefs() && engineName(await SearchService.getDefault())===engine)
          await SearchService.setDefault(target,SearchService.CHANGE_REASON.UNKNOWN);
      } catch { /* An unavailable or policy-managed engine stays local. */ }
    }
    const overview=document.getElementById("fly");
    if(overview) m.applyOverviewStyle?.(overview);
  }
  const manager=()=>ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs").AddonManager;
  const validID=id=>typeof id==="string" && /^(?:\{[a-f0-9-]{36}\}|[a-z0-9._+-]+@[a-z0-9._-]+)$/i.test(id) && id.length<=255;
  async function inventory(){
    if(!extensions()) return null;
    const am=manager();
    const addons=await am.getAddonsByTypes(["extension"]);
    return addons.filter(a=>validID(a.id) && a.isSyncable && !a.isSystem && !a.isBuiltin &&
      !a.temporarilyInstalled && !a.appDisabled && !a.userDisabled && a.signedState>=am.SIGNEDSTATE_SIGNED)
      .map(a=>a.id).sort();
  }
  let panel,review,info,settings,appearance,provider,fxButton,missing=[],working=false,message="";
  async function scan(replicas){
    const offered=new Set();
    if(extensions()) for(const r of replicas) if(Array.isArray(r.extensions))
      for(const id of r.extensions) if(validID(id) && offered.size<150) offered.add(id);
    if(offered.size) for(const a of await manager().getAddonsByTypes(["extension"])) offered.delete(a.id);
    missing=[...offered];
  }
  // Gecko pauses each verified download at its permission prompt. Only release
  // the exact packages reviewed in the dialog, never a second catalog lookup.
  async function install(confirm,active){
    if(working || !extensions() || !active()) return;
    working=true;
    message="";
    paint();
    const ids=missing.slice();
    const rows=[],pending=new Set();
    const decision=Promise.withResolvers();
    const allowed=()=>!window.closed && extensions() && active();
    let dialog,all,count,submit,finished=0;
    function refresh(){
      const available=rows.filter(r=>r.ready);
      const selected=available.filter(r=>r.input.checked).length;
      const loading=finished<ids.length;
      all.disabled=loading || !available.length;
      all.checked=selected>0 && selected===available.length;
      all.indeterminate=selected>0 && selected<available.length;
      count.textContent=loading?"Checking "+finished+" of "+ids.length:
        selected+" of "+available.length+" selected"+(ids.length>available.length?" · "+(ids.length-available.length)+" unavailable":"");
      submit.disabled=loading || !selected || !allowed();
    }
    function showPackage(r,addon){
      const perm=addon.userPermissions||{};
      const hosts=perm.origins||[];
      r.title.textContent=addon.name;
      r.status.textContent="Version "+addon.version+(hosts.includes("<all_urls>")?" · Access to all websites":"");
      const details=el(r.box,"details");
      el(details,"summary","Permissions and site access");
      el(details,"p",addon.id);
      el(details,"p",[...perm.permissions||[],...hosts].join(", ")||"None listed");
      r.ready=true;
      r.input.disabled=false;
    }
    async function stage(r,listing,utils){
      if(!listing || !dialog.open || !allowed()) return;
      r.title.textContent=listing.name||r.id;
      r.status.textContent="Checking signature and permissions…";
      const job=await utils.getInstallFromSearchResult(listing);
      if(!job || !dialog.open || !allowed()) return;
      const ready=Promise.withResolvers();
      job.promptHandler=async({addon,existingAddon})=>{
        if(!dialog.open || existingAddon || addon.id!==r.id || addon.type!=="extension" ||
            addon.appDisabled || !(addon.signedState>=manager().SIGNEDSTATE_SIGNED) || !allowed())
          return Promise.reject();
        showPackage(r,addon);
        ready.resolve();
        const selected=await decision.promise;
        if(!selected.has(r.id) || !allowed() || !missing.includes(r.id) || await manager().getAddonByID(r.id))
          return Promise.reject();
      };
      pending.add(job);
      r.result=job.install().then(()=>true,()=>false).finally(()=>pending.delete(job));
      await Promise.race([ready.promise,r.result]);
    }
    async function prepare(){
      const {AddonRepository}=ChromeUtils.importESModule("resource://gre/modules/addons/AddonRepository.sys.mjs");
      const {AddonUtils}=ChromeUtils.importESModule("resource://services-sync/addonutils.sys.mjs");
      for(let i=0;i<rows.length && dialog.open;i+=20){
        const batch=rows.slice(i,i+20);
        const results=await AddonRepository.getAddonsByIDs(batch.map(r=>r.id)).catch(()=>[]);
        const queue=batch.slice();
        async function worker(){
          while(queue.length && dialog.open){
            const r=queue.shift();
            try{
              const listing=results.find(a=>a.id===r.id && a.type==="extension" &&
                a.sourceURI?.scheme==="https" && ["addons.mozilla.org","addons.mozilla.net"].includes(a.sourceURI.host) &&
                AddonUtils.canInstallAddon(a));
              await stage(r,listing,AddonUtils);
            }catch{} // An unavailable extension must not block the rest.
            if(!r.ready) r.status.textContent="Unavailable · Check Mozilla Add-ons or try again later";
            finished++;
            refresh();
          }
        }
        await Promise.all([worker(),worker(),worker()]);
      }
    }
    try{
      const response=confirm("Review extensions","Sync selected",box=>{
        dialog=box;
        box.classList.add("extension-review");
        el(box,"p","Choose which extensions to install on this profile from Mozilla Add-ons. Sign-ins and private browsing access stay local.");
        const bar=el(box,"div",null,"extension-bar");
        const label=el(bar,"label");
        all=m.checkbox(label);
        el(label,"strong","Select all");
        count=el(bar,"span");
        count.setAttribute("aria-live","polite");
        const list=el(box,"div",null,"extension-list");
        for(const id of ids){
          const box=el(list,"div",null,"extension-option");
          const line=el(box,"label");
          const input=m.checkbox(line);input.disabled=true;
          const text=el(line,"div");
          const title=el(text,"strong",id);
          const status=el(text,"span","Looking up extension…");
          rows.push({id,input,title,status,box});
          input.onchange=refresh;
        }
        all.onchange=()=>{
          for(const r of rows) if(r.ready) r.input.checked=all.checked;
          refresh();
        };
      });
      submit=dialog.querySelector(".primary");
      refresh();
      prepare().catch(()=>{count.textContent="Could not check extensions. Cancel and retry.";});
      const ok=await response;
      const selected=new Set(rows.filter(r=>ok && r.ready && r.input.checked).map(r=>r.id));
      decision.resolve(selected);
      if(!selected.size){
        for(const job of pending) try{job.cancel();}catch{}
        return;
      }
      message="Installing selected extensions…";
      paint();
      const installed=[];
      for(const r of rows) if(selected.has(r.id) && await r.result && await manager().getAddonByID(r.id)) installed.push(r.id);
      missing=missing.filter(id=>!installed.includes(id));
      message="Installed "+installed.length+" of "+selected.size+" selected."+
        (installed.length<selected.size?" Review the remaining extensions to retry.":"");
    }catch{message="Could not sync extensions. Check your connection and retry.";}
    finally{decision.resolve(new Set());working=false;paint();}
  }
  let connected=false,blocked=false,allKivo,allLocal;
  function paint(){
    if(!panel) return;
    m.setDialogSelection(books, fxBooks()?"firefox":p.getStringPref(key+"library","off"));
    books.disabled=working||blocked;
    books.querySelector('[value="kivo"]').disabled=!connected||fxBooks();
    manageBooks.hidden=books.value!=="firefox";
    bookInfo.textContent=fxBooks()?"Firefox Sync manages bookmarks. Turn off Bookmarks there before choosing Kivo.":
      books.value==="firefox"?"Enable Bookmarks in Firefox Sync. Kivo Library details stay local.":
      booksEnabled()?"Bookmarks and Read Later sync by container. Saved flows and routing rules sync across the profile. Local-only destinations stay on this device.":
      connected?"Choose Kivo Sync to review your Library before merging.":"Unlock folder sync to review and share your Library.";
    m.setDialogSelection(visits,historyEnabled()?"kivo":"off");
    visits.disabled=working||blocked||!canHistory();
    visits.querySelector('[value="kivo"]').disabled=!connected;
    historyInfo.textContent=canHistory()?"Sync the latest visit to each web address. Clearing history also clears synced visits on other devices.":
      "Enable browsing history and turn off Firefox history sync to use Kivo.";
    m.setDialogSelection(settings, syncPrefs()?"kivo":"off");
    m.setDialogSelection(provider, firefox()||requestedFx()?"firefox":extensions()?"kivo":"off");
    m.setDialogSelection(appearance,syncAppearance()?"kivo":"off");
    appearance.disabled=working||blocked||!syncPrefs();
    settings.disabled=provider.disabled=working||blocked;
    const locked=working||blocked||fxBooks()||firefox();
    allKivo.disabled=locked||!connected||[settings,appearance,books,provider,visits].every(s=>s.value==="kivo"||s.disabled);
    allLocal.disabled=locked||[settings,appearance,books,provider,visits].every(s=>s.value==="off");
    fxButton.hidden=!firefox() && !requestedFx();
    review.hidden=!extensions()||!connected||!missing.length;
    review.disabled=working||blocked;
    review.textContent="Review extensions ("+missing.length+")";
    info.textContent=firefox()?"Firefox Sync manages extensions. Turn off Add-ons there to use Kivo.":
      requestedFx()?"Finish enabling Add-ons in Firefox Sync. Kivo extension sync is off.":
      message || (extensions()?connected?missing.length?"Review new extensions before installing them.":"No new extensions to review.":"Unlock sync to check for extensions.":
      "Enable Kivo Sync on both profiles to share enabled extension IDs. Sign-ins, settings and removals stay local.");
  }
  function setup(section,confirm,sync,active){
    panel=el(section,"div",null,"sync-providers");
    el(panel,"h3","Sync providers");
    el(panel,"small","Kivo Sync shares changes through your encrypted vault. Local only keeps them on this profile.");
    async function setAll(on,guide=false,choices={books:on,history:on,other:on}){
      if(working||blocked||fxBooks()||firefox())return;
      // Don't change the other providers if the Library review is canceled.
      if(on && (!active() || (choices.books && !booksEnabled() && !await m.folderSync.enableLibrary(guide))))return;
      if(fxBooks()||firefox()||(on&&!active())){paint();return;}
      if(!choices.books)p.setStringPref(key+"library","off");
      p.setBoolPref(key+"history",choices.history&&canHistory());
      p.setBoolPref(key+"settings",choices.other);
      if(!guide)p.setBoolPref(key+"appearance",on);
      p.setBoolPref(key+"useFirefox",false);
      p.setBoolPref(key+"extensions",choices.other);
      message="";
      paint();
      if(active() && await sync() && guide && missing.length && active())await install(confirm,active);
    }
    m.syncOptions.finishSetup=choices=>setAll(true,true,choices);
    const bulk=el(panel,"div",null,"sync-bulk");
    allKivo=action(bulk,"Use Kivo Sync for all",()=>setAll(true));
    allLocal=action(bulk,"Keep all local",()=>setAll(false));
    const select = (title, id, options) =>
      m.dialogField(panel, "sync-provider-" + id, title, Object.entries(options));
    settings=select("Kivo settings","settings",{kivo:"Kivo Sync",off:"Local only"});
    el(panel,"small","Canvas controls, sidebar behavior and supported search engines. Desktop shortcuts stay between desktops.");
    appearance=select("Appearance","appearance",{kivo:"Kivo Sync",off:"Local only"});
    el(panel,"small","Default accent, canvas and sidebar colors. Workspace and Flow accents travel with the workspace.");
    appearance.onchange=()=>{
      p.setBoolPref(key+"appearance",appearance.value==="kivo");
      if(active())sync();
      paint();
    };
    const openFx=()=>window.openPreferences("paneSync");
    books=select("Bookmarks & Library","bookmarks",{off:"Local only",kivo:"Kivo Sync",firefox:"Firefox Sync…"});
    bookInfo=el(panel,"small");
    el(panel,"small","Workspaces using the same container share its Library, including local-only workspaces. Turning a category off leaves existing copies in place.");
    visits=select("Browsing history","history",{off:"Local only",kivo:"Kivo Sync"});
    historyInfo=el(panel,"small");
    visits.onchange=()=>{
      p.setBoolPref(key+"history",visits.value==="kivo"&&canHistory());
      if(active())sync();
      paint();
    };
    manageBooks=action(panel,"Manage Firefox bookmarks sync",openFx);
    books.onchange=async()=>{
      const choice=books.value;
      if(!p.prefHasUserValue(key+"history"))p.setBoolPref(key+"history",historyEnabled());
      if(choice==="kivo"&&!fxBooks()){
        if(!active()){paint();return;}
        await m.folderSync.enableLibrary();
      }else{
        p.setStringPref(key+"library",choice==="firefox"?"firefox":"off");
        if(choice==="firefox"||fxBooks())openFx();
        if(active())sync();
      }
      paint();
    };
    provider=select("Extensions","extensions",{off:"Local only",kivo:"Kivo Sync",firefox:"Firefox Sync…"});
    info=el(panel,"small");
    fxButton=action(panel,"Manage Firefox Sync",openFx);
    review=action(panel,"Review extensions",()=>install(confirm,active));
    review.id="sync-review-extensions";
    settings.onchange=()=>{
      p.setBoolPref(key+"settings",settings.value==="kivo");
      if(active()) sync();
      paint();
    };
    provider.onchange=()=>{
      const choice=provider.value;
      message="";
      if(!firefox()){
        p.setBoolPref(key+"useFirefox",choice==="firefox");
        p.setBoolPref(key+"extensions",choice==="kivo");
        if(active()) sync();
      }
      if(choice==="firefox" || firefox()) openFx();
      paint();
    };
    paint();
  }
  m.syncOptions={setup,apply,preferences,search,inventory,scan,
    render(on,busy){connected=on;blocked=busy;paint();},
    booksEnabled,fxBooks,extensionsEnabled:extensions,historyEnabled,canHistory,
    defaults:()=>({books:p.getStringPref(key+"library","kivo")==="kivo",history:canHistory()&&p.getBoolPref(key+"history",true),
      other:syncPrefs()&&p.getBoolPref(key+"extensions",true)}),
    canIncludeAll:()=>!fxBooks()&&!firefox()&&!requestedFx()&&!(booksEnabled()&&syncPrefs()&&extensions()),
    enabled:()=>[syncPrefs(),extensions(),booksEnabled(),fxBooks(),historyEnabled(),syncAppearance()]};
})();

// Optional profile data lives inside the encrypted replica, outside workspace history.
(()=>{
  const m=window.CardFlows,{el,action}=m,p=Services.prefs;
  const key="kivo.localSync.", prefix="cardbrowser.";
  const values=new Set(["autoConnect","confirmClose","followCard","gridSnap","peek.external","peek.shift",
    "preparePan","showConnections","snap","windowWidth","zoomToFlows"]);
  const enums={"navigation.behavior":["Always open","Shortcut","Auto-hide"],"navigation.side":["Left","Right"]};
  const jsonPrefs=["settings.v1","frameTheme","fly.appearance"];
  const names=[...values,...Object.keys(enums),...jsonPrefs];
  function valid(k,v){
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
  function preferences(state,prior,replicas,device){
    if(!syncPrefs()) return null;
    const result={};
    for(const name of names){
      const k=prefix+name;
      const previous=prior?.preferences?.[name];
      let best=previous;
      for(const replica of replicas){
        const candidate=replica.preferences?.[name];
        if(!candidate || !Number.isSafeInteger(candidate.n) || candidate.n<1 ||
           typeof candidate.id!=="string" || !valid(name,candidate.v)) continue;
        if(!best || candidate.n>best.n || candidate.n===best.n && candidate.id>best.id) best=candidate;
      }
      const v=state.settings?.[k]??null;
      if(valid(name,v) && (previous?previous.v!==v:!best && v!==null))
        best={v,n:(best?.n||0)+1,id:device};
      if(best) result[name]=best;
    }
    return result;
  }
  function apply(settings,shared){
    if(!shared || !syncPrefs()) return;
    const changed={};
    for(const [name,{v}] of Object.entries(shared)){
      const k=prefix+name;
      if(!names.includes(name) || !valid(name,v) || (settings[k]??null)===v || p.prefIsLocked(k)) continue;
      if(v===null) p.clearUserPref(k);
      else changed[k]=v;
    }
    m.importPreferences(changed);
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
  let panel,review,info,settings,provider,fxButton,missing=[],working=false,message="";
  async function scan(replicas){
    const offered=new Set();
    if(extensions()) for(const r of replicas) if(Array.isArray(r.extensions))
      for(const id of r.extensions) if(validID(id) && offered.size<150) offered.add(id);
    if(offered.size) for(const a of await manager().getAddonsByTypes(["extension"])) offered.delete(a.id);
    missing=[...offered];
  }
  async function install(confirm,active){
    if(working || !extensions() || !active()) return;
    working=true;
    message="Checking Mozilla Add-ons…";
    paint();
    try{
      const {AddonRepository}=ChromeUtils.importESModule("resource://gre/modules/addons/AddonRepository.sys.mjs");
      const {AddonUtils}=ChromeUtils.importESModule("resource://services-sync/addonutils.sys.mjs");
      const results=await AddonRepository.getAddonsByIDs(missing.slice(0,20));
      const approved=results.filter(a=>missing.includes(a.id) && a.type==="extension" &&
        a.sourceURI?.scheme==="https" && ["addons.mozilla.org","addons.mozilla.net"].includes(a.sourceURI.host) &&
        AddonUtils.canInstallAddon(a));
      if(!approved.length){message="No compatible listings found on Mozilla Add-ons. Try again later.";return;}
      message="";
      const tasks=[];
      for(const a of approved){
        if(!active() || !extensions()) return;
        const job=await AddonUtils.getInstallFromSearchResult(a);
        if(!job) continue;
        job.promptHandler=async({addon,existingAddon})=>{
          if(existingAddon || addon.id!==a.id || addon.type!=="extension" || addon.appDisabled ||
              !(addon.signedState>=manager().SIGNEDSTATE_SIGNED) || !extensions() || !active())
            throw Error("Extension unavailable");
          const perm=addon.userPermissions||{};
          if(!await confirm("Install "+addon.name+"?","Install extension",dialog=>{
            el(dialog,"p","Mozilla Add-ons · "+addon.version+" · "+addon.id);
            el(dialog,"p",addon.description||"");
            el(dialog,"h3","Required permissions and site access");
            el(dialog,"p",[...perm.permissions||[],...perm.origins||[]].join(", ")||"None listed");
            el(dialog,"small","Extension sign-ins and private browsing permissions stay on this device.");
          }) || !active() || !extensions()) throw Error("Canceled");
        };
        if(await manager().getAddonByID(a.id)) continue;
        await job.install().catch(()=>{});
        if(await manager().getAddonByID(a.id)) tasks.push(a.id);
      }
      missing=missing.filter(id=>!tasks.includes(id));
      message=tasks.length?"Installed "+tasks.length+" extension(s).":"No extensions installed. Retry or install directly from Mozilla Add-ons.";
    }catch(e){message="Could not check or install extensions. Check your connection and retry.";}
    finally{working=false;paint();}
  }
  let connected=false,blocked=false;
  function paint(){
    if(!panel) return;
    settings.value=syncPrefs()?"kivo":"off";
    provider.value=firefox()||requestedFx()?"firefox":extensions()?"kivo":"off";
    settings.disabled=provider.disabled=working||blocked;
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
    const select=(title,id,options)=>{
      const row=el(panel,"label",null,"sync-row");
      el(row,"span",title);
      const box=el(row,"select");
      box.id="sync-provider-"+id;
      for(const [k,v] of Object.entries(options)) el(box,"option",v).value=k;
      return box;
    };
    settings=select("Kivo settings","settings",{kivo:"Kivo Sync",off:"This device"});
    el(panel,"small","Sidebar behavior and edge, appearance, shortcuts and canvas controls. Window sizes, sleep, startup, Trash and backups stay local.");
    provider=select("Extensions","extensions",{off:"This device",kivo:"Kivo Sync",firefox:"Firefox Sync…"});
    info=el(panel,"small");
    const openFx=()=>window.openPreferences("paneSync");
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
  m.syncOptions={setup,apply,preferences,inventory,scan,
    render(on,busy){connected=on;blocked=busy;paint();},
    enabled:()=>[syncPrefs(),extensions()]};
})();

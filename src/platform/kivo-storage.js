// Adapt the live Firefox tabs in this window to Kivo's shared profile model.
(() => {
  const {SessionStore:ss}=ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const {KivoStore:db}=ChromeUtils.importESModule("chrome://browser/content/KivoStore.sys.mjs");
  const m=window.CardFlows, h=m.storageHooks;
  const keys={notes:"kivo-markdown-notes-v1",history:"cardbrowser-actions-v1",bends:"kivo-connection-bends-v1"};
  const identityKey="cardbrowser-page-id";
  const latest=new WeakMap(), seen=new WeakMap();
  let connected=false,queued=false,last="",placeholder;
  const allTabs=()=>m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs));
  const url=t=>(m.floatBrowser?.(t)??t.linkedBrowser)?.currentURI?.spec||"about:blank";
  const blank=s=>["about:blank","about:newtab","about:home"].includes(s);
  const prefs=Services.prefs;
  const portable=/^cardbrowser\.(?:autoConnect|cardsWidth|confirmClose|fly\.appearance|followCard|frameTheme|gridSnap|keepPinnedAwake|navigation\.(?:behavior|side)|peek\.(?:external|shift)|preparePan|settings\.v1|showConnections|sleepMinutes|snap|snapshotCount|startup|windowWidth|zoomToFlows)$/;
  m.importPreferences=values=>{
    for(const [k,v] of Object.entries(values)) {
      if(!portable.test(k)) continue;
      if(typeof v==="boolean") prefs.setBoolPref(k,v);
      else if(Number.isSafeInteger(v) && v>=0 && v<100000) prefs.setIntPref(k,v);
      else if(typeof v==="string" && v.length<65536) prefs.setStringPref(k,v);
    }
  };
  function settings() {
    const result={};
    for(const k of prefs.getChildList("cardbrowser.")) {
      if (!prefs.prefHasUserValue(k) || !portable.test(k)) continue;
      const type=prefs.getPrefType(k);
      result[k]=type===prefs.PREF_BOOL?prefs.getBoolPref(k):type===prefs.PREF_INT?prefs.getIntPref(k):prefs.getStringPref(k);
    }
    return result;
  }
  // Local browsing and a card's shared start page have independent lifetimes.
  // Never turn an arbitrary synced string into a privileged browser navigation.
  function portableURL(value){
    if(typeof value!=="string" || value.length>16384 || !/^https?:\/\//i.test(value)) return false;
    try{
      const u=new URL(value);
      if(u.username || u.password) return false;
      const path=decodeURIComponent(u.pathname+u.hash.split("?")[0]);
      if(/(?:^|[/#])(?:oauth2?|authorize|sso|saml|auth|callback|magic[-_]link|reset[-_]password|password[-_]reset|verify[-_]email)(?:[/#]|$)/i.test(path)) return false;
      return !/(?:^|[?&#;/])(?:[\w.-]*(?:token|secret|password|signature|credential|assertion|sessionid|apikey|api_key|ticket)|code|state|key|sig|auth|session|samlresponse|samlrequest|jwt|otp|pin|passwd|pwd|client_id|redirect_uri)=/i.test(decodeURIComponent(u.search+u.hash+u.pathname));
    }catch{return false;}
  }
  m.portableURL=portableURL;
  function destination(address,title){
    return portableURL(address)?{url:address,title:title||address}:null;
  }
  m.cardHome=t=>latest.get(t)?.home||destination(url(t),t.label);
  m.keepReceived=t=>{
    if(!t?.kivoReceived||t.closing||!m.find(t))return;
    const browser=t.linkedBrowser;
    delete t.kivoReceived;
    delete browser.kivoReceived;
    if(!m.context(t)){
      browser.removeAttribute("disableglobalhistory");
      if(browser.browsingContext)browser.browsingContext.useGlobalHistory=true;
    }
    recordLocation(t,browser.currentURI);
    m.save();m.refreshSidebar();m.redrawBoard();m.storageChanged();
  };
  m.setCardHome=t=>{
    const home=destination(url(t),t.label);
    if(!home || !connected || !m.find(t)) return;
    const p=latest.get(t)||{...home,visitedAt:0};
    latest.set(t,{...p,home:{...home,chosen:true}});
    m.storageChanged();
  };
  m.openDestination=(t,address,newCard=false)=>{
    if(!portableURL(address) || !m.find(t) || t.closing) return;
    const userContextId=t.userContextId||0;
    const triggeringPrincipal=Services.scriptSecurityManager.createNullPrincipal({userContextId});
    if(newCard){
      const flow=m.find(t);
      const created=gBrowser.addTab(address,{userContextId,triggeringPrincipal,inBackground:true});
      if(m.find(created)!==flow) m.moveCard(created,flow);
      m.jumpCard(created);
    }else{
      m.jumpCard(t);
      t.linkedBrowser.loadURI(Services.io.newURI(address),{triggeringPrincipal});
    }
  };
  // Only sync small embedded raster icons. Never fetch a remote favicon on wake or import.
  m.safeIcon=value=>typeof value==="string" && value.length<=32768 &&
    /^data:image\/(?:png|jpeg|webp|gif|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/]+=*$/i.test(value);
  const iconCache=new WeakMap();
  const placeholderIcon=src=>!src || /^chrome:\/\/global\/skin\/icons\/(?:info|defaultFavicon)\.svg$/.test(src);
  async function smallIcon(src){
    if(m.safeIcon(src)) return src;
    // Decode locally as an image only. Never put SVG markup in the document or vault.
    if(!src || src.length>1048576 || !/^data:image\/(?:svg\+xml|png|jpeg|webp|gif|x-icon|vnd\.microsoft\.icon)[;,]/i.test(src)) return;
    const image=new Image(32,32);
    image.src=src;
    await image.decode();
    const canvas=document.createElementNS("http://www.w3.org/1999/xhtml","canvas");
    canvas.width=canvas.height=32;
    canvas.getContext("2d").drawImage(image,0,0,32,32);
    const png=canvas.toDataURL();
    if(m.safeIcon(png)) return png;
  }
  async function cachedIcon(t,address,image){
    if(!portableURL(address)) return;
    const entry={address,image};
    iconCache.set(t,entry);
    try{
      const embedded=image && (image.startsWith("data:")?image:gBrowser.getIcon(t));
      let src=await smallIcon(embedded);
      if(!src && t.hasAttribute("pending")){
        const {PlacesUtils}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
        const root=new URL(address).origin+"/";
        for(const page of new Set([address,root])){
          const icon=await PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(page),32);
          src=await smallIcon(icon?.dataURI?.spec);
          if(src) break;
        }
      }
      if(!src || window.closed || !t.isConnected || iconCache.get(t)!==entry ||
          latest.get(t)?.url!==address || t.getAttribute("image")!==image) return;
      entry.src=src;
      if(placeholderIcon(image) && t.hasAttribute("pending")) gBrowser.setIcon(t,src);
      m.storageChanged();
    }catch{} // Never fetch an icon from the site.
  }
  function page(t) {
    const g=m.group(t), current=url(t);
    if(!seen.has(t)) seen.set(t,current);
    if(!latest.has(t)) latest.set(t,{url:current,title:t.label||current,
      home:destination(current,t.label),visitedAt:connected?Date.now():0});
    const image=t.getAttribute("image"),address=latest.get(t).url;
    let icon=m.safeIcon(image)?image:undefined;
    if(connected && !icon && (image || t.hasAttribute("pending"))){
      const cached=iconCache.get(t);
      if(cached?.address===address && cached.image===image) icon=cached.src;
      else cachedIcon(t,address,image);
    }
    return {id:m.identity(t),...latest.get(t),icon,alias:m.aliases.get(t),
      context:t.userContextId||0,containerOverride:m.explicitContext(t)||undefined,xy:m.coordinates.get(t),links:m.links.get(t),
      width:m.widths.get(t),height:m.heights.get(t),
      group:g?[g.id,g.name,g.width,g.weights?.get(t),g.height]:null,
      pinSlot:h.pinSlots.get(t),pin:h.pins.has(t)?[...h.pins].indexOf(t)+1:0,favorite:h.favorites.has(t)};
  }
  // The editor already serializes the notes for SessionStore. Reuse only
  // JSON generated here, never splice raw restored window data into a save.
  let savedNotes;
  m.saveNotes=notes=>{
    const raw=JSON.stringify(notes);
    ss.setCustomWindowValue(window,keys.notes,raw);
    savedNotes=raw;
    m.storageChanged();
  };
  function workspaceDefault(w) {
    const id=prefs.getStringPref("cardbrowser.defaultFlow."+w.id,"");
    return w.flows.some(f=>f.id===id)?id:undefined;
  }
  function captureCore() {
    const spaces=m.spaces.map(w=>({
      id:w.id,name:w.name,defaultFlow:workspaceDefault(w),context:w.context,free:w.free,canvasBasis:w.canvasBasis,accent:w.accent,surface:w.surface,quickAccess:w.quickAccess,localOnly:w.localOnly,
      splitViews:m.splitRecords(w),
      flows:w.flows.map(f=>({id:f.id,name:f.name,unassigned:f.unassigned,context:f.context,accent:f.accent,layout:f.layout,cardGroups:f.cardGroups,
        pages:f.tabs.filter(t=>!t.closing && !t.kivoTemporary && !t.kivoReceived && t!==placeholder).map(page)}))
    }));
    const state={version:1,spaces,settings:settings()};
    for(const [k,key] of Object.entries(keys)){
      if(k!=="notes")state[k]=JSON.parse(ss.getCustomWindowValue(window,key)||"[]");
    }
    return state;
  }
  function encodeWorkspace(){
    const raw=ss.getCustomWindowValue(window,keys.notes)||"[]";
    if(raw!==savedNotes)savedNotes=JSON.stringify(JSON.parse(raw));
    const core=JSON.stringify(captureCore());
    return core.slice(0,-1)+',"notes":'+savedNotes+'}';
  }
  function fail(error) {
    console.error("Kivo workspace",error);
    m.storageError=String(error);
    document.documentElement.setAttribute("kivo-storage-error","true");
    m.picker.title="Workspace storage needs attention. Open Settings → Backups.";
  }
  function write() {
    queued=false;
    if(!connected || window.closed || m.applyingStorage || window.gBrowser?.closing) return;
    try {
      const encoded=encodeWorkspace();
      if (encoded===last) return;
      db.update(receive,encoded);
      last=encoded;
    } catch(error) {fail(error);}
  }
  m.storageChanged=()=>{
    if(!connected || queued || m.applyingStorage) return;
    queued=true;
    queueMicrotask(write);
  };
  function lazy(p) {
    const ctx=m.validContext(p.context);
    // Never open imported URLs with a system principal.
    const safe=/^(https?:\/\/|about:(?:blank|newtab|home|reader|preferences|addons)(?:[?#]|$))/i.test(p.url);
    const t=gBrowser.addTab(safe?p.url:"about:blank",{
      triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({userContextId:ctx}),
      userContextId:ctx,createLazyBrowser:true,lazyTabTitle:p.title,skipAnimation:true,inBackground:true});
    ss.setCustomTabValue(t,identityKey,p.id);
    ss.setCustomTabValue(t,"cardbrowser-asleep","1");
    return t;
  }
  m.restoreClosedPage=p=>{
    const t=lazy({...p,id:p.layout.id});
    m.restoreClosedLayout(t,p.layout);
  };
  function apply(state,first,remote) {
    const oldSpaces=new Map(m.spaces.map(w=>[w.id,w]));
    const oldFlows=new Map(m.spaces.flatMap(w=>w.flows.map(f=>[f.id,f])));
    // Keep session-only Received tabs alive when another device updates the model.
    const ephemeral=allTabs().filter(t=>t.kivoReceived&&!t.closing).map(t=>[t,m.find(t)]);
    const tabs=new Map(allTabs().filter(t=>!t.kivoReceived).map(t=>[m.identity(t),t]));
    const pinned=[], prior=m.activeSpace();
    let replacement;
    const next=state.spaces.map(w=>{
      const space=oldSpaces.get(w.id)??{};
      const flows=w.flows.map(f=>{
        const flow=oldFlows.get(f.id)??{};
        const groups=new Map();
        const pages=f.pages.map(p=>{
          const old=tabs.get(p.id);
          // Firefox fixes the container at creation. A reviewed change needs
          // a fresh browser and principal, never the old navigation stack.
          const priorPage=latest.get(old);
          const initialize=remote && old && (m.context(old)!==(p.context??0) ||
            old.hasAttribute("pending") && priorPage?.visitedAt===null &&
            priorPage.url==="about:blank" && portableURL(p.url));
          const t=initialize?lazy(p):old??lazy(p);
          if(!initialize) tabs.delete(p.id);
          else if(old.selected) replacement=t;
          if(t.hasAttribute("pending") && placeholderIcon(t.getAttribute("image")) && m.safeIcon(p.icon))
            gBrowser.setIcon(t,p.icon);
          // A first-run URL can finish loading while the database is staged.
          const live=url(t);
          if(first && seen.has(t) && !blank(live) && (blank(p.url) || seen.get(t)!==live)) {
            latest.set(t,{url:live,title:t.label||live,home:p.home||destination(live,t.label),visitedAt:p.visitedAt??0});
          } else latest.set(t,{url:p.url,title:p.title,home:p.home||destination(p.url,p.title),
            visitedAt:p.visitedAt===undefined?0:p.visitedAt});
          if(first && t.hasAttribute("pending") && !m.safeIcon(t.getAttribute("image")))
            cachedIcon(t,p.url,t.getAttribute("image"));
          if(!old || first || initialize) seen.set(t,t.hasAttribute("pending")?p.url:latest.get(t).url);
          if(typeof p.alias==="string"&&p.alias.trim())m.aliases.set(t,p.alias.slice(0,160));
          else m.aliases.delete(t);
          for(const [map,v] of [[m.links,p.links],[m.coordinates,p.xy],[m.widths,p.width],[m.heights,p.height]]) {
            if(v!=null) map.set(t,v); else map.delete(t);
          }
          m.setExplicitContext(t,p.containerOverride===true);
          if(!p.pin && p.pinSlot) h.pinSlots.set(t,p.pinSlot); else h.pinSlots.delete(t);
          if(p.pin) pinned.push([p.pin,t]);
          else ss.deleteCustomTabValue(t,"cardbrowser-essential");
          if(p.favorite) h.favorites.add(t); else h.favorites.delete(t);
          if(p.favorite) ss.setCustomTabValue(t,"cardbrowser-favorite","1");
          else ss.deleteCustomTabValue(t,"cardbrowser-favorite");
          const active=m.group(t)?.active===t;
          h.groups.delete(t);
          if(p.group) {
            const [id,name,width,weight,height]=p.group;
            if(!groups.has(id)) groups.set(id,{id,name,width,height,pages:[],active:t,weights:new Map()});
            const g=groups.get(id);
            if(active || t.selected) g.active=t;
            g.pages.push(t);
            g.weights.set(t,weight??1);
            h.groups.set(t,g);
            if(t.hasAttribute("pending")) m.sleepingPane.add(t);
          }
          return t;
        });
        const {pages:unused,...props}=f;
        if(!pages.includes(flow.last)) flow.last=undefined;
        delete flow.context;
        delete flow.accent;
        delete flow.layout;
        return Object.assign(flow,props,{tabs:pages,cardGroups:m.cardGroups.load(f.cardGroups)});
      });
      delete space.context;
      delete space.accent;
      // Existing profiles can have a local default predating the workspace field.
      // Only accept a target that belongs to this workspace.
      const defaultKey="cardbrowser.defaultFlow."+w.id;
      if (flows.some(f=>f.id===w.defaultFlow)) {
        if(prefs.getStringPref(defaultKey,"")!==w.defaultFlow) prefs.setStringPref(defaultKey,w.defaultFlow);
      } else if (!first && prefs.prefHasUserValue(defaultKey)) {
        prefs.clearUserPref(defaultKey);
      }
      delete space.defaultFlow;
      delete space.surface;
      delete space.canvasBasis;
      delete space.quickAccess;
      delete space.splitViews;
      return Object.assign(space,w,{flows});
    });
    for(const [t,previous] of ephemeral){
      const target=next.flatMap(w=>w.flows).find(f=>f.id===previous.id)??next[0]?.flows[0];
      if(target)target.tabs.push(t);
    }
    m.spaces.splice(0,m.spaces.length,...next);
    h.setPinOrder(pinned.sort((a,b)=>a[0]-b[0]).map(x=>x[1]));
    if(replacement)gBrowser.selectedTab=replacement;
    h.useWorkspace(m.owner(m.find(gBrowser.selectedTab))??(next.includes(prior)?prior:next[0]));
    // Keep the local blank startup tab out of the shared collection. Firefox
    // needs a selected browser while all the real cards are lazy.
    if(first && tabs.size===1 && tabs.has(m.identity(gBrowser.selectedTab)) && blank(url(gBrowser.selectedTab))) {
      placeholder=gBrowser.selectedTab;
      tabs.clear();
    }
    if(tabs.size && first) {
      const w=m.makeSpace("Recovered tabs"), f=m.make("Recovered");
      w.localOnly=true;
      w.flows.push(f);
      f.tabs.push(...tabs.values());
      m.spaces.push(w);
      if(f.tabs.includes(gBrowser.selectedTab)) h.useWorkspace(w);
    } else {
      for(const t of tabs.values()) {
        if(!t.isConnected || t.closing) continue;
        if(t.selected && gBrowser.tabs.length===1) placeholder=gBrowser.addTrustedTab("about:newtab",{skipAnimation:true});
        gBrowser.removeTab(t,{animate:false,skipSessionStore:true});
        // A beforeunload veto must not leave a live page orphaned.
        if(t.isConnected && !t.closing) {
          if(remote && allTabs().some(other=>m.identity(other)===m.identity(t)))
            ss.setCustomTabValue(t,identityKey,crypto.randomUUID());
          m.current().tabs.push(t);
          m.reportRetained=true;
        }
      }
    }
    h.ready(true);
    for(const [k,key] of Object.entries(keys)) {
      const raw=JSON.stringify(state[k]);
      if(ss.getCustomWindowValue(window,key)===raw) continue;
      ss.setCustomWindowValue(window,key,raw);
      if(k==="notes") m.receiveNotes(state[k]);
      if(k==="history") m.receiveHistory(state[k]);
      if(k==="bends") m.receiveRoutes(state[k]);
    }
    return !!m.reportRetained;
  }
  function receive(raw,first=false,remote=false) {
    if(window.closed) return;
    m.applyingStorage=true;
    h.ready(false);
    let extra;
    try {
      extra=apply(JSON.parse(raw),first,remote);
    } catch(error) {fail(error);throw error;}
    finally {h.ready(true);m.applyingStorage=false;}
    last=first || extra?"":encodeWorkspace();
    m.reportRetained=false;
    // CardFlowsChanged invalidates the sidebar tree after in-place tab changes.
    // Rebuilding pins first can traverse a removed child and abort the repaint.
    m.save();
    m.renderPins();
    m.refreshOverview?.();
    m.redrawBoard();
    if(placeholder && allTabs().length) requestAnimationFrame(()=>{if(placeholder) m.openOverview();});
  }
  const progress={onLocationChange(browser,web,request,uri) {
    if(!connected || m.applyingStorage || !web?.isTopLevel || !uri?.spec) return;
    const t=gBrowser.getTabForBrowser(browser);
    if(!t || t.kivoTemporary || t.kivoReceived || t.hasAttribute("pending")) return;
    if(m.floatBrowser?.(t))return;
    if(t===placeholder && !blank(uri.spec)) {
      placeholder=null;
      m.insert(t,m.current());
    }
    recordLocation(t,uri);
  }};
  function recordLocation(t,uri){
    if(!m.find(t) || seen.get(t)===uri.spec) return;
    seen.set(t,uri.spec);
    const previous=latest.get(t);
    if(blank(uri.spec) && t.hasAttribute("busy") && previous && !blank(previous.url)) return;
    const same=previous?.url===uri.spec;
    latest.set(t,{url:uri.spec,title:same?previous.title:uri.spec,
      home:previous?.home||destination(uri.spec),visitedAt:same?previous.visitedAt:Date.now()});
    m.storageChanged();
  }
  m.recordFloatLocation=(t,browser)=>{
    if(!connected||m.applyingStorage||!t.isConnected||t.closing||!browser?.currentURI)return;
    const uri=browser.currentURI;
    if(!uri.schemeIs("http")&&!uri.schemeIs("https"))return;
    recordLocation(t,uri);
    const p=latest.get(t);
    if(p?.url===uri.spec && browser.contentTitle && p.title!==browser.contentTitle){
      p.title=browser.contentTitle;
      m.storageChanged();
    }
  };
  gBrowser.tabContainer.addEventListener("TabAttrModified",e=>{
    if(!connected || m.applyingStorage || !e.detail.changed.some(k=>k==="label" || k==="image")) return;
    const t=e.target, p=latest.get(t);
    if(m.floatBrowser?.(t))return;
    if(e.detail.changed.includes("image")) m.storageChanged();
    if(p && !t.hasAttribute("pending") && p.url===url(t) && t.label) {
      p.title=t.label;
      m.storageChanged();
    }
  });
  gBrowser.tabContainer.addEventListener("TabSelect",()=>{
    if(!placeholder || m.applyingStorage || placeholder.selected) return;
    const t=placeholder;
    placeholder=null;
    if(t.isConnected && blank(url(t))) gBrowser.removeTab(t,{animate:false,skipSessionStore:true});
  });
  // SessionStore supplies a provisional workspace. While the startup cover
  // is up, wait for receive() to reconcile it and schedule the first draw.
  m.waitingForStorage=()=>!m.storageReady && !!document.getElementById("kivo-startup");
  m.startStorage=async()=>{
    try {
      performance.mark("kivo-storage-start");
      m.legacyState=captureCore();
      m.legacyState.notes=JSON.parse(ss.getCustomWindowValue(window,keys.notes)||"[]");
      m.loadClosedRecords(m.legacyState.history);
      const raw=await db.connect(m.legacyState,receive);
      performance.mark("kivo-storage-connected");
      if(window.closed) {db.disconnect(receive);return;}
      connected=true;
      receive(raw,true);
      // Only windows that joined the profile database are interchangeable views.
      ss.setCustomWindowValue(window,"kivo-shared-view","1");
      m.storageReady=true;
      m.refreshSidebar?.();
      performance.mark("kivo-storage-ready");
      if(window.kivoOpenExternal)m.library.openStartupLinks();
      window.setTimeout(()=>m.folderSync?.start(),0);
      m.collectTrash?.();
      gBrowser.addTabsProgressListener(progress);
      prefs.addObserver("cardbrowser.",m.storageChanged);
    } catch(error) {fail(error);}
    finally {delete m.legacyState;}
  };
  m.database=db;
  window.addEventListener("unload",()=>{
    db.disconnect(receive);
    if(connected) {
      connected=false;
      prefs.removeObserver("cardbrowser.",m.storageChanged);
      gBrowser.removeTabsProgressListener(progress);
    }
  },{once:true});
})();

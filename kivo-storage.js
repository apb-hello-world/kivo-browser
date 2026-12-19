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
  const url=t=>t.linkedBrowser?.currentURI?.spec||"about:blank";
  const blank=s=>["about:blank","about:newtab","about:home"].includes(s);
  const prefs=Services.prefs;
  const portable=/^cardbrowser\.(?:autoConnect|cardsWidth|confirmClose|fly\.appearance|followCard|frameTheme|gridSnap|navigation\.(?:behavior|side)|peek\.(?:external|shift)|preparePan|settings\.v1|showConnections|sleepMinutes|snap|snapshotCount|startup|windowWidth|zoomToFlows)$/;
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
  function page(t) {
    const g=m.group(t), current=url(t);
    if(!seen.has(t)) seen.set(t,current);
    return {id:m.identity(t),...(latest.get(t)??{url:current,title:t.label||current}),
      context:t.userContextId||0,xy:m.coordinates.get(t),links:m.links.get(t),
      width:m.widths.get(t),height:m.heights.get(t),
      group:g?[g.id,g.name,g.width,g.weights?.get(t),g.height]:null,
      pin:h.pins.has(t)?[...h.pins].indexOf(t)+1:0,favorite:h.favorites.has(t)};
  }
  function capture() {
    const spaces=m.spaces.map(w=>({
      id:w.id,name:w.name,context:w.context,free:w.free,canvasBasis:w.canvasBasis,accent:w.accent,surface:w.surface,localOnly:w.localOnly,
      flows:w.flows.map(f=>({id:f.id,name:f.name,unassigned:f.unassigned,context:f.context,accent:f.accent,layout:f.layout,
        pages:f.tabs.filter(t=>!t.closing && !t.kivoTemporary && t!==placeholder).map(page)}))
    }));
    const state={version:1,spaces,settings:settings()};
    for(const [k,key] of Object.entries(keys)) state[k]=JSON.parse(ss.getCustomWindowValue(window,key)||"[]");
    return state;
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
      const state=capture(), encoded=JSON.stringify(state);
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
    const tabs=new Map(allTabs().map(t=>[m.identity(t),t]));
    const pinned=[], prior=m.activeSpace();
    const next=state.spaces.map(w=>{
      const space=oldSpaces.get(w.id)??{};
      const flows=w.flows.map(f=>{
        const flow=oldFlows.get(f.id)??{};
        const groups=new Map();
        const pages=f.pages.map(p=>{
          const old=tabs.get(p.id);
          // A synced navigation must replace the lazy Firefox session as well
          // as its title. Live pages have already passed the sync review.
          const replace=remote && old && latest.has(old) && latest.get(old).url!==p.url;
          const t=replace?lazy(p):old??lazy(p);
          if(!replace) tabs.delete(p.id);
          else if(old.selected) gBrowser.selectedTab=t;
          // A first-run URL can finish loading while the database is staged.
          const live=url(t);
          if(first && seen.has(t) && !blank(live) && (blank(p.url) || seen.get(t)!==live)) {
            latest.set(t,{url:live,title:t.label||live});
            seen.set(t,live);
          } else latest.set(t,{url:p.url,title:p.title});
          for(const [map,v] of [[m.links,p.links],[m.coordinates,p.xy],[m.widths,p.width],[m.heights,p.height]]) {
            if(v!=null) map.set(t,v); else map.delete(t);
          }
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
        delete flow.accent;
        delete flow.layout;
        return Object.assign(flow,props,{tabs:pages});
      });
      delete space.accent;
      delete space.surface;
      delete space.canvasBasis;
      return Object.assign(space,w,{flows});
    });
    m.spaces.splice(0,m.spaces.length,...next);
    h.setPinOrder(pinned.sort((a,b)=>a[0]-b[0]).map(x=>x[1]));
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
    last=first || extra?"":JSON.stringify(capture());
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
    if(!t || t.kivoTemporary || t.hasAttribute("pending")) return;
    if(t===placeholder && !blank(uri.spec)) {
      placeholder=null;
      m.insert(t,m.current());
    }
    if(!m.find(t) || seen.get(t)===uri.spec) return;
    seen.set(t,uri.spec);
    latest.set(t,{url:uri.spec,title:t.label||uri.spec});
    m.storageChanged();
  }};
  gBrowser.tabContainer.addEventListener("TabAttrModified",e=>{
    if(!connected || m.applyingStorage || !e.detail.changed.includes("label")) return;
    const t=e.target, p=latest.get(t);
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
  m.startStorage=async()=>{
    try {
      m.legacyState=capture();
      m.loadClosedRecords(m.legacyState.history);
      const raw=await db.connect(m.legacyState,receive);
      if(window.closed) {db.disconnect(receive);return;}
      connected=true;
      receive(raw,true);
      // Only windows that joined the profile database are interchangeable views.
      ss.setCustomWindowValue(window,"kivo-shared-view","1");
      m.storageReady=true;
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

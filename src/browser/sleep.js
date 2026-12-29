// Firefox owns the lazy browser and its session history. Keep the physical
// tab in place so flows, groups, containers and saved geometry stay intact.
(() => {
  const m=window.CardFlows;
  const {SessionStore}=ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const {webrtcUI}=ChromeUtils.importESModule("resource:///modules/webrtcUI.sys.mjs");
  const pref="cardbrowser.sleepMinutes";
  const pinPref="cardbrowser.keepPinnedAwake";
  const delay=()=>Services.prefs.getIntPref(pref,30);
  m.keepPinnedAwake=()=>Services.prefs.getBoolPref(pinPref,false);
  const since=new WeakMap(), started=Date.now();
  m.leftView=t=>since.set(t,Date.now());
  for (const name of ["TabOpen","SSTabRestored","TabSelect"]) {
    gBrowser.tabContainer.addEventListener(name,e=>m.leftView(e.target));
  }
  // Match the current page on each pass. Navigating away must not transfer
  // an exception to another site or save any path, query or credentials.
  const sitePref="cardbrowser.sleepExceptions";
  const privateWindow=PrivateBrowsingUtils.isWindowPrivate(window);
  let sites=new Set();
  m.sleepHost=t=>{
    const uri=t?.linkedBrowser?.currentURI;
    return uri && ["http","https"].includes(uri.scheme) ? uri.asciiHost.toLowerCase().replace(/\.$/,"") : "";
  };
  m.keepsSiteAwake=host=>sites.has(host);
  m.setSiteAwake=(t,host,keep)=>{
    if (!host || (t && m.sleepHost(t)!==host)) return;
    if (keep) sites.add(host);
    else sites.delete(host);
    if (privateWindow) renderSites();
    else Services.prefs.setStringPref(sitePref,JSON.stringify([...sites]));
    if (keep && t?.hasAttribute("pending")) m.togglePageSleep(t);
    notify((keep?"Keeping awake · ":"Sleep allowed · ")+host+(privateWindow?" · This private window only":""));
  };
  // Selection and pinning alone are not evidence of ongoing work.
  m.protectRemoteClose=(t,leaveAllowed=false)=>{
    if(t.closing || t.hasAttribute("pending"))return false;
    if(m.floatBrowser?.(t))return true;
    const b=t.linkedBrowser;
    if(!b?.isConnected)return false;
    try{
      return !!(t.pictureinpicture || t.soundPlaying || b.browsingContext?.mediaController?.isPlaying ||
        webrtcUI.browserHasStreams(b) || b.browsingContext?.currentWindowGlobal?.hasActivePeerConnections() ||
        (!leaveAllowed && b.hasBeforeUnload) || JSON.parse(SessionStore.getTabState(t)).formdata);
    }catch{return true;}
  };
  function blocker(t,scope="inactive") {
    if(m.floatBrowser?.(t))return "Page is open in Float";
    const b=t.linkedBrowser;
    if (!t.isConnected || t.closing || t.pinned || t.splitview ||
        t.undiscardable || !t.linkedPanel || !b?.isConnected || !b.isRemoteBrowser ||
        t.hasAttribute("pending")) return "Firefox cannot unload this tab";
    if (t.hasAttribute("busy")) return "Page is still loading";
    // Only an explicit single-page command overrides a site exception.
    const single=scope!=="inactive";
    if (scope!=="page" && sites.size && sites.has(m.sleepHost(t))) return "This website stays awake";
    if (!single && m.keepPinnedAwake() && m.isPinned(t)) return "Pinned cards stay awake";
    if (!single && m.members(t).some(p=>p===gBrowser.selectedTab || m.mounted(p))) return "Card is visible";
    if (!["http","https"].includes(b.currentURI.scheme)) return "Only web pages can sleep";
    if (t.pictureinpicture) return "Picture-in-picture is active";
    if (webrtcUI.browserHasStreams(b) || b.browsingContext?.currentWindowGlobal?.hasActivePeerConnections())
      return "A call or sharing session is active";
    if (t.soundPlaying || b.browsingContext?.mediaController?.isPlaying) return "Firefox reports active playback";
    // For explicit requests let discardBrowser's non-forced permitUnload
    // distinguish a registered handler from one that actually vetoes leaving.
    if (!single && b.hasBeforeUnload) return "Page has a leave-page handler";
    return null;
  }
  function eligible(t,manual,now) {
    if (blocker(t)) {m.leftView(t);return false;}
    return manual || (delay()>0 && now-Math.max(since.get(t)??started,t.lastAccessed||0)>=delay()*60000);
  }
  const menu=document.getElementById("card-options");
  const next=menu.querySelector("button");
  const startup=m.el(menu,"div",null,"setting-line nav-choice");
  startup.id="session-startup";
  startup.setAttribute("role","group");
  startup.setAttribute("aria-label","Startup · Restore sleeping cards");
  m.el(startup,"span","On startup");
  function renderStartup() {
    const mode=Services.prefs.getCharPref("cardbrowser.startup","active");
    for (const b of startup.querySelectorAll("button")) b.setAttribute("aria-pressed",String(b.value===mode));
  }
  for (const [id,text] of [["active","Active card only"],["previous","Previous state"],["all","All cards"]]) {
    const b=m.action(startup,text,()=>{
      Services.prefs.setCharPref("cardbrowser.startup",id);
      renderStartup();
    });
    b.value=id;
  }
  renderStartup();
  const label=m.el(menu,"strong","Sleep inactive cards after");
  const choices=m.el(menu,"div");
  choices.id="sleep-delay";
  choices.setAttribute("role","group");
  choices.setAttribute("aria-label",label.textContent);
  function renderDelay() {
    for (const b of choices.children) b.setAttribute("aria-pressed",String(Number(b.value)===delay()));
  }
  for (const n of [0,5,15,30,60,120]) {
    const choice=m.action(choices,n===0?"Off":n>=60?n/60+"h":n+"m",()=>{
      Services.prefs.setIntPref(pref,n);
      renderDelay();
    });
    choice.value=n;
  }
  const pinRow=m.el(menu,"label",null,"setting-line");
  const keepPins=m.checkbox(pinRow);
  keepPins.id="keep-pinned-awake";
  m.el(pinRow,"span","Keep pinned cards awake");
  keepPins.onchange=()=>{
    Services.prefs.setBoolPref(pinPref,keepPins.checked);
    renderStatus();
  };
  const grayPref="cardbrowser.grayscaleSleepingIcons";
  const grayRow=m.el(menu,"label",null,"setting-line");
  const grayscale=m.checkbox(grayRow);
  grayscale.id="gray-sleeping-icons";
  m.el(grayRow,"span","Show sleeping card icons in grayscale");
  function renderIcons(){
    grayscale.checked=Services.prefs.getBoolPref(grayPref,false);
    document.documentElement.toggleAttribute("data-gray-sleepers",grayscale.checked);
  }
  grayscale.onchange=()=>Services.prefs.setBoolPref(grayPref,grayscale.checked);
  Services.prefs.addObserver(grayPref,renderIcons);
  window.addEventListener("unload",()=>Services.prefs.removeObserver(grayPref,renderIcons),{once:true});
  renderIcons();
  const exceptions=m.el(menu,"details");
  exceptions.id="sleep-exceptions";
  const summary=m.el(exceptions,"summary");
  m.el(exceptions,"small","Right-click a web card and choose “Never sleep this website” to keep cards on that exact host awake."+
    (privateWindow?" Changes apply only in this private window.":""));
  const list=m.el(exceptions,"div");
  function renderSites() {
    summary.textContent="Website sleep exceptions · "+sites.size;
    list.replaceChildren();
    for (const host of [...sites].sort()) {
      const row=m.el(list,"div",null,"setting-line");
      m.el(row,"span",host);
      const remove=m.action(row,"Remove",()=>m.setSiteAwake(null,host,false));
      remove.setAttribute("aria-label","Allow sleep for "+host);
    }
  }
  function readSites() {
    let saved;
    try { saved=JSON.parse(Services.prefs.getStringPref(sitePref,"[]")); }
    catch { saved=[]; }
    sites=new Set(Array.isArray(saved)?saved.filter(host=>typeof host==="string" && host):[]);
    renderSites();
  }
  readSites();
  if (!privateWindow) {
    Services.prefs.addObserver(sitePref,readSites);
    window.addEventListener("unload",()=>Services.prefs.removeObserver(sitePref,readSites),{once:true});
  }
  const button=m.action(menu,"Sleep inactive cards now",()=>{menu.hidePopover();m.closeOverview();sleep(true);});
  const status=m.el(menu,"small");
  function renderStatus() {
    keepPins.checked=m.keepPinnedAwake();
    const n=Array.from(gBrowser.tabs).filter(t=>t.hasAttribute("pending")).length;
    status.textContent=n+" sleeping · "+(keepPins.checked?"Skipping pinned cards":"Including inactive pinned cards");
  }
  for (const node of [label,choices,pinRow,grayRow,exceptions,button,status,startup]) menu.insertBefore(node,next);
  menu.addEventListener("beforetoggle",e=>{
    if (e.newState!=="open") return;
    renderDelay();
    renderStartup();
    renderStatus();
  });
  const toast=m.el(document.documentElement,"div");
  toast.id="sleep-result";
  toast.setAttribute("role","status");
  toast.setAttribute("popover","manual");
  let running=false, timer;
  function notify(text) {
    if (window.closed) return;
    toast.textContent=text;
    if (!toast.matches(":popover-open")) toast.showPopover();
    clearTimeout(timer);
    timer=setTimeout(()=>toast.hidePopover(),4000);
  }
  function replacement(t) {
    const row=m.find(t).tabs;
    const i=row.indexOf(t);
    const candidates=[...m.members(t),...row.slice(i+1),...row.slice(0,i).reverse(),
      ...m.flows.filter(f=>!f.collapsed).flatMap(f=>f.tabs)];
    const live=candidates.filter(p=>p!==t && p.isConnected && !p.closing && !p.hidden &&
      p.linkedPanel && !p.hasAttribute("pending") && !p.splitview && !p.pinned);
    return live.find(m.mounted)??live[0];
  }
  const warnings=new WeakMap();
  function selectForSleep(t) {
    m.changingSleepSelection=true;
    try { gBrowser.selectedTab=t; }
    finally { m.changingSleepSelection=false; }
    m.syncSleepSelection();
  }
  m.togglePageSleep=t=>{
    if (!t?.isConnected || t.closing || !m.find(t)) return;
    if (!t.hasAttribute("pending")) return m.sleepPage(t,true);
    warnings.delete(t);
    // Restore in place without selecting the tab or moving the camera.
    SessionStore.wakeKivoPage(t);
    m.diagnostics?.event("wake-shortcut");
    notify("Waking page");
  };
  m.toggleTileSleep=async t=>{
    const group=m.group(t);
    if (!group) return m.togglePageSleep(t);
    if (running) return notify("Sleep is already running");
    const overview=document.getElementById("fly");
    const pages=[...group.pages];
    const awake=pages.filter(p=>!p.hasAttribute("pending"));
    if (!awake.length) {
      for (const p of pages) m.togglePageSleep(p);
      return notify("Waking all "+pages.length+" pages");
    }
    // Move selection only once, after the other group members are asleep.
    awake.sort((a,b)=>Number(a.selected)-Number(b.selected));
    const reasons=[];
    for (const page of awake) {
      if (document.getElementById("fly")!==overview || m.group(page)!==group) return;
      await m.sleepBulkPage(page);
      if (!page.hasAttribute("pending")) reasons.push(toast.textContent);
    }
    const n=pages.filter(p=>p.hasAttribute("pending")).length;
    const reason=reasons.find(r=>r.includes("Unsaved"))||reasons[0];
    notify(n===pages.length?"Split card sleeping · "+n+" pages":n+" of "+pages.length+" sleeping · "+reason);
  };
  m.sleepBulkPage=t=>m.sleepPage(t,false,"bulk");
  m.sleepPage=async (t,shortcut=false,scope="page")=>{
    if (running) return notify("Sleep is already running");
    const confirmation=warnings.get(t);
    warnings.delete(t);
    const reason=blocker(t,scope);
    if (reason) return notify(reason);
    const selected=gBrowser.selectedTab, browser=t.linkedBrowser;
    const overview=document.getElementById("fly"), url=browser.currentURI.spec;
    const page=browser.browsingContext.currentWindowGlobal;
    running=true;
    try {
      await m.prepareSleepPreview(t);
      await gBrowser.prepareDiscardBrowser(t);
      if (window.closed || selected!==gBrowser.selectedTab || !m.find(t) ||
          t.linkedBrowser!==browser || blocker(t,scope) ||
          browser.browsingContext.currentWindowGlobal!==page || browser.currentURI.spec!==url ||
          document.getElementById("fly")!==overview) {
        return notify("Page changed · Sleep cancelled");
      }
      if (JSON.parse(SessionStore.getTabState(t)).formdata &&
          !(shortcut && confirmation?.tab===t && confirmation.page===page &&
            confirmation.url===url && performance.now()<confirmation.until)) {
        const pending={tab:t,page,url,until:performance.now()+4000};
        warnings.set(t,pending);
        setTimeout(()=>{if (warnings.get(t)===pending) warnings.delete(t);},4000);
        return notify("Unsaved form data may be lost · Press "+m.keyLabel("sleep")+" again on this page within 4 seconds to sleep");
      }
      if (selected===t) {
        const next=replacement(t);
        if (!next) return notify("Keep one page awake · Open another card first");
        if (!overview && m.mounted(next)) m.keepSleepPosition();
        selectForSleep(next);
        if (gBrowser.selectedTab!==next) return notify("Couldn’t switch pages");
      }
      m.rememberPreview(t);
      m.unmountForSleep(t);
      if (!gBrowser.discardBrowser(t)) {
        if (selected===t) selectForSleep(t);
        return notify("Firefox kept this page awake");
      }
      m.sleepingPane.add(t);
      m.diagnostics?.event("sleep-page");
      notify("Page sleeping · Click to wake");
    } catch (error) {
      console.error(error);
      notify("Couldn’t put this page to sleep");
    } finally {
      running=false;
    }
  };
  async function sleep(manual=false,now=Date.now()) {
    if (running || !m.ready || (!manual && !delay())) return;
    running=true;
    let count=0;
    try {
      const candidates=m.spaces.flatMap(s=>s.flows.flatMap(f=>f.tabs));
      for (const t of candidates) {
        if (window.closed || m.moving() || document.getElementById("fly")) break;
        if (!eligible(t,manual,now)) continue;
        const browser=t.linkedBrowser, page=browser.browsingContext.currentWindowGlobal;
        await m.prepareSleepPreview(t);
        if (window.closed || t.linkedBrowser!==browser || !eligible(t,manual,now)) continue;
        await gBrowser.prepareDiscardBrowser(t);
        // Recheck after flushing. The user may have moved or edited the card.
        if (window.closed || m.moving() || document.getElementById("fly")) break;
        if (t.linkedBrowser!==browser || !eligible(t,manual,now) ||
            browser.browsingContext.currentWindowGlobal!==page ||
            JSON.parse(SessionStore.getTabState(t)).formdata) continue;
        m.rememberPreview(t);
        if (gBrowser.discardBrowser(t)) {
          m.diagnostics?.event(manual?"sleep-manual":"sleep-idle");
          count++;
        }
        if (!manual || window.closed) break;
        await new Promise(resolve=>setTimeout(resolve,60));
      }
    } finally {
      running=false;
    }
    if (manual && !window.closed) {
      notify(count?count+" page"+(count===1?"":"s")+" put to sleep":"No eligible inactive pages");
    }
    return count;
  }
  m.sleepInactive=sleep;
  // At most one automatic discard per idle pass, outside gestures.
  setInterval(()=>{if (delay()) window.requestIdleCallback(()=>sleep());},15000);
})();

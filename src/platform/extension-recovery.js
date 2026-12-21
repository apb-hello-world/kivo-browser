// Keep healthy actions on Firefox's native path, including click-only actions.
// A persistent background may be running before it has registered its popup.
(() => {
  const m=window.CardFlows;
  const {AddonManager}=ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  function inspect(id) {
    const policy=WebExtensionPolicy.getByID(id);
    const extension=policy?.extension;
    const api=gUnifiedExtensions.browserActionFor(policy);
    if(!extension || !api?.action || extension.isAppProvided || extension.temporarilyInstalled) return null;
    const tab=gBrowser.selectedTab;
    const popup=!!api.action.getPopupUrl(tab);
    const click=api.has("click");
    return {extension,tab,popup,click,enabled:api.action.isShownForTab(tab)};
  }
  async function offer(id,failed) {
    const addon=await AddonManager.getAddonByID(id);
    if(window.closed || !addon?.isActive || addon.temporarilyInstalled ||
       !(addon.permissions & AddonManager.PERM_CAN_DISABLE) ||
       document.querySelector("dialog[open]")) return;
    const state=inspect(id);
    if(!state || (failed && (!state.enabled || state.popup || state.extension!==failed.extension ||
        state.tab!==failed.tab || !document.hasFocus()))) return;
    const dialog=m.el(document.documentElement,"dialog");
    dialog.id="extension-recovery";
    dialog.setAttribute("aria-labelledby","extension-recovery-title");
    m.el(dialog,"h2","Restart "+addon.name+"?").id="extension-recovery-title";
    const details=m.el(dialog,"p",failed?
      "No panel opened. Restarting turns this extension off and back on in all windows of this profile. Save any unfinished work in the extension first.":
      "This turns the extension off and back on in all windows of this profile. Save any unfinished work in the extension first.");
    const status=m.el(dialog,"small");
    status.textContent="Background: "+(state.extension.backgroundState||"none")+" · Toolbar: "+
      (state.popup?"popup":state.click?"click action":"no action");
    const footer=m.el(dialog,"footer");
    const cancel=m.action(footer,"Cancel",()=>dialog.close());
    const restart=m.action(footer,"Restart extension",async()=>{
      restart.disabled=cancel.disabled=true;
      try{
        if(!addon.isActive || !(addon.permissions & AddonManager.PERM_CAN_DISABLE) ||
           inspect(id)?.extension!==state.extension) throw new Error();
        if(id===passwordManager) mark("restart");
        await addon.reload();
        if(id===passwordManager) mark("reloaded");
        dialog.close();
      }catch{
        details.textContent="Couldn’t restart this extension. Check its status in Add-ons Manager.";
        status.textContent="";
        cancel.disabled=false;
        cancel.textContent="Close";
      }
    });
    restart.type="submit";
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();
    cancel.focus();
  }
  // 1Password sets its popup dynamically. Other click-only extensions can
  // legitimately do background work with no visible change.
  const passwordManager="{d634138d-c276-4fc8-924b-40a0ea21d284}";
  // Local, time-limited startup diagnostics. Never write extension messages,
  // arguments, page addresses, exception text or user data.
  let mark=()=>{};
  async function watchStartup(){
    const marker=PathUtils.join(PathUtils.localProfileDir,"kivo-extension-check.enabled");
    if(!await IOUtils.exists(marker) || (await IOUtils.stat(marker)).lastModified<Date.now()-86400000 ||
       window.closed || PrivateBrowsingUtils.isWindowPrivate(window)) return;
    if(Services.wm.getEnumerator("navigator:browser").getNext()!==window) return;
    const path=PathUtils.join(PathUtils.localProfileDir,"kivo-extension-check-"+Services.appinfo.processID+".json");
    const events=[];
    let previous="",writes=Promise.resolve(),seen=0;
    function sample(reason){
      if(window.closed || events.length>=80) return;
      const policy=WebExtensionPolicy.getByID(passwordManager);
      const ext=policy?.extension;
      const state=inspect(passwordManager);
      const background=Array.from(ext?.views||[]).find(v=>v.isBackgroundContext);
      const row={phase:ext?.backgroundState||"absent",context:!!background,
        pending:background?.pendingRunListenerPromisesCount,reason:ext?.startupReason,
        toolbar:!!state,enabled:state?.enabled,click:state?.click,popup:state?.popup,
        ready:!!m.storageReady,restored:!!gBrowserInit.delayedStartupFinished,
        buildChanged:Services.appinfo.appBuildID!==Services.appinfo.lastAppBuildID,
        bridge:ext?.kivoBridgePhase,steps:ext?.kivoStartupSteps?.map(step=>({...step}))};
      const errors=[];
      if(ext && (reason || !state?.popup)){
        const messages=Services.console.getMessageArray();
        for(const msg of messages.slice(seen)){
          const event=/KivoStartupEvent-(error|unhandledrejection)/.exec(msg.errorMessage||"");
          if(event){errors.push([event[1]]);continue;}
          if(!msg.sourceName?.startsWith(ext.baseURI.spec)) continue;
          const category=String(msg.errorMessage||"").match(/IndexedDB|QuotaExceededError|AbortError|InvalidStateError|NotFoundError|NS_ERROR_[A-Z_]+|TypeError|ReferenceError|SecurityError|NetworkError|SyntaxError|TimeoutError|DataError|UnknownError|ConstraintError|Invalid tab ID|Invalid window ID|Receiving end does not exist/i);
          errors.push([category?.[0]||"other",msg.lineNumber,msg.columnNumber]);
          if(errors.length===8) break;
        }
        seen=messages.length;
      }
      const key=JSON.stringify(row);
      if(previous===key && !reason && !errors.length) return;
      previous=key;
      events.push({ms:Math.round(performance.now()),event:reason||"state",...row,errors});
      writes=writes.then(()=>IOUtils.writeJSON(path,events,{tmpPath:path+".tmp"})).catch(()=>{});
    }
    mark=sample;
    sample("begin");
    const poll=setInterval(()=>sample(),250);
    for(const delay of [2000,8000,20000,45000,90000]) setTimeout(()=>sample("check"),delay);
    setTimeout(()=>{clearInterval(poll);mark=()=>{};},120000);
  }
  watchStartup().catch(()=>{});
  let attempt=null, timer, repeated=false;
  function reset(){
    clearTimeout(timer);
    attempt=null;
    repeated=false;
  }
  document.getElementById("nav-bar").addEventListener("click",event=>{
    if(!event.isTrusted || event.button!==0 ||
       event.target.closest?.(".webextension-browser-action")?.getAttribute("data-extensionid")!==passwordManager) return;
    const state=inspect(passwordManager);
    mark("click");
    if(!state?.enabled || state.popup) return reset();
    const same=attempt?.tab===state.tab && attempt.extension===state.extension;
    const upgrade=Services.appinfo.lastAppBuildID &&
      Services.appinfo.lastAppBuildID!==Services.appinfo.appBuildID &&
      state.extension.startupReason==="APP_STARTUP";
    // Repeated clicks must never push the recovery deadline further away.
    if(same && (upgrade || repeated))return;
    reset();
    attempt=state;
    repeated=same;
    const background=Array.from(state.extension.views).find(v=>v.isBackgroundContext);
    const paths=background?.apiCan?.apiPaths;
    const stalled=upgrade && performance.now()>10000 && paths &&
      !paths.has("tabs.query") && !paths.has("windows.getCurrent");
    timer=setTimeout(()=>{
      reset();
      if(upgrade || same)offer(passwordManager,state).catch(Cu.reportError);
    },stalled?500:upgrade?2500:same?2500:15000);
  },true);
  window.addEventListener("deactivate",reset);
  gBrowser.tabContainer.addEventListener("TabSelect",reset);
  gBrowser.tabContainer.addEventListener("TabOpen",reset);
  document.addEventListener("popupshown",e=>{
    if(e.target.localName!=="tooltip")reset();
  },true);

  const menu=document.getElementById("toolbar-context-menu");
  const item=document.createXULElement("menuitem");
  item.id="kivo-restart-extension";
  item.setAttribute("label","Restart extension…");
  item.hidden=true;
  document.getElementById("toolbar-context-manage-extension").after(item);
  let target;
  menu.addEventListener("popupshowing",event=>{
    if(event.target!==menu) return;
    target=menu.triggerNode?.closest?.("[data-extensionid]")?.getAttribute("data-extensionid");
    item.hidden=!target || !inspect(target);
  });
  item.addEventListener("command",()=>{
    const id=target;
    if(id && !item.hidden) setTimeout(()=>offer(id,null).catch(Cu.reportError),0);
  });
})();

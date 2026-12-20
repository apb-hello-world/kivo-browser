// A Peek owns a normal Gecko tab so promotion retains the live document.
// Keep it outside the workspace model and closed-card history until promoted.
(() => {
  const m=window.CardFlows,deck=gBrowser.tabpanels,events=gBrowser.tabContainer;
  const pref="cardbrowser.peek.",modes=new WeakMap();
  const enabled=id=>Services.prefs.getBoolPref(pref+id,true);
  m.syncPeek=(browser,force=false)=>{
    const t=gBrowser.getTabForBrowser(browser);
    if (!t || t.closing || t.kivoTemporary || !t.linkedPanel || t.hasAttribute("pending")) return;
    const global=browser.browsingContext?.currentWindowGlobal;
    if (!global || !/^https?:/.test(global.documentURI?.spec)) return;
    const external=enabled("external") && m.isPinned(t),shift=enabled("shift");
    const key=Number(external)+2*Number(shift);
    if (force || modes.get(global)!==key) {
      global.getActor("CardInput").sendAsyncMessage("peekMode",{external,shift});
      modes.set(global,key);
    }
  };
  m.refreshPeek=()=>{
    for(const t of gBrowser.tabs) if(t.linkedPanel && !t.closing) m.syncPeek(t.linkedBrowser);
  };
  Services.prefs.addObserver(pref,m.refreshPeek);
  window.addEventListener("unload",()=>Services.prefs.removeObserver(pref,m.refreshPeek),{once:true});

  const previews=new Map();
  m.hasPeeks=()=>previews.size>0;
  m.peekFor=source=>previews.get(source);
  function park(p) {
    if (p!==m.peek) return;
    m.peek=null;
    p.bar.remove();
    p.shade.remove();
    p.panel.classList.remove("peek-panel");
    deck.removeAttribute("peeking");
    m.redrawBoard();
  }
  function clear(p) {
    previews.delete(p.source);
    park(p);
    gBrowser.removeTabsProgressListener(p.progress);
    m.refreshSidebar();
  }
  function show(p) {
    if (p.tab.closing || p.source.closing || previews.get(p.source)!==p) return;
    if (m.peek && m.peek!==p) park(m.peek);
    m.peek=p;
    p.tab.owner=p.source;
    p.panel.append(p.shade,p.bar);
    p.panel.classList.add("peek-panel");
    deck.setAttribute("peeking","");
    if (gBrowser.selectedTab!==p.tab) gBrowser.selectedTab=p.tab;
    p.tab.linkedBrowser.focus();
    p.refresh();
    m.refreshSidebar();
  }
  function keep(mode,p=m.peek) {
    if (!p) return;
    const {tab,source}=p,flow=m.find(source)||m.current();
    clear(p);
    delete tab.kivoTemporary;
    m.syncPeek(tab.linkedBrowser,true);
    const after=flow.tabs[flow.tabs.indexOf(m.members(source).at(-1))+1];
    m.insert(tab,flow,after,false);
    if (m.activeSpace().free && mode!=="split") {
      const anchor=m.board().find(b=>b.t===m.representative(source));
      if (anchor) m.coordinates.set(tab,{space:m.activeSpace().id,x:anchor.x+anchor.w+48,y:anchor.y,place:true});
    }
    if (Services.prefs.getBoolPref("cardbrowser.windowWidth",true)) {
      m.widths.set(tab,"window");
      m.saveWidth(tab);
    }
    if (mode==="split" && m.find(source)) m.join(tab,source,m.group(source)?.name||"Split card");
    else {
      if (m.find(source) && Services.prefs.getBoolPref("cardbrowser.autoConnect",true))
        m.links.set(tab,{parent:m.identity(m.representative(source))});
      if (mode==="pin") m.togglePin(tab);
    }
    if (gBrowser.selectedTab===tab) m.applySelection();
    m.save();
    if (gBrowser.selectedTab===tab) m.focusCard(tab,mode!=="split");
  }
  function dismiss() {
    const p=m.peek;
    if (!p || p.closing) return;
    p.closing=true;
    try {
      gBrowser.removeTab(p.tab,{animate:false,skipSessionStore:true,closeWindowWithLastTab:false});
    } finally {p.closing=false;}
    if (p.tab.closing || !p.tab.isConnected) clear(p);
  }
  events.addEventListener("TabClose",e=>{
    const source=previews.get(e.target);
    if (source) keep("card",source);
    else if (e.target.kivoTemporary) {
      for (const p of previews.values()) if (p.tab===e.target) clear(p);
    }
  });
  events.addEventListener("TabAttrModified",e=>{
    if (e.target.kivoTemporary && e.detail.changed.includes("image")) m.refreshSidebar();
  });
  events.addEventListener("TabSelect",e=>{
    if (m.peek && e.target!==m.peek.tab) park(m.peek);
    if (m.keepingView || m.changingSleepSelection) return;
    const tab=e.target;
    const p=previews.get(tab) || (tab.kivoTemporary && [...previews.values()].find(x=>x.tab===tab));
    if (!p || p===m.peek || p.closing) return;
    // Let the source card finish its normal selection and fit first.
    queueMicrotask(()=>{
      if (gBrowser.selectedTab===tab && !document.getElementById("fly")) show(p);
    });
  });
  window.addEventListener("keydown",e=>{
    if (!m.peek || e.isComposing || document.fullscreenElement || document.documentElement.hasAttribute("inDOMFullscreen")) return;
    const cmd=m.shortcut(e);
    if (e.key==="Escape" && (gURLBar.view.isOpen || m.peek.tab.linkedBrowser.hasAttribute("tabDialogShowing"))) return;
    if (e.key==="Escape" || cmd==="close") {
      e.preventDefault();e.stopImmediatePropagation();
      if (!e.repeat) dismiss();
    }
  },true);

  // Use Gecko's eligibility checks, principals, container and referrer handling.
  // The same keep path as Peek creates a real Kivo group including its layout.
  const menuItem=(id,label,fn)=>{
    const entry=document.createXULElement("menuitem");
    entry.id=id;entry.setAttribute("label",label);
    entry.addEventListener("command",()=>fn(window.gContextMenu));
    return entry;
  };
  function fromLink(ctx,split){
    if(!ctx||!/^https?:\/\//i.test(ctx.linkURL))return;
    const source=gBrowser.getTabForBrowser(ctx.browser);
    if(!source||!m.find(source))return;
    const params=ctx._openLinkInParameters({userContextId:m.context(source)});
    if(m.openPeek(ctx.browser,ctx.linkURL,params)&&split)keep("split");
  }
  const peek=menuItem("kivo-peek-link","Open link in Peek",ctx=>fromLink(ctx,false));
  const float=menuItem("kivo-float-link","Open link in Kivo Float",ctx=>{
    const source=ctx&&gBrowser.getTabForBrowser(ctx.browser);
    if(source&&m.find(source)&&/^https?:\/\//i.test(ctx.linkURL))
      m.openFloat(ctx.linkURL,ctx._openLinkInParameters({userContextId:m.context(source)}));
  });
  const split=menuItem("kivo-split-link","Open link in split card",ctx=>fromLink(ctx,true));
  let destination;
  const send=menuItem("kivo-send-link","Send link to device…",()=>{
    if(destination)m.library?.sendLink(destination);
  });
  window.addEventListener("popupshowing",event=>{
    if(event.target.id!=="contentAreaContextMenu")return;
    const ctx=window.gContextMenu;
    const get=id=>document.getElementById("context-"+id);
    if(!ctx||!ctx.shouldDisplay)return;
    const anchor=get("openlinkincontainertab");
    const newCard=get("openlinkintab");
    newCard.removeAttribute("data-l10n-id");
    newCard.setAttribute("label","Open link in new card");
    if(!peek.isConnected)newCard.after(peek,float,split,send);
    const link=(!anchor.hidden||!get("openlinkintab").hidden)&&/^https?:\/\//i.test(ctx.linkURL);
    float.hidden=peek.hidden=split.hidden=!link||!!m.peek||!m.find(gBrowser.getTabForBrowser(ctx.browser));
    for(const id of ["openlinkminiwindow","use-mini-window","openlinkinsplitview","sep-splitview",
      "sendlinktodevice","sep-sendlinktodevice","sendpagetodevice","sep-sendpagetodevice"]){
      const entry=get(id);
      if(entry)entry.hidden=true;
    }
    const containers=get("openlinkinusercontext-menu");
    containers.removeAttribute("data-l10n-id");
    containers.setAttribute("label","Open card in container");
    const page=!ctx.onLink&&!ctx.onImage&&!ctx.onVideo&&!ctx.onAudio&&!ctx.onTextInput&&!ctx.isContentSelected;
    destination=link?{url:ctx.linkURL,title:ctx.linkTextStr}:page?
      {url:ctx.browser.currentURI.spec,title:ctx.browser.contentTitle}:null;
    send.hidden=!destination||!m.folderSync?.devices().length||!m.portableURL(destination.url);
    send.setAttribute("label",link?"Send link to device…":"Send page to device…");
  });

  m.openPeek=(browser,href,params)=>{
    const source=gBrowser.getTabForBrowser(browser);
    if (!m.ready || m.peek || previews.has(source) || !source || !m.find(source) || source.closing ||
        document.getElementById("fly") || m.dragging()) return false;
    const tab=gBrowser.addTab(href,{...params,userContextId:m.context(source),ownerTab:source,
      eventDetail:{kivoTemporary:true},skipAnimation:true,skipBackgroundNotify:true,inBackground:true});
    if (!tab) return false;
    return present(tab,source);
  };
  m.adoptPeek=e=>{
    const request=e.detail?.kivoSiteTab,tab=e.target;
    if (!request || m.peek || m.keepingView || !enabled("external") ||
        // Gecko creates an initial blank document before loading the target.
        (request.uri!=="about:blank" && !/^https?:/i.test(request.uri)) || document.getElementById("fly") || m.dragging()) return false;
    const source=request.browser && gBrowser.getTabForBrowser(request.browser);
    if (!source || previews.has(source) || source.closing || !m.find(source) || !m.isPinned(source) ||
        m.context(tab)!==m.context(source) || !/^https?:/.test(request.browser.currentURI.spec)) return false;
    tab.kivoTemporary=true;
    tab.owner=source;
    return present(tab,source,true);
  };
  function present(tab,source,opening=false) {
    const page=tab.linkedBrowser,panel=document.getElementById(tab.linkedPanel);
    const shade=m.el(panel,"div",null,"peek-shade");
    shade.onclick=dismiss;
    const bar=m.el(panel,"div",null,"peek-bar");
    bar.setAttribute("role","toolbar");
    bar.setAttribute("aria-label","Peek");
    const tool=(id,label,path,fn)=>{
      const b=m.action(bar,"",fn);
      b.id="peek-"+id;b.title=label;b.setAttribute("aria-label",label);
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 20 20");
      const line=document.createElementNS(svg.namespaceURI,"path");
      line.setAttribute("d",path);
      svg.append(line);b.append(svg);
      return b;
    };
    m.el(bar,"strong","Peek");
    const back=tool("back","Back","M9 4l-6 6 6 6M3 10h14",()=>page.goBack());
    const forward=tool("forward","Forward","M11 4l6 6-6 6M3 10h14",()=>page.goForward());
    const address=m.el(bar,"span");
    const refresh=()=>{
      back.disabled=!page.canGoBack;forward.disabled=!page.canGoForward;
      const uri=page.currentURI;
      address.textContent=/^https?:/.test(uri.spec)?uri.scheme+"://"+uri.hostPort:uri.scheme+":";
      address.title=uri.displaySpec;
      address.dir="ltr";
    };
    tool("split","Open alongside source","M3 3h14v14H3zM10 3v14",()=>keep("split"));
    tool("pin","Keep and pin","M9 3h8v8l-2-1-4 4v3l-8-8h3l4-4zM7 13l-5 5",()=>keep("pin"));
    const expand=tool("keep","Keep as connected card","M4 16 16 4M6 4h10v10",()=>keep("card"));
    m.el(expand,"b","Keep");
    tool("close","Dismiss Peek · Esc","M5 5l10 10M15 5 5 15",dismiss);
    const progress={onLocationChange(b,web){if (b===page && web.isTopLevel) refresh();}};
    const p={source,tab,panel,shade,bar,progress,refresh};
    previews.set(source,p);
    gBrowser.addTabsProgressListener(progress);
    const activate=()=>show(p);
    // TabOpen fires before Gecko has finished constructing the new tab.
    if (opening) queueMicrotask(activate);
    else activate();
    return true;
  };
})();

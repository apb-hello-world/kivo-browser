// One temporary, always-on-top Gecko window per originating Kivo window.
// miniWindow keeps it out of session restore and recently closed windows.
(()=>{
  const m=window.CardFlows;
  const {URILoadingHelper}=ChromeUtils.importESModule("resource:///modules/URILoadingHelper.sys.mjs");
  const privateWindow=PrivateBrowsingUtils.isWindowPrivate(window);
  const button=m.action(document.getElementById("flow-dock"),"",()=>m.toggleFloat());
  button.id="kivo-float";
  document.getElementById("new-card").after(button);
  const setting="cardbrowser.float.global";
  let status=()=>privateWindow?"Global shortcuts open regular windows only.":"";
  m.refreshFloat=()=>{
    const enabled=Services.prefs.getBoolPref(setting,true);
    button.title="Kivo Float"+(!privateWindow&&enabled?" · "+Services.prefs.getStringPref("cardbrowser.float.binding","Ctrl+Alt+K"):"");
    button.setAttribute("aria-label",button.title);
    const key=document.getElementById("setting-float-key");
    if(!key)return;
    key.checked=enabled;
    key.disabled=privateWindow;
    document.getElementById("float-status").textContent=status();
  };
  if(!privateWindow){
    const {registerFloat}=ChromeUtils.importESModule("chrome://browser/content/FloatHotkey.sys.mjs");
    status=registerFloat(window);
  }
  m.refreshFloat();
  const live=()=>m.floatWindow&&!m.floatWindow.closed;
  m.toggleFloat=()=>{
    if(!live())return m.openFloat();
    const w=m.floatWindow;
    if(w.document.hasFocus())w.BrowserCommands.tryToCloseWindow();
    else {w.focus();w.gURLBar?.select();}
  };
  window.addEventListener("unload",()=>{if(live())m.floatWindow.close();},{once:true});

  let keepFlow;
  m.openFloat=(url="about:blank",params={},destination=null)=>{
    if(!m.ready||!/^https?:\/\//i.test(url)&&url!=="about:blank")return;
    if(url!=="about:blank"||!live())keepFlow=destination;
    params={userContextId:m.newContext(),
      triggeringPrincipal:url==="about:blank"?Services.scriptSecurityManager.getSystemPrincipal():gBrowser.selectedBrowser.contentPrincipal,
      ...params};
    if(live()){
      const w=m.floatWindow;
      w.focus();
      if(url==="about:blank")w.gURLBar?.select();
      else if(w.gBrowser?.selectedBrowser&&m.context(w.gBrowser.selectedTab)===(params.userContextId||0)){
        URILoadingHelper.openLinkIn(w,url,"current",{...params,targetBrowser:w.gBrowser.selectedBrowser});
      }else{
        if(!w.BrowserCommands.tryToCloseWindow())return;
        m.floatWindow=null;
        m.openFloat(url,params,destination);
      }
      return;
    }
    const scale=devicePixelRatio/window.desktopToDeviceScale;
    const height=Math.min(Math.round(screen.availHeight*.75),Math.floor((screen.availWidth-32)*9/16));
    const width=Math.round(height*16/9);
    const left=Math.round((screen.availLeft+(screen.availWidth-width)/2)*scale);
    const top=Math.round((screen.availTop+(screen.availHeight-height)/2)*scale);
    URILoadingHelper.openLinkIn(window,url,"window",{
      ...params,private:privateWindow,miniWindow:true,
      features:"alwaysontop=1,suppressinitialfullscreen,outerWidth="+width+",outerHeight="+height+",screenX="+left+",screenY="+top,
      resolveOnNewWindowCreated(w){m.floatWindow=w;},
      resolveOnContentBrowserCreated(browser){
        const w=browser.ownerDocument.defaultView;
        if(!w.closed&&w===m.floatWindow)setup(w,url==="about:blank");
      }
    });
  };
  function setup(w,blank){
    const doc=w.document,gb=w.gBrowser;
    const style=doc.createElement("style");
    style.textContent=`
      :root[mini-window] #navigator-toolbox {position:relative!important;transform:none!important;opacity:1!important;transition:none!important;}
      :root[mini-window] #browser {transform:none!important;}
      #mini-window-audio-button,#mini-window-restore-button,#mini-window-close-button {display:none!important;}
      #nav-bar {
        background:#111928!important;color:#d1dcee!important;padding:0 6px!important;
        min-height:46px;align-items:center;--urlbar-height:32px;
      }
      #nav-bar toolbarspring {display:none!important;}
      #nav-bar-customization-target {align-items:center;}
      :root[mini-window] #urlbar-container {
        padding-block:0;align-self:center;margin-inline:8px;min-width:80px;max-width:none;flex:1 1 0;
      }
      #urlbar {
        --urlbar-border-radius:8px;--urlbar-background-border-radius:8px;
        --urlbar-background-color:#1d2533;--urlbar-background-color-focus:#182537;
        --urlbar-background-border:1px solid #ffffff10;
        --urlbar-background-border-focused:1px solid #7af2db;
        --toolbar-field-color:#d1dcee;--toolbar-field-focus-color:#eff5ff;
        color-scheme:dark;font:500 13px system-ui;
      }
      #urlbar:not([open]) .urlbar-input-container {min-height:32px;padding-inline:9px;}
      #urlbar:not([open],[focused]):hover .urlbar-background {background-color:#ffffff1c;}
      #urlbar-input::placeholder {color:#adbed4;opacity:1;}
      #urlbar-input {caret-color:#7af2db;}
      #float-grip {display:flex;align-items:center;gap:6px;align-self:stretch;padding:0 10px;color:#99f3e1;font-weight:600;-moz-window-dragging:drag;}
      #float-grip::before {content:"";background:url(chrome://browser/content/kivo-mark.svg) center/contain no-repeat;width:17px;height:17px;}
      #float-keep,#float-close {display:grid;place-items:center;box-sizing:border-box;align-self:center;height:32px;border:none;border-radius:8px;padding:0 14px;margin-inline:3px;font:600 13px system-ui;color:#0a2425;background:#7af2db;-moz-window-dragging:no-drag;}
      #float-close {width:32px;padding:0;color:#eff5ff;background:transparent;}
      #float-close::before,#float-close::after {content:"";grid-area:1/1;width:15px;height:1.5px;border-radius:1px;background:currentColor;transform:rotate(45deg);}
      #float-close::after {transform:rotate(-45deg);}
      #float-close:hover {background:#b64153;}
      #float-keep:hover {background:#b1ffef;}
      #float-keep:disabled {opacity:.5;}
      #float-welcome {
        position:absolute;inset:0;z-index:1;display:grid;place-content:center;justify-items:center;gap:9px;
        background:radial-gradient(ellipse at top,#192942,transparent 80%),#0a1120;color:#eef4ff;
        font:600 19px system-ui;cursor:grab;user-select:none;
      }
      #float-welcome::before {content:"";background:url(chrome://browser/content/kivo-mark.svg) center/contain no-repeat;width:42px;height:42px;margin-bottom:6px;}
      #float-welcome small {font:13px system-ui;color:#b8c9e0;}
      @media(max-width:560px){#float-grip {font-size:0;gap:0;}}
    `;
    doc.documentElement.append(style);
    const nav=doc.getElementById("nav-bar");
    const grip=doc.createElement("span");
    grip.id="float-grip";grip.textContent="Float";
    nav.prepend(grip);
    function control(id,label,hint,fn){
      const b=doc.createElement("button");
      b.id=id;b.textContent=label;b.title=hint;b.setAttribute("aria-label",hint);
      b.onclick=fn;nav.append(b);return b;
    }
    const keep=control("float-keep","Keep","Keep in current flow",()=>{
      if(window.closed||keep.disabled)return;
      m.library?.close();m.closeOverview();
      const tab=gBrowser.adoptTab(gb.selectedTab,{tabIndex:gBrowser.tabs.length,selectTab:true});
      if(!tab)return;
      if(keepFlow&&m.owner(keepFlow)&&m.find(tab)!==keepFlow){
        m.insert(tab,keepFlow);
        m.applySelection();
      }
      if(!w.closed)w.close();
      if(window.windowState===window.STATE_MINIMIZED)window.restore();
      window.focus();
      m.focusCard(tab,true);
    });
    control("float-close","","Close Float",()=>w.BrowserCommands.tryToCloseWindow());
    // Keep native text selection once editing starts. Only the input itself
    // is a drag surface, never identity controls, results or page content.
    const input=w.gURLBar.inputField;
    function dragSurface(surface){
      surface.addEventListener("pointerdown",e=>{
        if(!e.isPrimary||e.button!==0||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||
           w.fullScreen||w.windowState!==w.STATE_NORMAL)return;
        if(surface===input&&(input.value&&w.gURLBar.focused||w.gURLBar.view.isOpen))return;
        const id=e.pointerId;
        surface.setPointerCapture(id);
        e.preventDefault();
        const x=w.screenX,y=w.screenY;
        let moving=false;
        function move(ev){
          if(ev.pointerId!==id)return;
          const dx=ev.screenX-e.screenX,dy=ev.screenY-e.screenY;
          if(!moving){
            if(Math.hypot(dx,dy)<5)return;
            moving=true;
            w.gURLBar.view.close();
          }
          w.moveTo(Math.round(x+dx),Math.round(y+dy));
        }
        function end(ev){
          if(ev.pointerId!==id)return;
          surface.removeEventListener("pointermove",move);
          for(const type of ["pointerup","pointercancel","lostpointercapture"])
            surface.removeEventListener(type,end);
          if(ev.type==="pointerup"&&!moving)w.gURLBar.select();
        }
        surface.addEventListener("pointermove",move);
        for(const type of ["pointerup","pointercancel","lostpointercapture"])
          surface.addEventListener(type,end);
      });
    }
    dragSurface(input);
    const welcome=doc.createElement("div");
    if(blank){
      welcome.id="float-welcome";
      welcome.textContent="Search or enter an address";
      const tip=doc.createElement("small");
      tip.textContent="Keep adds the page to your flow. Esc closes Float.";
      welcome.append(tip);
      dragSurface(welcome);
      gb.tabpanels.parentElement.append(welcome);
    }
    const update=()=>{
      keep.disabled=gb.selectedBrowser.currentURI.spec==="about:blank";
      if(!keep.disabled)welcome.remove();
    };
    gb.addProgressListener({onLocationChange:update});
    update();
    w.addEventListener("keydown",e=>{
      if(e.isComposing||e.defaultPrevented||w.gURLBar.view.isOpen||doc.fullscreenElement||
        doc.documentElement.hasAttribute("inDOMFullscreen")||gb.selectedBrowser.hasAttribute("tabDialogShowing"))return;
      if(e.key==="Escape"||e.ctrlKey&&!e.shiftKey&&e.key.toLowerCase()==="w"){
        e.preventDefault();e.stopImmediatePropagation();w.BrowserCommands.tryToCloseWindow();
      }
    },true);
    w.gURLBar.readOnly=false;
    w.focus();
    if(blank)w.gURLBar.select();
  }
})();

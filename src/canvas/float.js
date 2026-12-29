// One temporary, always-on-top Gecko window per originating Kivo window.
// miniWindow keeps it out of session restore and recently closed windows.
(()=>{
  const { floatBounds, floatPanel, floatStripHeight } =
    ChromeUtils.importESModule("chrome://browser/content/CanvasGeometry.sys.mjs");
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
  let lastFloat;
  m.toggleFloat=()=>{
    const w=lastFloat&&!lastFloat.closed?lastFloat:live()?m.floatWindow:[...extras].at(-1);
    if(!w||w.closed)return m.openFloat();
    if(w.windowState===w.STATE_MINIMIZED){w.restore();w.focus();return;}
    if(w.kivoUnroll?.()){w.focus();return;}
    if(w.document.hasFocus())w.minimize();
    else w.focus();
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
      w.kivoUnroll?.();
      w.focus();
      if(url==="about:blank"){if(!w.document.documentElement.hasAttribute("float-board"))w.gURLBar?.select();}
      else if(w.gBrowser?.selectedBrowser&&m.context(w.gBrowser.selectedTab)===(params.userContextId||0)){
        // External links must not navigate a borrowed card.
        if(w.kivoSelectIndependent?.()===false){launch(url,params,{external:true});return;}
        if(m.context(w.gBrowser.selectedTab)!==(params.userContextId||0)){
          return m.openFloat(url,params,destination);
        }
        w.kivoReturnToPage?.();
        URILoadingHelper.openLinkIn(w,url,"current",{...params,targetBrowser:w.gBrowser.selectedBrowser});
      }else{
        if(!w.BrowserCommands.tryToCloseWindow())return;
        m.floatWindow=null;
        m.openFloat(url,params,destination);
      }
      return;
    }
    launch(url,params,null);
  };
  const extras=new Set();
  m.floatViews=extras;
  window.addEventListener("unload",()=>{for(const w of extras)if(!w.closed)w.close();},{once:true});
  // A page has one live owner. Automatic transfers never wake or reclaim it.
  const loans=new Map();
  const liveEnabled=Services.prefs.getBoolPref("cardbrowser.float.liveCards",true);
  m.floatBrowser=t=>loans.get(t)?.tab.linkedBrowser;
  const sourceBrowser=t=>m.floatBrowser(t)??t?.linkedBrowser;
  const eligible=t=>liveEnabled && m.canFloatPage(t) && m.find(t) && !t.closing &&
    !t.pinned && !t.splitview && !m.group(t) && !t.pictureinpicture;
  const canLend=t=>eligible(t) && !t.hasAttribute("pending") && !t.hasAttribute("busy") &&
    t.linkedPanel && t.linkedBrowser.isRemoteBrowser;
  // Restoration is opt-in. Layout, previews and camera motion never call this.
  function whenReady(w,t,valid,ready,failed){
    if(!eligible(t))return failed();
    if(t.hasAttribute("pending"))m.wakePage(t);
    const end=performance.now()+15000;
    function check(){
      if(w.closed||!valid())return;
      if(!t.isConnected||t.closing||!m.find(t)||performance.now()>end)return failed();
      if(canLend(t))return ready();
      w.setTimeout(check,100);
    }
    check();
  }
  m.returnLivePage=t=>loans.get(t)?.restore();
  function returnAll(){
    for(const loan of [...loans.values()])loan.restore();
  }
  if(liveEnabled){
    window.addEventListener("close",e=>{if(e.target===document||e.target===window)returnAll();},true);
    window.addEventListener("beforeunload",e=>{if(e.target===document)returnAll();},true);
    document.getElementById("urlbar-container")?.addEventListener("focusin",()=>m.returnLivePage(gBrowser.selectedTab),true);
    window.addEventListener("unload",e=>{if(e.target===document)returnAll();},true);
    gBrowser.tabContainer.addEventListener("TabClose",e=>m.returnLivePage(e.target),true);
    gBrowser.tabContainer.addEventListener("TabSelect",e=>m.returnLivePage(e.target),true);
  }
  // Match the displayed crop in physical pixels. Round up in steps so
  // continuous zoom doesn't request a new bitmap on every wheel event.
  function previewScale(browser,width,height,dpr){
    const bw=Math.max(1,browser.clientWidth),bh=Math.max(1,browser.clientHeight);
    const target=Math.max(width/bw,height/bh)*dpr;
    return Math.min(2,Math.sqrt(2400000/(bw*bh)),Math.ceil(target*4)/4);
  }
  // Only sample already-painted surfaces. Keep previews in the window and
  // discard late results if the page or its tile changed during capture.
  async function snapshot(browser,cover,requested=0){
    if(privateWindow || !browser?.hasLayers || browser.hasAttribute("data-kivo-playback-notice"))return;
    const uri=browser.currentURI.spec;
    try{
      const scale=requested || previewScale(browser,browser.clientWidth,browser.clientHeight,
        browser.ownerGlobal.devicePixelRatio);
      const bitmap=await browser.drawSnapshot(0,0,0,0,scale*browser.fullZoom,"#fff",true);
      if(!bitmap)return;
      try{
        if(!cover.isConnected || (requested&&uri!==browser.currentURI.spec))return;
        const frame=m.webPanels.frame(cover.ownerDocument,bitmap);
        const old=cover.querySelector("canvas");
        if(old)old.replaceWith(frame);
        else cover.prepend(frame);
      }finally{bitmap.close();}
    }catch{} // Hidden and discarded pages may have no compositor surface.
  }
  function liveSession(w,changed){
    const gb=w.gBrowser,owned=new Map(),returned=new WeakSet();
    w.kivoSelectIndependent=()=>{
      if(!owned.has(gb.selectedTab))return;
      const independent=gb.tabs.find(t=>!t.closing&&!owned.has(t));
      if(!independent)return false;
      gb.selectedTab=independent;
      return true;
    };
    gb.tabpanels.addEventListener("mousedown",e=>{
      if(!e.target.closest?.(".float-live"))return;
      const tab=gb.getTabForBrowser(e.target);
      if(owned.has(tab)){
        owned.get(tab).automatic=false;
        if(gb.selectedTab!==tab)gb.selectedTab=tab;
      }
    },true);
    function restoreAll(){
      for(const loan of [...owned.values()])loan.restore(w.closed);
      return !owned.size;
    }
    // Restore before Gecko tears down its tab listeners. A programmatic
    // window.close() can bypass the chrome close event.
    const close=w.close.bind(w);
    w.close=()=>{if(restoreAll())close();};
    w.addEventListener("close",e=>{
      if((e.target===w.document||e.target===w)&&!restoreAll())e.preventDefault();
    },true);
    w.addEventListener("beforeunload",e=>{if(e.target===w.document)restoreAll();},true);
    w.addEventListener("unload",e=>{if(e.target===w.document)restoreAll();},true);
    gb.tabContainer.addEventListener("TabClose",e=>owned.get(e.target)?.restore(true),true);
    gb.addTabsProgressListener({onLocationChange(browser,progress){
      if(!progress?.isTopLevel)return;
      const loan=owned.get(gb.getTabForBrowser(browser));
      if(loan&&!loan.swapping)m.recordFloatLocation(loan.source,browser);
    }});
    function take(source){
      const prior=loans.get(source);
      if(prior?.host===w)return prior.tab;
      if(!canLend(source))return null;
      if(prior && !prior.restore())return null;
      if(!source.linkedBrowser.browsingContext || source.linkedBrowser.browsingContext.currentWindowGlobal?.hasActivePeerConnections())return null;
      const original=source.linkedBrowser;
      const tab=gb.addWebTab("about:blank",{userContextId:m.context(source),
        preferredRemoteType:original.remoteType,initialBrowsingContextGroupId:original.browsingContext.group.id,
        skipLoad:true,skipAnimation:true});
      const cover=document.createElement("button");
      cover.className="float-away";
      const hint=document.createElement("span");
      hint.textContent="Open in Float · Bring back here";
      cover.append(hint);
      snapshot(original,cover);
      cover.onclick=()=>m.returnLivePage(source);
      const loan={source,tab,host:w,swapping:true,restore};
      function restore(closing=false,automatic=false){
        if(loan.swapping||!owned.has(tab))return false;
        loan.swapping=true;
        try{
          m.recordFloatLocation(source,tab.linkedBrowser);
          gBrowser.swapBrowsers(source,tab);
        }catch(error){
          loan.swapping=false;
          console.error("Float return failed",error);
          return false;
        }
        if(!automatic)returned.add(source);
        loans.delete(source);owned.delete(tab);cover.remove();
        m.recordFloatLocation(source,original);
        gBrowser.setTabTitle(source);
        if(!closing && !tab.closing){
          gb.removeTab(tab,{animate:false,skipSessionStore:true});
          changed();
        }
        m.redrawBoard();
        return true;
      }
      loans.set(source,loan);owned.set(tab,loan);
      try{
        gb.swapBrowsers(tab,source);
      }catch(error){
        loans.delete(source);owned.delete(tab);
        gb.removeTab(tab,{animate:false,skipSessionStore:true});
        console.error("Float transfer failed",error);
        return null;
      }
      loan.swapping=false;
      original.closest(".browserContainer").append(cover);
      tab.linkedBrowser.addEventListener("DOMTitleChanged",()=>{
        if(owned.has(tab)&&!loan.swapping)m.recordFloatLocation(source,tab.linkedBrowser);
      });
      gb.setTabTitle(tab);
      m.redrawBoard();
      return tab;
    }
    return {take,owned,returned,lookup:t=>loans.get(t)?.host===w?loans.get(t).tab:null};
  }
  m.canFloatPage=t=>/^https?:\/\//i.test(sourceBrowser(t)?.currentURI?.spec);
  m.canFloatLive=eligible;
  m.floatLive=(t,host=window)=>{
    if(!eligible(t))return;
    launch("about:blank",{userContextId:m.context(t),
      triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()},{source:t,live:true},host);
  };
  m.floatPage=(t,host=window)=>{
    if(!m.canFloatPage(t)||!m.find(t))return;
    const userContextId=m.context(t);
    launch(sourceBrowser(t).currentURI.spec,{userContextId,
      triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({userContextId,privateBrowsingId:privateWindow?1:0})},
      {source:t},host);
  };
  const board=(spec,host=window)=>launch("about:blank",{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()},spec,host);
  m.floatItem=(n,host=window)=>board({item:n},host);
  m.floatSelection=(list,group=null)=>{if(list.length)board({list,group});};
  m.floatFlow=flow=>board({flow});
  function launch(url,params,spec,host=window){
    const scale=host.devicePixelRatio/host.desktopToDeviceScale;
    const screens=Cc["@mozilla.org/gfx/screenmanager;1"].getService(Ci.nsIScreenManager);
    const screen=screens.screenForRect(host.screenX*scale,host.screenY*scale,
      host.outerWidth*scale,host.outerHeight*scale);
    const x={},y={},w={},h={};
    screen.GetAvailRectDisplayPix(x,y,w,h);
    const {left,top,width,height}=floatBounds({
      left:x.value,top:y.value,width:w.value,height:h.value
    },scale);
    URILoadingHelper.openLinkIn(host,url,"window",{
      ...params,private:privateWindow,miniWindow:true,
      features:"alwaysontop=1,suppressinitialfullscreen,outerWidth="+width+",outerHeight="+height+",screenX="+left+",screenY="+top,
      resolveOnNewWindowCreated(w){
        if(!spec){m.floatWindow=w;return;}
        extras.add(w);
      },
      resolveOnContentBrowserCreated(browser){
        const w=browser.ownerDocument.defaultView;
        if(!w.closed&&(spec||w===m.floatWindow))setup(w,url==="about:blank",spec);
      }
    });
  };
  function separateWindow(node,w,run,page=false){
    node.oncontextmenu=e=>{
      e.preventDefault();e.stopPropagation();
      const doc=w.document,menu=doc.getElementById("float-window-menu");
      if(menu.matches(":popover-open"))menu.hidePopover();
      const image=m.files.canCopyImage(node.card);
      menu.lastChild.hidden=!image;
      menu.lastChild.onclick=image?()=>{
        menu.hidePopover();
        m.files.copyImage(node.card);
      }:null;
      menu.firstChild.textContent=page?"Open independent copy in Float":"Open in new Float window";
      menu.firstChild.onclick=()=>{
        menu.hidePopover();
        doc.querySelector("#float-browse:popover-open")?.hidePopover();
        run();
      };
      menu.showPopover({source:node});
      const r=node.getBoundingClientRect();
      menu.style.left=Math.max(0,Math.min(e.clientX||r.left,w.innerWidth-menu.offsetWidth))+"px";
      menu.style.top=Math.max(0,Math.min(e.clientY||r.bottom,w.innerHeight-menu.offsetHeight))+"px";
      menu.firstChild.focus();
    };
  }
  function contentVisible(doc){
    return !doc.hidden&&!doc.documentElement.hasAttribute("float-rolled");
  }
  function setupBoard(w,spec,grip,openPage,camera,session){
    const doc=w.document,items=m.canvasItems;
    function el(parent,tag,text=""){
      const node=doc.createElement(tag);node.textContent=text;parent.append(node);return node;
    }
    const panel=el(w.gBrowser.tabpanels.parentElement,"div");
    panel.id="float-view";
    const tools=el(doc.getElementById("nav-bar"),"div");
    tools.id="float-tools";
    doc.getElementById("float-compact").before(tools);
    const fit=el(tools,"button","Fit");
    const add=el(tools,"button","Add note…");
    add.id="float-add-note";add.hidden=true;
    const picker=el(doc.documentElement,"div");
    picker.id="float-note-picker";picker.popover="auto";
    add.popoverTargetElement=picker;
    const available=()=>spec.flow&&!spec.flow.unassigned&&m.owner(spec.flow)===m.activeSpace()
      ?items.local().filter(n=>!n.archived&&!n.asset&&items.itemFlow(n)?.unassigned):[];
    add.onclick=()=>{
      picker.replaceChildren();
      el(picker,"strong","Move from Unassigned to "+spec.flow.name);
      for(const n of available()){
        const row=el(picker,"button",m.noteTitle(n));
        row.onclick=()=>{
          picker.hidePopover();
          if(!available().includes(n))return;
          items.assign(n,spec.flow);render();reset();
        };
      }
    };
    const create=el(tools,"button","New note");
    create.hidden=true;
    create.onclick=()=>{
      if(!spec.flow||m.owner(spec.flow)!==m.activeSpace())return;
      open(m.newNote(null,null,spec.flow,{floating:true}));
    };
    const scene=el(panel,"div");scene.id="float-scene";
    const detail=el(panel,"div");detail.id="float-detail";
    let x=0,y=0,z=1,drag=null,opened=null,boxes=[],refresh=null,signature="";
    const label=()=>spec.group?.name||spec.flow?.name||"Selection";
    const valid=n=>items.all().includes(n)&&!n.archived;
    function contents(){
      if(spec.group&&m.flows.some(f=>f.cardGroups?.includes(spec.group)))return m.cardGroups.boxes(spec.group);
      if(spec.list)return spec.list.filter(b=>b.item?valid(b.t):b.t.isConnected&&!b.t.closing);
      if(!m.owner(spec.flow))return [];
      const web=m.activeSpace()===m.owner(spec.flow)?m.board().filter(b=>spec.flow.tabs.includes(b.t)):[];
      // Inactive workspaces and hidden cards may never have had a layout.
      let right=web.reduce((edge,b)=>Math.max(edge,b.x+b.w+32),0);
      const present=new Set(web.map(b=>b.t));
      for(const t of spec.flow.tabs){
        if(present.has(m.representative(t))||t.closing||!t.isConnected||m.representative(t)!==t)continue;
        const p=m.coordinates.get(t);
        const b={t,x:p?.x??right,y:p?.y??0,w:m.widths.get(t)||900,h:m.heights.get(t)||650};
        web.push(b);right=Math.max(right,b.x+b.w+32);
      }
      return web.concat(items.all().filter(n=>!n.archived&&items.itemFlow(n)===spec.flow)
        .map(t=>({t,item:true,x:t.x,y:t.y,w:t.w,h:t.h})));
    }
    const deck=w.gBrowser.tabpanels;
    const input=m.canvasInput,clock={in:-Infinity,out:-Infinity},selected=new Set();
    let focus=null,full=null,space=false,autoTimer,gestureTimer,gesture=null;
    const resize=new w.ResizeObserver(()=>{if(panel.isConnected&&!opened)paint();});
    // Wait for a settled viewport. Returning a page in the main window
    // excludes it from further automatic transfers in this Float session.
    function activateVisible(){
      if(!panel.isConnected||drag||opened||w.closed||!contentVisible(doc))return;
      const pages=boxes.filter(b=>!b.item);
      const visible=b=>full?full===b.t:web.liveAt(z)&&
        web.intersects(b.x,b.y,b.w,b.h,-x/z,-y/z,panel.clientWidth/z,panel.clientHeight/z);
      const targets=pages.filter(b=>full?full===b.t:pages.length<=3||visible(b));
      // Return only automatic loans. A page deliberately opened by the user
      // stays in this window until they choose Return or close the window.
      for(const loan of [...session.owned.values()]){
        if(loan.automatic&&!targets.some(b=>b.t===loan.source)&&
            !loan.tab.linkedBrowser.browsingContext?.currentWindowGlobal?.hasActivePeerConnections())
          loan.restore(false,true);
      }
      let changed=false;
      for(const b of targets){
        if(session.owned.size>=3)break;
        const t=b.t;
        if(loans.has(t)||session.returned.has(t)||waking.has(t)||!canLend(t))continue;
        const tab=session.take(t);
        if(tab){session.owned.get(tab).automatic=true;changed=true;}
      }
      if(changed)render();
    }
    function projected(b){
      return full===b.t?{...b,x:0,y:0,w:panel.clientWidth,h:panel.clientHeight}:b;
    }
    const mounted=new Set(),waking=new Set(),web=m.webPanels;
    const cachedTiles=new Set();
    let previews=0;
    function preview(tile,source,width,height){
      if(tile.capturing || previews>=2 || source.hasAttribute("pending") || privateWindow)return;
      const browser=sourceBrowser(source);
      if(!browser?.hasLayers)return;
      const scale=previewScale(browser,width,height,w.devicePixelRatio);
      if(tile.previewScale>=scale)return;
      if(!cachedTiles.has(tile)&&cachedTiles.size>=12){
        const oldest=[...cachedTiles].find(t=>!t.capturing&&!t.inView);
        if(!oldest)return;
        oldest.querySelector("canvas")?.remove();
        oldest.previewScale=0;
        cachedTiles.delete(oldest);
      }
      cachedTiles.add(tile);
      tile.previewScale=scale;
      tile.capturing=true;
      previews++;
      snapshot(browser,tile,scale).finally(()=>{
        tile.capturing=false;
        previews--;
        if(tile.isConnected&&!opened)w.requestAnimationFrame(()=>{if(panel.isConnected)project();});
      });
    }
    function project(){
      if(!session)return;
      const visible=new Set(),browsers=[];
      const width=panel.clientWidth,height=panel.clientHeight;
      if(!opened&&contentVisible(doc))for(const [i,box] of boxes.entries()){
        if(box.item||full&&box.t!==full)continue;
        const b=projected(box);
        const tile=scene.children[i];
        tile.inView=web.intersects(b.x,b.y,b.w,b.h,-x/z,-y/z,width/z,height/z);
        if(!tile.inView)continue;
        const tab=session.lookup(b.t);
        if(!web.liveAt(z))continue;
        // Only paused pages at live scale need the handoff preview.
        if(!tab){
          if(b.w*z>=56&&b.h*z>=48&&m.canFloatPage(b.t))preview(tile,b.t,b.w*z,b.h*z-Math.max(28,34*z));
          continue;
        }
        const frame = doc.getElementById(tab.linkedPanel);
        if (!frame) continue;
        const rect = floatPanel(b, x, y, z);
        web.place(frame, rect.x, rect.y, rect.w, rect.h, z);
        if(!mounted.has(frame))web.mount(frame,"float-live");
        visible.add(frame);browsers.push(tab.linkedBrowser);
      }
      for(const frame of mounted)if(!visible.has(frame))web.unmount(frame,"float-live");
      mounted.clear();
      for(const frame of visible)mounted.add(frame);
      deck.inert=!visible.size;
      deck.toggleAttribute("float-project",!!visible.size);
      w.gBrowser.cardBrowsers=browsers;
      for(const {tab} of session.owned.values()){
        if(!tab.pictureinpicture)web.activate(tab.linkedBrowser,browsers.includes(tab.linkedBrowser));
      }
    }
    function paint(){
      // Draw at display resolution. Scaling the border with the scene
      // makes a thin edge disappear at fractional zoom levels.
      if(full&&!boxes.some(b=>b.t===full)){full=focus=null;}
      if(session&&!opened&&contentVisible(doc)){
        w.clearTimeout(autoTimer);
        autoTimer=w.setTimeout(()=>{autoTimer=null;activateVisible();},240);
      }
      panel.toggleAttribute("data-full",!!full);
      scene.style.transform="translate("+Math.round(x)+"px,"+Math.round(y)+"px)";
      panel.style.backgroundPosition=x+"px "+y+"px";
      scene.style.setProperty("--strip",floatStripHeight(z)+"px");
      const noteMode = web.noteMode(z, full);
      scene.toggleAttribute("data-map",!web.liveAt(z));
      scene.style.setProperty("--font",Math.min(19,Math.max(11,15*z))+"px");
      for(let i=0;i<boxes.length;i++){
        const b=projected(boxes[i]),tile=scene.children[i];
        if(tile.handle){
          tile.handle.hidden=!!full||b.w*z<44||b.h*z<44;
          tile.handle.style.transform="translate("+Math.round(x+(b.x+b.w)*z-23)+"px,"+
            Math.round(y+(b.y+b.h)*z-23)+"px)";
        }
        if(tile.noteText){
          tile.toggleAttribute("data-readable",noteMode === "readable");
          tile.toggleAttribute("data-summary",noteMode === "summary");
        }else if(!b.item)tile.toggleAttribute("data-summary",!full&&!web.liveAt(z));
        tile.hidden=!!full&&full!==b.t;
        tile.toggleAttribute("data-picked",selected.has(b.t));
        Object.assign(tile.style,{left:Math.round(b.x*z)+"px",top:Math.round(b.y*z)+"px",
          width:Math.max(2,Math.round(b.w*z))+"px",height:Math.max(2,Math.round(b.h*z))+"px",
          borderRadius:Math.max(3,Math.min(18,18*z))+"px"});
      }
      project();
      fit.title="Fit canvas · "+Math.round(z*100)+"%";
    }
    function cameraTo(view){
      z=view.zoom;x=-view.x*z;y=-view.y*z;paint();
    }
    function reset(){
      if(!boxes.length)return;
      focus=full=gesture=null;hand();
      cameraTo(m.fitBounds(boxes,panel.clientWidth,panel.clientHeight));
    }
    function picture(parent,n){
      const img=el(parent,"img");img.alt=n.asset.name;
      m.files.preview(n.asset).then(src=>{
        if(!img.isConnected)return;
        if(src)img.src=src;
        else img.replaceWith(doc.createTextNode("Preview unavailable · "+n.asset.name));
      });
    }
    function render(){
      if(drag)return;
      add.hidden=!available().length;
      create.hidden=!spec.flow||m.owner(spec.flow)!==m.activeSpace();
      if(grip.textContent!==label())grip.textContent=label();
      boxes=contents();
      for(const t of selected)if(!boxes.some(b=>b.t===t))selected.delete(t);
      const next=JSON.stringify(boxes.map(b=>[b.x,b.y,b.w,b.h,b.item?b.t.id:m.identity(b.t),
        b.t.title,b.t.icon,b.t.body,b.item?null:m.cardName(b.t),sourceBrowser(b.t)?.currentURI?.spec,
        !b.item&&!!session?.lookup(b.t),!b.item&&!!session&&!!eligible(b.t),!b.item&&b.t.hasAttribute("pending")]));
      if(next===signature)return;
      signature=next;cachedTiles.clear();scene.replaceChildren();overlay.replaceChildren(area);
      panel.toggleAttribute("empty",!boxes.length);
      for(const b of boxes){
        const t=b.t,ready=!b.item&&session&&!session.lookup(t)&&eligible(t);
        const tile=el(scene,ready?"div":"button");
        tile.className="float-tile";
        tile.card=b.t;
        if(editable(b)){
          const handle=el(overlay,"i");
          handle.className="float-size";handle.title="Drag to resize";
          handle.card=t;tile.handle=handle;
        }
        if(b.item||m.canFloatPage(t))separateWindow(tile,w,()=>b.item?m.floatItem(t,w):m.floatPage(t,w),!b.item);
        tile.title=b.item?m.noteTitle(t):m.cardName(t);
        tile.style.setProperty("--tint",m.flowAccent(b.item?items.itemFlow(t):m.find(t)));
        const heading=el(tile,ready?"button":"strong",b.item?m.noteTitle(t):m.cardName(t,session?.lookup(t)?.linkedBrowser.contentTitle));
        heading.className="float-heading";
        if(!b.item)heading.title="Open in Page view";
        if(b.item){
          if(t.asset)picture(tile,t);
          else {
            items.noteIcon(heading,t);
            heading.prepend(heading.lastChild);
            tile.noteText=el(tile,"span",t.body);
            tile.noteText.className="float-note-body";
          }
          tile.onclick=()=>open(t);
        }else{
          const badge=el(tile,"div");badge.className="float-badge";
          badge.append(m.pageIcon(t,18));
          tile.prepend(badge);
          el(tile,"small",m.find(t)?.name||"").className="float-flow";
          tile.disabled=!m.canFloatPage(t);
          const domain=el(tile,"span",tile.disabled?"Open in Kivo":sourceBrowser(t).currentURI.prePath);
          domain.className="float-domain";
          tile.toggleAttribute("data-live",!!session?.lookup(t));
          if(ready){
            const asleep=t.hasAttribute("pending");
            const activate=el(tile,"button",waking.has(t)?"Opening…":asleep?"Wake on canvas":"Use live page");
            activate.disabled=waking.has(t);
            activate.title=asleep?"Wake this card here":"Continue here without reloading";
            activate.className="float-activate";
            activate.onclick=e=>{
              e.stopPropagation();
              waking.add(t);
              activate.disabled=true;activate.textContent="Opening…";
              const fail=()=>{
                waking.delete(t);
                const retry=scene.children[boxes.findIndex(box=>box.t===t)]?.querySelector(".float-activate");
                if(retry){retry.disabled=false;retry.textContent="Retry live page";}
              };
              whenReady(w,t,()=>panel.isConnected&&!opened&&boxes.some(box=>box.t===t),()=>{
                waking.delete(t);
                if(!session.take(t))return fail();
                if(!web.liveAt(z)){
                  z=Math.max(.35,Math.min(1,(panel.clientWidth-48)/b.w,(panel.clientHeight-48)/b.h));
                  x=(panel.clientWidth-b.w*z)/2-b.x*z;y=(panel.clientHeight-b.h*z)/2-b.y*z;
                }
                signature="";render();
              },fail);
            };
          }
          tile.onclick=()=>openPage(t);
        }
      }
      paint();
    }
    let release=null;
    function clearEditor(){
      release?.();release=null;
      detail.replaceChildren();
    }
    function overview(){
      clearEditor();
      opened=null;refresh=null;grip.textContent=label();
      detail.hidden=true;scene.hidden=fit.hidden=false;overlay.hidden=false;
      render();paint();
    }
    const edit=el(tools,"button","Edit");
    edit.id="float-edit";edit.hidden=true;
    tools.insertBefore(edit,create);
    function read(n){
      clearEditor();
      let shown;
      const content=el(detail,"article");
      content.className="note-markdown float-reader";
      edit.onclick=()=>open(n);
      refresh=()=>{
        if(!valid(n)){
          edit.hidden=true;detail.textContent="Note unavailable";refresh=null;
          return;
        }
        if(grip.textContent!==m.noteTitle(n))grip.textContent=m.noteTitle(n);
        const busy=items.editing(n);
        edit.hidden=false;edit.disabled=busy;
        edit.title=busy?"Editing in another window":"Edit note";
        if(shown===n.body&&content.busy===busy)return;
        const top=content.scrollTop;
        shown=n.body;content.busy=busy;
        items.renderNote(n,content);
        if(!content.childElementCount)el(content,"p","Empty note");
        for(const check of content.querySelectorAll("input"))check.disabled=busy;
        content.scrollTop=top;
      };
      refresh();
    }
    async function openFile(n){
      const a=n.asset,type=m.files.kind(a);
      const body=el(detail,"section");body.className="float-file";
      const info=el(body,"small",a.name+" · "+m.files.size(a.size));
      const save=el(body,"button","Save a copy…");save.onclick=()=>m.files.saveCopy(n);
      const fail=()=>{if(body.isConnected)info.textContent=a.name+" · Preview unavailable. Save a copy to open it.";};
      try{
        if(type==="pdf"){
          const frame=await m.files.pdfFrame(a,body);
          if(frame)frame.style.cssText="width:100%;flex:1;min-height:0";
          return;
        }
        if(!["audio","video","image"].includes(type))return;
        const bytes=await m.files.read(a);
        if(!body.isConnected)return;
        const media=el(body,type==="image"?"img":type);
        const url=w.URL.createObjectURL(new w.Blob([bytes],{type:m.files.mime(a)}));
        release=()=>{media.pause?.();media.removeAttribute("src");media.load?.();w.URL.revokeObjectURL(url);};
        media.onerror=fail;
        if(type!=="image")media.controls=true;
        media.src=url;
      }catch{fail();}
    }
    function open(n,reading=false){
      lastNote=n;
      edit.hidden=true;
      if(waking.size){waking.clear();signature="";}
      opened=n;overlay.hidden=true;project();add.hidden=create.hidden=true;
      grip.textContent=m.noteTitle(n);scene.hidden=fit.hidden=true;
      clearEditor();detail.hidden=false;
      if(n.asset){openFile(n);return;}
      const done=()=>spec.item?read(n):overview();
      if(reading){read(n);return;}
      if(!valid(n)){el(detail,"small","Note unavailable");return;}
      if(items.editing(n)){
        const status=el(detail,"small","Editing in another window · Read only");
        const text=el(detail,"textarea");
        text.readOnly=true;text.value=n.body;
        refresh=()=>{
          if(!valid(n)){status.textContent="Note unavailable";text.value="";}
          else if(!items.editing(n))open(n);
          else if(text.value!==n.body)text.value=n.body;
        };
        return;
      }
      release=items.floatEditor(w,detail,n,done);
      refresh=()=>{
        if(!valid(n)){clearEditor();detail.textContent="Note unavailable";refresh=null;}
        else if(grip.textContent!==m.noteTitle(n))grip.textContent=m.noteTitle(n);
      };
    }
    fit.onclick=reset;
    const events=new w.AbortController();
    // Window wheel handlers must be able to cancel native scrolling after
    // the canvas takes a gesture. Leave content-owned events untouched.
    const listen = (type, fn) => w.addEventListener(type, fn, {
      capture: true,
      passive: false,
      signal: events.signal
    });
    const overlay=el(panel.parentElement,"div");overlay.id="float-overlay";
    const area=el(overlay,"div");area.id="float-area";area.hidden=true;
    let suppress=false;
    function hand(){
      doc.documentElement.toggleAttribute("float-moving",!!(space||drag?.moved||gesture));
    }
    function align(b){
      full=null;
      cameraTo(input.aligned(b));
    }
    function hit(e){
      const r=panel.getBoundingClientRect();
      return boxes.find(b=>full?b.t===full:web.intersects(b.x,b.y,b.w,b.h,
        (e.clientX-r.left-x)/z,(e.clientY-r.top-y)/z,0,0));
    }
    listen("wheel",e=>{
      if (opened || drag) return;
      const overPage = e.target.closest?.(".float-live");
      if (!overPage && !panel.contains(e.target) && !overlay.contains(e.target)) return;
      const intent = input.wheelIntent(e, {
        hand: space,
        gesture,
        background: !overPage,
        scrollable: !gesture && e.target.closest?.(".float-tile[data-readable] .float-note-body")
      });
      if (!intent?.owns) return;
      const { pixels, pinch, pan } = intent;
      if(!e.deltaY&&!e.deltaX)return;
      e.preventDefault();e.stopPropagation();
      const ticks=input.wheelTicks(clock,e,intent);
      if(ticks===0)return;
      const unit=input.unit(e,panel.clientWidth);
      if(pixels&&(pan||pinch)){
        gesture=pan?"pan":"pinch";hand();
        w.clearTimeout(gestureTimer);
        gestureTimer=w.setTimeout(()=>{gesture=null;hand();},180);
      }
      if(pan||e.shiftKey){
        if(full)return;
        focus=null;
        x-=unit*(e.shiftKey&&!e.deltaX?e.deltaY:e.deltaX);
        if(!e.shiftKey)y-=unit*e.deltaY;
        paint();return;
      }
      const delta=e.deltaY*unit;
      if(!delta)return;
      const r=panel.getBoundingClientRect();
      switch(input.step(clock,e,delta,z,pinch,!!full)){
        case "focus":{
          const b=hit(e);
          if(focus&&(focus.t===b?.t||input.sameTarget(focus,e.clientX,e.clientY))){
            full=focus.t;x=y=0;paint();
          }else if(b){
            focus={t:b.t,x:e.clientX,y:e.clientY};align(b);
          }
          break;
        }
        case "restore":align(boxes.find(b=>b.t===full));break;
        case "zoom":
          focus=null;
          cameraTo(input.zoomAt({x:-x/z,y:-y/z},z,input.wheelDelta(e,delta,pinch,ticks),pinch,e.clientX-r.left,e.clientY-r.top,
            delta<0&&!pinch?hit(e):null,r));
          break;
      }
    });
    const editable=b=>!b.locked&&!m.coordinates.get(b.t)?.locked&&
      m.activeSpace()===m.owner(b.item?items.itemFlow(b.t):m.find(b.t));
    listen("click",e=>{
      if(suppress&&e.detail){e.preventDefault();e.stopImmediatePropagation();suppress=false;}
    });
    listen("pointerdown",e=>{
      suppress=false;
      if(opened||full||e.button>1||!e.isPrimary||e.target.closest?.(".float-activate"))return;
      const pan=e.button===1||e.altKey||space;
      if(!panel.contains(e.target)&&!overlay.contains(e.target)&&!(pan&&e.target.closest?.(".float-live")))return;
      const tile=e.target.closest?.(".float-tile,.float-size");
      const anchor=tile&&boxes.find(b=>b.t===tile.card);
      const sizing=tile?.classList.contains("float-size");
      if(!pan&&anchor&&!sizing&&(e.shiftKey||e.ctrlKey||e.metaKey)){
        if(!selected.delete(anchor.t))selected.add(anchor.t);
        suppress=true;e.preventDefault();paint();return;
      }
      if(!pan&&anchor&&!editable(anchor))return;
      if(!pan&&anchor&&!selected.has(anchor.t))selected.clear();
      const moves=anchor?boxes.filter(b=>editable(b)&&(b===anchor||!sizing&&selected.has(b.t))):[];
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:x,top:y,pan,anchor,sizing,moves,
        space:m.activeSpace(),rest:boxes.filter(b=>!moves.includes(b)),original:boxes,
        rect:panel.getBoundingClientRect(),previous:new Set(selected),add:e.shiftKey||e.ctrlKey||e.metaKey,
        targets:boxes.map((b,i)=>({t:b.t,rect:scene.children[i].getBoundingClientRect()}))};
      if(pan||sizing)e.preventDefault();
    });
    listen("pointermove",e=>{
      const d=drag;
      if(!d||d.id!==e.pointerId||!e.buttons)return;
      const dx=e.clientX-d.x,dy=e.clientY-d.y;
      if(!d.moved&&Math.hypot(dx,dy)<5)return;
      if(!d.moved){
        panel.setPointerCapture(e.pointerId);
        d.moved=suppress=true;focus=null;hand();
      }
      e.preventDefault();
      if(d.pan){x=d.left+dx;y=d.top+dy;}
      else if(!d.anchor){
        const rect=m.selectionRect(d,e);
        area.hidden=false;
        Object.assign(area.style,{left:rect.x-d.rect.left+"px",top:rect.y-d.rect.top+"px",
          width:rect.w+"px",height:rect.h+"px"});
        selected.clear();for(const t of rect.next)selected.add(t);
      }else{
        if(d.sizing){
          const b=d.anchor;
          const bounds=m.dragBounds(b,b.item?b.t:{},{zoom:z},d.rest,true,1,1,dx,dy,e,
            b.item?260:280,b.item?180:153);
          d.changes=[{...b,...bounds,w:Math.min(8212,bounds.w),h:Math.min(16500,bounds.h)}];
        }else{
          const {dx:u,dy:v}=m.moveDelta(d,dx,dy,z,e.shiftKey);
          d.changes=d.moves.map(b=>({...b,x:b.x+u,y:b.y+v}));
        }
        boxes=d.original.map(b=>d.changes.find(c=>c.t===b.t)||b);
      }
      paint();
    });
    function finish(e){
      const d=drag;
      if(!d||e.pointerId!=null&&e.pointerId!==d.id)return;
      drag=null;hand();area.hidden=true;
      if(panel.hasPointerCapture(d.id))panel.releasePointerCapture(d.id);
      if(e.type!=="pointerup"){
        x=d.left;y=d.top;selected.clear();for(const t of d.previous)selected.add(t);
      }else if(d.changes&&d.space===m.activeSpace()&&d.changes.every(editable)){
        const [b]=d.changes;
        let saved=false;
        if(!d.sizing)saved=m.moveBoxes(d.changes);
        else if(b.item&&valid(b.t)){
          Object.assign(b.t,{w:b.w,h:b.h});items.change();m.redrawBoard();saved=true;
        }else if(!b.item&&b.t.isConnected){
          m.sizeCard(b.t,b.w,b.h);saved=true;
        }
        if(saved&&spec.list)spec.list=boxes;
      }else if(!d.moved&&!d.anchor&&!d.add&&!d.pan)selected.clear();
      boxes=d.original;render();paint();
    }
    for(const type of ["pointerup","pointercancel","deactivate"])listen(type,finish);
    listen("keydown",e=>{
      if(opened||e.target.closest?.("input,textarea,[contenteditable],:popover-open"))return;
      if(e.key==="Escape"&&(drag||selected.size||full)){
        e.preventDefault();e.stopImmediatePropagation();
        if(drag)finish(e);
        else if(full)align(boxes.find(b=>b.t===full));
        else {selected.clear();paint();}
      }
      if(e.code==="Space"&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target.localName!=="browser"){
        e.preventDefault();space=true;hand();
      }
    });
    listen("keyup",e=>{if(e.code==="Space"){space=false;hand();}});
    listen("deactivate",()=>{space=false;hand();});
    resize?.observe(panel);
    let lastNote=spec.returnNote||null;
    if(spec.item)open(spec.item,!!spec.returning||!!spec.item.body?.trim());
    else {
      overview();
      if(camera){({x,y,z,focus,full}=camera);paint();}
      else w.requestAnimationFrame(()=>{if(panel.isConnected)reset();});
    }
    let refreshTimer;
    function refreshBoard(){
      if(opened){
        if(opened.asset&&!valid(opened)){clearEditor();detail.textContent="File unavailable";}
        refresh?.();
      }else if(!drag){
        render();
        // An awake page may still have been loading when the camera settled.
        if(session&&!autoTimer&&session.owned.size<3)activateVisible();
      }
    }
    // Stop polling the source workspace while the board is invisible. Keep
    // the loans, editor and camera intact and catch up once on return.
    function visibility(){
      if(!contentVisible(doc)){
        w.clearInterval(refreshTimer);refreshTimer=null;
        w.clearTimeout(autoTimer);autoTimer=null;
        project();
      }else if(!refreshTimer){
        refreshTimer=w.setInterval(refreshBoard,750);
        // Let paint schedule activation after the restored size settles.
        // The rolled-up viewport may still be in effect on this tick.
        if(opened)refreshBoard();
        else {render();paint();}
      }
    }
    if(contentVisible(doc))refreshTimer=w.setInterval(refreshBoard,750);
    const dispose=()=>{
      resize.disconnect();
      events.abort();overlay.remove();
      doc.documentElement.removeAttribute("float-moving");
      if(session){opened=true;project();}
      w.clearInterval(refreshTimer);clearEditor();panel.remove();tools.remove();picker.remove();
      w.clearTimeout(autoTimer);w.clearTimeout(gestureTimer);
      return {x,y,z,focus,full};
    };
    dispose.escape=()=>!opened&&!!(drag||selected.size||full);
    dispose.pageItem=()=>{
      const target=opened||full||focus?.t||lastNote;
      return target&&valid(target)&&(opened||boxes.some(b=>b.t===target))?target:null;
    };
    dispose.refresh=()=>{if(!opened&&contentVisible(doc))render();};
    dispose.visibility=visibility;
    return dispose;
  }
  function setup(w,blank,spec){
    if(spec)w.addEventListener("unload",()=>extras.delete(w),{once:true});
    const doc=w.document,gb=w.gBrowser;
    lastFloat=w;
    w.addEventListener("activate",()=>{lastFloat=w;});
    w.addEventListener("unload",()=>{if(lastFloat===w)lastFloat=null;},{once:true});
    const style=doc.createElement("style");
    style.textContent=`
      :root[mini-window] #TabsToolbar {display:none!important;}
      :root[mini-window] #navigator-toolbox {position:relative!important;z-index:5!important;transform:none!important;opacity:1!important;transition:none!important;}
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
      #float-keep:has(~ #float-more:not([hidden])) {margin-right:0;border-radius:8px 0 0 8px;}
      #float-more,#float-roll,#float-compact {display:grid;place-items:center;align-self:center;border:0;background:none;color:#d1dcee;border-radius:8px;width:32px;height:32px;padding:0;-moz-window-dragging:no-drag;}
      #float-more {background:#7af2db;color:#0a2425;border-left:1px solid #15253742;border-radius:0 8px 8px 0;margin-right:5px;}
      #float-more:disabled {opacity:.5;}
      #float-more:is(:hover,[aria-expanded=true]) {background:#b1ffef;}
      #float-roll:hover,#float-compact:hover {background:#ffffff17;}
      :is(#float-more,#float-roll,#float-compact,#float-menu) svg {width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round;stroke-linecap:round;}
      #float-menu {position:fixed;inset:43px 12px auto auto;margin:0;background:#151f32;color:#f0f5ff;width:min(278px,90vw);box-sizing:border-box;max-height:calc(100vh - 52px);padding:9px;border:1px solid #425574;border-radius:13px;box-shadow:0 14px 42px #0007;font:13px system-ui;color-scheme:dark;-moz-window-dragging:no-drag;}
      #float-menu :is(strong,small){display:block;padding:7px 10px;overflow-wrap:anywhere;}
      #float-menu small {color:#a2b5cf;text-transform:uppercase;letter-spacing:.08em;font-weight:600;}
      #float-menu input {box-sizing:border-box;width:100%;padding:8px;background:#0d1626;border:1px solid #435575;border-radius:7px;color:inherit;}
      #float-menu button {padding:8px 10px;border:0;border-radius:7px;width:100%;color:inherit;background:none;display:flex;align-items:center;gap:10px;font:inherit;}
      #float-menu button span,#float-origin,#float-grip {white-space:nowrap;text-overflow:ellipsis;overflow:hidden;}
      #float-menu button i {margin-left:auto;display:grid;}
      #float-menu section button::before {content:"";border-radius:50%;background:var(--dot);flex:none;width:8px;height:8px;}
      #float-menu>button,#float-menu [aria-current]{color:#7af2db;background:#7af2db0c;}
      #float-menu>button {margin-top:6px;}
      #float-menu button:is(:hover,:focus-visible){background:#ffffff14;}
      #float-origin {display:none;}
      :root:is([float-board],[float-compact]) :is(#nav-bar-customization-target,#float-keep,#float-more,#PanelUI-button){display:none!important;}
      :root:is([float-board],[float-compact]) #float-grip {flex:1;}
      :root[float-rolled] {min-height:0!important;min-width:0!important;}
      :root[float-rolled] #browser {opacity:0!important;pointer-events:none!important;min-height:0!important;}
      #float-grip > span {min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      #float-grip::before {flex:none;}
      :root[float-rolled] #nav-bar {height:36px!important;min-height:36px!important;}
      :root[float-rolled] #nav-bar > :not(#float-grip,#float-roll,#float-close) {display:none!important;}
      :root[float-rolled] #float-grip {flex:1;min-width:0;max-width:none;font-size:13px;gap:6px;}
      :root[mini-window][float-compact]:not([float-rolled]) #navigator-toolbox {
        position:absolute!important;inset:0 0 auto 0;z-index:10!important;
        transform:translateY(-100%)!important;
        transition:transform 140ms ease-out!important;
      }
      #float-reveal {display:none;}
      :root[float-compact]:not([float-rolled],[float-revealed]) #float-reveal {
        display:block;position:fixed;inset:0 0 auto;z-index:9;width:100%;height:14px;
        border:0;padding:0;background:transparent;cursor:pointer;-moz-window-dragging:no-drag;
      }
      #float-reveal::after {content:"";position:absolute;left:50%;top:6px;transform:translateX(-50%);
        width:54px;height:4px;border-radius:4px;background:#bdece7;box-shadow:0 1px 4px #000a;}
      :root[mini-window][float-compact][float-revealed]:not([float-rolled]) #navigator-toolbox,
      :root[mini-window][float-compact]:not([float-rolled]) #navigator-toolbox:is(:hover,:has(:focus-visible),:has(#float-launcher[aria-expanded=true])) {
        transform:none!important;
      }
      @media (prefers-reduced-motion:reduce){
        :root[mini-window][float-compact]:not([float-rolled]) #navigator-toolbox {transition:none!important;}
      }
      :root[float-compact] #nav-bar {min-height:34px!important;}
      :root[float-compact]:not([float-board]) #float-origin {display:block;flex:8;color:#bcd0e8;-moz-window-dragging:drag;}
      :root[float-board] #float-grip {font-size:13px;gap:6px;}
      /* Inset the entire projection, including Gecko panels and resize handles. */
      :root[float-compact][float-board] #browser:has(#float-view:not([data-full]) > #float-scene:not([hidden])) {
        padding-top:3px!important;background:#0b1220!important;
      }
      #float-overlay {position:absolute;inset:0;overflow:clip;pointer-events:none;z-index:4;}
      #float-area {position:absolute;background:#7af2db22;border:1px solid #7af2db;border-radius:4px;}
      .float-size {position:absolute;left:0;top:0;width:19px;height:19px;pointer-events:auto;cursor:nwse-resize;}
      .float-size::after {content:"";position:absolute;inset:4px 0 0 4px;border:solid #bfcedf;border-width:0 2px 2px 0;border-radius:0 0 12px;}
      #float-scene .float-tile[data-picked] {outline:2px solid #7af2db;outline-offset:1px;}
      #float-view[data-full] .float-tile {border:0;border-radius:0!important;}
      #float-view[data-full] .float-tile span {overflow:auto;}
      #float-scene .float-tile[hidden],#float-overlay [hidden] {display:none!important;}
      :root[float-moving] #tabbrowser-tabpanels[float-project] > .float-live,
      :root[float-moving] .float-size,:root[float-hand] .float-size {pointer-events:none!important;}
      :root[float-moving] #float-view {cursor:grabbing;}
      #float-view {position:absolute;inset:0;z-index:2;overflow:hidden;background:radial-gradient(#435169 1px,transparent 1px) 0 0/20px 20px #0b1220;color:#e3edff;font:14px system-ui;cursor:crosshair;}
      #float-scene .float-activate {position:absolute;left:50%;top:56%;transform:translate(-50%,-50%);white-space:nowrap;
        font:600 13px system-ui;border:1px solid #affff0;background:#7af2db;color:#09282a;cursor:pointer;padding:8px 14px;border-radius:9px;box-shadow:0 4px 16px #040b1755;}
      #float-scene .float-activate:hover {background:#acffed;}
      #float-scene .float-activate:disabled {background:#283948;color:#d3e1ed;cursor:progress;}
      :root[float-hand] #tabbrowser-tabpanels[float-project] > .float-live {pointer-events:none!important;}
      :root[float-hand] #float-view * {pointer-events:none;}
      .float-tile canvas {position:absolute;inset:var(--strip) 0 0;width:100%;height:calc(100% - var(--strip));object-fit:cover;object-position:top;pointer-events:none;}
      .float-domain {position:relative;align-self:center;font-size:.9em;color:#c3d4ea;}
      #float-scene .float-tile:has(canvas) .float-domain {display:none;}
      #float-scene .float-tile[data-live] .float-heading::before {content:"";display:inline-block;width:7px;height:7px;background:#7af2db;border-radius:50%;margin-inline-end:8px;}
      #float-scene[data-map] .float-activate {display:none;}
      #float-scene .float-tile:focus-within {border-color:var(--tint);}
      #tabbrowser-tabpanels[float-project] {overflow:clip!important;clip-path:inset(0);position:relative;z-index:3;pointer-events:none;background:transparent!important;}
      #tabbrowser-tabpanels[float-project] > :not(.float-live) {visibility:hidden!important;}
      #tabbrowser-tabpanels[float-project] > .float-live {
        position:absolute!important;inset:0 auto auto 0!important;visibility:visible!important;pointer-events:auto;
        width:var(--card-width)!important;height:var(--card-height)!important;overflow:clip;border-radius:0 0 14px 14px;
        transform-origin:0 0;transform:scale(var(--canvas-scale)) translate(var(--card-x),var(--card-y));
      }
      #float-view[empty]::after {content:"No cards in this flow";position:absolute;inset:45% 0;text-align:center;color:#aec0d8;}
      #float-scene {position:absolute;transform-origin:0 0;inset:0;}
      .float-tile {box-sizing:border-box;position:absolute;display:flex;flex-direction:column;text-align:left;gap:.6em;background:#172338;border:1px solid color-mix(in srgb,var(--tint) 70%,#43536e);color:inherit;border-radius:18px;font:var(--font) system-ui;overflow:hidden;padding:0;cursor:pointer;}
      .float-tile:hover {border-color:var(--tint);}
      .float-tile .float-heading {flex:none;font:600 1em system-ui;border:0;text-align:left;cursor:pointer;height:calc(var(--strip) - 1px);box-sizing:border-box;width:100%;background:#202e44;color:var(--tint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 .85em;line-height:calc(var(--strip) - 1px);}
      .float-tile span {padding:0 .85em;white-space:pre-wrap;overflow-wrap:anywhere;}
      .float-heading .note-icon {width:1.1em;height:1.1em;vertical-align:middle;margin-right:.5em;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linejoin:round;}
      .float-tile:not([data-summary]) :is(.float-badge,.float-flow),.float-tile[data-summary][data-live] .float-heading::before {display:none!important;}
      .float-tile[data-summary]:has(.float-badge) {align-items:center;gap:3px;container-type:size;}
      #float-view .float-badge img {display:block;width:18px;height:18px;}
      .float-flow {max-width:90%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--tint);}
      @container (height < 74px) or (width < 96px) {.float-flow {display:none;}}
      @container (height < 48px) or (width < 56px) {.float-badge + .float-heading {display:none;}}
      #float-scene .float-tile[data-summary] :is(canvas,.float-domain,.float-note-body) {display:none;}
      .float-tile[data-summary] {justify-content:center;}
      .float-tile[data-summary] .float-heading {text-align:center;height:auto;background:none;line-height:1.25;padding:0 3px;font-size:12px;}
      .float-tile[data-summary] .note-icon {display:block;margin:0 auto 3px;width:1.45em;height:1.45em;}
      .float-tile[data-readable] .float-note-body {flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;}
      #float-view img {object-fit:contain;width:100%;min-height:0;flex:1;pointer-events:none;}
      #float-detail:not([hidden]) {position:absolute;inset:0;display:flex;flex-direction:column;background:#111b2e;cursor:auto;}
      #float-detail small {padding:8px 18px;color:#ffce99;}
      #float-detail > textarea {flex:1;padding:16px;color:inherit;background:none;border:0;font:16px/1.6 system-ui;}
      #float-detail #note-editor {position:absolute;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;border:0;border-radius:0;}
      #float-detail #note-editor .note-size,
      :root[float-compact] #float-detail #note-editor :is(.note-toolbar,.note-backlinks,.note-markdown) {display:none;}
      #float-detail .float-reader {padding:22px 24px;font:16px/1.6 system-ui;color:#edf4ff;}
      :root[float-compact] #float-detail #note-editor header {padding-top:16px;}
      :root[float-compact] #float-detail .note-columns {display:flex;}
      :root[float-compact] #float-detail textarea {flex:1;}
      #float-window-menu {position:fixed;inset:auto;margin:0;background:#151f32;border:1px solid #425574;border-radius:10px;padding:4px;}
      #float-window-menu button:not([hidden]) {display:block;text-align:left;width:100%;padding:8px 12px;background:none;border:none;border-radius:6px;font:13px system-ui;color:#edf4ff;cursor:pointer;}
      #float-window-menu button:is(:hover,:focus-visible) {background:#293952;}
      #float-tools,#float-switch {display:flex;align-items:center;align-self:center;flex:none;}
      #float-tools {flex-shrink:1;min-width:0;overflow-x:auto;scrollbar-width:thin;}
      #float-note-picker {position:fixed;inset:43px 12px auto auto;margin:0;padding:12px;width:min(300px,85vw);max-height:65vh;overflow:auto;border:1px solid #425574;border-radius:12px;background:#151f32;color:#edf4ff;font:13px system-ui;}
      #float-note-picker strong {display:block;padding:6px 8px 10px;color:#96eddf;overflow-wrap:anywhere;}
      #float-note-picker button {display:block;width:100%;text-align:left;padding:9px;border:0;border-radius:7px;color:inherit;background:none;font:inherit;overflow-wrap:anywhere;}
      #float-note-picker button:hover {background:#ffffff14;}
      #float-switch {margin-right:6px;background:#0c1423;border-radius:8px;}
      #float-tools button:hover {background:#374962;}
      #float-launcher,#float-tools button:not([hidden]),#float-switch button {box-sizing:border-box;white-space:nowrap;display:flex;align-items:center;gap:6px;background:#233048;color:#e5efff;border:1px solid #394961;border-radius:8px;align-self:center;height:32px;margin-right:5px;font:600 12px system-ui;padding:0 10px;-moz-window-dragging:no-drag;}
      #float-switch button {margin:0;background:none;border-color:transparent;color:#b6c5dc;}
      #float-switch button[aria-pressed=true] {background:#273a4d;border-color:#405872;color:#8cf3df;}
      #float-switch button:hover {color:white;}
      #float-welcome[hidden],:root[float-compact] #float-tools:not(:has(#float-edit:not([hidden]))) {display:none!important;}
      @media(max-width:740px){#float-tools button:not([hidden]),#float-switch button {padding-inline:6px;}}
      @media(max-width:560px){
        #float-grip {padding:0 4px;}
        :root:not([float-board],[float-rolled]) #float-grip {max-width:32px;font-size:0;gap:0;}
        #float-switch button {padding-inline:4px;}
      }
      #float-launcher:is(:hover,[aria-expanded=true]) {color:#7af2db;background:#29404d;}
      :is(#float-launcher,#float-browse) svg {width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round;}
      #float-browse {position:fixed;inset:43px 12px auto auto;margin:0;background:#151f32;color:#edf4ff;width:min(365px,94vw);box-sizing:border-box;max-height:calc(100vh - 52px);padding:10px;border:1px solid #425574;border-radius:13px;box-shadow:0 14px 42px #0007;font:13px system-ui;color-scheme:dark;-moz-window-dragging:no-drag;}
      #float-browse input {box-sizing:border-box;width:100%;padding:9px 11px;background:#0d1626;border:1px solid #435575;border-radius:7px;color:inherit;font:inherit;}
      #float-browse input:focus {outline:1px solid #7af2db;}
      #float-browse small {display:block;padding:14px 9px 5px;color:#a2b5cf;text-transform:uppercase;letter-spacing:.08em;font-weight:600;}
      #float-browse :is(div,button){display:flex;align-items:center;gap:7px;min-width:0;}
      #float-browse button {padding:9px;border:0;border-radius:7px;color:inherit;background:none;font:inherit;}
      #float-browse div button:first-child {flex:1;color:var(--dot);font-weight:600;}
      #float-browse div button:last-child {font-size:12px;background:#ffffff09;padding:6px 10px;}
      #float-browse section>button :is(img,b) {width:16px;height:16px;flex:none;}
      #float-detail .float-file {display:flex;flex:1;min-height:0;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:10px;}
      #float-detail .float-file :is(video,img,browser) {min-height:0;flex:1;width:100%;object-fit:contain;}
      #float-detail .float-file audio {width:90%;}
      #float-detail .float-file button {background:#22324a;color:inherit;border:0;border-radius:7px;padding:8px 14px;}
      #float-browse section>button {width:100%;padding-left:32px;}
      #float-browse span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      #float-browse i {margin-left:auto;color:#a7bad6;font:12px system-ui;}
      #float-browse [aria-expanded=true] svg {transform:rotate(90deg);}
      #float-browse button:is(:hover,:focus-visible) {background:#ffffff14;color:#7af2db;}
      @media(max-width:660px){#float-launcher {font-size:0;gap:0;}}

      #float-welcome {
        position:absolute;inset:0;z-index:1;display:grid;place-content:center;justify-items:center;gap:9px;
        background:radial-gradient(ellipse at top,#192942,transparent 80%),#0a1120;color:#eef4ff;
        font:600 19px system-ui;cursor:grab;user-select:none;
      }
      #float-welcome::before {content:"";background:url(chrome://browser/content/kivo-mark.svg) center/contain no-repeat;width:42px;height:42px;margin-bottom:6px;}
      #float-welcome small {font:13px system-ui;color:#b8c9e0;}
    `;
    const sheet=doc.createElement("link");
    sheet.rel="stylesheet";sheet.href="chrome://browser/content/notes.css";
    const separate=doc.createElement("div");
    separate.id="float-window-menu";separate.popover="auto";
    separate.append(doc.createElement("button"));
    separate.firstChild.textContent="Open in new Float window";
    separate.append(doc.createElement("button"));
    separate.lastChild.textContent="Copy image";
    separate.ontoggle=()=>{if(!separate.matches(":popover-open"))for(const b of separate.children)b.onclick=null;};
    doc.documentElement.append(sheet,style,separate);
    const nav=doc.getElementById("nav-bar");
    const grip=doc.createElement("span");
    const handle=doc.createElement("span");
    handle.id="float-grip";grip.textContent="Float";
    handle.append(grip);nav.prepend(handle);
    function control(id,label,hint,fn){
      const b=doc.createElement("button");
      b.id=id;b.textContent=label;b.title=hint;b.setAttribute("aria-label",hint);
      b.onclick=fn;nav.append(b);return b;
    }
    const root=doc.documentElement;
    let onBoard=!!spec&&!spec.source&&!spec.external;
    let pageFlow=spec?.source?m.find(spec.source):spec?.flow;
    const destination=()=>spec?(m.owner(pageFlow)?pageFlow:m.current()):keepFlow&&m.owner(keepFlow)?keepFlow:m.current();
    const keep=control("float-keep",spec&&!spec.external?"Keep copy":"Keep","Keep in current flow",()=>adopt(destination()));
    function adopt(flow){
      const active=session?.owned.get(gb.selectedTab);
      if(active){
        if(active.restore()){
          if(spec?.live&&!session.owned.size&&gb.tabs.length===1&&gb.selectedBrowser.currentURI.spec==="about:blank")w.close();
          window.focus();m.jumpCard(active.source);
        }
        return;
      }
      if(!flow||!m.owner(flow))return;
      if(window.closed||keep.disabled)return;
      m.library?.close();m.closeOverview();
      const tab=gBrowser.adoptTab(gb.selectedTab,{tabIndex:gBrowser.tabs.length,selectTab:true});
      if(!tab)return;
      if(m.find(tab)!==flow){
        m.insert(tab,flow);
        m.applySelection();
      }
      if(!w.closed)w.close();
      if(window.windowState===window.STATE_MINIMIZED)window.restore();
      window.focus();
      m.focusCard(tab,true);
    }
    const more=control("float-more","","Choose destination",showMenu);
    const origin=doc.createElement("span");
    origin.id="float-origin";nav.insertBefore(origin,keep);
    const compact=control("float-compact","","Compact mode",()=>setCompact(!root.hasAttribute("float-compact")));
    function icon(b,path){
      const svg=doc.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");
      const p=doc.createElementNS(svg.namespaceURI,"path");
      p.setAttribute("d",path);svg.append(p);b.replaceChildren(svg);
    }
    icon(more,"M6 9l6 6 6-6");
    more.setAttribute("aria-expanded","false");
    // Keep the hit target outside the translated toolbox. The very top
    // pixels can belong to the OS resize border instead of the document.
    const reveal=doc.createElement("button");
    reveal.id="float-reveal";
    reveal.title="Show toolbar · Esc exits Compact mode";
    reveal.setAttribute("aria-label",reveal.title);
    root.append(reveal);
    const showTools=()=>root.setAttribute("float-revealed","true");
    reveal.addEventListener("mouseenter",showTools);
    reveal.onclick=showTools;
    reveal.onfocus=()=>{showTools();compact.focus();};
    w.addEventListener("mousemove",e=>{
      if(!root.hasAttribute("float-compact")||root.hasAttribute("float-rolled"))return;
      if(e.clientY<=14)showTools();
      else if(e.clientY>nav.clientHeight+6)root.removeAttribute("float-revealed");
    },true);
    root.addEventListener("mouseleave",()=>root.removeAttribute("float-revealed"));
    function setCompact(on){
      root.removeAttribute("float-revealed");
      root.toggleAttribute("float-compact",on);
      compact.title=on?"Restore toolbar":"Compact mode";
      compact.setAttribute("aria-label",compact.title);
      compact.setAttribute("aria-pressed",String(on));
      icon(compact,on?"M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5":"M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5");
      menu.hidePopover();
    }
    const menu=doc.createElement("div");
    menu.id="float-menu";menu.popover="auto";root.append(menu);
    menu.setAttribute("role","group");menu.setAttribute("aria-label","Keep in flow");
    menu.ontoggle=()=>more.setAttribute("aria-expanded",String(menu.matches(":popover-open")));
    more.popoverTargetElement=menu;
    // The button's native popover action handles outside clicks and Escape.
    root.toggleAttribute("float-board",!!onBoard);
    setCompact(false);
    function showMenu(){
      if(menu.matches(":popover-open"))return;
      menu.replaceChildren();
      const add=(parent,tag,text)=>{
        const node=doc.createElement(tag);node.textContent=text;parent.append(node);return node;
      };
      add(menu,"strong","Keep in…");
      const search=add(menu,"input","");
      search.placeholder="Find a flow";search.setAttribute("aria-label","Find a flow");
      search.hidden=m.spaces.reduce((n,s)=>n+s.flows.length,0)<8;
      const list=add(menu,"section","");
      function render(){
        list.replaceChildren();
        for(const space of m.spaces){
          const matches=space.flows.filter(f=>(space.name+" "+f.name).toLowerCase().includes(search.value.trim().toLowerCase()));
          if(!matches.length)continue;
          add(list,"small",space.name);
          for(const f of matches){
            const row=add(list,"button","");
            row.style.setProperty("--dot",m.flowAccent(f));
            add(row,"span",f.name);
            if(f===destination()){
              const check=add(row,"i","");icon(check,"M5 12l4 4L19 6");
              row.setAttribute("aria-current","true");
            }
            row.onclick=()=>adopt(f);
          }
        }
        if(!list.childElementCount)add(list,"small","No matching flows");
      }
      search.oninput=render;
      menu.onkeydown=e=>{
        const buttons=[...list.querySelectorAll("button")];
        const i=buttons.indexOf(e.target);
        if(e.key==="Enter"&&e.target===search)buttons[0]?.click();
        if(e.key==="ArrowDown"||e.key==="ArrowUp"){
          e.preventDefault();
          buttons[i<0?0:(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus();
        }
      };
      render();
      const create=add(menu,"button","New flow…");
      create.onclick=()=>{
        const space=m.owner(destination());
        if(!space)return;
        menu.replaceChildren();
        add(menu,"strong","New flow in "+space.name);
        const name=add(menu,"input","");name.placeholder="Flow name";name.maxLength=80;
        const submit=add(menu,"button","Create and keep");
        submit.disabled=true;
        name.oninput=()=>submit.disabled=!name.value.trim()||space.flows.some(f=>f.name.toLowerCase()===name.value.trim().toLowerCase());
        name.onkeydown=e=>{e.stopPropagation();if(e.key==="Enter")submit.click();};
        submit.onclick=()=>{
          if(!m.spaces.includes(space))return;
          const f=m.make(name.value.trim());
          const i=space.flows.findIndex(x=>x.unassigned);
          space.flows.splice(i<0?space.flows.length:i,0,f);
          m.save();adopt(f);
        };
        name.focus();
      };
      w.requestAnimationFrame(()=>{if(menu.matches(":popover-open"))(search.hidden?list.querySelector("[aria-current]"):search)?.focus();});
    }
    // Keep the shortcut window on the desktop where it was summoned.
    const browse=doc.createElement("div");
    browse.id="float-browse";browse.popover="auto";root.append(browse);
    browse.setAttribute("aria-label","Open in Float");
    const launcher=control("float-launcher","","Browse flows and cards",showBrowser);
    launcher.popoverTargetElement=browse;
    launcher.setAttribute("aria-expanded","false");
    const page=control("float-return","Page","Return to page",()=>{
      if(!onBoard||viewing?.item)return;
      const note=cleanup?.pageItem();
      if(note)return display({item:note,returning:true,from:currentView()});
      if(keep.disabled&&viewing&&!viewing.item){
        const candidates=viewing.list?viewing.list.filter(b=>!b.item).map(b=>b.t):viewing.flow.tabs;
        const first=candidates.find(t=>session?.lookup(t))||
          candidates.find(t=>m.canFloatPage(t)&&(session||m.context(t)===m.context(gb.selectedTab)));
        if(first)return openCard(first);
      }
      leaveBoard();
    });
    const canvas=control("float-canvas","Canvas","Show canvas",()=>display(currentView()));
    const switcher=doc.createElement("div");
    switcher.id="float-switch";switcher.setAttribute("role","group");
    switcher.setAttribute("aria-label","Float view");
    switcher.append(page,canvas);
    nav.insertBefore(launcher,keep);nav.insertBefore(switcher,launcher);
    icon(launcher,"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z");
    launcher.append(doc.createTextNode("Flows"));
    const cameras=new WeakMap();
    let cleanup=null,viewing=null;
    let lastView=spec?.list?spec:null;
    function currentView(){
      if(lastView?.list||m.owner(lastView?.flow))return lastView;
      return {flow:destination()};
    }
    function syncSwitch(){
      const inCanvas=onBoard&&!viewing?.item;
      page.setAttribute("aria-pressed",String(!inCanvas));
      canvas.setAttribute("aria-pressed",String(inCanvas));
      canvas.title="Show canvas · "+(currentView().group?.name||currentView().flow?.name||"Selection");
    }
    function detach(){
      if(!cleanup)return;
      const camera=cleanup();
      if(!viewing.item)cameras.set(viewing.flow||viewing.list,camera);
      cleanup=null;viewing=null;
    }
    w.addEventListener("unload",detach,{once:true});
    function leaveBoard(){
      requested++;
      if(!cleanup)return;
      detach();onBoard=false;root.removeAttribute("float-hand");syncSwitch();
      gb.tabpanels.inert=false;
      if(session && !doc.hidden)gb.selectedBrowser.docShellIsActive=true;
      root.removeAttribute("float-board");
      grip.textContent="Float";
      welcome.hidden=false;
      setCompact(false);update();
      if(keep.disabled)w.gURLBar.select();else gb.selectedBrowser.focus();
    }
    w.kivoReturnToPage=leaveBoard;
    function display(view){
      requested++;
      browse.hidePopover();
      detach();
      viewing=view;
      if(view.item)lastView={...(view.from||{flow:m.canvasItems.itemFlow(view.item)}),returnNote:view.item};
      else lastView=view;
      setCompact(false);
      w.gURLBar.view.close();w.gURLBar.inputField.blur();
      welcome.hidden=true;
      gb.tabpanels.inert=true;
      onBoard=true;root.setAttribute("float-board","");
      compact.disabled=false;
      syncSwitch();
      cleanup=setupBoard(w,view,grip,openCard,cameras.get(view.flow||view.list),session);
    }
    let requested=0;
    function openCard(t){
      const request=++requested;
      if(session&&eligible(t)&&!canLend(t)&&!session.lookup(t)){
        browse.hidePopover();
        grip.textContent="Opening…";
        whenReady(w,t,()=>requested===request,()=>openCard(t),()=>{
          grip.textContent="Page unavailable";
          if(spec?.live&&!onBoard)display(currentView());
        });
        return;
      }
      if(!m.canFloatPage(t)||!m.find(t))return;
      browse.hidePopover();
      const userContextId=m.context(t);
      if(!session && m.context(gb.selectedTab)!==userContextId){m.floatPage(t,w);return;}
      const fromSelection=viewing?.list&&viewing.list.some(b=>b.t===t);
      pageFlow=m.find(t);
      if(!spec)keepFlow=pageFlow;
      if(!fromSelection)lastView={flow:pageFlow};
      const borrowed=session?.take(t);
      if(borrowed){
        session.owned.get(borrowed).automatic=false;
        gb.selectedTab=borrowed;
        leaveBoard();update();
        gb.selectedBrowser.focus();
        return;
      }
      if(spec?.live&&!onBoard&&gb.selectedBrowser.currentURI.spec==="about:blank"){
        w.close();return;
      }
      if(session?.owned.has(gb.selectedTab)||m.context(gb.selectedTab)!==userContextId){
        // A different cookie jar requires a separate browser.
        m.floatPage(t,w);return;
      }
      leaveBoard();syncSwitch();
      if(gb.selectedBrowser.currentURI.spec===sourceBrowser(t).currentURI.spec){
        gb.selectedBrowser.focus();return;
      }
      w.gURLBar.view.close();w.gURLBar.inputField.blur();
      URILoadingHelper.openLinkIn(w,sourceBrowser(t).currentURI.spec,"current",{
        targetBrowser:gb.selectedBrowser,userContextId,
        triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({userContextId,privateBrowsingId:privateWindow?1:0})
      });
    }
    browse.ontoggle=()=>{
      const open=browse.matches(":popover-open");
      launcher.setAttribute("aria-expanded",String(open));
      if(open)browse.querySelector("input").focus();
    };
    function showBrowser(){
      if(browse.matches(":popover-open"))return;
      w.gURLBar.view.close();
      browse.replaceChildren();
      const add=(parent,tag,text="")=>{
        const node=doc.createElement(tag);node.textContent=text;parent.append(node);return node;
      };
      const search=add(browse,"input");
      search.placeholder="Search flows, cards, notes and files";
      search.setAttribute("aria-label",search.placeholder);
      const list=add(browse,"section");
      const items=m.canvasItems;
      const rows=m.spaces.flatMap(space=>space.flows.map(flow=>({space,flow,entries:[]})));
      const byFlow=new Map(rows.map(r=>[r.flow,r.entries]));
      for(const {flow,entries} of rows){
        for(const t of flow.tabs)if(!t.closing&&m.canFloatPage(t))
          entries.push({name:m.cardName(t),tab:t,kind:"Page",url:sourceBrowser(t).currentURI.spec,separate:()=>m.floatPage(t,w),run:()=>openCard(t)});
      }
      for(const n of items.all())if(!n.archived)
        byFlow.get(items.itemFlow(n))?.push({name:m.noteTitle(n),kind:n.asset?"File":"Note",separate:()=>m.floatItem(n,w),run:()=>display({item:n})});
      let expanded=m.current();
      function render(){
        const query=search.value.trim().toLowerCase();
        list.replaceChildren();
        let last;
        for(const {space,flow,entries} of rows){
          const match=(space.name+" "+flow.name).toLowerCase().includes(query);
          const visible=match?entries:entries.filter(e=>(e.name+" "+(e.url||"")).toLowerCase().includes(query));
          if(!match&&!visible.length)continue;
          if(last!==space){add(list,"small",space.name);last=space;}
          const head=add(list,"div");
          head.style.setProperty("--dot",m.flowAccent(flow));
          const toggle=add(head,"button");
          const shown=!!query||flow===expanded;
          toggle.setAttribute("aria-expanded",String(shown));
          icon(toggle,"M9 5l7 7-7 7");
          add(toggle,"span",flow.name);add(toggle,"i",String(visible.length));
          toggle.onclick=()=>{
            expanded=shown&&!query?null:flow;search.value="";render();
            list.querySelector('[aria-expanded=true]')?.focus({preventScroll:true});
          };
          const open=add(head,"button","Canvas");
          open.title="Open "+flow.name+" in Float";
          open.onclick=()=>{if(m.owner(flow))display({flow});};
          if(shown)for(const entry of visible){
            const row=add(list,"button");
            if(entry.tab){
              row.append(m.pageIcon(entry.tab));
              row.title=entry.name+" · "+entry.url;
            }else{
              const mark=add(row,"b");
              icon(mark,entry.kind==="File"?"M5 3h9l5 5v13H5z M14 3v6h5":"M5 3h14v18H5z M8 9h8M8 14h6");
            }
            add(row,"span",entry.name);add(row,"i",entry.kind);
            row.onclick=entry.run;
            separateWindow(row,w,entry.separate,entry.kind==="Page");
          }
        }
        if(!list.childElementCount)add(list,"small","No results");
      }
      search.oninput=render;
      browse.onkeydown=e=>{
        if(e.key==="Enter"&&e.target===search){
          (list.querySelector("section > button")||list.querySelector("div button:last-child"))?.click();
        }
        if(!["ArrowUp","ArrowDown"].includes(e.key))return;
        e.preventDefault();
        const buttons=[search,...list.querySelectorAll("button")];
        buttons[(buttons.indexOf(e.target)+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length].focus();
      };
      render();
    }
    // Roll-up hides the content with CSS. Gecko still sees a visible native
    // window, so explicitly give its pages normal background-tab behavior.
    function updateVisibility(){
      if(onBoard)cleanup?.visibility();
      else if(!gb.selectedTab?.pictureinpicture)m.webPanels.activate(gb.selectedBrowser,contentVisible(doc));
    }
    doc.addEventListener("visibilitychange",updateVisibility);
    // Roll up the native window without detaching its page, editor or camera.
    let expanded=null;
    const roll=control("float-roll","","Roll up",()=>{
      if(w.kivoUnroll()||w.fullScreen||w.windowState!==w.STATE_NORMAL)return;
      w.gURLBar.view.close();
      for(const pop of doc.querySelectorAll(":popover-open"))pop.hidePopover();
      expanded={width:w.outerWidth,height:w.outerHeight};
      const frame=w.outerHeight-w.innerHeight;
      doc.getElementById("browser").inert=true;
      root.setAttribute("float-rolled","true");
      setRollIcon(true);
      roll.focus();
      const saved=expanded,width=Math.min(340,saved.width);
      const height=nav.getBoundingClientRect().height;
      w.resizeTo(width,height+frame);
      // Gecko applies the previous native minimum on the first resize.
      // Correct the measured client area once the new constraints have landed.
      w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>{
        if(w.closed||expanded!==saved)return;
        if(Math.abs(w.innerHeight-height)>1)w.resizeTo(width,height+frame);
        updateVisibility();
      }));
    });
    function pageTitle(){
      if(onBoard||!root.hasAttribute("float-rolled"))return;
      const browser=gb.selectedBrowser,uri=browser.currentURI;
      const site=uri.schemeIs("http")||uri.schemeIs("https")?uri.displayHost:"";
      const title=browser.contentTitle?.trim()||site||"Float";
      grip.textContent=title;
      handle.title=site&&title!==site?title+" · "+site:title;
    }
    function setRollIcon(on){
      if(on)pageTitle();
      else {
        handle.removeAttribute("title");
        if(!onBoard)grip.textContent="Float";
      }
      roll.title=on?"Restore Float":"Roll up";
      roll.setAttribute("aria-label",roll.title);
      roll.setAttribute("aria-expanded",String(!on));
      icon(roll,on?"M5 5h14M6 11l6 6 6-6":"M5 5h14M6 17l6-6 6 6");
    }
    setRollIcon(false);
    w.kivoUnroll=()=>{
      if(!expanded)return false;
      root.removeAttribute("float-rolled");
      doc.getElementById("browser").inert=false;
      w.resizeTo(expanded.width,expanded.height);
      expanded=null;
      setRollIcon(false);
      updateVisibility();
      return true;
    };
    control("float-close","","Close Float",()=>w.BrowserCommands.tryToCloseWindow());
    // Keep native text selection once editing starts. Only the input itself
    // is a drag surface, never identity controls, results or page content.
    const input=w.gURLBar.inputField;
    // Gecko still dispatches a click after a captured pointer drag.
    // Consume only that gesture's click, including a release over the URL field.
    let dragged=false;
    w.addEventListener("pointerdown",()=>{dragged=false;},true);
    w.addEventListener("click",e=>{
      if(!dragged||!e.detail||e.button!==0)return;
      dragged=false;
      e.preventDefault();e.stopImmediatePropagation();
    },true);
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
            moving=dragged=true;
            w.gURLBar.view.close();
            if(surface===input)input.blur();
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
    const session=liveEnabled?liveSession(w,()=>{
      update();
      if(onBoard)cleanup?.refresh();
    }):null;
    const update=()=>{
      const borrowed=session?.owned.has(gb.selectedTab);
      if(!onBoard&&!contentVisible(doc))updateVisibility();
      keep.textContent=borrowed?"Return":spec&&!spec.external?"Keep copy":"Keep";
      keep.title=borrowed?"Return live page to Kivo":"Keep in current flow";
      keep.setAttribute("aria-label",keep.title);
      more.hidden=!!borrowed;
      keep.disabled=!borrowed&&gb.selectedBrowser.currentURI.spec==="about:blank";
      compact.disabled=!onBoard&&keep.disabled;
      more.disabled=keep.disabled;
      if(!keep.disabled)welcome.remove();
      const uri=gb.selectedBrowser.currentURI;
      origin.textContent=uri.schemeIs("https")||uri.schemeIs("http")?uri.prePath:"";
      pageTitle();
      if(!origin.textContent&&!onBoard)setCompact(false);
      syncSwitch();
    };
    gb.addProgressListener({onLocationChange:update});
    gb.tabContainer.addEventListener("TabSelect",update);
    gb.tabContainer.addEventListener("TabAttrModified",e=>{
      if(e.target===gb.selectedTab&&e.detail.changed.includes("label"))pageTitle();
    });
    w.addEventListener("DOMTitleChanged",pageTitle,true);
    update();
    function hand(e){
      root.toggleAttribute("float-hand",!!(onBoard&&e.altKey&&!doc.querySelector("#float-detail:not([hidden])")));
    }
    w.addEventListener("keyup",hand,true);
    w.addEventListener("blur",()=>root.removeAttribute("float-hand"));
    function newFloat(e){
      e.preventDefault();e.stopImmediatePropagation();
      if(e.repeat)return;
      launch("about:blank",{userContextId:gb.selectedTab.userContextId||0,
        triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()},{external:true,flow:destination()},w);
    }
    w.addEventListener("command",e=>{
      if(["cmd_newNavigatorTab","cmd_newNavigatorTabNoEvent"].includes(e.target.id))newFloat(e);
    },true);
    w.addEventListener("keydown",e=>{
      if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==="t")return newFloat(e);
      hand(e);
      if(separate.matches(":popover-open")||menu.matches(":popover-open")||browse.matches(":popover-open")||doc.querySelector("#float-note-picker:popover-open"))return;
      if(e.target.closest?.("#note-editor")&&e.key==="Escape"){
        if(doc.querySelector(".note-history[open]"))return;
        if(!doc.querySelector("#note-editor :is(.note-suggestions,.note-palette):not([hidden])")){
          e.preventDefault();doc.getElementById("note-editor").close();
        }
        return;
      }
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="l"){
        w.kivoUnroll();
        setCompact(false);
        if(onBoard){e.preventDefault();e.stopImmediatePropagation();}
      }
      if(e.isComposing||e.defaultPrevented||w.gURLBar.view.isOpen||doc.fullscreenElement||
        doc.documentElement.hasAttribute("inDOMFullscreen")||gb.selectedBrowser.hasAttribute("tabDialogShowing"))return;
      if(e.key==="Escape"&&root.hasAttribute("float-compact")){
        e.preventDefault();e.stopImmediatePropagation();w.kivoUnroll();setCompact(false);return;
      }
      if(onBoard&&e.key==="Escape"&&cleanup?.escape?.())return;
      if(e.key==="Escape"||e.ctrlKey&&!e.shiftKey&&e.key.toLowerCase()==="w"){
        e.preventDefault();e.stopImmediatePropagation();w.BrowserCommands.tryToCloseWindow();
      }
    },true);
    w.gURLBar.readOnly=false;
    w.focus();
    if(spec?.live){
      w.requestAnimationFrame(()=>{
        if(w.closed)return;
        if(!eligible(spec.source)){w.close();return;}
        openCard(spec.source);
      });
    }else if(onBoard)display(spec);
    else if(blank)w.gURLBar.select();
  }
})();

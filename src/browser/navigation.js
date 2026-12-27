// Workspace pins share the SessionStore ordering maintained by flows.js.
(() => {
  const m=window.CardFlows,{el,action}=m, prefs=Services.prefs;
  const by=id=>document.getElementById(id);
  const button=by("pins-button"), panel=by("pinned-cards"), strip=by("card-shortcuts");
  const host=gBrowser.tabpanels.parentElement;
  const sidebar=el(host,"aside");
  sidebar.id="pins-sidebar";
  sidebar.hidden=true;
  sidebar.setAttribute("aria-label","Workspace navigation");
  const edge=action(host,"",()=>showSide(true));
  edge.hidden=true;
  edge.setAttribute("aria-label","Open Cards sidebar");
  edge.id="pins-edge";
  const choices={
    behavior:["Sidebar",["Shortcut","Auto-hide","Always open"]],
    side:["Sidebar edge",["Left","Right"]]
  };
  const key="cardbrowser.navigation.";
  const get=id=>{
    const values=choices[id][1],v=prefs.getCharPref(key+id,"");
    return values.includes(v)?v:id==="behavior"?"Always open":values[0];
  };
  let manual=false,config=false,hideTimer,openTimer;
  // A native macOS full-screen Space keeps the user's normal sidebar layout.
  const fullscreenAutoHide=()=>Services.appinfo.OS!=="Darwin" && window.fullScreen;
  let fullscreen=fullscreenAutoHide(), foldedBeforeFullscreen=false;

  m.navigationSettings=(parent,canvas)=>{
    el(canvas,"h3","Peek");
    for (const [id,text] of [["external","Peek at external and new-tab links from pinned cards"],["shift","Shift+click to open Peek"]]) {
      const line=el(canvas,"label",null,"setting-line");
      const input=m.checkbox(line);
      input.id="peek-"+id;
      input.checked=prefs.getBoolPref("cardbrowser.peek."+id,true);
      input.onchange=()=>prefs.setBoolPref("cardbrowser.peek."+id,input.checked);
      el(line,"span",text);
    }
    el(parent,"h3","Cards sidebar");
    const zoomLine=el(canvas,"label",null,"setting-line");
    const zoom=m.checkbox(zoomLine);
    zoom.id="zoom-to-flows";
    const syncZoom=()=>{zoom.checked=prefs.getBoolPref("cardbrowser.zoomToFlows",false);};
    by("card-options").addEventListener("beforetoggle",syncZoom);
    syncZoom();
    zoom.onchange=()=>prefs.setBoolPref("cardbrowser.zoomToFlows",zoom.checked);
    el(zoomLine,"span","Open Flows when zooming out past 5%");
    canvas.querySelector("#organize-canvas").before(zoomLine);
    for (const [id,[name,values]] of Object.entries(choices)) {
      const line=el(parent,"div",null,"setting-line nav-choice");
      line.id="nav-"+id;
      line.setAttribute("role","group");
      line.setAttribute("aria-label",name);
      el(line,"span",name);
      for (const v of values) {
        const b=action(line,v,()=>{
          prefs.setCharPref(key+id,v);
          update();
        });
        b.dataset.value=v;
        b.setAttribute("aria-label",name+" · "+v);
      }
      function update() {
        for (const b of line.querySelectorAll("button")) b.setAttribute("aria-pressed",String(b.dataset.value===get(id)));
      }
      update();
      by("card-options").addEventListener("beforetoggle",update);
      parent.addEventListener("navigationchange",update);
    }
    el(canvas,"h3","Connections");
    for (const [id,label] of [["autoConnect","Connect links opened in new cards"],["showConnections","Show connections on canvas"],["followCard","Follow active card in sidebar"]]) {
      const row=el(id==="followCard"?parent:canvas,"label",null,"setting-line");
      const input=m.checkbox(row);
      if(id==="followCard") input.id="follow-active-card";
      input.checked=prefs.getBoolPref("cardbrowser."+id,true);
      input.onchange=()=>{prefs.setBoolPref("cardbrowser."+id,input.checked);m.redrawBoard();};
      el(row,"span",label);
    }
    action(parent,"Sidebar and header theme",()=>{
      by("card-options").hidePopover();
      m.sidebarOptions(by("card-settings"));
    });
    el(parent,"small").id="sidebar-help";
    by("card-options").addEventListener("beforetoggle",updateHelp);
    updateHelp();
  };
  function updateHelp() {
    const hint=by("sidebar-help");
    if (!hint) return;
    const key=m.keyLabel("sidebar");
    const side=get("side").toLowerCase();
    hint.textContent=auto()?"Hover at the "+side+" edge of the canvas or Flows, or click the edge handle. "+key+" toggles the sidebar.":
      get("behavior")==="Shortcut"?"Press "+key+" to toggle the Cards sidebar.":
      "The sidebar stays open. "+key+" temporarily folds it to the "+side+" edge.";
  }
  function prefChanged() {
    by("settings-sidebar")?.dispatchEvent(new Event("navigationchange"));
    manual=false;
    foldedBeforeFullscreen=false;
    showSide(permanent());
    m.renderPins();
    updateHelp();
  }
  prefs.addObserver(key,prefChanged);
  window.addEventListener("unload",()=>prefs.removeObserver(key,prefChanged),{once:true});

  const themeKey="cardbrowser.frameTheme";
  const palettes=[
    ["Dusk","#302d47","#432423","#7af2db"],
    ["Lagoon","#103744","#154039","#7deed4"],
    ["Iris","#242545","#452650","#d1b3ff"],
    ["Ember","#442133","#523621","#ffbf84"],
    ["Slate","#232b39","#232b39","#99caff"]
  ];
  function readFrame() {
    const [,start,end]=palettes[0];
    const data={start,end,base:"#121b2e",native:true,gradient:true,blend:true};
    try {
      const saved=JSON.parse(prefs.getStringPref(themeKey,"{}"));
      for (const k of Object.keys(data)) {
        if (typeof data[k]==="boolean"?typeof saved[k]==="boolean":
            typeof saved[k]==="string" && /^#[0-9a-f]{6}$/i.test(saved[k])) data[k]=saved[k];
      }
    } catch {}
    return data;
  }
  function applyFrame() {
    const data=readFrame(),root=document.documentElement;
    // Keep the white chrome controls readable even with light swatches.
    function shade(hex) {
      const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16));
      const mix=Math.min(1,76/(.213*r+.715*g+.072*b));
      return "rgb("+[r,g,b].map(v=>Math.round(v*mix)).join(" ")+")";
    }
    const start=shade(data.start),end=shade(data.end);
    root.toggleAttribute("kivo-frame",!data.native);
    root.style.setProperty("--frame-fill",data.gradient?"linear-gradient(90deg,"+start+","+end+")":start);
    sidebar.style.setProperty("--side-base",shade(data.base));
    sidebar.toggleAttribute("data-solid",!data.blend);
  }
  prefs.addObserver(themeKey,applyFrame);
  window.addEventListener("unload",()=>prefs.removeObserver(themeKey,applyFrame),{once:true});
  applyFrame();

  m.sidebarOptions=(anchor,event)=>{
    const box=m.popup("sidebar-options",anchor,"manual");
    box.setAttribute("aria-label","Sidebar and header");
    const close=()=>box.hidePopover();
    const outside=e=>{if (!box.contains(e.target)) close();};
    window.addEventListener("pointerdown",outside,true);
    box.addEventListener("beforetoggle",()=>{
      window.removeEventListener("pointerdown",outside,true);
      sidebar.onpointerleave();
    },{once:true});
    box.onkeydown=e=>{
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close();}
    };
    const head=el(box,"div",null,"frame-line");
    el(head,"strong","Sidebar and header");
    const done=action(head,"Done",close);
    for (const [id,[label,values]] of Object.entries(choices)) {
      el(box,"small",label);
      const row=el(box,"div",null,"frame-line");
      for (const v of values) {
        const b=action(row,v,()=>{
          prefs.setCharPref(key+id,v);
          for (const c of row.children) c.setAttribute("aria-pressed",String(c===b));
        });
        b.setAttribute("aria-pressed",String(get(id)===v));
      }
    }
    const follow=el(box,"label","Follow active card","frame-line");
    const toggle=m.checkbox(follow);
    toggle.checked=prefs.getBoolPref("cardbrowser.followCard",true);
    toggle.onchange=()=>{
      prefs.setBoolPref("cardbrowser.followCard",toggle.checked);
      by("follow-active-card").checked=toggle.checked;
      renderSide();
    };
    el(box,"hr");
    el(box,"small","Theme presets");
    const swatches=el(box,"div",null,"frame-line");
    let data=readFrame();
    function save() {
      prefs.setStringPref(themeKey,JSON.stringify(data));
      refresh();
    }
    for (const [label,start,end] of palettes) {
      const b=action(swatches,"",()=>{
        Object.assign(data,{start,end,native:false,gradient:start!==end,blend:true,base:"#121b2e"});
        save();
      });
      b.title=label;b.setAttribute("aria-label",label);
      b.className="frame-swatch";
      b.style.background="linear-gradient(125deg,"+start+","+end+")";
    }
    const fields=el(box,"div",null,"frame-fields");
    const inputs={};
    for(const [id,title] of [["start","Header start"],["end","Header end"],["base","Sidebar"]]) {
      const label=el(fields,"label",title);
      const field=inputs[id]=el(label,"input");
      field.type="color";
      field.oninput=()=>{
        data[id]=field.value;
        if (id!=="base") data.native=false;
        save();
      };
    }
    const grad=el(box,"label","Gradient header","frame-line");
    const check=m.checkbox(grad);
    check.onchange=()=>{data.native=false;data.gradient=check.checked;save();};
    const blend=m.checkbox(el(box,"label","Blend sidebar into header","frame-line"));
    blend.onchange=()=>{data.blend=blend.checked;save();};
    m.sidebarShadowControl(box,"frame-line");
    el(box,"small","Light colors are darkened for contrast.");
    const footer=el(box,"div",null,"frame-line");
    const accent=action(footer,"Use matching accent",()=>{
      m.applyTourColors({...m.tourColors(),accent:accent.dataset.color});
    });
    accent.title="Change the default accent. Workspace and flow overrides stay in place.";
    action(footer,"Reset frame",()=>{prefs.clearUserPref(themeKey);data=readFrame();refresh();});
    function refresh() {
      for(const id in inputs) inputs[id].value=data[id];
      check.checked=data.gradient;
      blend.checked=data.blend;
      inputs.end.disabled=!data.gradient;
      const preset=palettes.find(([,a,b])=>a===data.start && b===data.end);
      const rgb=data.start.slice(1).match(/../g).map(v=>parseInt(v,16));
      accent.dataset.color=preset?.[3]??("#"+rgb.map(v=>Math.round(255-(v-Math.min(...rgb))*100/Math.max(30,Math.max(...rgb)-Math.min(...rgb))).toString(16)).join(""));
      accent.style.color=accent.dataset.color;
      for(const b of swatches.children) b.setAttribute("aria-pressed",String(b.title===preset?.[0]));
    }
    refresh();
    const r=anchor.getBoundingClientRect();
    box.style.left=Math.max(8,Math.min(event?.clientX||r.left,innerWidth-box.offsetWidth-8))+"px";
    box.style.top=Math.max(8,Math.min(event?.clientY||r.bottom,innerHeight-box.offsetHeight-8))+"px";
    done.focus({preventScroll:true});
  };
  function mark(node) {
    const value=String(!node.reference && !node.closest(".pin-origin") && node.cardTab===gBrowser.selectedTab);
    if(node.getAttribute("aria-current")!==value)node.setAttribute("aria-current",value);
  }
  function icon(tab) {
    const b=m.pinLink(tab);
    b.className="nav-card";
    b.title=m.find(tab).name+" · "+b.getAttribute("aria-label");
    mark(b);
    return b;
  }
  function grid(parent) {
    const box=el(parent,"div",null,"pins-grid");
    m.wirePins(box);
    const description=el(parent,"small","Drag to reorder · Right-click for options","pin-caption");
    for (const t of m.workspacePins()) {
      const b=icon(t);
      b.onmouseenter=b.onfocus=()=>description.textContent=b.title;
      box.append(b);
    }
    if (!box.childElementCount) description.textContent="Pin a card from its header to keep it here.";
  }
  m.pinPanel=()=>{
    if (config) m.configurePins();
    else {panel.replaceChildren();grid(panel);}
    const tabs=document.createElement("div");
    tabs.className="pins-tabs";
    for (const [label,value] of [["Pinned cards",false],["Configure pins",true]]) {
      const b=action(tabs,label,()=>{config=value;m.pinPanel();});
      b.setAttribute("aria-pressed",String(value===config));
    }
    panel.prepend(tabs);
  };
  panel.addEventListener("beforetoggle",e=>{if(e.newState==="closed") config=false;});
  // Firefox light-dismisses an auto popover between pointerdown and click.
  // A second click on the trigger must leave it closed.
  let openAtPress=false;
  button.addEventListener("pointerdown",e=>{
    if (e.button===0) openAtPress=panel.matches(":popover-open");
  });
  function togglePanel(e) {
    if (e?.detail && openAtPress) {
      openAtPress=false;
      panel.hidePopover();
      return;
    }
    if (panel.matches(":popover-open")) panel.hidePopover();
    else {
      panel.showPopover();
      panel.querySelector(".nav-card")?.focus();
    }
  }
  // Keep capture on the button while hit-testing the top-layer grid.
  let suppress=false;
  button.onclick=e=>{if (!suppress || !e.detail) togglePanel(e);};
  button.onpointerdown=e=>{
    if (e.button || !e.isPrimary) return;
    suppress=false;
    m.pinGesture={id:e.pointerId,x:e.clientX,y:e.clientY};
    button.setPointerCapture(e.pointerId);
  };
  button.onpointermove=e=>{
    const g=m.pinGesture;
    if (!g || g.id!==e.pointerId || Math.hypot(e.clientX-g.x,e.clientY-g.y)<5) return;
    suppress=true;
    if (!panel.matches(":popover-open")) panel.showPopover();
    g.lastX=e.clientX;g.lastY=e.clientY;
    g.hit?.removeAttribute("data-aim");
    g.hit=document.elementFromPoint(e.clientX,e.clientY)?.closest("#pinned-cards .nav-card");
    if (g.hit) {
      g.hit.setAttribute("data-aim","");
      panel.querySelector(".pin-caption").textContent=g.hit.title;
    }
  };
  function finish(e) {
    const g=m.pinGesture;
    if (!g || (e.pointerId!=null && g.id!==e.pointerId)) return;
    m.pinGesture=null;
    if (e.type!=="pointerup") suppress=true;
    if (suppress) {
      // Firefox can light-dismiss an auto popover before dispatching pointerup.
      const hit=e.type==="pointerup" && g.hit && Math.hypot(e.clientX-g.lastX,e.clientY-g.lastY)<5 ? g.hit : null;
      panel.hidePopover();
      if (hit) m.jumpCard(hit.cardTab);
    }
    m.renderPins();
  }
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=finish;
  window.addEventListener("blur",finish);

  const widthPref="cardbrowser.cardsWidth";
  // Dock beside the native tabbox so the camera, overlays and Flows use
  // the same reduced viewport without translating their pointer coordinates.
  const dock=document.createElement("div");
  dock.id="cards-dock";
  dock.hidden=true;
  let width=prefs.getIntPref(widthPref,315);
  sidebar.style.setProperty("--tree-width",width+"px");
  const resize=el(host,"div",null,"tree-resize");
  resize.title="Drag to resize sidebar";
  let resizeStart;
  resize.onpointerdown=e=>{
    if (e.button) return;
    resizeStart={x:e.clientX,width:sidebar.offsetWidth};
    resize.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  resize.onpointermove=e=>{
    if (!resize.hasPointerCapture(e.pointerId)) return;
    const delta=(e.clientX-resizeStart.x)*(get("side")==="Left"?1:-1);
    width=Math.round(Math.min(640,Math.max(240,resizeStart.width+delta)));
    sidebar.style.setProperty("--tree-width",width+"px");
    syncWidth();
  };
  resize.onlostpointercapture=()=>prefs.setIntPref(widthPref,Math.round(sidebar.getBoundingClientRect().width));
  function syncWidth() {
    const fixed=permanent(),left=get("side")==="Left";
    const library=by("kivo-library");
    if(library){
      library.style.left=!fixed&&left?width+"px":"0";
      library.style.right=!fixed&&!left?width+"px":"0";
    }
    if (fixed && (dock.parentNode!==host.parentNode || dock.dataset.side!==get("side"))) {
      dock.dataset.side=get("side");
      if (left) host.before(dock);else host.after(dock);
    }
    dock.hidden=!fixed || sidebar.hidden;
    dock.style.width=width+"px";
    const container=fixed?dock:host;
    if (sidebar.parentNode!==container) container.append(sidebar,resize);
    resize.hidden=sidebar.hidden;
    if (fixed) {
      resize.style.left=left?"auto":"0";
      resize.style.right=left?"0":"auto";
      return;
    }
    resize.style.left=get("side")==="Left"?sidebar.offsetWidth-4+"px":"auto";
    resize.style.right=get("side")==="Right"?sidebar.offsetWidth-4+"px":"auto";
  }
  new ResizeObserver(syncWidth).observe(sidebar);
  // Filtering and folding the shelf belong to this window, not synced flow data.
  const filters=new Map(),foldedPins=new Set();
  function renderCards(head) {
    const id=m.activeSpace().id;
    const filter=m.flows.find(f=>f.id===filters.get(id));
    const pick=action(head,"",()=>{
      const box=m.popup("side-flow-menu",pick);
      box.setAttribute("aria-label","Filter cards by flow");
      for (const flow of [null,...m.flows]) {
        const item=action(box,flow?.name??"All flows",()=>{
          box.hidePopover();
          filters.set(id,flow?.id);
          if (flow) m.expandSideFlow(flow.id);
          renderSide();
          sidebar.querySelector(".side-list").scrollTop=0;
          sidebar.querySelector(".side-filter").focus();
        });
        item.setAttribute("aria-pressed",String(flow=== (filter??null)));
        if (flow) m.styleFlow(item,flow);
      }
      box.querySelector("[aria-pressed=true]").focus();
    },"side-filter");
    pick.setAttribute("aria-haspopup","dialog");
    el(pick,"span",filter?.name??"All flows");
    const pins=m.workspacePins();
    if (pins.length) {
      const folded=foldedPins.has(id);
      const header=el(sidebar,"div",null,"qa-heading");
      const top=action(header,"",()=>{
        if (folded) foldedPins.delete(id);else foldedPins.add(id);
        renderSide();
      },"side-pins-heading");
      action(header,"Manage",()=>m.cardGroups.managePins(),"qa-manage");
      el(top,"span","Pinned");
      el(top,"small",pins.length);
      top.setAttribute("aria-expanded",String(!folded));
      if (!folded) {
        const tiles=el(sidebar,"div",null,"pins-grid");
        m.wirePins(tiles);
        for (const t of pins) {
          const b=icon(t);
          m.styleFlow(b,m.find(t));
          const group=m.cardGroups?.groupOf(t);
          if(group)b.style.setProperty("--pin-group",group.color);
          tiles.append(b);
        }
      }
    }
    const list=el(sidebar,"div",null,"side-list");
    m.renderTree(list,filter);
    m.library?.mountNotices(sidebar);
    const footer=el(sidebar,"div",null,"side-footer");
    action(footer,"＋  New card",()=>m.newCard(m.defaultFlow()||filter||m.current()));
    const visible=filter?[filter]:m.flows;
    const expand=visible.every(f=>m.activeSpace().folded?.includes(f.id));
    const toggle=action(footer,"",()=>m.foldSideFlows(visible,expand),"side-toggle");
    toggle.title=(expand?"Expand ":"Collapse ")+(filter?filter.name:"all flows");
    toggle.setAttribute("aria-label",toggle.title);
    toggle.toggleAttribute("data-expand",expand);
  }
  function renderSide() {
    syncWidth();
    if (sidebar.hidden || m.draggingPin?.() || m.draggingSidebar?.() || m.waitingForStorage?.()) return;
    if(m.library?.reuse(sidebar)) return;
    const scroll=sidebar.scrollTop;
    const listScroll=sidebar.querySelector(".side-list")?.scrollTop||0;
    const pinScroll=sidebar.querySelector(".pins-grid")?.scrollTop||0;
    // Keep the activity region connected. Removing a focused notice resets
    // keyboard focus and restarts its countdown even if we reuse the node.
    for(const child of [...sidebar.childNodes]){
      if(child!==m.library?.activityStack)child.remove();
    }
    const head=el(sidebar,"div",null,"side-heading");
    el(head,"strong",m.activeSpace().name);
    const cards=m.library ? m.library.render(sidebar) : m.noteSidebar(sidebar);
    sidebar.toggleAttribute("data-cards-view",cards);
    if (cards && m.ready) {
      renderCards(head);
      sidebar.querySelector(".side-list").scrollTop=listScroll;
      const tiles=sidebar.querySelector(".pins-grid");
      if (tiles) tiles.scrollTop=pinScroll;
    }
    if (!permanent()) action(head,"Close",()=>{manual=false;showSide(false);});
    sidebar.scrollTop=scroll;
  }
  m.refreshSidebar=renderSide;
  m.showLibrarySidebar=()=>showSide(true);
  function showSide(open) {
    if(!open)m.library?.close();
    clearTimeout(openTimer);
    clearTimeout(hideTimer);
    sidebar.hidden=!open;
    syncEdge();
    renderSide();
  }
  // F11 changes the layout of this window only. Never write the temporary
  // mode to the sidebar preference shared by other windows and Sync.
  function permanent() {return !fullscreen && get("behavior")==="Always open";}
  function auto() {return !permanent() && get("behavior")!=="Shortcut";}
  window.addEventListener("fullscreen",()=>{
    if (fullscreen===fullscreenAutoHide()) return;
    fullscreen=fullscreenAutoHide();
    if (get("behavior")!=="Always open") return;
    if (fullscreen) foldedBeforeFullscreen=sidebar.hidden;
    manual=!fullscreen && foldedBeforeFullscreen;
    showSide(m.library?.expanded || (permanent() && !manual));
    updateHelp();
  });
  function syncEdge() {
    edge.hidden=!sidebar.hidden || get("behavior")==="Shortcut";
    edge.toggleAttribute("data-auto",auto());
    edge.title="Open Cards sidebar · "+m.keyLabel("sidebar");
  }
  edge.onpointerenter=e=>{
    if (auto() && !e.buttons) openTimer=setTimeout(()=>showSide(true),140);
  };
  edge.onpointerleave=()=>clearTimeout(openTimer);
  sidebar.onpointerenter=()=>clearTimeout(hideTimer);
  sidebar.onpointerleave=()=>{
    if (auto() && !manual && !m.library?.active) hideTimer=setTimeout(()=>{
      if (!m.draggingSidebar?.() && !sidebar.matches(":hover") && !by("card-menu") && !by("connections-menu") && !by("sidebar-options") && !by("side-flow-menu") && !resize.matches(":active")) showSide(false);
    },350);
  };
  // Keep legacy favorite metadata intact for existing profiles and older clients.
  strip.hidden=true;
  button.title="Pinned cards · Click or drag to a pin";
  m.updateNavigation=()=>{
    sidebar.dataset.side=edge.dataset.side=get("side");

    if (!manual && !m.library?.active && get("behavior")==="Shortcut") sidebar.hidden=true;
    else if (permanent() && !manual) sidebar.hidden=false;
    syncEdge();
    renderSide();
  };
  window.addEventListener("CardFlowsChanged",renderSide);
  m.jumpCard=tab=>{
    if (!tab?.isConnected || tab.closing || !m.find(tab)) return;
    m.library?.minimize();
    m.closeOverview();
    if (!permanent()) {manual=false;showSide(false);}
    if (gBrowser.selectedTab!==tab) gBrowser.selectedTab=tab;
    m.focusCard(tab,true);
  };

  // Only committed tab selections enter the switcher. Never retain closed tabs.
  const history=[], views=new WeakMap();
  const valid=t=>t?.isConnected && !t.closing && m.find(t);
  function remember() {
    const t=gBrowser.selectedTab;
    if (!valid(t) || m.changingSleepSelection || m.keepingView) return;
    const i=history.indexOf(t);
    if (i>=0) history.splice(i,1);
    history.unshift(t);
    history.length=Math.min(40,history.length);
  }
  m.updateSelection=()=>{
    remember();
    m.followCard();
    document.querySelectorAll(".nav-card").forEach(mark);
  };
  window.addEventListener("CardFlowsChanged",()=>{if (!history.length) remember();});
  gBrowser.tabContainer.addEventListener("TabClose",e=>{
    const i=history.indexOf(e.target);
    if (i>=0) history.splice(i,1);
  });
  m.rememberCamera=(t,state)=>views.set(t,state);
  function recentTabs() {
    const seen=new Set([gBrowser.selectedTab]);
    return history.filter(valid).map(m.representative).filter(t=>{
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    });
  }
  function restore(tab) {
    if (!valid(tab)) return;
    const saved=views.get(tab);
    m.jumpCard(tab);
    if (saved && saved.flow===m.find(tab)) m.resumeCard(saved);
  }
  function recent() {
    const box=m.popup("recent-cards",button);
    box.tabIndex=-1;
    box.setAttribute("aria-label","Recent cards");
    el(box,"strong","Recent cards");
    const list=el(box,"div",null,"recent-grid");
    for (const t of recentTabs().slice(0,12)) {
      const b=action(list,"",()=>{box.hidePopover();restore(t);});
      const flow=m.find(t);
      const preview=m.recentPreview(t);
      if (preview && preview.width && preview.height) {
        const c=el(b,"canvas");
        c.width=240;c.height=108;
        c.getContext("2d").drawImage(preview,0,0,c.width,c.width*preview.height/preview.width);
      } else {
        const face=el(b,"div");
        face.append(icon(t).firstChild);
      }
      el(b,"span",m.group(t)?.name||m.cardName(t));
      el(b,"small",m.owner(flow).name+" / "+flow.name);
    }
    if (!list.childElementCount) el(box,"p","Visit another card to switch back to it here.");
    (list.firstChild||box).focus();
  }
  m.navigationActions={
    previous:()=>restore(recentTabs()[0]),recent,pins:togglePanel,
    sidebar:()=>{
      manual=permanent() || !auto() && sidebar.hidden;
      showSide(sidebar.hidden);
      if (!sidebar.hidden) sidebar.querySelector(".nav-card")?.focus();
    }
  };
  window.addEventListener("keydown",e=>{
    if (!m.ready || e.isComposing || by("kivo-tour")?.open) return;
    if (e.key==="Escape" && m.draggingSidebar?.()) return;
    if (e.key==="Escape" && sidebar.contains(e.target) && !document.querySelector(".card-popup:popover-open")) {
      e.preventDefault();e.stopImmediatePropagation();
      if (!permanent()) {manual=false;showSide(false);}
      (by("fly")||gBrowser.selectedBrowser).focus();
      return;
    }
    if (e.key==="Escape" && m.pinGesture) {
      finish(e);e.preventDefault();e.stopImmediatePropagation();return;
    }
    const source=e.target.closest?.(".pins-grid,.recent-grid");
    if (source && e.key.startsWith("Arrow")) {
      const items=[...source.children],n=items.indexOf(e.target);
      const cols=items.filter(b=>b.offsetTop===items[0].offsetTop).length;
      const step={ArrowDown:cols,ArrowUp:-cols,ArrowLeft:-1,ArrowRight:1}[e.key];
      items[n+step]?.focus();
      e.preventDefault();e.stopImmediatePropagation();return;
    }
    if (m.shortcut(e)==="recent" && by("recent-cards")?.matches(":popover-open")) {
      const items=[...by("recent-cards").querySelectorAll("button")];
      items[(items.indexOf(document.activeElement)+1)%items.length]?.focus();
      e.preventDefault();e.stopImmediatePropagation();return;
    }
    if (document.querySelector("#card-options:popover-open,.card-popup:popover-open,#close-card[open],#fly .flow-editor") || m.pinGesture) return;
    const cmd=m.shortcut(e);
    if (!["previous","sidebar","recent","pins"].includes(cmd)) return;
    e.preventDefault();e.stopImmediatePropagation();
    if (e.repeat) return;
    if (cmd!=="pins") panel.hidePopover();
    m.navigationActions[cmd]();
  },true);
})();

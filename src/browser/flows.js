// SessionStore carries the local view and identifies live tabs, including duplicate URLs.
(() => {
  const altName=Services.appinfo.OS==="Darwin"?"⌥ Option":"Alt";
  const {SessionStore: store} = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const key = "cardbrowser-flows-v1";
  const coordinates=new WeakMap(), links=new WeakMap();
  const widthKey = "cardbrowser-card-width";
  const widths = new WeakMap();
  const fresh = new WeakSet(), pins = new Set();
  const favorites=new WeakSet(),favoriteKey="cardbrowser-favorite";
  const isFavorite=tab=>favorites.has(pinFor(tab));
  function favorite(tab,value) {
    window.CardFlows?.storageChanged?.();
    if (value) favorites.add(tab); else favorites.delete(tab);
    if (persist) {
      if (value) store.setCustomTabValue(tab,favoriteKey,"1");
      else store.deleteCustomTabValue(tab,favoriteKey);
    }
  }
  function toggleFavorite(tab) {
    const pin=pinFor(tab);
    if (!pin || !pin.isConnected || pin.closing) return;
    favorite(pin,!favorites.has(pin));
    renderPins();
  }
  const pinKey="cardbrowser-essential";
  const groupKey="cardbrowser-page-group";
  const groups=new WeakMap();
  const aliases=new WeakMap();
  const cardName=(tab,fallback)=>aliases.get(tab)||fallback||tab.label;
  const group=tab=>groups.get(tab);
  const representative=tab=>group(tab)?.active ?? tab;
  const members=tab=>group(tab)?.pages ?? [tab];
  const pinFor=tab=>members(tab).find(t=>pins.has(t));
  const bookmarkPref="browser.toolbars.bookmarks.visibility";
  const fullPref="cardbrowser.windowWidth";
  // Supply a default without overriding an explicit Firefox toolbar choice.
  Services.prefs.getDefaultBranch("").setCharPref(bookmarkPref,"never");
  const persist = !PrivateBrowsingUtils.isWindowPrivate(window);
  let lastSaved;
  const spaces=[];
  const makeSpace=name=>({name,id:crypto.randomUUID(),flows:[],context:0});
  let space=makeSpace("Home"),flows=space.flows;
  const allFlows=()=>spaces.flatMap(w=>w.flows);
  const heights=new WeakMap(), heightKey="cardbrowser-height";
  const owner=f=>spaces.find(w=>w.flows.includes(f));
  const activeSpace=()=>space;
  let ready = false, destination = null;
  const visible = () => gBrowser.visibleTabs.filter(t=>!t.closing);
  function find(t) {
    for (const w of spaces) {
      for (const f of w.flows) if (f.tabs.includes(t)) return f;
    }
  }
  const current = () => find(gBrowser.selectedTab.kivoTemporary?model.peek?.source:gBrowser.selectedTab) || flows[0];
  const make = name => ({id:crypto.randomUUID(),name,tabs:[]});
  // Derive the initial ID so independently upgraded profiles create the same
  // row. Backup recovery can re-key it, so preserve the marker as well.
  function unassigned(w){
    const id="loose-"+w.id;
    const i=w.flows.findIndex(f=>f.unassigned || f.id===id);
    const f=i<0?{id,tabs:[]}:w.flows[i];
    f.unassigned=true;
    f.name="Unassigned";
    if(i<0 || i!==w.flows.length-1){
      if(i>=0) w.flows.splice(i,1);
      w.flows.push(f);
    }
    return f;
  }
  const rows = () => {
    const allowed = new Set(visible());
    return flows.map(flow=>({flow,tabs:flow.tabs.filter(t=>allowed.has(t) && representative(t)===t)}));
  };
  function neighbor(tab,direction,column,resume=false) {
    const groups=rows().filter(r=>!r.flow.collapsed && r.tabs.length);
    const index=groups.findIndex(r=>r.tabs.includes(tab));
    if(index<0) return null;
    const row=groups[index], i=row.tabs.indexOf(tab);
    if(direction==="left" || direction==="right") return row.tabs[i+(direction==="left"?-1:1)];
    const next=groups[index+(direction==="up"?-1:1)];
    if (resume && next?.tabs.includes(representative(next.flow.last))) return representative(next.flow.last);
    return next?.tabs[Math.min(column ?? i,next.tabs.length-1)];
  }

  const toolbar=document.querySelector("#TabsToolbar > .toolbar-items");
  const dock=document.createElement("div");
  dock.id="flow-dock";
  const picker=document.createElement("button");
  picker.id="flow-picker";
  picker.title="Flows · Ctrl+"+altName+"+S or F8";
  const add=document.createElement("button");
  add.setAttribute("aria-label","New card");
  add.title=Services.appinfo.OS==="Darwin"?"New card · Command+T":"New card · Ctrl+T";
  add.id="new-card";
  const settings=document.createElement("button"), shortcuts=document.createElement("div");
  settings.id="card-settings";
  settings.title="Kivo settings";
  settings.setAttribute("aria-label",settings.title);
  shortcuts.id="card-shortcuts";
  const pinsButton=document.createElement("button");
  pinsButton.id="pins-button";
  pinsButton.title="Pinned cards";
  pinsButton.setAttribute("aria-label",pinsButton.title);
  pinsButton.setAttribute("aria-haspopup","dialog");
  dock.append(picker,add,settings,pinsButton,shortcuts);
  toolbar.prepend(dock);
  const menu=document.createElement("div");
  menu.id="card-options";
  menu.setAttribute("popover","manual");
  menu.setAttribute("aria-label","Kivo settings");
  document.documentElement.append(menu);
  function option(tag,text) {
    const node=document.createElement(tag);
    node.textContent=text;
    menu.append(node);
    return node;
  }
  // Native semantics and label activation for all Kivo chrome checkboxes.
  // Layout belongs to the surrounding row, sizing to .kivo-check.
  function checkbox(parent,extra="") {
    const input=document.createElement("input");
    input.type="checkbox";
    input.classList.add("kivo-check");
    if(extra)input.classList.add(extra);
    parent.append(input);
    return input;
  }
  function toggle(text,change) {
    const label=option("label",text);
    const input=checkbox(label);
    input.onchange=()=>change(input.checked);
    label.prepend(input);
    return input;
  }
  option("strong","Kivo settings");
  const confirmClose=toggle("Ask before closing cards",v=>Services.prefs.setBoolPref("cardbrowser.confirmClose",v));
  confirmClose.id="confirm-close-cards";
  const full=toggle("Open new cards at window width",v=>Services.prefs.setBoolPref(fullPref,v));
  full.id="new-card-width";
  const bookmarks=toggle("Always show bookmarks toolbar",v=>{
    const value=v?"always":"never";
    Services.prefs.setCharPref(bookmarkPref,value);
    CustomizableUI.setToolbarVisibility("PersonalToolbar",value);
  });
  const snap=toggle("Center nearest card after a drag",v=>Services.prefs.setBoolPref("cardbrowser.snap",v));
  snap.id="snap-cards";
  const pinList=document.createElement("div");
  pinList.id="pinned-cards";
  pinList.setAttribute("popover","auto");
  pinList.setAttribute("role","dialog");
  pinList.setAttribute("aria-label","Pinned cards");
  document.documentElement.append(pinList);
  // The existing "1" flags sort stably in Firefox tab order on upgrade.
  // Store one-based positions on the tabs so identical URLs stay distinct.
  function setPinOrder(order) {
    window.CardFlows?.storageChanged?.();
    pins.clear();
    order.forEach((tab,i)=>{
      pins.add(tab);
      if (persist && store.getCustomTabValue(tab,pinKey)!==String(i+1))
        store.setCustomTabValue(tab,pinKey,String(i+1));
    });
  }
  const pinSlots=new WeakMap();
  function togglePin(tab,{index,restore=false,hidden=false}={}) {
    window.CardFlows?.storageChanged?.();
    if (!tab?.isConnected || tab.closing) return;
    tab=pinFor(tab) || members(tab)[0];
    const order=[...pins];
    if (pins.delete(tab)) {
      model.cardGroups?.setPinVisible(tab,true);
      const slot=order.indexOf(tab);
      pinSlots.set(tab,{slot,left:identity(order[slot-1]),right:identity(order[slot+1])});
      favorite(tab,false);
      if (persist) store.deleteCustomTabValue(tab,pinKey);
      setPinOrder([...pins]);
    } else {
      const last=pinSlots.get(tab);
      if(index==null && Number.isSafeInteger(last?.slot) && last.slot>=0){
        const right=order.findIndex(t=>identity(t)===last.right);
        const left=order.findIndex(t=>identity(t)===last.left);
        index=right>=0?right:left>=0?left+1:last.slot;
      }
      pinSlots.delete(tab);
      order.splice(index??order.length,0,tab);
      setPinOrder(order);
      model.cardGroups.setPinVisible(tab,restore&&!hidden);
      if(!restore&&persist)model.cardGroups.explainPin();
    }
    renderPins();
    for (const page of members(tab)) window.CardFlows.updatePin(page);
    window.CardFlows.redrawBoard?.();
  }
  const grid=toggle("Snap cards to grid and nearby edges",v=>Services.prefs.setBoolPref("cardbrowser.gridSnap",v));
  grid.id="grid-snap";
  const organize=option("button","Auto-organize canvas");
  organize.id="organize-canvas";
  organize.onclick=()=>{menu.hidePopover();window.CardFlows.organize();};
  option("button","Performance diagnostics").onclick=()=>{menu.hidePopover();window.CardFlows.openDiagnostics();};
  option("button","Firefox settings").onclick=()=>{menu.hidePopover();window.openPreferences();};
  settings.onclick=()=>{
    grid.checked=Services.prefs.getBoolPref("cardbrowser.gridSnap",true);
    full.checked=Services.prefs.getBoolPref(fullPref,true);
    confirmClose.checked=Services.prefs.getBoolPref("cardbrowser.confirmClose",true);
    snap.checked=Services.prefs.getBoolPref("cardbrowser.snap",false);
    bookmarks.checked=Services.prefs.getCharPref(bookmarkPref)==="always";
    menu.showPopover();
    menu.querySelector("#settings-search")?.focus();
  };
  function pageIcon(page,size=16) {
    const fallback="chrome://global/skin/icons/defaultFavicon.svg";
    const icon=document.createElement("img");
    icon.alt="";
    icon.toggleAttribute("data-sleeping",page.hasAttribute("pending"));
    icon.draggable=false;
    icon.width=icon.height=size;
    icon.onerror=()=>{icon.onerror=null;icon.src=fallback;};
    icon.src=page.getAttribute("image") || fallback;
    return icon;
  }
  function pinLink(tab,detail=false) {
    const bundle=group(tab);
    const link=document.createElement("button");
    const icons=bundle?document.createElement("div"):link;
    if (bundle) {
      icons.className="pin-pair";
      if (bundle.pages.length>2) icons.dataset.count=bundle.pages.length;
      link.append(icons);
    }
    for (const page of members(tab).slice(0,2)) icons.append(pageIcon(page,bundle?14:16));
    const uri=tab.linkedBrowser?.currentURI;
    const host=uri && ["https","http"].includes(uri.scheme)?uri.displayHost:"";
    const name=bundle?bundle.name+" · "+bundle.pages.length+" pages":cardName(tab);
    const sleeping=members(tab).every(page=>page.hasAttribute("pending"));
    link.title=[name,host,sleeping?"Sleeping":""].filter(Boolean).join(" · ");
    const preview=members(tab).map(page=>window.CardFlows.peekFor?.(page)).find(Boolean);
    if (preview) {
      const badge=pageIcon(preview.tab,12);
      badge.className="peek-badge";
      link.append(badge);
      link.title+=" · Peek open";
    }
    link.setAttribute("aria-label",link.title);
    link.cardTab=representative(tab);
    if (detail) {
      const text=document.createElement("span");
      text.textContent=name;
      if (host) {
        const site=document.createElement("small");
        site.textContent=host;
        text.append(site);
      }
      link.append(text);
    }
    if (!detail) {
      link.pinTab=tab;
      link.title+="\nDrag to reorder";
      link.onpointerdown=e=>beginPinDrag(e,link);
    }
    link.onclick=e=>{
      if (link.suppressClick && e.detail) return;
      if (pinList.matches(":popover-open")) pinList.hidePopover();
      window.CardFlows.jumpCard(representative(tab));
    };
    return link;
  }
  function renderList() {
    if (window.CardFlows?.pinPanel) return window.CardFlows.pinPanel();
    configurePins();
  }
  function configurePins() {
    const title=document.createElement("strong");
    title.textContent="Pinned cards";
    pinList.replaceChildren(title);
    for (const flow of flows) {
      const tabs=[...pins].filter(tab=>flow.tabs.includes(tab));
      if (!tabs.length) continue;
      const heading=document.createElement("h3");
      heading.textContent=flow.name;
      pinList.append(heading);
      for (const tab of tabs) {
        const row=document.createElement("div"), remove=document.createElement("button");
        remove.className="unpin";
        remove.textContent="×";
        remove.title="Unpin "+tab.label;
        remove.setAttribute("aria-label",remove.title);
        remove.onclick=()=>togglePin(tab);
        row.append(pinLink(tab,true),remove);
        pinList.append(row);
      }
    }
    if (!flows.some(f=>f.tabs.some(t=>pins.has(t)))) {
      const empty=document.createElement("p");
      empty.textContent="Choose Pin card from a card’s menu to keep it here.";
      pinList.append(empty);
    }
  }
  
  pinList.addEventListener("beforetoggle",e=>{
    if (e.newState!=="open") return;
    renderList();
    window.CardFlows.placePopup(pinList,pinsButton);
  });
  let pinDrag=null, pendingPins=false;
  function reorderPins(links,from,to) {
    const visible=links.map(link=>link.pinTab);
    const slots=new Set(visible);
    if (from===to || visible.some(tab=>!pins.has(tab) || !flows.includes(find(tab)))) return;
    visible.splice(to,0,visible.splice(from,1)[0]);
    // Keep the slots of every other workspace untouched.
    let i=0;
    setPinOrder([...pins].map(tab=>slots.has(tab)?visible[i++]:tab));
    renderPins();

  }
  function beginPinDrag(e,link) {
    if (pinDrag || e.button!==0 || !e.isPrimary) return;
    link.suppressClick=false;
    const container=link.parentElement;
    if (container===shortcuts && !e.shiftKey) return;
    const links=[...container.children].filter(n=>n.pinTab && !n.hidden);
    if (links.length<2 && !container.closest("#pins-sidebar")) return;
    pinDrag={container,link,links,id:e.pointerId,x:e.clientX,y:e.clientY,from:links.indexOf(link)};
    link.setPointerCapture(e.pointerId);
  }
  function previewPin(d) {
    const rect=d.container.getBoundingClientRect();
    const x=d.clientX,y=d.clientY;
    const inside=x>=rect.left-5 && x<=rect.right+5 && y>=rect.top-5 && y<=rect.bottom+5;
    d.marker?.removeAttribute("data-insert");
    d.to=null;
    if (!inside) return;
    let slot=0;
    for (const link of d.links) {
      const r=link.getBoundingClientRect();
      if (y<r.top || (y<=r.bottom && x<r.left+r.width/2)) break;
      slot++;
    }
    d.to=slot-Number(slot>d.from);
    if (d.to!==d.from) {
      d.marker=d.links[slot]??d.links.at(-1);
      d.marker.dataset.insert=d.links[slot]?"before":"after";
    }
    if (d.container!==shortcuts) return;
    const step=x<rect.left+13?-5:x>rect.right-13?5:0;
    if (step && (step<0?shortcuts.scrollLeft>0:shortcuts.scrollLeft<shortcuts.scrollLeftMax)) {
      d.frame=requestAnimationFrame(()=>{
        shortcuts.scrollLeft+=step;
        previewPin(d);
      });
    }
  }
  function movePin(e) {
    const d=pinDrag;
    if (!d || e.pointerId!==d.id) return;
    if (!d.link.suppressClick) {
      if (Math.hypot(e.clientX-d.x,e.clientY-d.y)<5) return;
      d.link.suppressClick=true;
      d.link.classList.add("pin-dragging");
    }
    d.clientX=e.clientX;
    d.clientY=e.clientY;
    cancelAnimationFrame(d.frame);
    previewPin(d);
    if(d.container.closest("#pins-sidebar"))
      window.CardFlows.cardGroups.hover(e,[{t:d.link.cardTab}],true);
  };
  function endPinDrag(e) {
    const d=pinDrag;
    if (!d || (e.pointerId!=null && e.pointerId!==d.id)) return;
    pinDrag=null;
    cancelAnimationFrame(d.frame);
    d.marker?.removeAttribute("data-insert");
    d.link.classList.remove("pin-dragging");
    if (d.link.hasPointerCapture(d.id)) d.link.releasePointerCapture(d.id);
    if(d.link.suppressClick&&d.container.closest("#pins-sidebar")){
      const m=window.CardFlows,b=m.board().find(b=>b.t===d.link.cardTab);
      m.cardGroups.drop(e.type==="pointerup"&&b?[b]:null);
    }
    if (e.type==="pointerup" && d.to!=null) reorderPins(d.links,d.from,d.to);
    if (pendingPins) renderPins();
  }
  function wirePins(node) {
    node.onpointermove=movePin;
    node.onpointerup=node.onpointercancel=node.onlostpointercapture=endPinDrag;
  }
  wirePins(shortcuts);
  window.addEventListener("blur",endPinDrag);
  window.addEventListener("keydown",e=>{
    if (pinDrag && e.key==="Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      pinDrag.link.suppressClick=true;
      endPinDrag(e);
    }
  },true);
  function renderPins() {
    // A favicon update must not remove the pointer capture target mid-drag.
    if (pinDrag || window.CardFlows?.pinGesture) {pendingPins=true;return;}
    pendingPins=false;
    window.CardFlows?.refreshPeek?.();
    if (window.CardFlows?.updateNavigation) window.CardFlows.updateNavigation();
    if (pinList.matches(":popover-open")) renderList();
  }
  function label() {
    const f=current();
    if (!f) return;
    window.CardFlows.applyColors?.();
    updatePicker(f);
  }
  function updatePicker(f=current()) {
    if(!f)return;
    picker.textContent=document.documentElement.hasAttribute("kivo-unified")?"Flows overview":
      f.name+"    ·    "+f.tabs.filter(t=>representative(t)===t).length;
  }
  function savePositions(viewOnly=false) {
    if (!ready || !persist || window.closed) return;
    if(!viewOnly) model.storageChanged?.();
    const state=JSON.stringify(spaces.map(w=>({
      id:w.id,name:w.name,context:w.context,folded:w.folded,free:w.free,canvas:w.canvas,accent:w.accent,surface:w.surface,quickAccess:w.quickAccess,
      splitViews:splitRecords(w),fittedPage:w.fittedPage,selected:w.flows.map(f=>f.tabs.indexOf(w.selected)),
      flows:w.flows.map(f=>({context:f.context,accent:f.accent,unassigned:f.unassigned,
      id:f.id,name:f.name,layout:f.layout,cardGroups:f.cardGroups,last:f.tabs.indexOf(f.last),offset:f.offset,collapsed:!!f.collapsed
    }))})));
    if (lastSaved===state) return;
    store.setCustomWindowValue(window,key,state);
    lastSaved=state;
  }
  function remember(tab,offset) {
    const f=find(tab);
    if (!ready || !f) return;
    if (f.last!==tab) f.offset=undefined;
    f.last=tab;
    if (Number.isFinite(offset)) f.offset=offset;
    savePositions(true);
  }
  function saveWidth(tab) {
    model.storageChanged?.();
    if (group(tab)||viewSplit(tab)) {save();return;}
    if (!ready || !persist || !tab?.isConnected || tab.closing) return;
    if (heights.has(tab)) store.setCustomTabValue(tab,heightKey,String(heights.get(tab)));
    else store.deleteCustomTabValue(tab,heightKey);
    if (widths.has(tab)) store.setCustomTabValue(tab,widthKey,String(widths.get(tab)));
    else store.deleteCustomTabValue(tab,widthKey);
  }
  function saveTabPosition(tab,f,i) {
    const value=JSON.stringify([f.id,i,coordinates.get(tab),links.get(tab)]);
    if (store.getCustomTabValue(tab,key)!==value) store.setCustomTabValue(tab,key,value);
  }
  // A move or lock changes geometry only. Keep the sidebar and connection
  // graph intact and write the same SessionStore records as a full save.
  function saveCanvasPositions(boxes) {
    if (!ready || !persist || window.closed) return;
    savePositions();
    for (const box of boxes) {
      if (box.item) continue;
      for (const tab of members(box.t)) {
        const flow=find(tab);
        if (flow && tab.isConnected && !tab.closing) saveTabPosition(tab,flow,flow.tabs.indexOf(tab));
      }
    }
  }
  function save() {
    if (!ready || window.closed) return;
    for(const w of spaces) unassigned(w);
    label();
    if (!pinDrag && !window.CardFlows.pinGesture && pinList.matches(":popover-open")) renderList();
    window.dispatchEvent(new CustomEvent("CardFlowsChanged"));
    if (!persist) return;
    savePositions();
    for (const f of allFlows()) f.tabs.forEach((tab,i)=>{
      if (!tab.isConnected || tab.closing) return;
      saveTabPosition(tab,f,i);
      const g=group(tab);
      const data=g?JSON.stringify([g.id,g.name,g.active===tab,g.width,g.weights?.get(tab),g.height]):"";
      if (store.getCustomTabValue(tab,groupKey)!==data) {
        if (g) store.setCustomTabValue(tab,groupKey,data);
        else store.deleteCustomTabValue(tab,groupKey);
      }
    });
  }
  function insert(tab,f,before=null,commit=true) {
    const pages=members(tab);
    if (pages.includes(before)) return;
    before=group(before)?.pages[0]??before;
    const old=find(tab);
    if (old && owner(old)!==owner(f)) for (const t of pages) {
      unlinkView(t);
      coordinates.delete(t);
    }
    if (old) {
      const index=old.tabs.indexOf(pages[0]);
      old.tabs=old.tabs.filter(t=>!pages.includes(t));
      if (old!==f && pages.includes(old.last)) {
        old.last=old.tabs[Math.min(index,old.tabs.length-1)];
        old.offset=undefined;
      }
    }
    const i=f.tabs.indexOf(before);
    f.tabs.splice(i<0?f.tabs.length:i,0,...pages);
    if (pages.includes(gBrowser.selectedTab)) f.collapsed=false;
    if (commit) save();
  }
  // View links are independent of tile membership. Only Page view should
  // ever borrow geometry from the other card.
  function splitRecords(w) {
    if(!Array.isArray(w?.splitViews)||!w.splitViews.length)return;
    const used=new Set(),keys=new Set();
    const records=w.splitViews.filter(r=>{
      if(typeof r?.id!=="string"||!r.id||r.id.length>128||keys.has(r.id)||
          typeof r.name!=="string"||r.name.length>80||
          !Array.isArray(r.pages)||r.pages.length!==2||r.pages[0]===r.pages[1]||
          !r.pages.every(id=>typeof id==="string"&&id&&!used.has(id))||
          !Array.isArray(r.weights)||r.weights.length!==2||
          !r.weights.every(v=>Number.isFinite(v)&&v>0&&v<=10000))return false;
      keys.add(r.id);
      for(const id of r.pages)used.add(id);
      return true;
    });
    return records.length?records:undefined;
  }
  function viewSplit(tab) {
    const w=tab&&owner(find(tab));
    if(!w?.splitViews?.length||group(tab))return;
    const id=identity(tab),record=splitRecords(w)?.find(r=>r.pages.includes(id));
    if(!record)return;
    const all=w.flows.flatMap(f=>f.tabs);
    const pages=record.pages.map(key=>all.find(t=>identity(t)===key));
    if(pages.some(t=>!t||group(t)||t.kivoTemporary||t.kivoReceived))return;
    const weights=new Map(pages.map((t,i)=>[t,record.weights[i]]));
    return {record,pages,weights,name:record.name,id:record.id,
      active:pages.includes(gBrowser.selectedTab)?gBrowser.selectedTab:tab};
  }
  function unlinkView(t) {
    const w=owner(find(t));
    if(!w?.splitViews?.length)return;
    const id=identity(t);
    w.splitViews=splitRecords(w)?.filter(r=>!r.pages.includes(id));
  }
  function differentLocation(a,b) {
    return find(a)!==find(b)||model.cardGroups.groupOf(a)!==model.cardGroups.groupOf(b);
  }
  function canJoin(a,b) {
    if(!a||!b||!find(a)||owner(find(a))!==owner(find(b))||members(a).includes(b)||
       viewSplit(a)||viewSplit(b))return false;
    return !differentLocation(a,b)||persist&&[a,b].every(t=>!group(t)&&!pinFor(t)&&
      !t.kivoReceived&&!t.kivoTemporary&&!t.closing&&!model.fresh.has(t));
  }
  function join(source,target,name) {
    const flow=find(target);
    if (!canJoin(source,target)) return;
    if(differentLocation(source,target)){
      const w=owner(flow);
      w.splitViews=[...splitRecords(w)??[],{id:crypto.randomUUID(),name:(name||"Split card").slice(0,80),
        pages:[identity(source),identity(target)],weights:[1,1]}];
      save();
      return;
    }
    const pages=[...members(target),...members(source)];
    const active=pages.includes(gBrowser.selectedTab)?gBrowser.selectedTab:target;
    const bundle={id:crypto.randomUUID(),name,active,pages,height:group(target)?.height,width:group(target)?.width};
    bundle.weights=new Map();
    for (const parent of [target,source]) {
      const list=members(parent), weights=group(parent)?.weights;
      const total=list.reduce((n,t)=>n+(weights?.get(t)??1),0);
      for (const t of list) bundle.weights.set(t,(weights?.get(t)??1)*list.length/total);
    }
    const following=flow.tabs[flow.tabs.indexOf(members(target).at(-1))+1];
    insert(source,flow,following,false);
    const pinned=pages.filter(t=>pins.has(t));
    if (pinned.slice(1).some(t=>favorites.has(t))) favorite(pinned[0],true);
    for (const t of pinned.slice(1)) togglePin(t);
    const origin=coordinates.get(target);
    const anchor=origin && {...origin,place:!origin.locked};
    for (const t of pages) {groups.set(t,bundle);coordinates.set(t,anchor);}
    flow.collapsed=false;
    if (pages.includes(flow.last)) flow.last=active;
    renderPins();
    save();
  }
  function renameGroup(tab,name) {
    const link=viewSplit(tab);
    if(link){link.record.name=name.slice(0,80);save();return;}
    const g=group(tab);
    if (!g) return;
    g.name=name;
    renderPins();
    save();
  }
  function ungroup(tab) {
    if(viewSplit(tab)){unlinkView(tab);save();return;}
    for (const t of members(tab)) {groups.delete(t);if(t!==tab) coordinates.delete(t);}
    renderPins();
    save();
  }
  const legacyDefault="cardbrowser.defaultFlow";
  function defaultKey() {
    const key=legacyDefault+"."+space.id;
    // Migrate the old profile preference only when its owning workspace is active.
    const legacy=persist && Services.prefs.getStringPref(legacyDefault,"");
    if(legacy && flows.some(f=>f.id===legacy)){
      if(!Services.prefs.prefHasUserValue(key))Services.prefs.setStringPref(key,legacy);
      Services.prefs.clearUserPref(legacyDefault);
    }
    return key;
  }
  function defaultFlow() {
    const id=persist && Services.prefs.getStringPref(defaultKey(),"");
    return id && flows.find(f=>f.id===id) || null;
  }
  function prepareNewCard(options) {
    const flow=destination || defaultFlow() || current();
    options.userContextId=newContext(flow);
    options.eventDetail={...options.eventDetail,kivoFlow:flow.id};
  }
  function newCard(f=defaultFlow()||current()) {
    destination=f;
    window.CardFlows.expectCard();
    try { window.BrowserCommands.openTab(); }
    finally { destination=null; }
  }

  function selectSpace(next) {
    if (!next || next===space) return;
    window.CardFlows.closeOverview?.();
    space=next;
    flows=space.flows;
    window.CardFlows.restoreCamera?.(space.canvas);
    renderPins();
    label();
  }
  function switchSpace(next) {
    if (!next || next===space) return;
    const pages=next.flows.flatMap(f=>f.tabs).filter(t=>t.isConnected && !t.closing);
    if (pages.length) {
      gBrowser.selectedTab=pages.includes(next.selected)?next.selected:pages[0];
      gBrowser.selectedBrowser.focus();
    } else {
      if (!next.flows.length) next.flows.push(make("Home"));
      newCard(next.flows[0]);
    }
  }
  // A move changes membership only. Keep the original Firefox tabs, groups,
  // container identities, sizes and pins, and select only a moved selection.
  function finishMove(next,movedSelection) {
    const m=window.CardFlows;
    if (next!==space && movedSelection) {
      const tab=gBrowser.selectedTab;
      space.selected=flows.flatMap(row=>row.tabs)[0];
      space.canvas=null;
      next.selected=tab;
      next.canvas=null;
      selectSpace(next);
      save();
      m.focusCard(tab);
      return;
    }
    renderPins();
    save();
    m.refreshOverview();
  }
  function moveCard(tab,dest) {
    const source=find(tab), next=owner(dest);
    if (!flows.includes(source) || !next || source===dest) return;
    const selected=members(tab).includes(gBrowser.selectedTab);
    const record=model.trackChange("Moved card",space.name+" / "+source.name+" to "+next.name+" / "+dest.name,members(tab));
    insert(tab,dest,null,false);
    record();
    finishMove(next,selected);
  }
  function moveFlow(source,next) {
    if (source.unassigned || !flows.includes(source) || next===space || !spaces.includes(next)) return;
    for(const t of source.tabs)unlinkView(t);
    const selected=source.tabs.includes(gBrowser.selectedTab);
    const record=model.trackChange("Moved flow",source.name+" from "+space.name+" to "+next.name,source.tabs);
    flows.splice(flows.indexOf(source),1);
    if (!flows.length) flows.push(make("Home"));
    next.flows.push(source);
    unassigned(next);
    const moving=model.canvasItems.all().filter(n=>n.space===space.id && n.flow===source.id);
    for(const n of moving) n.space=next.id;
    if(moving.length) model.canvasItems.change();
    record();
    finishMove(next,selected);
  }
  function moveAllCards(source,dest) {
    const next=owner(dest);
    if (!flows.includes(source) || !next || dest===source || !source.tabs.length) return;
    const selected=source.tabs.includes(gBrowser.selectedTab);
    const record=model.trackChange("Moved all cards",space.name+" / "+source.name+" to "+next.name+" / "+dest.name,source.tabs);
    for (const t of source.tabs) dest.tabs.push(t);
    source.tabs=[];
    source.last=source.offset=undefined;
    source.collapsed=false;
    record();
    if (selected) dest.collapsed=false;
    finishMove(next,selected);
  }
  // Snapshot membership when the confirmation opens. Firefox can yield to
  // other window commands while a page asks about unsaved changes.
  function planDelete(source) {
    const whole=spaces.includes(source), w=whole?source:owner(source);
    const rows=whole?[...w.flows]:[source], tabs=rows.flatMap(f=>f.tabs);
    const contents=()=>model.canvasItems.all().filter(n=>n.space===w.id && (whole||n.flow===source.id));
    const items=contents();
    const unchanged=()=>contents().length===items.length && contents().every(n=>items.includes(n));
    const valid=()=>spaces.includes(w) && (whole?spaces.length>1 && w.flows.length===rows.length:
      w===space) && rows.every(f=>owner(f)===w) &&
      rows.reduce((n,f)=>n+f.tabs.length,0)===tabs.length &&
      tabs.every(t=>t.isConnected && !t.closing && rows.includes(find(t)));
    async function commit(dest,itemTarget=null) {
      if(!whole && source.unassigned) return false;
      const targetValid=()=>!itemTarget||itemTarget==="trash"||
        (!whole && !rows.includes(itemTarget) && spaces.includes(owner(itemTarget)));
      if (!valid() || !unchanged() || !targetValid() || model.keepingView) return false;
      function relocate(){
        if(!items.length) return;
        const next=whole?(dest||spaces.find(x=>x!==w)):w;
        for(const n of items){
          if(whole){
            n.space=next.id;
            if(!dest) n.flow=null;
          }else if(!n.archived && itemTarget && itemTarget!=="trash"){
            n.space=owner(itemTarget).id;n.flow=itemTarget.unassigned?null:itemTarget.id;
          }else{
            n.flow=null;
            if(itemTarget==="trash" && !n.archived){n.archived=true;n.removedAt=Date.now();}
          }
        }
        model.canvasItems.change();
      }
      const selected=tabs.includes(gBrowser.selectedTab);
      if (dest) {
        const next=whole?dest:owner(dest);
        if (!spaces.includes(next) || (whole?next===w:dest===source)) return false;
        if(!whole&&next!==w)for(const tab of tabs)unlinkView(tab);
        const record=model.trackChange(whole?"Deleted workspace and moved flows":"Deleted flow and moved cards",
          (whole?w.name:w.name+" / "+source.name)+" to "+next.name+(whole?"":" / "+dest.name),tabs);
        if (whole) {
          const names=new Set(next.flows.map(f=>f.name));
          for (const f of rows) {
            if(f.unassigned){
              const loose=unassigned(next);
              loose.tabs.push(...f.tabs);
              if(f.tabs.includes(gBrowser.selectedTab)) loose.collapsed=false;
              continue;
            }
            const base=f.name;
            for (let i=2;names.has(f.name);i++) f.name=base+" ("+i+")";
            names.add(f.name);
            next.flows.push(f);
          }
          unassigned(next);
        } else {
          dest.tabs.push(...tabs);
          if (selected) dest.collapsed=false;
        }
        detach();
        relocate();
        record();
        finishMove(next,selected);
        return true;
      }
      const documentFor=t=>t.linkedBrowser?.browsingContext?.currentWindowGlobal;
      const documents=tabs.map(documentFor);
      if (tabs.length && await gBrowser.runBeforeUnloadForTabs(tabs)) return false;
      if (!valid() || !unchanged() || !targetValid() || model.keepingView || tabs.some((t,i)=>documentFor(t)!==documents[i])) return false;
      const kind=whole?"Deleted workspace":"Deleted flow";
      const label=whole?w.name:w.name+" / "+source.name;
      const record=tabs.length?null:model.trackChange(kind,label,[]);
      // Closing a pane changes its siblings' indices and can dissolve a
      // group. Snapshot their original neighbours before the first close.
      const batch=tabs.map(t=>({state:closeState(t,find(t)),title:t.label}));
      model.keepView(()=>{
        // Keep a real selection outside the closing set, even if every
        // remaining flow is empty. Keep the source for TabClose recovery.
        if (tabs.includes(gBrowser.selectedTab)) {
          const next=whole?spaces.find(x=>x!==w):w;
          const others=next.flows.filter(f=>!rows.includes(f));
          const pages=others.flatMap(f=>f.tabs).filter(t=>!t.hidden && !t.closing);
          let replacement=pages.includes(next.selected)?next.selected:pages[0];
          if (!replacement) {
            destination=others[0]||make("Home");
            if (!others.length) next.flows.push(destination);
            try {
              replacement=gBrowser.addTrustedTab("about:newtab",{userContextId:newContext(destination)});
              fresh.delete(replacement);
            } finally {destination=null;}
          }
          gBrowser.selectedTab=replacement;
        }
        try {
          for (const [i,t] of tabs.entries()) {
            batchClose.set(t,batch[i].state);
            try {
              gBrowser.removeTab(t,{animate:false,closeWindowWithLastTab:false,skipPermitUnload:true});
            } finally {batchClose.delete(t);}
            if (find(t)) break;
          }
        } finally {
          // A partial close has no deletion entry. Keep its individual restores.
          if (rows.some(f=>f.tabs.length)) {
            for (const [i,{state,title}] of batch.entries()) {
              if (!find(tabs[i])) model.logActivity("Closed page",w.name+" / "+state.flowName,
                {token:state.closedToken,titles:[title]});
            }
          }
        }
      });
      if (rows.some(f=>f.tabs.length)) return false;
      detach();
      relocate();
      if (record) record();
      else model.logActivity(kind,label,{
        tokens:batch.map(p=>p.state.closedToken),titles:batch.map(p=>p.title),
        paths:whole?batch.map(p=>p.state.flowName):undefined
      });
      renderPins();
      save();
      model.refreshOverview();
      return true;
    }
    function detach() {
      if (whole) {
        spaces.splice(spaces.indexOf(w),1);
        w.flows.length=0;
      } else {
        w.flows.splice(w.flows.indexOf(source),1);
        if (!w.flows.length) w.flows.push(make("Home"));
      }
    }
    return {whole,w,tabs,items,commit};
  }
  function newContext(f=destination||current()) {
    return window.CardFlows.validContext(f?.context??owner(f)?.context??0);
  }
  const overrideKey="cardbrowser-container-override";
  function explicitContext(tab) {
    return store.getCustomTabValue(tab,overrideKey)==="1";
  }
  function setExplicitContext(tab,explicit) {
    if(explicitContext(tab)===explicit)return;
    if(explicit) store.setCustomTabValue(tab,overrideKey,"1");
    else store.deleteCustomTabValue(tab,overrideKey);
  }
  // Firefox fixes a tab's container at creation. Start a fresh navigation
  // without a referrer, opener, form state or history from the old session.
  function prepareReopen(tab,userContextId,flow) {
    const uri=tab.linkedBrowser.currentURI;
    destination=flow;
    try {
      const options={userContextId,tabIndex:tab.index+1,inBackground:true,skipAnimation:true};
      if (uri.scheme==="about") return gBrowser.addTrustedTab(uri.spec,options);
      return gBrowser.addTab(uri.spec,{...options,
        createLazyBrowser:tab.hasAttribute("pending"),
        triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({userContextId})});
    } finally {destination=null;}
  }
  function canReopen(tab) {
    if (!tab.isConnected || tab.closing || !find(tab)) return false;
    const uri=tab.linkedBrowser.currentURI;
    return ["http","https"].includes(uri?.scheme) || ["about:blank","about:home","about:newtab"].includes(uri?.spec);
  }
  function commitReopen(tab,next,flow,explicit) {
    const old=find(tab), g=group(tab), pinned=pins.has(tab);
    setExplicitContext(next,explicit);
    if(aliases.has(tab)) aliases.set(next,aliases.get(tab));
    if(pinSlots.has(tab)) pinSlots.set(next,pinSlots.get(tab));
    coordinates.set(next,coordinates.get(tab));
    links.set(next,links.get(tab));
    store.setCustomTabValue(next,identityKey,identity(tab));
    store.setCustomTabValue(tab,identityKey,crypto.randomUUID());
    links.delete(tab);
    if (old===flow) {
      flow.tabs.splice(flow.tabs.indexOf(next),1);
      flow.tabs.splice(flow.tabs.indexOf(tab),0,next);
    }
    if (widths.has(tab)) widths.set(next,widths.get(tab)); else widths.delete(next);
    if (heights.has(tab)) heights.set(next,heights.get(tab));
    saveWidth(next);
    if (g) {
      g.pages[g.pages.indexOf(tab)]=next;
      g.weights.set(next,g.weights.get(tab)??1);
      g.weights.delete(tab);
      if(g.active===tab) g.active=next;
      groups.delete(tab);
      groups.set(next,g);
    }
    if (pinned) {
      setPinOrder([...pins].map(t=>t===tab?next:t));
      if (favorites.has(tab)) favorite(next,true);
    }
    if(old.last===tab) old.last=next;
    if(owner(old).selected===tab) owner(old).selected=next;
    if (tab.muted && !next.muted) next.toggleMuteAudio(tab.muteReason);
    if(gBrowser.selectedTab===tab) gBrowser.selectedTab=next;
    gBrowser.removeTab(tab,{animate:false,skipSessionStore:true,skipPermitUnload:true});
  }
  function replaceContexts(tabs,id,explicit,stillValid=()=>true) {
    if(!model.containersEnabled() || id!==model.validContext(id) || !tabs.every(canReopen)) return;
    const pages=tabs.map(tab=>({tab,flow:find(tab),url:tab.linkedBrowser.currentURI.spec}));
    for(const {tab} of pages) {
      if(!tab.hasAttribute("pending") && !tab.linkedBrowser.permitUnload().permitUnload) return;
    }
    // permitUnload can spin the event loop. Revalidate the entire operation.
    if(!stillValid() || id!==model.validContext(id) ||
      pages.some(({tab,flow,url})=>!canReopen(tab)||find(tab)!==flow||tab.linkedBrowser.currentURI.spec!==url)) return;
    try {
      for(const page of pages) {
        page.next=prepareReopen(page.tab,id,page.flow);
        if(!page.next || model.context(page.next)!==id) throw Error("Container unavailable");
      }
    } catch(error) {
      for(const {next} of pages) if(next?.isConnected)
        gBrowser.removeTab(next,{animate:false,skipSessionStore:true});
      console.error(error);
      return;
    }
    for(const {tab,next,flow} of pages) commitReopen(tab,next,flow,explicit);
    renderPins();
    save();
    return pages.map(p=>p.next);
  }
  function reopen(tab,id,flow=find(tab),explicit=true) {
    if(!flow || find(tab)!==flow || !model.containersEnabled() || id!==model.validContext(id)) return;
    if(model.context(tab)===id) {
      setExplicitContext(tab,explicit);
      model.storageChanged?.();
      return tab;
    }
    return replaceContexts([tab],id,explicit)?.[0];
  }
  window.CardFlows={get flows(){return flows;},spaces,makeSpace,activeSpace,switchSpace,newContext,owner,heights,checkbox,
    defaultFlow,get defaultKey(){return defaultKey();},prepareNewCard,aliases,cardName,
    replaceContexts,explicitContext,setExplicitContext,
    nameCard(tab,value){
      if(!find(tab)||tab.closing)return;
      if(group(tab))renameGroup(tab,value||"Split card");
      else if(value)aliases.set(tab,value);
      else aliases.delete(tab);
      renderPins();
      model.refreshSidebar();
      model.redrawBoard();
      model.storageChanged?.();
    },
    links,coordinates,wakePage:t=>store.wakeKivoPage(t),wirePins,pageIcon,pinLink,configurePins,reorderPins,workspacePins:()=>[...pins].filter(t=>flows.includes(find(t))),identity,applySelection,savePositions,renderPins,reopen,planDelete,moveCard,moveFlow,moveAllCards,rows,find,current,neighbor,make,save,insert,newCard,picker,
    widths,saveWidth,saveCanvasPositions,remember,fresh,togglePin,isFavorite,toggleFavorite,isPinned:tab=>!!pinFor(tab),group,members,representative,join,ungroup,renameGroup,
    splitRecords,viewSplit,canJoin,updatePicker,
    draggingPin:()=>!!pinDrag,get ready(){return ready;}};
  const events=gBrowser.tabContainer;
  // Capture before SessionStore's tabContainer listener. Firefox owns the
  // closed-tab list, history, container and the Ctrl+Shift+T command.
  const recoveryKey="cardbrowser-closed-layout-v1", identityKey="cardbrowser-page-id";
  const previousSelection=new WeakMap();
  function identity(t) {
    if (!t) return null;
    let id=store.getCustomTabValue(t,identityKey);
    if (!id) {
      id=crypto.randomUUID();
      store.setCustomTabValue(t,identityKey,id);
    }
    return id;
  }
  const batchClose=new WeakMap();
  // Capture every split and neighbour before the first TabClose changes it.
  window.CardFlows.closeSelection=tabs=>{
    const saved=tabs.map(t=>({t,state:closeState(t,find(t)),title:cardName(t)}));
    model.keepView(()=>{
      if(tabs.includes(gBrowser.selectedTab)){
        const next=flows.flatMap(f=>f.tabs).find(t=>!tabs.includes(t)&&!t.closing&&!t.hidden);
        gBrowser.selectedTab=next||gBrowser.addTrustedTab("about:newtab");
      }
      for(const {t,state} of saved){
        batchClose.set(t,state);
        try{gBrowser.removeTab(t,{animate:false,closeWindowWithLastTab:false,skipPermitUnload:true});}
        finally{batchClose.delete(t);}
      }
    });
    const closed=saved.filter(({t})=>!find(t));
    if(closed.length){
      const tokens=closed.map(p=>p.state.closedToken);
      model.logActivity("Closed selected cards",model.activeSpace().name,{tokens,titles:closed.map(p=>p.title)});
      model.offerUndo("selection-pages",n=>n===1?"Page closed":n+" pages closed",
        closed.map(({title,state})=>({name:title,restore:()=>model.restoreToken(state.closedToken)})));
    }
  };
  function closeState(t,f) {
    const w=owner(f), i=f.tabs.indexOf(t), g=group(t);
    return {
      closedToken:crypto.randomUUID(),space:w.id,spaceName:w.name,spaceContext:w.context,spaceAccent:w.accent,spaceSurface:w.surface,
      flow:f.id,flowName:f.name,flowContext:f.context,flowAccent:f.accent,flowLayout:f.layout,unassigned:f.unassigned,row:w.flows.indexOf(f),
      i,before:identity(f.tabs[i-1]),after:identity(f.tabs[i+1]),
      links:links.get(t),xy:coordinates.get(t),id:identity(t),alias:aliases.get(t),width:widths.get(t),height:heights.get(t),pin:!!pinFor(t),
      pinIndex:[...pins].indexOf(pinFor(t)),favorite:isFavorite(t),splitView:viewSplit(t)?.record,
      group:g && {id:g.id,name:g.name,width:g.width,height:g.height,
        panes:g.pages.map(p=>[identity(p),g.weights.get(p)??1])}
    };
  }
  window.addEventListener("TabClose",e=>{
    if (!ready || e.detail?.adoptedBy || e.detail?.skipSessionStore || e.target.kivoReceived) return;
    const t=e.target, f=find(t);
    if (!f) return;
    const w=owner(f), state=batchClose.get(t)??closeState(t,f);
    model.rememberClosed?.(state,t);
    store.setCustomTabValue(t,recoveryKey,JSON.stringify(state));
    if (!batchClose.has(t)) model.logActivity("Closed page",w.name+" / "+f.name,{token:state.closedToken,titles:[t.label]});
  },true);
  // Firefox copies custom tab values asynchronously along with history.
  // A duplicate gets its own identity and slot, independent of the original.
  const duplicates=new WeakSet();
  window.CardFlows.duplicatePage=tab=>{
    const flow=find(tab), after=flow.tabs[flow.tabs.indexOf(members(tab).at(-1))+1];
    window.CardFlows.keepView(()=>{
      const copy=gBrowser.duplicateTab(tab,true,{inBackground:true});
      duplicates.add(copy);
      fresh.delete(copy);
      if (widths.has(tab)) widths.set(copy,widths.get(tab)); else widths.delete(copy);
      if (heights.has(tab)) heights.set(copy,heights.get(tab));
      insert(copy,flow,after);
      saveWidth(copy);
    });
  };
  function recover(t) {
    if (!ready || t.closing) return;
    const raw=store.getCustomTabValue(t,recoveryKey);
    if (!raw) return;
    store.deleteCustomTabValue(t,recoveryKey);
    const s=JSON.parse(raw);
    // A retained flow can outlive its workspace. Restore to its current
    // owner so undo never creates two rows with the same persistent ID.
    let w=spaces.find(x=>x.flows.some(f=>f.id===s.flow))??spaces.find(x=>x.id===s.space);
    if (!w) {
      w={...makeSpace(s.spaceName),id:s.space,context:s.spaceContext,accent:s.spaceAccent,surface:s.spaceSurface};
      spaces.push(w);
    }
    let f=w.flows.find(x=>x.id===s.flow);
    if (!f) {
      f={...make(s.flowName),id:s.flow,context:s.flowContext,accent:s.flowAccent,layout:s.flowLayout,unassigned:s.unassigned};
      w.flows.splice(s.row,0,f);
    }
    const old=find(t);
    if (old) {
      const from=owner(old);
      if (from!==w && from.selected===t) from.selected=previousSelection.get(t);
      old.tabs.splice(old.tabs.indexOf(t),1);
      if (old.last===t) {old.last=undefined;old.offset=undefined;}
    }
    fresh.delete(t);
    const byId=new Map(f.tabs.map(p=>[store.getCustomTabValue(p,identityKey),p]));
    const left=byId.get(s.before),right=byId.get(s.after);
    let slot=right?f.tabs.indexOf(right):left?f.tabs.indexOf(left)+1:Math.min(s.i,f.tabs.length);
    const saved=s.group;
    if (saved) {
      // A pair loses its group when one member closes. Rebuild it only
      // with its original sibling, never with an unrelated adjacent tab.
      const sibling=saved.panes.map(([id])=>byId.get(id)).find(p=>p && group(p)?.id===saved.id)
        ?? saved.panes.map(([id])=>byId.get(id)).find(p=>p && !group(p));
      if (sibling) {
        const g=group(sibling)??{id:saved.id,name:saved.name,width:saved.width,height:saved.height,
          pages:[sibling],weights:new Map(),active:sibling};
        if (!g.weights.has(sibling)) g.weights.set(sibling,saved.panes.find(([id])=>byId.get(id)===sibling)[1]);
        const index=saved.panes.findIndex(([id])=>id===s.id);
        const next=saved.panes.slice(index+1).map(([id])=>byId.get(id)).find(p=>g.pages.includes(p));
        const pane=next?g.pages.indexOf(next):g.pages.length;
        slot=f.tabs.indexOf(g.pages[0])+pane;
        g.pages.splice(pane,0,t);
        g.weights.set(t,saved.panes[index][1]);
        if (t===gBrowser.selectedTab && !window.CardFlows.keepingView) g.active=t;
        for (const p of g.pages) groups.set(p,g);
      }
    }
    if (!group(t) && group(f.tabs[slot])) slot=f.tabs.indexOf(group(f.tabs[slot]).pages[0]);
    f.tabs.splice(slot,0,t);
    store.setCustomTabValue(t,identityKey,s.id);
    if(s.splitView&&splitRecords({splitViews:[s.splitView]})&&s.splitView.pages.includes(s.id)){
      const other=w.flows.flatMap(flow=>flow.tabs).find(p=>p!==t&&s.splitView.pages.includes(identity(p)));
      if(other&&!viewSplit(other)&&!group(other)&&!group(t)&&!pinFor(other)&&!s.pin)
        w.splitViews=[...splitRecords(w)??[],s.splitView];
    }
    if (s.links) links.set(t,s.links);
    if(typeof s.alias==="string"&&s.alias)aliases.set(t,s.alias);
    if (s.xy) {w.free=true;coordinates.set(t,coordinates.get(group(t)?.pages.find(p=>p!==t))||s.xy);}
    widths.delete(t);
    if (s.width!=null) widths.set(t,s.width);
    if (s.height!=null) heights.set(t,s.height);
    if (s.pin && !pinFor(t)) {
      const order=[...pins];
      order.splice(s.pinIndex>=0?s.pinIndex:order.length,0,t);
      setPinOrder(order);
      favorite(t,!!s.favorite);
    }
    if (persist && !pins.has(t)) store.deleteCustomTabValue(t,pinKey);
    if (t===gBrowser.selectedTab && !window.CardFlows.keepingView) {
      selectSpace(w);
      w.selected=t;
      f.collapsed=false;
      window.CardFlows.focusCard(t);
    }
    renderPins();
    save();
    model.logActivity("Restored page",w.name+" / "+f.name,{titles:[t.label]});
    window.CardFlows.diagnostics?.event("card-recovered");
  }
  events.addEventListener("SSTabRestoring",e=>{
    const t=e.target;
    if (!duplicates.delete(t)) return recover(t);
    store.setCustomTabValue(t,identityKey,crypto.randomUUID());
    store.deleteCustomTabValue(t,recoveryKey);
    if (!pins.has(t)) {store.deleteCustomTabValue(t,pinKey);favorite(t,false);}
    saveWidth(t);
    save();
    window.CardFlows.refreshOverview();
  });
  const model=window.CardFlows;
  model.restoreClosedLayout=(t,state)=>{
    store.setCustomTabValue(t,recoveryKey,JSON.stringify(state));
    recover(t);
  };
  model.storageHooks={pinSlots,pins,groups,favorites,setPinOrder,
    useWorkspace(w){space=w;flows=w.flows;},
    ready(value){ready=value;}};
  // Firefox selects its replacement or restored tab before our flow metadata
  // is available. Finish the synchronous command before applying selection.
  model.keepView=(operation,returnTo=null)=>{
    if (model.keepingView) return;
    const selected=gBrowser.selectedTab, row=find(selected), index=row?.tabs.indexOf(selected);
    const keepCamera=model.captureView();
    const fitted=model.isFitted(selected) && !document.getElementById('fly');
    const opened=[];
    model.keepingView=opened;
    try {
      operation();
      for (const t of opened) if (t.isConnected) recover(t);
      if (!opened.length && selected.isConnected && !selected.closing && gBrowser.selectedTab===selected &&
          !model.closedDuringCommand) return;
      const valid=t=>t?.isConnected && !t.closing && !t.hidden;
      let next=selected;
      if (!valid(selected)) {
        const candidates=[row?.tabs[index],row?.tabs[index-1],...(row?.tabs??[]),
          ...flows.filter(f=>!f.collapsed && f!==row).flatMap(f=>f.tabs)].filter(valid);
        next=valid(returnTo) ? returnTo : candidates.find(t=>!t.hasAttribute("pending"))??candidates[0];
      }
      if (next && next!==gBrowser.selectedTab) gBrowser.selectedTab=next;
      const same=owner(find(gBrowser.selectedTab))===space;
      applySelection();
      if (same && fitted && !valid(selected) && valid(next) && next===gBrowser.selectedTab) model.focusCard(next,true);
      else if (same && next===returnTo && next===gBrowser.selectedTab) model.focusCard(next);
      else if (same) keepCamera();
      model.refreshOverview();
      save();
    } finally {
      model.keepingView=null;
      model.closedDuringCommand=false;
    }
  };
  function applySelection() {
    if (!ready) return;
    selectSpace(owner(find(gBrowser.selectedTab)));
    space.selected=gBrowser.selectedTab;
    const g=group(gBrowser.selectedTab);
    if (g && g.active!==gBrowser.selectedTab) {
      g.active=gBrowser.selectedTab;
      save();
    }
    const f=current();
    if (f?.collapsed) {f.collapsed=false;save();}
    label();
    model.updateSelection?.();

  }
  events.addEventListener("TabSelect",()=>{if (!model.keepingView && !gBrowser.selectedTab.kivoTemporary) applySelection();});
  // Page restores can fill consecutive frames with title, icon and sleep
  // changes. Refresh on the next frame, then at most every 100 ms during a
  // burst. Structural changes and tab selection still render immediately.
  let labelsQueued=false, pinsDirty=false, nextRefresh=0;
  function paintTabPresentation() {
    labelsQueued=false;
    nextRefresh=performance.now()+100;
    const pinsChanged=pinsDirty;
    pinsDirty=false;
    if (pinsChanged) renderPins();
    else if (!pinDrag) model.refreshSidebar?.();
  }
  function refreshTabPresentation(e) {
    if (!ready) return;
    pinsDirty ||= !!pinFor(e.target);
    if (labelsQueued) return;
    labelsQueued=true;
    const delay=nextRefresh-performance.now();
    if (delay>0) setTimeout(()=>requestAnimationFrame(paintTabPresentation),delay);
    else requestAnimationFrame(paintTabPresentation);
  }
  events.addEventListener("TabAttrModified",e=>{
    if (e.detail.changed.some(name=>name==="label" || name==="image")) refreshTabPresentation(e);
  });
  events.addEventListener("TabBrowserDiscarded",refreshTabPresentation);
  events.addEventListener("SSTabRestored",refreshTabPresentation);
  events.addEventListener("TabOpen",e=>{
    if (e.detail?.kivoTemporary) {e.target.kivoTemporary=true;return;}
    if (e.detail?.kivoReceived) {
      const t=e.target,b=t.linkedBrowser;
      t.kivoReceived=true;
      b.kivoReceived=true;
      b.setAttribute("disableglobalhistory","true");
      if(b.browsingContext)b.browsingContext.useGlobalHistory=false;
    }
    if (!ready || find(e.target) || model.adoptPeek?.(e)) return;
    const tab=e.target;
    model.keepingView?.push(tab);
    previousSelection.set(tab,space.selected);
    fresh.add(tab);
    if (Services.prefs.getBoolPref(fullPref,true)) {
      widths.set(tab,"window");
      saveWidth(tab);
    }
    const opener=tab.openerTab;
    if (!destination && !model.keepingView && opener && flows.includes(find(opener)) &&
        Services.prefs.getBoolPref("cardbrowser.autoConnect",true)) {
      links.set(tab,{parent:identity(opener)});
    }
    const routed=e.detail?.kivoFlow;
    const target=routed && spaces.flatMap(w=>w.flows).find(f=>f.id===routed);
    const flow=target || destination || current();
    if(!model.applyingStorage&&!model.keepingView&&flows.includes(flow))
      model.planNewCard?.(tab,flow);
    // An automatic row has nowhere to store a detour around a canvas item.
    // Preserve the old slots only if this insertion would cause a collision.
    const checkItems=!space.free && !model.applyingStorage && !model.keepingView &&
      model.board && gBrowser.tabpanels.clientWidth && gBrowser.tabpanels.clientHeight && model.noteBoxes().length;
    const before=checkItems && model.board();
    insert(tab,flow,null,!before);
    if (before) {
      const items=model.noteBoxes();
      const added=model.board().find(b=>b.t===tab);
      if (added && items.some(n=>n.x<added.x+added.w && n.x+n.w>added.x &&
          n.y<added.y+added.h && n.y+n.h>added.y)) {
        model.freezeLayout(before);
        model.board();
      }
      save();
    }
  });
  events.addEventListener("TabClose",e=>{
    if (model.applyingStorage) return;
    unlinkView(e.target);
    if (model.keepingView) model.closedDuringCommand=true;
    const slot=[...pins].indexOf(e.target);
    const hidden=pins.has(e.target)&&model.cardGroups.pinHidden(e.target);
    const pinned=pins.delete(e.target);
    const g=group(e.target);
    if (g) {
      groups.delete(e.target);
      g.weights?.delete(e.target);
      g.pages=g.pages.filter(t=>t!==e.target);
      if (g.active===e.target) g.active=g.pages[0];
      if (g.pages.length===1) groups.delete(g.pages[0]);
      if (pinned && g.pages.length) {
        if (favorites.has(e.target)) favorite(g.pages[0],true);
        togglePin(g.pages[0],{index:slot,restore:true,hidden});
      }
    }
    if (pinned || g) renderPins();
    const f=find(e.target);
    if (f) {
      const index=f.tabs.indexOf(e.target);
      f.tabs.splice(index,1);
      if (f.last===e.target) {
        f.last=f.tabs[Math.min(index,f.tabs.length-1)];
        f.offset=undefined;
      }
      save();
    }
  });
  // Pending at launch can mean either a sleeping page or an awake page
  // waiting for lazy restore. Read the saved state before recording changes.
  const asleepKey="cardbrowser-asleep";
  function recordSleep(t) {
    if (!persist || !ready || !find(t) || t.closing) return;
    if (t.hasAttribute("pending")) store.setCustomTabValue(t,asleepKey,"1");
    else if (store.getCustomTabValue(t,asleepKey)) store.deleteCustomTabValue(t,asleepKey);
  }
  for (const name of ["TabBrowserDiscarded","SSTabRestored","TabSelect"]) {
    events.addEventListener(name,e=>recordSleep(e.target));
  }
  store.promiseAllWindowsRestored.then(()=>{
    if (window.closed) return;
    performance.mark("kivo-restore-start");
    const stored=persist && store.getCustomWindowValue(window,key);
    if (stored) {
      const saved=JSON.parse(stored);
      if (saved[0]?.flows) {
        for (const w of saved) spaces.push({...w,flows:w.flows.map(f=>({...f,tabs:[]}))});
        space=spaces[0];flows=space.flows;
      } else for (const f of saved) flows.push({...f,tabs:[]});
    }
    if (!spaces.length) spaces.push(space);
    const all=Array.from(gBrowser.tabs).filter(t=>!t.closing);
    const demo=!flows.length && Services.prefs.getBoolPref("cardbrowser.seedDemo",false);
    if (!flows.length) {
      for(const name of demo?["Web","Development","Explore"]:["Home"]) flows.push(make(name));
    }
    const byId=new Map(allFlows().map(f=>[f.id,f]));
    const order=new Map();
    all.forEach((t,i)=>{
      const [id,pos,xy,relations]=JSON.parse(store.getCustomTabValue(t,key)||"[]");
      if (relations) links.set(t,relations);
      if (Number.isFinite(xy?.x) && Number.isFinite(xy.y)) coordinates.set(t,xy);
      const raw=store.getCustomTabValue(t,widthKey);
      if (raw==="window") widths.set(t,"window");
      if (Number(store.getCustomTabValue(t,pinKey))>0) {
        pins.add(t);
        if (store.getCustomTabValue(t,favoriteKey)==="1") favorites.add(t);
      }
      const savedWidth=Number(raw);
      if (Number.isFinite(savedWidth) && savedWidth>=280) widths.set(t,savedWidth);
      const h=Number(store.getCustomTabValue(t,heightKey));
      if (h>=153 && h<=16500) heights.set(t,h);
      const row=byId.get(id) || flows[demo?Math.min(2,Math.floor(i/4)):0];
      row.tabs.push(t);
      order.set(t,pos??Infinity);
    });
    for (const row of allFlows()) {
      row.tabs.sort((a,b)=>order.get(a)-order.get(b));
      const restored=new Map();
      for (const tab of row.tabs) {
        const [id,name,active,width,weight,height]=JSON.parse(store.getCustomTabValue(tab,groupKey)||"[]");
        if (!id) continue;
        if (!restored.has(id)) restored.set(id,{id,name,pages:[],width,height,active:tab,weights:new Map()});
        const g=restored.get(id);
        g.pages.push(tab);
        if (Number.isFinite(weight) && weight>0) g.weights.set(tab,weight);
        if (active) g.active=tab;
      }
      for (const g of restored.values()) if (g.pages.length>1) {
        if (g.pages.includes(gBrowser.selectedTab)) g.active=gBrowser.selectedTab;
        for (const t of g.pages) groups.set(t,g);
      }
      row.last=row.tabs.find(t=>order.get(t)===row.last);
      if (!row.last || !Number.isFinite(row.offset)) row.offset=undefined;
    }
    for (const w of spaces) w.selected=w.flows.map((f,i)=>f.tabs[w.selected?.[i]]).find(Boolean);
    setPinOrder([...pins].sort((a,b)=>Number(store.getCustomTabValue(a,pinKey))-Number(store.getCustomTabValue(b,pinKey))));
    space=owner(find(gBrowser.selectedTab))||space;
    flows=space.flows;
    space.selected=gBrowser.selectedTab;
    const previous=Services.prefs.getCharPref("cardbrowser.startup","active")==="previous";
    for (const t of all) {
      if (!t.hasAttribute("pending") || t.pinned || t.splitview) continue;
      if (previous && !store.getCustomTabValue(t,asleepKey)) store.wakeKivoPage(t);
      else if (groups.has(t)) window.CardFlows.sleepingPane.add(t);
    }
    window.CardFlows.restoreCamera?.(space.canvas);
    current().collapsed=false;
    renderPins();
    ready=true;
    for (const t of all) recordSleep(t);
    document.documentElement.setAttribute("card-flows","");
    model.startStorage?.();
    save();
  }).catch(console.error);
})();

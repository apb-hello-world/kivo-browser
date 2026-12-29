// Live panels retain their original Firefox tab, browser and document.
(() => {
  const { panLimits, limitPanBatch, paneBounds } =
    ChromeUtils.importESModule("chrome://browser/content/CanvasGeometry.sys.mjs");
  const { currentInputBrowser, registerCardInput } =
    ChromeUtils.importESModule("chrome://browser/content/CardInputParent.sys.mjs");
  const mac=Services.appinfo.OS==="Darwin";
  const altName=mac?"⌥ Option":"Alt";
  const deck = gBrowser.tabpanels;
  const model = window.CardFlows;
  const panels = new Map(), widths = model.widths;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const tabs = () => window.CardFlows.rows().find(r=>r.tabs.includes(gBrowser.selectedTab))?.tabs ?? [gBrowser.selectedTab];
  const usable = t => t?.linkedPanel && !t.splitview && !t.pinned && !t.hasAttribute("pending");
  const clamp = (x, hi) => Math.max(0, Math.min(x,hi));
  const ease = "cubic-bezier(.2,.75,.2,1)";
  let camera = 0, scheduled = false, motion = null, drag = null;
  let timer, verticalColumn, prior = null, lastWidth = 0;
  let priorFlow = null;
  const minWidth = 280;
  let hand=null, canvas=null, alignTab=null, remote=null, batch=null;
  // Item focus belongs to this camera only. Replacing the camera (pan,
  // workspace switch, page navigation) leaves the saved item bounds intact.
  let itemFocus=null;
  const focusedItem=()=>itemFocus?.camera===canvas ? itemFocus : null;
  let wheelFocus=null,resumeOffset,fitRequest=null;
  let startup=true;
  const resizeSides=["right","bottom","corner","left","top","top-left","top-right","bottom-left"];
  const directions={right:"e",bottom:"s",corner:"se",left:"w",top:"n","top-left":"nw","top-right":"ne","bottom-left":"sw"};
  // Keep the live toolbar near its natural size without reflowing every
  // webpage on every wheel tick. Match the page inset and sleeping panes.
  const stripScale=z=>z<.44?2.5:z<.56?2:z<.76?1.6:z<.91?1.2:1;
  let easeNext=false,lastZoom=-Infinity;
  function beginTransition() {
    const now=performance.now();
    // Fast wheel bursts follow the input directly. A single tick eases
    // between the two layouts without intermediate webpage resizes.
    easeNext=!reduced.matches && now-lastZoom>75;
    lastZoom=now;
  }
  let gesture=null, gestureTimer, spaceHeld=false, handTool=false;
  const panning=()=>hand?.moved || remote?.moved || gesture==="pan";
  const previousViews=new WeakMap();
  model.rememberView=()=>{
    if(model.ready)previousViews.set(model.activeSpace(),model.camera());
  };
  function previousView(){
    if(model.cardGroups.exit())return;
    const saved=previousViews.get(model.activeSpace());
    if(!saved)return;
    model.rememberView();
    model.restoreCamera(saved);
  }
  const maxWidth=8212;
  // Stored dimensions use the original 10px gutter as their baseline.
  // Keep explicit CSS viewport sizes stable when the surrounding gap changes.
  const gapDelta=()=>model.gap-10;
  // Freeform positions and automatic sizes must use the same coordinate
  // system. Fitting a page to the window still uses the actual deck.
  function canvasDimension(index,fallback) {
    const space=model.activeSpace();
    const value=space?.free && space.canvasBasis?.[index];
    return Number.isSafeInteger(value) && value>0 && value<=32768 ? value : fallback;
  }
  function cardWidth(tab,width) {
    width=canvasDimension(0,width);
    const g=model.group(tab);
    if (g) return Math.min(maxWidth+gapDelta(),Math.max(g.width==null?width:g.width+gapDelta(),220*g.pages.length));
    const saved=widths.get(tab);
    if (saved==="window") return width;
    return saved==null?Math.min(width,Math.max(minWidth,Math.min(600,Math.round(width*.42)))):Math.min(maxWidth,saved)+gapDelta();
  }
  // A discarded browser loses its panel, but still occupies its saved slot.
  const occupies=t=>usable(t) || (t?.hasAttribute("pending") && !t.splitview && !t.pinned);
  const canvasRows=()=>model.rows().map(r=>r.tabs.filter(occupies)).filter(row=>row.length);
  model.mounted=t=>panels.has(t);
  model.moving=()=>!!(drag || hand || remote || performance.now()-lastZoom<600);
  model.dragging=()=>!!(model.placing() || drag || hand || remote?.moved);
  const cardHeight=(t,h)=>{
    const saved=model.group(t)?model.group(t).height:model.heights.get(t);
    return saved==null?canvasDimension(1,h):saved+gapDelta();
  };
  function rowBounds(rows,height) {
    const offsets=[0];
    for (const row of rows) offsets.push(offsets.at(-1)+Math.max(...row.map(t=>cardHeight(t,height))));
    return offsets;
  }
  model.board=(arrange=false)=>{
    const rows=model.rows()
      .map(r=>r.tabs.filter(occupies)).filter(row=>row.length);
    return model.canvasBoxes(rows,deck.clientWidth,deck.clientHeight,cardWidth,cardHeight,arrange);
  };
  model.camera=()=>({zoom:1,...origin()});
  model.redrawBoard=()=>schedule();
  model.boardNodes=tabs=>tabs.flatMap(t=>model.members(t).flatMap(page=>[panels.get(page)?.panel,sleepers.get(page)].filter(Boolean)));
  model.restoreCamera=saved=>{
    if(gesture)endGesture();
    fitRequest=null;
    motion=wheelFocus=alignTab=batch=null;
    canvas=saved?{...saved,zoom:Math.max(minimum,saved.zoom??1)}:null;
    priorFlow=null;
    camera=0;
    schedule();
  };
  // Each window owns its camera and controls. Both render the same Gecko
  // panels, in canvas units, and use the same cutoff for live content.
  const web=model.webPanels={
    // Content transitions follow the camera. Only label density depends on size.
    noteMode(zoom, full) {
      if (full || zoom >= .48) return "readable";
      return zoom >= .20 ? "excerpt" : "summary";
    },
    liveAt:zoom=>zoom>=.35,
    intersects(x,y,w,h,left,top,width,height,buffer=0){
      return x+w>left-buffer && x<left+width+buffer && y+h>top-buffer && y<top+height+buffer;
    },
    mount(panel,kind){
      panel.classList.add("split-view-panel-active",kind);
    },
    unmount(panel,kind,split=false){
      panel.classList.remove(kind);
      if(!split)panel.classList.remove("split-view-panel-active");
      for(const prop of ["--card-x","--card-y","--card-width","--card-height","--canvas-scale"])
        panel.style.removeProperty(prop);
    },
    place(panel,x,y,width,height,scale){
      panel.style.setProperty("--card-width",width+"px");
      panel.style.setProperty("--card-height",height+"px");
      panel.style.setProperty("--card-x",x+"px");
      panel.style.setProperty("--card-y",y+"px");
      if(scale!=null)panel.style.setProperty("--canvas-scale",scale);
    },
    activate(browser,visible){
      if(!browser?.isConnected)return;
      const active=visible&&!browser.ownerDocument.hidden;
      if(browser.docShellIsActive!==active)browser.docShellIsActive=active;
    },
    frame(doc,bitmap){
      const frame=doc.createElement("canvas");
      frame.width=bitmap.width;
      frame.height=bitmap.height;
      frame.getContext("bitmaprenderer").transferFromImageBitmap(bitmap);
      return frame;
    }
  };
  model.focusCard=align;
  model.captureView=()=>{
    const selected=gBrowser.selectedTab, fit=wheelFocus, saved={zoom:1,...origin()};
    return ()=>{
      const unchanged=selected===gBrowser.selectedTab;
      if (canvas || !unchanged) canvas=saved;
      wheelFocus=unchanged?fit:null;
      motion=alignTab=batch=null;
      easeNext=false;
      schedule();
    };
  };
  model.fold=flow=>{
    if (flow===model.current()) return;
    // Folding belongs to the Flows overview. Canvas slots never move or
    // disappear when the user folds a row or wakes its first page.
    flow.collapsed=!flow.collapsed;
    model.save();
  };
  function align(t,forceFit=false,alignOnly=false,fromStack=false) {
    const sidebarOnly=model.cardGroups.pinHidden(t);
    const previous=sidebarOnly&&canvas?model.camera():null;
    const linked=model.viewSplit(t);
    if(linked&&!alignOnly){
      forceFit=true;
      // A restored tab can still carry the sleeping flag of a former tile.
      for(const page of linked.pages)model.sleepingPane.delete(page);
    }
    if(!fromStack&&!sidebarOnly&&!linked)model.cardGroups.reveal(t);
    model.returnLivePage?.(t);
    if(gesture)endGesture();
    if(canvas && model.ready && !startup)model.rememberView();
    beginTransition();
    wheelFocus=null;
    gBrowser.selectedTab=t;
    alignTab=t;
    canvas=null;
    if(previous)returnView={t,canvas:previous};
    fitRequest={tab:t,forceFit:sidebarOnly||forceFit,alignOnly:!sidebarOnly&&alignOnly};
    t.linkedBrowser.focus();
    schedule();
  }
  // Extension actions may select an existing tab or open about:blank
  // before navigating. Reveal only a foreground extension document.
  function revealExtension(t) {
    if (!t || t.kivoTemporary || t!==gBrowser.selectedTab ||
        !t.linkedBrowser.currentURI?.schemeIs("moz-extension")) return;
    queueMicrotask(()=>{
      if (t!==gBrowser.selectedTab || !t.isConnected || t.closing ||
          model.applyingStorage || !model.find(t) || model.keepingView) return;
      model.closeOverview();
      align(t,true);
    });
  }

  // Keep the native editor in Firefox's toolbar so providers, permissions,
  // keyboard handling and the suggestion popover keep their owning window.
  const editor=document.getElementById("urlbar-container");
  const blankPage=tab=>["about:newtab","about:blank","about:home","about:privatebrowsing"].includes(tab?.linkedBrowser?.currentURI?.spec);
  let expected=null, draft=null;
  // Only a browser New Tab command or a flow's + button owns a cancellable
  // card. A link, a restored tab or an existing blank page never qualifies.
  model.expectCard=()=>{
    const state=expected={previous:gBrowser.selectedTab,camera,canvas:canvas && {...canvas},wheelFocus,
      memories:new Map(model.flows.map(f=>[f,{last:f.last,offset:f.offset,collapsed:f.collapsed}]))};
    setTimeout(()=>{if (expected===state) expected=null;},0);
  };
  window.addEventListener("command",e=>{
    if (["cmd_newNavigatorTab","cmd_newNavigatorTabNoEvent"].includes(e.target.id)) model.expectCard();
  },true);
  const destination=button(editor,"","Choose destination flow",chooseFlow);
  destination.id="card-destination";
  destination.setAttribute("aria-haspopup","dialog");
  const choices=document.createElement("div");
  choices.id="card-destinations";
  choices.setAttribute("popover","auto");
  choices.setAttribute("role","dialog");
  choices.setAttribute("aria-label","Choose destination flow");
  document.documentElement.append(choices);
  for (const node of [destination,choices]) {
    node.addEventListener("mousedown",e=>e.preventDefault());
  }
  let closeDestination=false;
  destination.setAttribute("aria-expanded","false");
  destination.setAttribute("aria-controls",choices.id);
  destination.onpointerdown=()=>{closeDestination=choices.matches(":popover-open");};
  choices.addEventListener("beforetoggle",e=>{
    destination.setAttribute("aria-expanded",String(e.newState==="open"));
  });
  // Keep the native URL editor focused, including in Focus and Palette.
  // Consume navigation keys only while the destination menu is open.
  function destinationKeys(e) {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const rows=[...choices.querySelectorAll("button")];
    const active=choices.querySelector("[data-highlight]") || choices.querySelector("[aria-pressed=true]");
    const next=model.popupStep(rows,active,e.key);
    if (e.key==="Escape") choices.hidePopover();
    else if (e.key==="Enter" && active) active.click();
    else if (next) {
      active?.removeAttribute("data-highlight");
      next.setAttribute("data-highlight","");
      next.scrollIntoView({block:"nearest"});
      choices.querySelector("[role=status]").textContent=next.title;
    } else {
      if (e.key.length===1 || ["Tab","Backspace","Delete"].includes(e.key)) choices.hidePopover();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function chooseFlow(e) {
    if (choices.matches(":popover-open") || e.detail && closeDestination) {
      closeDestination=false;
      choices.hidePopover();
      return;
    }
    const tab=gBrowser.selectedTab;
    if (!blankPage(tab)) return;
    gURLBar.view.close();
    choices.replaceChildren();
    for (const flow of model.flows) {
      const option=button(choices,flow.name,flow.name,()=>{
        choices.hidePopover();
        if (tab!==gBrowser.selectedTab || !blankPage(tab)) return;
        if (model.find(tab)!==flow) {
          if (draft?.tab===tab && model.context(tab)!==model.newContext(flow)) {
            const state=draft, text=gURLBar.inputField.value;
            const next=model.reopen(tab,model.newContext(flow),flow);
            if (!next) return;
            draft={...state,tab:next};
            gURLBar.value=text;
          } else {
            model.fresh.add(tab);
            model.insert(tab,flow);
          }
          model.diagnostics?.event("new-card-move");
        }
        gURLBar.inputField.focus();
        positionEditor();
      });
      option.setAttribute("aria-pressed",String(flow===model.current()));
      model.styleFlow(option,flow);
      model.el(option,"small",flow.tabs.length+(flow.tabs.length===1?" card":" cards"));
    }
    model.el(choices,"span").setAttribute("role","status");
    choices.showPopover();
    model.placePopup(choices,destination,{end:true,fitSide:true,gap:16});
    queueMicrotask(()=>choices.querySelector("[aria-pressed=true]")?.scrollIntoView({block:"nearest"}));
    window.addEventListener("keydown",destinationKeys,true);
    choices.addEventListener("beforetoggle",()=>window.removeEventListener("keydown",destinationKeys,true),{once:true});
  }
  gBrowser.tabContainer.addEventListener("TabOpen",e=>{
    if (!expected) return;
    draft={...expected,tab:e.target};
    expected=null;
    model.diagnostics?.event("new-card");
  });
  gBrowser.tabContainer.addEventListener("TabSelect",e=>{
    if (e.target.kivoTemporary) return;
    if(spaceHeld)setHand(handTool,false);
    if(gesture)endGesture();
    itemFocus=null;
    if (wheelFocus && (model.members(e.target).includes(wheelFocus.tab) ||
        wheelFocus.maximized && model.viewSplit(e.target)?.pages.includes(wheelFocus.tab))) wheelFocus.tab=e.target;
    if (wheelFocus?.tab!==e.target) wheelFocus=null;
    if (fitRequest?.tab!==e.target) fitRequest=null;
    // Request Page view only on foreground selection. Calling align() here
    // would take keyboard focus away from the new tab's address field.
    if (model.fresh.has(e.target) && !model.keepingView && !model.applyingStorage &&
        !model.changingSleepSelection && !model.group(e.target)) {
      canvas=null;
      fitRequest={tab:e.target,forceFit:true};
    }
    revealExtension(e.target);
    if (draft && draft.tab!==e.target) draft=null;
    if (choices.matches(":popover-open")) choices.hidePopover();
  });
  gBrowser.tabContainer.addEventListener("TabBrowserDiscarded",e=>discardParked(e.target));
  gBrowser.tabContainer.addEventListener("TabClose",e=>{
    if (draft?.tab===e.target || draft?.previous===e.target) draft=null;
  });
  gURLBar.inputField.addEventListener("input",()=>{
    if (draft?.tab===gBrowser.selectedTab) draft.edited=true;
  });
  function cancelBlank() {
    const tab=gBrowser.selectedTab;
    if (draft?.tab!==tab || draft.edited || !blankPage(tab) || gURLBar.inputField.value ||
        !draft.previous.isConnected || draft.previous.closing || model.isPinned(tab)) return false;
    const state=draft;
    draft=null;
    gURLBar.view.close();
    gBrowser.selectedTab=state.previous;
    gBrowser.removeTab(tab,{animate:false});
    for (const [flow,memory] of state.memories) {
      if (memory.last && !flow.tabs.includes(memory.last)) continue;
      Object.assign(flow,memory);
    }
    model.save();
    motion=alignTab=batch=null;
    canvas=state.canvas;
    wheelFocus=state.wheelFocus;
    camera=state.camera;
    prior=state.previous;
    priorFlow=model.current();
    state.previous.linkedBrowser.focus();
    model.diagnostics?.event("new-card-cancel");
    schedule();
    return true;
  }
  function positionEditor() {
    const slot=model.startPage.rect();
    if(slot){
      editor.style.setProperty("--card-editor-x",Math.round(slot.left)+"px");
      editor.style.setProperty("--card-editor-y",Math.round(slot.top+(slot.height-editor.getBoundingClientRect().height)/2)+"px");
      editor.style.setProperty("--card-editor-width",Math.round(slot.width)+"px");
      return;
    }
    const title=panels.get(gBrowser.selectedTab)?.title;
    const d=deck.getBoundingClientRect();
    const r=title?.getBoundingClientRect();
    const visible=r && r.right>d.left && r.left<d.right && r.top>=d.top && r.top<d.bottom;
    const blank=blankPage(gBrowser.selectedTab);
    editor.toggleAttribute("data-new-card",blank);
    if (blank) destination.textContent="New card   ·   "+model.current()?.name;
    const width=Math.min(blank?660:Math.max(440,visible?r.width:0),d.width-24);
    const left=visible && !blank?r.left:d.left+(d.width-width)/2;
    const top=blank?d.top+Math.min(140,d.height*.18):visible?r.top+(r.height-32)/2:d.top+8;
    editor.style.setProperty("--card-editor-x",Math.round(Math.max(d.left+8,Math.min(left,d.right-width-8)))+"px");
    editor.style.setProperty("--card-editor-y",Math.round(Math.min(top,Math.max(d.top+8,d.bottom-310)))+"px");
    editor.style.setProperty("--card-editor-width",width+"px");
  }
  model.refreshPageChrome=()=>schedule();
  editor.addEventListener("focusin",()=>{positionEditor();schedule();});
  editor.addEventListener("focusout",()=>schedule());
  function endEditing() {
    if (!editor.matches(":focus-within")) return;
    gURLBar.view.close();
    document.activeElement?.blur();
  }
  model.updatePin=t=>{
    updatePinButton(panels.get(t)?.pin,t);
    if(t===gBrowser.selectedTab)toolbarUI.refreshPin(t);
  };
  function updatePinButton(pin,t) {
    if (!pin) return;
    const pinned=model.isPinned(t);
    if (pin.getAttribute("aria-pressed")===String(pinned)) return;
    pin.title=pinned?"Unpin card":"Pin card";
    pin.setAttribute("aria-label",pin.title);
    pin.setAttribute("aria-pressed",String(pinned));
  }
  function paintTitle(t, item) {
    item.attachments.hidden=!model.notesFor(t).length;
    const uri = (model.floatBrowser?.(t)??t.linkedBrowser)?.currentURI;
    const host = uri && ["http","https"].includes(uri.scheme) ? uri.displayHost : t.label;
    if (item.address.textContent!==host) item.address.textContent=host;
    const flowName=model.find(t)?.name||"";
    if (item.flowLabel.textContent!==flowName) item.flowLabel.textContent=flowName;
    const image=t.getAttribute("image")||"";
    if (item.siteIcon.dataset.source!==image) {
      item.siteIcon.replaceChildren(model.pageIcon(t));
      item.siteIcon.dataset.source=image;
    }
    item.previous.toggleAttribute("hidden",!t.linkedBrowser?.canGoBack);
    item.next.toggleAttribute("hidden",!t.linkedBrowser?.canGoForward);
    const busy=t.hasAttribute("busy");
    const action=busy?"Stop":"Reload";
    if (item.reload.title!==action) {
      item.reload.title=action;
      item.reload.setAttribute("aria-label",action);
      drawIcon(item.reload,action);
    }
    item.panel.toggleAttribute("data-current", t === gBrowser.selectedTab);
  }
  const paths={
    Minus:"M3 8h10", Plus:"M3 8h10M8 3v10",
    Previous:"M1.5 2v4h4M2 6a6 6 0 1 1 .8 5.8M8 4.5V8l2.5 1.5",
    Undo:"M6 2 2 6l4 4M2 6h8a4 4 0 0 1 0 8H7",
    Note:"M8 2H2v12h12V8M6 10l.6-2.7L12.4 1.5l2.1 2.1-5.8 5.8Z",
    File:"M3 1.5h6l4 4v9H3ZM9 1.5v4h4",
    Group:"M1.5 3h5l1.5 2h6.5v8h-13Z",
    Web:"M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM1.5 8h13M8 1.5q-5 6.5 0 13 5-6.5 0-13Z",
    Snap:"M4 1.5v13M12 1.5v13M1.5 4h13M1.5 12h13M7 8h2M8 7v2",
    Layout:"M2 2h12v12H2ZM2 7h12M7 7v7",
    Filter:"M1.5 3h13M4 8h8M6.5 13h3",
    Search:"M11 6.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0M10 10l4 4",
    Page:"M1.5 3h10v11h-10ZM5 1h9.5v10",
    Canvas:"M2 2h4.5v4.5H2ZM9.5 2H14v4.5H9.5ZM2 9.5h4.5V14H2ZM9.5 9.5H14V14H9.5Z",
    Split:"M3 2h10q1.5 0 1.5 1.5v9Q14.5 14 13 14H3q-1.5 0-1.5-1.5v-9Q1.5 2 3 2ZM8 2v12",
    Back:"M7 3 2 8l5 5M2 8h12",
    Forward:"M9 3l5 5-5 5M14 8H2",
    Reload:"M14 7a6 6 0 1 0-.75 4M14 2v5H9",
    Stop:"M3 3h10v10H3Z",
    Close:"M3 3l10 10M3 13 13 3",
    Align:"M8 1.5a6.5 6.5 0 1 0 .01 0M8 5a3 3 0 1 0 .01 0",
    Maximize:"M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4",
    Attach:"M6 8.5l5-5a2 2 0 0 1 3 3l-7 7a3.5 3.5 0 0 1-5-5l7-7M5 10l6-6",
    More:"M3 8h.1M8 8h.1M13 8h.1"
  };
  function drawIcon(button,name) {
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 16 16");
    svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",paths[name]);
    path.setAttribute("stroke-width",name==="More"?2.4:1.5);
    svg.append(path);
    button.replaceChildren(svg);
  }
  function button(bar,text,label,action) {
    const b = document.createElement("button");
    b.textContent = text;
    b.title = label;
    b.setAttribute("aria-label",label);
    b.onclick = action;
    bar.append(b);
    return b;
  }
  // The controls belong to one Firefox panel and tab. Never cache live
  // layout state, animation objects or pan snapshots with the controls.
  const controlsByPanel=new WeakMap();
  function openAttachments(t,anchor) {
    const box=model.popup("card-attachments",anchor);
    model.el(box,"strong","Linked notes and files");
    for(const n of model.notesFor(t))
      model.action(box,model.noteTitle(n),()=>{box.hidePopover();model.jumpNote(n);});
  }
  function createControls(t,panel) {
    const bar = document.createElement("div");
    bar.className = "card-strip";
    bar.addEventListener("pointerdown",()=>model.returnLivePage?.(t),true);
    bar.cardTab=t;
    bar.title="Drag to move · Shift+click to select · "+altName+"+drag to pan";
    const focus = event => {
      if (event && (hand?.page || event.altKey || bar.contains(event.target) || event.target.closest?.(".card-grip"))) return;
      if (t !== gBrowser.selectedTab) gBrowser.selectedTab = t;
    };
    const activate = () => {focus(); t.linkedBrowser.focus();};
    const badge=button(bar,"","Split card options",()=>groupOptions(t,badge));
    badge.className="group-badge";
    const previous=button(bar,"","Back",()=>{activate();t.linkedBrowser.goBack(true);});
    const next=button(bar,"","Forward",()=>{activate();t.linkedBrowser.goForward(true);});
    const reload=button(bar,"↻","Reload",()=>{
      activate();
      if (t.hasAttribute("busy")) t.linkedBrowser.stop();
      else t.linkedBrowser.reload();
    });
    const title = button(bar,"","Edit address",()=>{
      focus();
      gURLBar.select();
    });
    title.className = "card-site";
    const siteIcon=model.el(title,"span",null,"site-icon");
    const address=model.el(title,"span",null,"site-address");
    const attachments=button(bar,"","Linked notes and files",()=>openAttachments(t,attachments));
    attachments.hidden=true;
    drawIcon(attachments,"Attach");
    const keep=button(bar,"Keep","Keep temporary card",()=>model.keepReceived(t));
    keep.className="card-keep-received";
    keep.hidden=!t.kivoReceived;
    const tools=button(bar,"...","Card size, sleep, container and screenshots",()=>model.cardOptions(t,tools));
    tools.className="card-tools";
    const flowLabel=model.el(bar,"span",null,"site-flow");
    const pin=button(bar,"","Pin card",()=>model.togglePin(t));
    pin.className="card-pin";
    const alignButton=button(bar,"◎","Align this card",()=>alignButton.hasAttribute("data-aligned") ? openPage(t) : align(t,false,true));
    alignButton.className="card-align";
    const close=button(bar,"×","Close card",()=>model.requestClose(t));
    close.className="card-close";
    for (const [b,name] of [[previous,"Back"],[next,"Forward"],[tools,"More"],[close,"Close"],[reload,"Reload"],[alignButton,"Align"]]) drawIcon(b,name);
    const grip = document.createElement("div");
    grip.className = "card-grip";
    grip.title = "Drag to resize · Double-click to reset";
    grip.setAttribute("role","separator");
    grip.setAttribute("aria-orientation","vertical");
    grip.setAttribute("aria-label","Resize card");
    grip.setAttribute("aria-valuemax",maxWidth);
    grip.tabIndex = 0;
    wireResize(grip,t,"right");
    grip.ondblclick = () => {
      if (model.group(t)) model.group(t).width=undefined;
      else widths.delete(t);
      model.saveWidth(t);schedule();
    };
    grip.onkeydown = e => {
      if (e.altKey || !["ArrowLeft","ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      resize(t,panel.offsetWidth + (e.key === "ArrowRight" ? 32 : -32));
    };
    const divider=grip.cloneNode(false);
    divider.classList.add("pane-grip");
    divider.removeAttribute("aria-valuemax");
    divider.hidden=true;
    divider.title="Resize adjacent pages · Double-click for equal widths";
    divider.setAttribute("aria-label","Resize adjacent pages");
    function pair() {
      const g=model.group(t)??model.viewSplit(t);
      const pages=g?.pages.filter(usable);
      const left=pages?.[pages.indexOf(t)-1];
      if (!left) return null;
      const weight=page=>g.weights.get(page)??1;
      const sum=pages.reduce((n,page)=>n+weight(page),0);
      return {t:g.active,g,left,right:t,start:weight(left),both:weight(left)+weight(t),
        unit:sum/(panel.offsetWidth-model.gap)};
    }
    function divide(d,delta) {
      const min=Math.min(d.both/2,160*d.unit);
      const value=Math.max(min,Math.min(d.both-min,d.start+delta*d.unit));
      d.g.weights.set(d.left,value);
      d.g.weights.set(d.right,d.both-value);
      if(d.g.record)d.g.record.weights=d.g.pages.map(page=>d.g.weights.get(page));
      if (!drag) model.saveWidth(d.t);
      schedule();
    }
    divider.onpointerdown=e=>{
      const d=pair();
      if (!d || e.button || drag) return;
      e.preventDefault();
      divider.setPointerCapture(e.pointerId);
      drag={...d,x:e.clientX};
      deck.setAttribute("data-dragging","");
    };
    divider.onpointermove=e=>{
      if (drag?.right===t) divide(drag,(e.clientX-drag.x)/(canvas?.zoom??1));
    };
    divider.onlostpointercapture=endDrag;
    divider.ondblclick=()=>{
      model.group(t)?.weights.clear();
      const linked=model.viewSplit(t);
      if(linked)linked.record.weights=[1,1];
      model.saveWidth(t);
      schedule();
    };
    divider.onkeydown=e=>{
      if (!["ArrowLeft","ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      const d=pair();
      if (d) divide(d,e.key==="ArrowLeft"?-32:32);
    };
    const edges=resizeSides.slice(1).map(side=>{
      const edge=grip.cloneNode(false);
      edge.classList.add(side+"-grip");
      if (side==="left" || side.includes("-")) {
        edge.title="Resize from "+side.replace("-"," ");
        edge.setAttribute("aria-label",edge.title);
        edge.removeAttribute("role");
        for (const attr of ["tabindex","aria-orientation","aria-valuemax"]) edge.removeAttribute(attr);
        wireResize(edge,t,side);
        return edge;
      }
      const corner=side==="corner";
      edge.title=corner?"Resize width and height":"Resize height";
      edge.setAttribute("aria-label",edge.title);
      edge.setAttribute("aria-orientation","horizontal");
      edge.setAttribute("aria-valuemin",153);
      edge.setAttribute("aria-valuemax",16500);
      wireResize(edge,t,side);
      edge.ondblclick=()=>setHeight(t);
      edge.onkeydown=e=>{
        if (e.altKey || !["ArrowUp","ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        setHeight(t,panel.offsetHeight+(e.key==="ArrowDown"?32:-32));
      };
      return edge;
    });
    return {tab:t,bar,title,address,siteIcon,flowLabel,tools,focus,grip,divider,edges,previous,next,reload,pin,badge,close,attachments,alignButton};
  }
  function attach(t) {
    if (panels.has(t)) return panels.get(t);
    const panel=document.getElementById(t.linkedPanel);
    let controls=controlsByPanel.get(panel);
    if (controls?.tab!==t) {
      controls=createControls(t,panel);
      controlsByPanel.set(panel,controls);
    }
    const {bar,tools,grip,divider,edges,focus}=controls;
    const context=model.context(t);
    if (context) {
      tools.dataset.context=context;
      tools.title=model.contextName(context)+" - Card size, sleep, container and screenshots";
      tools.style.setProperty("--identity-tab-color",getComputedStyle(t).getPropertyValue("--identity-tab-color")||"#84ead6");
      tools.setAttribute("aria-label",tools.title);
    }
    panel.append(bar,grip,divider,...edges);
    web.mount(panel,"live-card");
    panel.addEventListener("mousedown",focus,true);
    panel.addEventListener("click",focus,true);
    const item={panel,...controls};
    panels.set(t,item);
    model.updatePin(t);
    return item;
  }
  function setHeight(t,h) {
    if (h!=null) h=Math.round(Math.max(153,Math.min(16500,h-gapDelta())));
    const group=model.group(t);
    if (group) group.height=h;
    else if (h==null) model.heights.delete(t);
    else model.heights.set(t,h);
    if (!drag) model.saveWidth(t);
    schedule();
  }
  model.sizeCard=(t,w,h)=>{
    if (w!=null) w-=gapDelta();
    if(t===gBrowser.selectedTab||model.group(t)?.pages.includes(gBrowser.selectedTab))wheelFocus=null;
    const group=model.group(t);
    if (group) group.width=w;
    else widths.set(t,w??"window");
    setHeight(t,h);
  };
  function resize(t,w) {
    w-=gapDelta();
    const g=model.group(t);
    if (g) g.width=Math.min(maxWidth,Math.max(minWidth,220*g.pages.length,w));
    else widths.set(t,Math.min(maxWidth,Math.max(minWidth,w)));
    if (!drag) model.saveWidth(t);
    schedule();
  }
  const groupMenu=document.createElement("div");
  groupMenu.id="card-group-menu";
  groupMenu.setAttribute("popover","auto");
  document.documentElement.append(groupMenu);
  model.splitOptions=groupOptions;
  function groupOptions(tab,badge) {
    const group=model.group(tab)??model.viewSplit(tab);
    if (!group) return;
    if(groupMenu.matches(":popover-open"))groupMenu.hidePopover();
    groupMenu.replaceChildren();
    const form=document.createElement("form"),input=document.createElement("input");
    input.value=group.name;
    input.required=true;
    input.maxLength=60;
    input.setAttribute("aria-label","Split card name");
    form.append(input);
    button(form,"Save","Rename split card",null).type="submit";
    form.onsubmit=e=>{
      e.preventDefault();
      if (!input.value.trim()) return;
      model.renameGroup(tab,input.value.trim());
      groupMenu.hidePopover();
    };
    groupMenu.append(form);
    for (const page of group.pages) {
      const row=model.el(groupMenu,"div",null,"split-page");
      const label=group.record?model.find(page).name+" · "+model.cardName(page):page.label;
      button(row,label,label,()=>{
        groupMenu.hidePopover();
        if(group.record)return model.jumpCard(page);
        gBrowser.selectedTab=page;
        page.linkedBrowser.focus();
      }).setAttribute("aria-pressed",String(page===group.active));
      model.pageCloseButton(row,page,groupMenu);
    }
    if(group.record)button(groupMenu,"Swap panes","Swap panes without moving cards",()=>{
      groupMenu.hidePopover();
      if(model.viewSplit(tab)?.record!==group.record)return;
      group.record.pages.reverse();
      group.record.weights.reverse();
      model.save();
      schedule();
    });
    button(groupMenu,"Separate pages","Keep every page open as a separate card",()=>{
      groupMenu.hidePopover();
      model.ungroup(tab);
      align(tab);
    }).className="ungroup";
    groupMenu.showPopover();
    model.placePopup(groupMenu,badge,{end:true});
  }
  // Snapshot the board once. Moving an edge should not chase cards that
  // reflow during the gesture, or do layout reads on each pointer move.
  function wireResize(edge,t,side) {
    edge.dataset.side=directions[side];
    const left=side.includes("left"),top=side.includes("top");
    const horizontal=side!=="top" && side!=="bottom";
    const vertical=side!=="left" && side!=="right";
    edge.onpointerdown=e=>{
      if (e.button || !e.isPrimary || e.altKey || drag) return;
      const all=model.board();
      const boxes=all;
      const anchor=boxes.find(b=>b.t===model.representative(t));
      if (!anchor || (anchor.locked && (left || top))) return;
      e.preventDefault();
      e.stopPropagation();
      edge.setPointerCapture(e.pointerId);
      const others=boxes.filter(b=>b!==anchor);
      const {dw,dh}=model.cardDimensions(t);
      const widthAt=x=>left?anchor.x+anchor.w-x:x-anchor.x;
      const heightAt=y=>top?anchor.y+anchor.h-y:y-anchor.y;
      drag={t,edge,x:e.clientX,y:e.clientY,zoom:canvas?.zoom??1,anchor,dw,dh,all,
        w:others.flatMap(b=>[widthAt(b.x),widthAt(b.x+b.w)]),
        h:others.flatMap(b=>[heightAt(b.y),heightAt(b.y+b.h)]),
        snap:{},enabled:Services.prefs.getBoolPref("cardbrowser.gridSnap",true)};
      deck.setAttribute("data-dragging","");
    };
    edge.onpointermove=e=>{
      if (drag?.edge!==edge) return;
      const {zoom,anchor,snap}=drag;
      function match(axis,delta) {
        const value=anchor[axis]+delta/zoom;
        if (e.shiftKey || !drag.enabled) {delete snap[axis];return value;}
        // Keep a small release margin but let a closer edge win, especially
        // when multiple edges are only a few screen pixels apart.
        const previous=snap[axis];
        let best=Math.abs(previous-value)*zoom;
        if (!(best<=11)) {delete snap[axis];best=7;}
        else best=Math.min(7,best-1);
        const low=axis==="w"?Math.max(minWidth,220*model.members(t).length):153;
        const high=axis==="w"?maxWidth:16500;
        for (const size of drag[axis]) {
          if (size<low+gapDelta() || size>high+gapDelta()) continue;
          const diff=Math.abs(value-size)*zoom;
          if (diff<=best) {best=diff;snap[axis]=size;}
        }
        return snap[axis]??value;
      }
      if ((left || top) && !drag.reposition) {
        if (e.clientX===drag.x && e.clientY===drag.y) return;
        canvas??=model.camera();
        model.freezeLayout(drag.all);
        drag.reposition=true;
      }
      if (horizontal) resize(t,match("w",(left?-1:1)*(e.clientX-drag.x)));
      if (vertical) setHeight(t,match("h",(top?-1:1)*(e.clientY-drag.y)));
      const x=left?anchor.x+anchor.w-cardWidth(t,deck.clientWidth):anchor.x;
      const y=top?anchor.y+anchor.h-cardHeight(t,deck.clientHeight):anchor.y;
      if (drag.reposition) model.placeResizedCard({...anchor,x,y});
      edge.toggleAttribute("data-snapped",snap.h!=null || snap.w!=null);
      if (canvas) model.resizeGuides(canvas,snap.w==null?null:left?x:x+snap.w,
        snap.h==null?null:top?y:y+snap.h);
    };
    edge.onlostpointercapture=endDrag;
  }
  function endDrag() {
    if (drag) {
      if (drag.anchor) model.resizeGuides(null);
      drag.edge?.removeAttribute("data-snapped");
      model.saveWidth(drag.t);
      if (drag.reposition && !model.group(drag.t)) model.save();
      schedule();
    }
    drag = null;
    deck.removeAttribute("data-dragging");
  }
  // Large collections of remote iframe layers can stall WebRender even when
  // only the deck transform changes. During a dense pan, let background cards
  // move as display-resolution textures. No page is navigated or put to sleep.
  let captures=0, warmTimer, idleRequest, framePixels=0;
  const maxWarmPixels=12*1024*1024;
  // The viewport can cross a short row during a single sweep. Base the
  // preparation decision on the whole canvas so crossing that row doesn't
  // discard the images we need on the return trip.
  let canvasCardCount=0;
  const dense=()=>canvas && canvas.zoom<=.8 && (canvasCardCount>=6 || canvas.zoom<=.51);
  const pendingFrames=new Map();
  // Keep only the image, never a detached panel or browser. Returning to the
  // previous viewport after Ctrl+T can reuse the original ten-second budget.
  const parked=new Map();
  function discardParked(tab) {
    const entry=parked.get(tab);
    if (!entry) return;
    parked.delete(tab);
    clearTimeout(entry.expiry);
    framePixels-=entry.frame.width*entry.frame.height;
    entry.frame.width=0;
  }
  function parkFrame(tab,item) {
    if (!item.frame || !canvas || tab.closing ||
        performance.now()>=item.until || previewKey(tab)!==item.frameKey) return;
    unmountFrame(item);
    clearTimeout(item.expiry);
    const {frame,frameKey,geometry,until}=item;
    item.frame=null;
    parked.set(tab,{frame,frameKey,geometry,until,zoom:canvas.zoom,
      expiry:setTimeout(()=>discardParked(tab),until-performance.now())});
  }
  function recoverFrame(tab,item,geometry) {
    const entry=parked.get(tab);
    if (!entry) return;
    if (entry.geometry!==geometry || entry.frameKey!==previewKey(tab) || performance.now()>=entry.until) {
      discardParked(tab);
      return;
    }
    parked.delete(tab);
    clearTimeout(entry.expiry);
    item.frame=entry.frame;
    item.frameKey=entry.frameKey;
    item.until=entry.until;
    expireFrame(item);
  }
  function expireFrame(item) {
    item.expiry=setTimeout(()=>{
      if (!item.frame?.isConnected) dropFrame(item);
    },item.until-performance.now());
  }
  function unmountFrame(item) {
    item.panel.removeAttribute("data-pan-frame");
    item.frame?.remove();
  }
  function dropFrame(item) {
    pendingFrames.delete(item);
    item.request=null;
    if (!item.frame) return;
    clearTimeout(item.expiry);
    unmountFrame(item);
    framePixels-=item.frame.width*item.frame.height;
    item.frame.width=0;
    item.frame=null;
    item.frameKey=null;
  }
  function releaseFrames() {
    pendingFrames.clear();
    for (const item of panels.values()) {
      if (performance.now()>item.until) dropFrame(item);
      else unmountFrame(item);
    }
  }
  function mountFrame(item) {
    if (item.frame.isConnected) return;
    item.panel.append(item.frame);
    item.panel.setAttribute("data-pan-frame","");
  }
  function previewKey(tab) {
    return tab!==gBrowser.selectedTab && tab.linkedBrowser!==remote?.browser &&
      !tab.hasAttribute("soundplaying") && !tab.hasAttribute("sharing") &&
      model.previewToken(tab);
  }
  function eligible(tab) {
    // A returning browser may still be rebuilding its layers. Only a fresh
    // capture needs those layers, a matching cached image can already move.
    return tab.linkedBrowser?.hasLayers && previewKey(tab);
  }
  async function captureFrame(item,tab,key,scale) {
    const request=item.request={};
    captures++;
    try {
      const b=tab.linkedBrowser;
      const bitmap=await b.drawSnapshot(0,0,0,0,scale*b.fullZoom,"#fff",true);
      if (!bitmap) return;
      try {
        if (item.request!==request || !dense() || eligible(tab)!==key) return;
        // Other captures can finish while drawSnapshot is pending. Apply the
        // same budget at commit time during a drag and during idle preparation.
        if (framePixels+bitmap.width*bitmap.height>maxWarmPixels ||
            (!panning() && (document.hidden || !available()))) return;
        const frame=web.frame(document,bitmap);
        frame.className="pan-frame";
        item.frame=frame;
        item.frameKey=key;
        framePixels+=frame.width*frame.height;
        item.until=performance.now()+10000;
        expireFrame(item);
        if (panning()) mountFrame(item);
      } finally {bitmap.close();}
    } catch {
      // A missing texture leaves the corresponding live page in place.
    } finally {
      if (item.request===request) item.request=null;
      captures--;
      if (panning()) pumpFrames();
      else if (pendingFrames.size) queueIdleFrame();
    }
  }
  // Prepare detached canvases one at a time after zoom or pan settles.
  // The web pages remain visible and interactive until the drag threshold.
  function queueIdleFrame() {
    if (idleRequest || captures) return;
    idleRequest=window.requestIdleCallback(()=>{
      idleRequest=null;
      if (panning() || document.hidden || !available() || !dense() || drag) return;
      while (pendingFrames.size && framePixels<maxWarmPixels) {
        const [item,tab]=pendingFrames.entries().next().value;
        pendingFrames.delete(item);
        const key=eligible(tab);
        if (key && !item.frame && !item.request) {
          captureFrame(item,tab,key,canvas.zoom*window.devicePixelRatio);
          break;
        }
      }
    },{timeout:100});
  }
  function prepareFrames(delay=170) {
    clearTimeout(warmTimer);
    pendingFrames.clear();
    for (const [tab,entry] of parked) {
      if (document.hidden || entry.zoom!==canvas?.zoom || !dense() || tab===gBrowser.selectedTab)
        discardParked(tab);
    }
    if (!dense() || document.hidden || drag ||
        !Services.prefs.getBoolPref("cardbrowser.preparePan",true)) {
      for (const item of panels.values()) dropFrame(item);
      return;
    }
    warmTimer=setTimeout(()=>{
      if (panning() || !dense() || document.hidden || drag) return;
      if (document.getElementById("fly")) return;
      for (const [tab,item] of panels) {
        if (!item.frame && !item.request && eligible(tab)) pendingFrames.set(item,tab);
      }
      if (pendingFrames.size) queueIdleFrame();
    },delay);
  }
  model.preparePan=()=>{
    // The transition can finish after the last zoom layout. Commit the
    // camera once the overview has relinquished the surface.
    if (canvas) schedule();
    else prepareFrames();
  };
  function pumpFrames() {
    while (captures<3 && pendingFrames.size && framePixels<maxWarmPixels && panning()) {
      const [item,tab]=pendingFrames.entries().next().value;
      pendingFrames.delete(item);
      const key=eligible(tab);
      if (key) captureFrame(item,tab,key,canvas.zoom*window.devicePixelRatio);
    }
  }
  model.panFrameCount=()=>deck.querySelectorAll(".pan-frame").length;
  model.readyFrames=()=>Array.from(panels.values()).filter(item=>item.frame && !item.frame.isConnected).length;
  function stageFrames() {
    if (!dense()) {
      releaseFrames();
      return;
    }
    for (const [tab,item] of panels) {
      const key=item.frame?previewKey(tab):eligible(tab);
      if (item.frame && (key!==item.frameKey ||
          (!item.frame.isConnected && performance.now()>item.until))) dropFrame(item);
      // Give Firefox a frame to establish the moving deck first. Mounting
      // all textures in that same transaction slowed sustained translations.
      if (item.frame && !item.frame.isConnected) {
        const frame=item.frame;
        requestAnimationFrame(()=>{
          if (panning() && item.frame===frame && previewKey(tab)===key) mountFrame(item);
        });
      }
      if (!item.frame && !item.request && key) pendingFrames.set(item,tab);
    }
    pumpFrames();
  }
  function detach(t,item) {
    parkFrame(t,item);
    dropFrame(item);
    if (drag?.t === t) endDrag();
    const {panel,bar,focus,grip} = item;
    item.anim?.cancel();
    item.transition?.cancel();
    panel.removeEventListener("mousedown",focus,true);
    panel.removeEventListener("click",focus,true);
    bar.remove();
    grip.remove();
    item.divider.remove();
    for (const edge of item.edges) edge.remove();
    web.unmount(panel,"live-card",t.splitview);
    panel.classList.remove("card-out");
    panel.removeAttribute("data-current");
    panel.removeAttribute("data-pane");
    panel.removeAttribute("data-secondary");
    panel.style.removeProperty("--pane-left");
    panel.style.removeProperty("--pane-right");
    panels.delete(t);
    model.leftView?.(t);
    const b = t.linkedBrowser;
    if (b?.isConnected && !t.closing && !gBrowser.shouldActivateDocShell(b)) b.docShellIsActive = false;
  }

  function move(direction) {
    wheelFocus=null;
    canvas=null;
    schedule();
    const vertical = direction==="up" || direction==="down";
    if (vertical) verticalColumn ??= tabs().indexOf(gBrowser.selectedTab);
    else verticalColumn = null;
    const next = model.neighbor(gBrowser.selectedTab,direction,verticalColumn,true);
    if (!next) return;
    motion = {vertical,sign:direction==="up" || direction==="left" ? -1 : 1};
    gBrowser.selectedTab = next;
    next.linkedBrowser.focus();
    schedule();
  }
  // Project only visible web cards. Keep a wider buffer for mounted
  // panels during panning to avoid repeatedly detaching live browsers.
  function projectBoard(rects, { active, creating, list, width, height, zoom, positions, target }) {
    const viewWidth = width / zoom;
    const viewHeight = height / zoom;
    canvasCardCount = rects.length;
    const current = creating && rects.find(box => box.t === active);
    if (current) {
      canvas.x = current.x + (current.w - viewWidth) / 2;
      canvas.y = current.y + (current.h - viewHeight) / 2;
    }

    const notes = model.noteBoxes().filter(note => !model.cardGroups.hidden(note));
    const bounds = rects.concat(notes, model.cardGroups.frames);
    const limits = panLimits(bounds, viewWidth, viewHeight, Math.min(160, width / 3));
    if (bounds.length) constrain(limits);
    camera = canvas.x;

    // At full size a small margin around an aligned page can activate
    // entire adjacent rows. Reserve overscan for the zoomed-out canvas.
    // Keep existing panels nearby on reversals in either mode.
    const moving = panning();
    const pad = moving && dense() ? 120 / zoom : 0;
    const retain = moving ? Math.max(pad, Math.min(viewWidth, viewHeight) / 2) : 0;
    if (moving) {
      batch = {
        ...limits, x: camera, y: canvas.y, zoom,
        minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity
      };
    }
    for (const box of rects) {
      const { t, x, y, w, h, i } = box;
      const buffer = panels.has(t) ? retain : pad;
      if (web.intersects(x, y, w, h, camera, canvas.y, viewWidth, viewHeight, buffer)) {
        positions.set(t, { x, y: y - canvas.y, i, w, other: !list.includes(t) });
        target.add(t);
      } else if (batch) {
        limitPanBatch(batch, box, viewWidth, viewHeight, pad);
      }
    }
  }

  // Move the same switch between the page, note and canvas headers so
  // it retains its handlers and reflects changes from shortcuts and menus.
  function updateViewSwitch({ active, target, zoom, pageView, show, overview }) {
    const current = panels.get(active);
    const inline = current && target.has(active) && !current.bar.hidden && zoom === 1 &&
      Math.abs(current.x) < 1 && Math.abs(current.box.y) < 1;
    const aligned = !!inline && !pageView && !itemFocus && !overview && !model.peek;
    deck.toggleAttribute("data-aligned-canvas", aligned);
    viewSwitch.hidden = !show || (!!overview && !toolbarUI.enabled) || !!model.peek;
    const mode=viewSwitch.hidden || (itemFocus?.maximized && !overview) ? null :
      overview ? "flows" : pageView ? "page" : "canvas";
    toolbarUI.update(active,mode,zoom);

    const itemHeader = !overview && itemFocus?.maximized &&
      surface.querySelector("#canvas-notes .canvas-note[data-full]:not([data-plain]) > header");
    if (itemHeader) {
      if (viewSwitch.parentNode !== itemHeader) itemHeader.append(viewSwitch);
    } else if (toolbarUI.enabled) {
      if (viewSwitch.parentNode !== toolbarUI.view) toolbarUI.view.append(viewSwitch);
    } else if (inline && pageView && !itemFocus && !model.group(active) && !model.viewSplit(active)) {
      if (viewSwitch.parentNode !== current.bar) current.close.before(viewSwitch);
    } else if (viewSwitch.parentNode !== surface) {
      surface.append(viewSwitch);
    }
    // Embedded note and classic card headers have their own limited space.
    if (viewSwitch.parentNode === toolbarUI.view) {
      if (!flowsButton.parentNode) viewSwitch.prepend(flowsButton);
    } else if (flowsButton.parentNode) flowsButton.remove();
    const fitted = pageView || !!itemFocus?.maximized;
    flowsButton.setAttribute("aria-pressed", String(!!overview));
    pageButton.setAttribute("aria-pressed", String(!overview && fitted));
    canvasButton.setAttribute("aria-pressed", String(!overview && !fitted));
  }

  function layout() {
    const began=model.diagnostics?performance.now():0;
    batch=null;
    deck.style.removeProperty("translate");
    if (!model.ready || model.waitingForStorage?.()) return;
    // Gecko can briefly collapse the deck during restore. Clamping a
    // camera against that empty viewport permanently moves the user's view.
    // The deck's ResizeObserver schedules layout when it has a size again.
    const width=deck.clientWidth, height=deck.clientHeight;
    if (!width || !height) return;
    const list = tabs(), active = gBrowser.selectedTab;
    const flow=model.find(active);
    const overview = document.getElementById("fly");
    if (!flow) {
      // A second window can open Flows before it owns a selected card.
      updateViewSwitch({active,target:new Set(),show:!!overview,overview});
      return;
    }
    const index = list.indexOf(active);
    const nav = motion;
    motion = null;
    if (!nav?.vertical && active !== prior) verticalColumn = null;
    const easeLayout=easeNext && !overview && !nav && !drag && !panning() && lastWidth===width;
    easeNext=false;
    if (nav || !usable(active) || document.fullscreenElement) canvas=null;
    const show = index>=0 && usable(active) &&
      !document.fullscreenElement && !document.documentElement.hasAttribute("inDOMFullscreen");
    const creating=show && model.fresh.delete(active);
    if (!show || (canvas && !model.activeSpace().free) || creating || (drag && !drag.right) || wheelFocus?.tab!==active) wheelFocus=null;
    // Restore focus once the database has supplied the actual card dimensions.
    // A panned or zoomed canvas is an independent view, not a focus request.
    if (startup && model.storageReady && show && !overview) {
      startup=false;
      const pos=model.coordinates.get(active);
      const fitted=model.activeSpace().fittedPage;
      // Free layout can already have synthesized a camera before storage is ready.
      if (!fitRequest && !wheelFocus && fitted && fitted===model.identity(active)) {
        fitRequest={tab:active,forceFit:true};
      } else if (!fitRequest && !wheelFocus && (!canvas ||
          (canvas.zoom===1 && pos && Math.abs(pos.x-canvas.x)<1 && Math.abs(pos.y-canvas.y)<1))) {
        fitRequest={tab:active};
      }
    }
    // Evaluate once the native panel has woken and the dock has settled.
    // Never write window-specific dimensions into the shared board.
    if (show && fitRequest?.tab===active) {
      if (!fitRequest.alignOnly && (fitRequest.forceFit || cardWidth(active,width)>width ||
          cardHeight(active,deck.clientHeight)>deck.clientHeight)) {
        wheelFocus={tab:active,x:-Infinity,y:-Infinity,maximized:true};
        canvas=null;
      }
      fitRequest=null;
    }
    const maximized=!!wheelFocus?.maximized;
    const linkedView=maximized && show ? model.viewSplit(active) : null;
    // A new tab normally opens straight into Page. Resolve its position now
    // so a restart before the first Canvas visit keeps the same placement.
    if(creating&&maximized&&model.activeSpace().free&&!model.coordinates.has(active))model.board();
    const freeBoxes=show && model.activeSpace().free && !maximized?
      model.board():null;
    if (freeBoxes && (!canvas || alignTab===active)) {
      const a=freeBoxes.find(b=>b.t===active);
      if (a) canvas=model.canvasInput.aligned(a);
    }
    deck.toggleAttribute("data-maximized",maximized);
    const animate = nav && !reduced.matches && !overview && width === lastWidth;
    const oldCamera = camera;
    const positions = new Map();
    // Native pinned tabs and split groups remain boundaries.
    let lo=index, hi=index;
    if (show && !canvas) {
      while (occupies(list[lo-1])) lo--;
      while (occupies(list[hi+1])) hi++;
    }
    let total=0;
    for (let i=lo; show && !canvas && i<=hi; i++) {
      const t=list[i];
      // The override belongs to this view only. Never change the tab's
      // saved size, including its automatic and window-width policies.
      const w=maximized && t===active?width:cardWidth(t,width);
      positions.set(t,{x:total,w,i});
      total+=w;
    }
    const target = new Set();
    const zoom=canvas?.zoom??1, viewWidth=width/zoom;
    const toolbar=stripScale(zoom);
    deck.style.setProperty("--strip-scale",toolbar);
    if (deck.style.getPropertyValue("--canvas-scale")!==String(zoom)) deck.style.setProperty("--canvas-scale",zoom);
    const stack=itemFocus?.item.g;
    if(itemFocus && (!focusedItem() || creating || (stack
      ? !stack.fold || model.cardGroups.focused || !model.cardGroups.boxes(stack).length
      : !model.noteBoxes().includes(itemFocus.item)))) itemFocus=null;
    const fullGroup=itemFocus?.maximized&&stack;
    const message=itemFocus?"100%   "+altName+(itemFocus.maximized?"+scroll down to restore":"+scroll up to fit window"):wheelFocus?(maximized?"100%   "+altName+"+scroll down to restore":"100%   "+altName+"+scroll up to fit window"):
      Math.round(zoom*100)+"%"+(zoom===minimum && zoomToFlows() ? "   "+altName+"+scroll again for Flows" :
      zoom===1 ? "   "+altName+"+scroll up to align" : "");
    if (drag?.anchor) {
      const w=cardWidth(drag.t,width)-drag.dw,h=cardHeight(drag.t,height)-drag.dh;
      updateHint(Math.round(w)+" × "+Math.round(h)+" px");
    } else updateHint(show && (canvas || wheelFocus) ? message : "");
    // Connections need offscreen geometry, even when we skip those browser panels.
    const rawBoard=show && canvas ? freeBoxes??model.board() : null;
    const projected=model.cardGroups.project(rawBoard||[],!!rawBoard&&!overview&&!maximized&&(!itemFocus?.maximized||fullGroup));
    const boardRects=rawBoard?projected:null;
    if (boardRects) {
      projectBoard(boardRects, { active, creating, list, width, height, zoom, positions, target });
    } else if (show) {
      const a=positions.get(active);
      const anchored=flow.last===active && Number.isFinite(flow.offset);
      const restoring=priorFlow!==flow || !panels.size || lastWidth!==width;
      if (maximized) camera=a.x;
      else if (creating) camera=a.x+(a.w-width)/2;
      else if (alignTab===active) camera=a.x-(resumeOffset??0);
      else if (restoring && anchored) camera=a.x-flow.offset;
      else if (nav || restoring || (overview && active!==prior)) camera=a.x;
      else if (!drag && active !== prior) camera=Math.max(a.x+a.w-width,Math.min(a.x,camera));
      else if (drag && positions.has(drag.t)) {
        const d=positions.get(drag.t);
        camera=Math.max(0,d.x - (panels.get(drag.t)?.x ?? 0));
      }
      camera=clamp(camera,total-width);
      if (wheelFocus) {
        // Preserve the end-of-row clamp even for two ticks before one paint.
        const normalTotal=total-a.w+cardWidth(active,width);
        wheelFocus.offset=a.x-clamp(a.x,normalTotal-width);
      }
      for (const [t,p] of positions) {
        if (p.x+p.w>camera && p.x<camera+width) target.add(t);
      }
      if (!target.has(active) && drag) {
        const nearest = a.x < camera ? [...target][0] : [...target].at(-1);
        if (nearest) {
          gBrowser.selectedTab=nearest;
          // A selection made by panning must not cause an automatic reveal.
          prior=nearest;
        }
      } else if (!target.has(active)) {
        camera=clamp(a.x,total-width);
        target.clear();
        for (const [t,p] of positions) if (p.x+p.w>camera && p.x<camera+width) target.add(t);
      }
    }
    alignTab=null;
    resumeOffset=undefined;
    deck.toggleAttribute("data-canvas",!!canvas);
    const vertical = nav?.vertical;
    const dx = vertical ? 0 : camera-oldCamera;
    const dy = vertical ? nav.sign*deck.clientHeight : 0;
    const moving = animate && show && (dx || dy);
    const logical=[...target];
    const sleeping=new Set();
    for (const t of logical) {
      if (!web.liveAt(zoom)) {
        sleeping.add(t);
        showMapTile(t,positions.get(t),zoom,cardHeight(t,height));
        target.delete(t);
        continue;
      }
      const pages=linkedView?.pages??model.members(t);
      // Opening a group deliberately restores its other panes. A camera
      // movement alone must never instantiate a lazy browser.
      if (!pages.includes(active) && pages.every(page=>page.hasAttribute("pending"))) {
        sleeping.add(t);
        showSleeper(t,positions.get(t),zoom,cardHeight(t,height));
        target.delete(t);
        continue;
      }
      for (const page of pages) {
        if (!usable(page) && occupies(page) && pages.includes(active) && !model.sleepingPane.has(page)) model.wakePage(page);
        if (usable(page)) {
          positions.set(page,positions.get(t));
          target.add(page);
        } else {
          target.delete(page);
          // Mixed group, e.g. one pane is still playing audio.
          if (!page.hasAttribute("pending") || (pages.includes(active) && !model.sleepingPane.has(page))) continue;
          const p=positions.get(t),g=linkedView??model.group(t);
          const pane = paneBounds(p.w - model.gap, pages, page, g.weights, false);
          sleeping.add(page);
          showSleeper(page, {
            x: p.x + pane.left,
            w: pane.width + model.gap,
            y: (p.y ?? 0) + 37*toolbar
          }, zoom, cardHeight(t, height) - 37*toolbar);
        }
      }
    }
    for (const [tab,node] of sleepers) if (!sleeping.has(tab)) {
      hideCaption(node);
      node.remove();
      sleepers.delete(tab);
    }
    const noteView=show && !maximized && !overview ? canvas : null;
    // An aligned window-sized page can fill the deck without entering
    // maximized mode. Keep even pre-existing overlaps behind that page.
    const front=noteView && zoom===1 && !panning() && !drag && !model.movingNote && positions.get(active);
    const covered=!itemFocus && front && Math.abs(front.x-camera)<1 && Math.abs(front.y)<1 &&
      front.w>=width-1 && cardHeight(active,height)>=height-1;
    const pageView=maximized || !!covered;
    deck.toggleAttribute("data-page-view",pageView);
    gridClip.hidden=!show || pageView || !!overview || !!itemFocus?.maximized;
    positionGrid(camera,canvas?.y??0,zoom);
    const onCanvas=show && !overview && !pageView && !itemFocus?.maximized && !model.peek;
    model.showSelection(onCanvas);
    handButton.hidden=!onCanvas;
    if(!onCanvas && (handTool || spaceHeld))setHand(false,false);
    model.drawNotes(covered||fullGroup?null:noteView,itemFocus);
    model.cardGroups.draw(onCanvas||fullGroup&&!model.peek?noteView:null,fullGroup);
    sleepLayer.style.removeProperty("translate");
    model.drawLines(!show || maximized || itemFocus?.maximized ? [] : noteView ? boardRects.map(({t,x,y,w,h})=>
      [t,{x:(x-camera)*zoom,y:(y-canvas.y)*zoom,w:w*zoom,h:h*zoom}]) : logical.map(t=>{
      const p=positions.get(t);
      return [t,{x:(p.x-camera)*zoom,y:(p.y??0)*zoom,w:p.w*zoom,h:cardHeight(t,height)*zoom}];
    }),noteView);
    const outgoing = [...panels.keys()].filter(t=>!target.has(t));
    const keep = moving ? outgoing.filter(t=>(vertical || positions.has(t)) && usable(t) && !panels.get(t).out) : [];
    clearTimeout(timer);
    gBrowser.cardBrowsers = [...target,...keep].map(t=>t.linkedBrowser);
    deck.toggleAttribute("data-cards",!!show);
    for (const t of outgoing) {
      const item=panels.get(t);
      if (!keep.includes(t)) { detach(t,item); continue; }
      item.out=true;
      item.panel.classList.add("card-out");
      slide(item,0,0,-dx,-dy);
    }
    for (const t of target) {
      const item=attach(t), {panel,grip,bar}=item;
      model.styleCard(panel,t);
      bar.querySelector(".card-keep-received").hidden=!t.kivoReceived;
      model.stylePlacement(panel,t);
      const p=positions.get(t);
      const x=p.x-camera,y=p.y??0;
      const aligned=t===active && zoom===1 && Math.abs(y)<1 &&
        Math.abs(camera-(canvas?p.x:clamp(p.x,total-width)))<1;
      const control=item.alignButton;
      if(control.hasAttribute("data-aligned")!==aligned){
        control.toggleAttribute("data-aligned",aligned);
        control.title=aligned?"Maximize":"Align this card";
        control.setAttribute("aria-label",control.title);
        drawIcon(control,aligned?"Maximize":"Align");
      }
      const old=item.box;
      if (old && (x!==old.x || y!==old.y || zoom!==old.zoom || p.w!==old.w || drag || panning())) {
        item.transition?.cancel();
        if (easeLayout && logical.length<=6 && !item.out) {
          const from="translate("+old.x*old.zoom+"px,"+old.y*old.zoom+"px) scale("+old.zoom*old.w/p.w+","+old.zoom+")";
          const to="translate("+x*zoom+"px,"+y*zoom+"px) scale("+zoom+","+zoom+")";
          item.transition=panel.animate({transform:[from,to]},
            {duration:zoom===old.zoom?155:110,easing:"cubic-bezier(.18,.75,.25,1)"});
        }
      }
      item.box={x,y,w:p.w,zoom};
      const group=linkedView??model.group(t);
      const pages=group?.pages.filter(occupies);
      const innerWidth = p.w - model.gap;
      const pane = group ? paneBounds(innerWidth, pages, t, group.weights, true) : null;
      const slot = pane?.slot ?? 0;
      const h=maximized && (linkedView||model.representative(t)===active)?height:cardHeight(t,height);

      const secondary=!!group && (usable(group.active)?group.active:pages.find(usable))!==t;
      for (const edge of item.edges) {
        edge.toggleAttribute("hidden",secondary);
        if (item.height!==h && edge.hasAttribute("role")) edge.setAttribute("aria-valuenow",h);
      }
      item.height=h;
      const geometry=[p.w,h,zoom,window.devicePixelRatio,t.linkedBrowser.fullZoom,model.gap,pages?.length ?? 1,pane?.width ?? Math.round(innerWidth)].join("/");
      item.divider.toggleAttribute("hidden",slot<=0);
      if (slot>0) item.divider.setAttribute("aria-valuenow", pane.percent);
      if (group || panel.hasAttribute("data-pane")) {
        panel.toggleAttribute("data-pane",!!group);
        panel.toggleAttribute("data-secondary",slot>0);
        panel.style.setProperty("--pane-left", (pane?.left ?? 0) + "px");
        panel.style.setProperty("--pane-right", (pane?.right ?? 0) + "px");
      }
      bar.toggleAttribute("hidden",secondary);
      grip.toggleAttribute("hidden",secondary);
      item.badge.toggleAttribute("hidden",!group);
      if (group) {
        const text=group.name+" · "+group.pages.length;
        if (item.badge.textContent!==text) item.badge.textContent=text;
        item.badge.title=group.name+" · "+group.pages.length+" pages · Split card options";
      }
      const closeLabel=group?"Close this page":"Close card";
      if (item.close.title!==closeLabel) {
        item.close.title=closeLabel;
        item.close.setAttribute("aria-label",closeLabel);
      }
      model.updatePin(t);
      if (item.geometry!==geometry || t===active) dropFrame(item);
      if (t!==active && !item.frame) recoverFrame(t,item,geometry);
      item.geometry=geometry;
      item.out=false;
      panel.classList.remove("card-out");
      item.x=p.x-camera;
      web.place(panel,item.x,p.y??0,p.w,h);
      if (old?.w!==p.w) grip.setAttribute("aria-valuenow",p.w);
      if (!old || width!==lastWidth) grip.setAttribute("aria-valuemin",Math.min(width,minWidth));
      bar.style.left=(batch?0:Math.max(0,-item.x)/toolbar)+6+"px";
      bar.style.right=(batch?0:Math.max(0,item.x+p.w-viewWidth)/toolbar)+6+"px";
      paintTitle(t,item);
      if(!document.hidden)web.activate(t.linkedBrowser,true);
      if (moving) slide(item,dx,dy,0,0);
      else if (item.anim?.playState==="finished" || drag || hand || remote || overview) item.anim?.cancel();
    }
    updateViewSwitch({ active, target, zoom, pageView, show, overview });
    if (keep.length) timer=setTimeout(()=>{
      gBrowser.cardBrowsers=[...target].map(t=>t.linkedBrowser);
      for (const t of keep) detach(t,panels.get(t));
    },230);
    // Save the active card's screen position relative to the deck. A temporary
    // resize (sidebar, maximize, restore) must not overwrite a preferred offset.
    if (!maximized && !drag && !hand && !remote?.moved && (!canvas || target.has(active)) && active===gBrowser.selectedTab && !active.closing) {
      const offset=show ? positions.get(active).x-camera : undefined;
      const preserve=flow.last===active && Number.isFinite(flow.offset) &&
        !nav && !drag && (lastWidth!==width || !prior || priorFlow!==flow);
      if (!preserve) model.remember(active,offset);
    }
    if (!startup && !panning() && !drag && !overview && show) {
      const w=model.activeSpace();
      const old=w.canvas;
      // Fit belongs to this window, even if the saved card fits at its natural size.
      const fittedPage=maximized?model.identity(active):undefined;
      if (w.fittedPage!==fittedPage || old?.x!==canvas?.x || old?.y!==canvas?.y || old?.zoom!==canvas?.zoom) {
        w.fittedPage=fittedPage;
        w.canvas=canvas?{...canvas}:null;
        model.savePositions(true);
      }
    }
    if (show && !overview && !panning() && !drag && active===gBrowser.selectedTab)
      model.rememberCamera?.(active,{flow,offset:canvas?undefined:positions.get(active)?.x-camera,canvas:canvas && {...canvas},fit:wheelFocus && {...wheelFocus}});
    priorFlow=flow;
    if (active===gBrowser.selectedTab) prior=active;
    lastWidth=width;
    model.startPage.update(show && !overview && pageView && !model.group(active) && !linkedView,destination);
    if (!panning() && editor.matches(":focus-within")) positionEditor();
    model.diagnostics?.layout(performance.now()-began);
    if (panning()) {stageFrames();model.diagnostics?.move();}
    else prepareFrames();
  }
  function slide(item,x,y,toX,toY) {
    item.anim?.cancel();
    item.anim=item.panel.animate({translate:[x+"px "+y+"px",toX+"px "+toY+"px"]},
      {duration:195,easing:ease,fill:"forwards"});
  }
  function constrain({left,right,top,bottom}) {
    canvas.x=Math.max(left,Math.min(canvas.x,right));
    canvas.y=Math.max(top,Math.min(canvas.y,bottom));
  }
  let needsLayout=false;
  function schedule(panOnly=false) {
    if (panOnly!==true) needsLayout=true;
    if (scheduled) return;
    scheduled=true;
    requestAnimationFrame(draw);
  }
  function applyPointer() {
    if (!hand?.pending) return;
    const {left,top,dx,dy,zoom}=hand;
    canvas={x:left-dx/zoom,y:top-dy/zoom,zoom};
    hand.pending=false;
  }
  function draw() {
    scheduled=false;
    applyPointer();
    if (!needsLayout && batch && panning() && canvas?.zoom===batch.zoom) {
      constrain(batch);
      const dx=batch.x-canvas.x, dy=batch.y-canvas.y;
      if (canvas.x>=batch.minX && canvas.x<=batch.maxX &&
          canvas.y>=batch.minY && canvas.y<=batch.maxY) {
        const offset=dx*batch.zoom+"px "+dy*batch.zoom+"px";
        deck.style.translate=offset;
        positionGrid(canvas.x,canvas.y,batch.zoom);
        model.panLines(offset);
        model.panNotes(offset);model.cardGroups.pan(offset);
        if (sleepers.size) sleepLayer.style.translate=offset;
        model.diagnostics?.move();
        return;
      }
    }
    needsLayout=false;
    layout();
  }
  // Capture on a stable chrome element. The card under the initial press can
  // slide entirely out of view and be detached before the pointer is released.
  const surface=deck.parentElement;
  // Keep the grid clipped to the viewport, independent of the translated
  // card deck. One extra tile per edge covers any signed phase offset.
  const gridClip=model.el(surface,"div",null,"canvas-grid-clip");
  gridClip.hidden=true;
  gridClip.setAttribute("aria-hidden","true");
  surface.prepend(gridClip);
  const grid=model.el(gridClip,"div");
  function positionGrid(x,y,zoom){
    // Thin out the dots at low zoom without shifting the workspace grid.
    let pitch=model.canvasGrid*zoom;
    while(pitch>0&&pitch<12)pitch*=2;
    grid.style.setProperty("--grid-step",pitch+"px");
    grid.style.translate=(-x*zoom)%pitch+"px "+(-y*zoom)%pitch+"px";
  }
  const handButton=button(surface,"","Pan canvas",()=>setHand(!handTool,false));
  handButton.id="canvas-hand";
  handButton.hidden=true;
  handButton.setAttribute("aria-pressed","false");
  const handIcon=document.createElementNS("http://www.w3.org/2000/svg","svg");
  handIcon.setAttribute("viewBox","0 0 24 24");
  handIcon.setAttribute("aria-hidden","true");
  const path=document.createElementNS(handIcon.namespaceURI,"path");
  path.setAttribute("d","M7 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-12.5 4.3L2.7 14a1.65 1.65 0 0 1 2.5-2.1L7 13.5Z");
  handIcon.append(path);
  handButton.append(handIcon);
  const shield=model.el(surface,"div",null,"canvas-input-layer");
  shield.hidden=true;
  model.handActive=()=>handTool || spaceHeld;
  function updateShield(){
    shield.hidden=!model.handActive() && !gesture;
    shield.toggleAttribute("data-hand",model.handActive());
  }
  function setHand(persistent,temporary){
    handTool=persistent;
    spaceHeld=temporary;
    handButton.setAttribute("aria-pressed",String(handTool));
    handButton.title=handTool?"Exit hand tool (Escape)":"Pan canvas · Hold Space to drag";
    handButton.setAttribute("aria-label",handButton.title);
    updateShield();
  }
  setHand(false,false);
  function endGesture(){
    if(!gesture)return;
    clearTimeout(gestureTimer);
    const pan=gesture==="pan";
    gesture=null;
    updateShield();
    if(pan && !panning()){
      surface.removeAttribute("panning");
      releaseFrames();
      schedule();
    }
  }
  function latch(kind){
    if(gesture!==kind){
      if(gesture)endGesture();
      model.rememberView();
      gesture=kind;
      if(kind==="pan")surface.setAttribute("panning","");
      updateShield();
    }
    clearTimeout(gestureTimer);
    gestureTimer=setTimeout(endGesture,175);
  }
  window.addEventListener("deactivate",()=>{endGesture();setHand(handTool,false);});
  window.addEventListener("keyup",e=>{if(e.code==="Space" && spaceHeld)setHand(handTool,false);},true);
  window.addEventListener("pointerdown",()=>{if(gesture)endGesture();},true);
  surface.addEventListener("dblclick",e=>{
    if(!available() || e.button || e.altKey || e.shiftKey || model.handActive() ||
       e.target.closest("button,input,textarea,.wire-port,.card-grip,.note-grip"))return;
    const strip=e.target.closest(".card-strip"),note=e.target.closest(".canvas-note header")?.parentNode.note;
    if(!strip && !note)return;
    e.preventDefault();e.stopPropagation();
    if(note){model.rememberView();focusItem(note,e.clientX,e.clientY,true);}
    else openPage(strip.cardTab);
  },true);
  const viewSwitch=model.el(surface,"div",null,"view-switch");
  viewSwitch.hidden=true;
  viewSwitch.setAttribute("role","group");
  viewSwitch.setAttribute("aria-label","View");
  let returnView;
  function openPage(t) {
    if (!available()) return;
    endEditing();
    const previous=canvas && canvas.zoom<1 ? {...canvas} : null;
    align(t,true);
    // Selecting another card clears the old return view during TabSelect.
    if (previous) returnView={t,canvas:previous};
  }
  const flowsButton=button(viewSwitch,"Flows","Flows overview",()=>model.openOverview());
  const star=document.createElement("span");
  star.className="flows-icon";
  flowsButton.prepend(star);
  const pageButton=button(viewSwitch,"Page","Fit selected page",()=>{
    model.closeOverview({selectFallback:true});
    const focus=focusedItem();
    if(focus)focusItem(focus.item,focus.x,focus.y,true);
    else openPage(gBrowser.selectedTab);
  });
  model.showLibraryCanvas=()=>{
    if (!available() || canvas?.zoom<1) return;
    endEditing();
    const t=gBrowser.selectedTab;
    const item=focusedItem()?.item;
    const box=item || (model.cardGroups.pinHidden(t)?model.cardGroups.pinnedFrame():
      model.board().find(b=>b.t===t));
    if (!box) return;
    const zoom=.35;
    const saved=returnView?.t===(item||t)?returnView:null;
    const next=saved?saved.canvas:{
      zoom,x:box.x+(box.w-deck.clientWidth/zoom)/2,
      y:box.y+(box.h-deck.clientHeight/zoom)/2
    };
    returnView=null;
    beginTransition();
    model.restoreCamera(next);
    if(saved?.group?.g.fold)focusItem(saved.group,0,0,true);
  };
  const canvasButton=button(viewSwitch,"Canvas","Show canvas",()=>{
    model.closeOverview({selectFallback:true});
    model.showLibraryCanvas();
  });
  for(const b of [pageButton,canvasButton]){
    const icon=document.createElement("span");
    drawIcon(icon,b.textContent);
    b.prepend(icon);
  }

  function toolbarZoom(factor) {
    if (!available() || drag || hand || model.placing()) return;
    const current=model.camera();
    const zoom=Math.max(minimum,Math.min(1,factor?current.zoom*factor:1));
    if (zoom===current.zoom) return;
    endEditing();
    model.rememberView();
    beginTransition();
    // Unlike a wheel gesture, toolbar zoom has no pointer anchor on the board.
    const delta=(1/current.zoom-1/zoom)/2;
    model.restoreCamera({zoom,x:current.x+deck.clientWidth*delta,y:current.y+deck.clientHeight*delta});
  }

  function contextTools() {
    const host=document.createElement("div");
    host.id="kivo-context";
    host.setAttribute("overflows","false");
    const tools=name=>{
      const row=model.el(host,"div");
      row.id="kivo-"+name+"-tools";
      row.setAttribute("role","group");
      row.setAttribute("aria-label",name==="canvas"?"Canvas tools":"Flows tools");
      return row;
    };
    function tool(row,icon,title,action,label) {
      const b=button(row,"",title,action);
      drawIcon(b,icon);
      if(label) model.el(b,"span",label);
      return b;
    }
    function menuTool(row,icon,title,label,id,populate){
      let dismiss=false;
      const trigger=tool(row,icon,title,e=>{
        const current=document.querySelector("#"+id+":popover-open");
        if(current)return current.hidePopover();
        if(e.detail && dismiss)return;
        const box=model.popup(id,trigger,"auto",{fitSide:true});
        box.classList.add("toolbar-choices");
        box.setAttribute("aria-label",title);
        trigger.setAttribute("aria-expanded","true");
        box.addEventListener("beforetoggle",()=>trigger.setAttribute("aria-expanded","false"),{once:true});
        function choice(text,run,symbol,binding){
          const b=model.action(box,"",()=>{box.hidePopover();run();},"choice");
          drawIcon(b,symbol);
          model.el(b,"span",text);
          if(binding) model.el(b,"small",model.keyLabel(binding));
          return b;
        }
        populate(choice);
        box.onkeydown=event=>{
          if(event.isComposing || event.ctrlKey || event.altKey || event.metaKey)return;
          if(event.key==="Escape"){
            box.hidePopover();
            trigger.focus({preventScroll:true});
          }else{
            const next=model.popupStep([...box.querySelectorAll("button:enabled")],event.target,event.key);
            if(!next)return;
            next.focus();
          }
          event.preventDefault();
          event.stopPropagation();
        };
        (box.querySelector("[aria-pressed=true]") || box.querySelector("button:enabled"))?.focus();
      },label);
      trigger.setAttribute("aria-haspopup","dialog");
      trigger.setAttribute("aria-expanded","false");
      // Native light-dismiss closes an open popover before click.
      trigger.onpointerdown=()=>{dismiss=trigger.getAttribute("aria-expanded")==="true";};
      return trigger;
    }
    const board=tools("canvas");
    let closingFind=false;
    const find=tool(board,"Search","Find on Canvas",e=>{
      const open=document.querySelector("#card-palette[data-canvas]:popover-open");
      if(open)return open.hidePopover();
      if(!e.detail || !closingFind)model.findOnCanvas(find);
    },"Find");
    find.onpointerdown=()=>{closingFind=find.getAttribute("aria-expanded")==="true";};
    find.id="kivo-canvas-find";
    find.setAttribute("aria-expanded","false");
    find.setAttribute("aria-haspopup","dialog");
    find.setAttribute("aria-controls","card-palette");
    const previousButton=tool(board,"Previous","Previous canvas view",previousView,"Previous View");
    previousButton.className="canvas-extra";
    const divider=()=>model.el(board,"i",null,"tool-divider").setAttribute("aria-hidden","true");
    divider();
    const out=tool(board,"Minus","Zoom out",()=>toolbarZoom(.8));
    const scale=button(board,"","Zoom to 100%",()=>toolbarZoom(0));
    scale.id="kivo-scale";
    const zoomIn=tool(board,"Plus","Zoom in",()=>toolbarZoom(1.25));
    tool(board,"Maximize","Zoom to fit workspace",model.fitCanvas,"Fit");
    divider();
    const snap=tool(board,"Snap","Snap to grid",model.toggleGridSnapping,"Snap");
    const undo=tool(board,"Undo","Undo last layout change",model.undoCanvas,"Undo Layout");
    undo.className="canvas-extra";
    const refreshSnap=()=>snap.setAttribute("aria-pressed",String(model.gridSnapping()));
    refreshSnap();
    Services.prefs.addObserver("cardbrowser.gridSnap",refreshSnap);
    window.addEventListener("unload",()=>Services.prefs.removeObserver("cardbrowser.gridSnap",refreshSnap),{once:true});
    const layout=menuTool(board,"Layout","Canvas layout","Layout","kivo-layout",choice=>{
      if(!find.getClientRects().length)choice("Find on Canvas",()=>model.findOnCanvas(layout),"Search");
      for(const args of model.canvasLayoutCommands())choice(...args);
      if(!previousButton.getClientRects().length){
        choice("Previous view",previousView,"Previous","previousView").disabled=previousButton.disabled;
        choice("New note",newNote,"Note");
        choice("Add files…",addFiles,"Attach");
      }
    });
    divider();
    const newNote=()=>model.newNote(null,null,model.current());
    const addFiles=()=>model.files.pick(false,null,null,model.current());
    tool(board,"Note","New note",newNote,"New Note").className="canvas-extra";
    tool(board,"Attach","Add files…",addFiles,"Add Files").className="canvas-extra";
    const flows=tools("flows");
    const field=model.el(flows,"label");
    drawIcon(field,"Search");
    const search=model.el(field,"input");
    search.type="search";
    search.placeholder="Find cards, notes and files";
    search.setAttribute("aria-label","Search Flows");
    search.autocomplete="off";
    search.spellcheck=false;
    let kind=0;
    const types=["All types","Web pages","Notes","Files"];
    const filter=menuTool(flows,"Filter","Filter by card type",types[0],"kivo-types",choice=>{
      types.forEach((title,i)=>{
        const item=choice(title,()=>{
          setType(i);
          search.focus();
        },["Canvas","Web","Note","File"][i]);
        item.setAttribute("aria-pressed",String(i===kind));
      });
    });
    function setType(i){
      kind=i;
      filter.querySelector("span").textContent=types[i];
      filter.setAttribute("aria-label",filter.title="Filter by card type · "+types[i]);
      filter.setAttribute("aria-pressed",String(!!i));
      model.filterOverview(search.value,kind);
    }
    search.oninput=()=>model.filterOverview(search.value,kind);
    search.onkeydown=e=>{
      if (e.isComposing) return;
      if(e.key==="Enter"){
        e.preventDefault();
        model.openFlowResult();
      } else if(e.key==="Escape"){
        e.preventDefault();
        if(search.value || kind) resetSearch();
        else document.getElementById("fly")?.focus();
      }
    };
    model.resetOverviewSearch=resetSearch;
    function resetSearch(){
      search.value="";
      setType(0);
    }
    const appearance=tool(flows,"Layout","Flows layout",()=>model.overviewSettings(appearance),"Layout");
    appearance.setAttribute("aria-haspopup","dialog");

    const selection=document.getElementById("canvas-selection");
    const wide=matchMedia("(min-width: 1480px)");
    const compact=matchMedia("(max-width: 820px)");
    const hint=()=>search.placeholder=compact.matches?"Find":"Find cards, notes and files";
    hint();
    compact.addEventListener("change",hint);
    let previous;
    return function update(mode,zoom){
      if(previous!==mode || ((mode==="canvas" || mode==="flows") && host.parentNode!==editor.parentNode)){
        if(previous==="flows") resetSearch();
        if(mode==="flows" || mode==="canvas"){
          if(host.nextSibling!==editor) editor.before(host);
          document.documentElement.setAttribute("kivo-context",mode);
        }else{
          document.documentElement.removeAttribute("kivo-context");
          host.remove();
        }
        board.hidden=mode!=="canvas";
        flows.hidden=mode!=="flows";
        previous=mode;
      }
      const dock=mode==="canvas" && wide.matches;
      if(dock && selection.parentNode!==host)host.append(selection);
      if(!dock && selection.parentNode===host)surface.append(selection);
      if(mode!=="canvas") return;
      previousButton.disabled=!model.cardGroups.focused && !previousViews.has(model.activeSpace());
      undo.disabled=!model.canUndoCanvas();
      const text=Math.round(zoom*100)+"%";
      if(scale.textContent!==text)scale.textContent=text;
      out.disabled=zoom<=minimum;
      zoomIn.disabled=zoom>=1;
    };
  }

  // Own only Kivo controls. Firefox retains its customizable widgets, the
  // identity panel, suggestion controller, overflow and OS caption buttons.
  function installToolbar() {
    const root=document.documentElement;
    const nav=document.getElementById("nav-bar");
    const overflow=document.getElementById("nav-bar-overflow-button");
    const dock=document.getElementById("flow-dock");
    const original=dock.parentNode;
    const pref="cardbrowser.unifiedToolbar";
    const updateContext=contextTools();
    const lead=document.createElement("div");
    lead.id="kivo-lead";
    // Keep the sidebar toggle stationary when the workspace controls move.
    nav.insertBefore(lead,overflow);
    const hub=button(lead,"","Kivo menu",null);
    hub.id="kivo-menu-button";
    hub.setAttribute("aria-haspopup","dialog");
    hub.popoverTargetElement=dock;
    const add=document.getElementById("new-card");
    const beforeAdd=add.previousElementSibling;
    const actions=model.el(editor,"div");
    actions.id="kivo-page-actions";
    const active=()=>gBrowser.selectedTab;
    const keep=button(actions,"Keep","Keep temporary card",()=>model.keepReceived(active()));
    const attachments=button(actions,"","Linked notes and files",()=>openAttachments(active(),attachments));
    drawIcon(attachments,"Attach");
    const pin=button(actions,"","Pin card",()=>model.togglePin(active()));
    pin.className="card-pin";
    const more=button(actions,"","Page actions",e=>model.toolbarMenu(e,active(),false));
    drawIcon(more,"More");
    more.id="kivo-more";
    const split=button(actions,"","Split view",e=>{
      if(model.group(active())||model.viewSplit(active()))groupOptions(active(),split);
      else model.toolbarMenu(e,active(),true);
    });
    drawIcon(split,"Split");
    split.id="kivo-split";
    for(const b of [attachments,more,split])b.setAttribute("aria-haspopup","dialog");
    actions.addEventListener("mousedown",e=>{e.preventDefault();gURLBar.view.close();});
    actions.addEventListener("pointerdown",()=>model.returnLivePage?.(active()),true);
    const view=document.createElement("div");
    view.id="kivo-view";
    nav.insertBefore(view,overflow);
    const prefs=Services.prefs;
    let enabled=false;
    function change() {
      const next=prefs.getBoolPref(pref,true)&&!root.hasAttribute("customizing");
      if(enabled===next)return;
      enabled=next;
      if(!enabled)updateContext(null);
      root.toggleAttribute("kivo-unified",enabled);
      const indicator=document.getElementById("mcp-indicator");
      if(enabled){
        lead.append(add);
        root.append(dock);
        dock.setAttribute("popover","auto");
        dock.setAttribute("role","dialog");
        dock.setAttribute("aria-label","Kivo menu");
        if(indicator)lead.append(indicator);
      }else{
        if(dock.matches(":popover-open"))dock.hidePopover();
        for(const attr of ["popover","role","aria-label"])dock.removeAttribute(attr);
        if(indicator)dock.append(indicator);
        beforeAdd.after(add);
        original.prepend(dock);
        if(view.contains(viewSwitch))surface.append(viewSwitch);
      }
      const setting=document.getElementById("unified-toolbar");
      if(setting)setting.checked=prefs.getBoolPref(pref,true);
      model.updatePicker();
      model.refreshSidebar();
      schedule();
    }
    dock.addEventListener("beforetoggle",e=>{
      if(e.newState!=="open")return;
      model.placePopup(dock,hub,{end:true});
    });
    dock.addEventListener("keydown",e=>{
      if(!dock.matches(":popover-open") || e.isComposing || e.altKey || e.ctrlKey || e.metaKey)return;
      const rows=[...dock.querySelectorAll("button:enabled")].filter(b=>b.getClientRects().length);
      const next=model.popupStep(rows,e.target,e.key);
      if(next){e.preventDefault();e.stopPropagation();next.focus();}
    });
    dock.addEventListener("toggle",()=>{
      if(dock.matches(":popover-open") && hub.matches(":focus-visible"))
        dock.querySelector("button:not([hidden])")?.focus();
    });
    dock.addEventListener("click",e=>{
      if(e.target.closest("button")&&dock.matches(":popover-open"))dock.hidePopover();
    });
    const customization=new MutationObserver(change);
    customization.observe(root,{attributes:true,attributeFilter:["customizing"]});
    prefs.addObserver(pref,change);
    window.addEventListener("unload",()=>{
      customization.disconnect();
      prefs.removeObserver(pref,change);
    },{once:true});
    // MCP and the settings controls are installed later in this script turn.
    model.initToolbar=change;
    return {
      view,
      get enabled(){return enabled;},
      refreshPin(t){if(enabled)updatePinButton(pin,t);},
      update(t,mode,zoom){
        updateContext(enabled?mode:null,zoom);
        actions.hidden=!enabled||mode!=="page";
        if(actions.hidden)return;
        keep.hidden=!t.kivoReceived;
        attachments.hidden=!model.notesFor(t).length;
        split.hidden=!!t.kivoReceived;
        split.setAttribute("aria-pressed",String(!!(model.group(t)||model.viewSplit(t))));
        updatePinButton(pin,t);
        model.styleCard(actions,t);
      }
    };
  }
  const toolbarUI=installToolbar();
  gBrowser.tabContainer.addEventListener("TabSelect",()=>{returnView=null;});
  const sleepClip=model.el(surface,"div");
  sleepClip.id="sleep-clip";
  const sleepLayer=model.el(sleepClip,"div");
  const sleepers=new Map();
  // A fixed caption keeps nearby tiny cards visible while scanning a row.
  const caption=model.el(sleepClip,"span",null,"map-caption");
  caption.hidden=true;
  function hideCaption(node) {
    if (caption.tile===node) {
      caption.hidden=true;
      caption.tile=null;
    }
  }
  sleepLayer.addEventListener("pointerover",e=>{
    const tile=e.target.closest(".map-tile[data-compact]");
    if (!tile || caption.tile===tile || e.buttons || model.dragging()) return;
    caption.tile=tile;
    model.styleCard(caption,tile.cardTab);
    caption.textContent=tile.getAttribute("aria-label");
    caption.hidden=false;
  });
  sleepLayer.addEventListener("pointerdown",()=>hideCaption(caption.tile),true);
  function showMapTile(tab,p,zoom,h) {
    let node=sleepers.get(tab);
    const name=model.group(tab)?.name||model.cardName(tab);
    const asleep=model.members(tab).every(t=>t.hasAttribute("pending"));
    const flow=model.find(tab);
    const label=flow.name+" · "+name+(asleep?" · Sleeping":"");
    if (!node?.classList.contains("map-tile") || (node.getAttribute("aria-label")!==label && drag?.t!==tab)) {
      node?.remove();
      if (node) hideCaption(node);
      node=model.action(sleepLayer,"",()=>openPage(tab),"sleep-card map-tile");
      node.setAttribute("aria-label",label);
      node.onpointerleave=()=>hideCaption(node);
      node.cardTab=tab;
      const img=model.el(node,"img");
      img.alt="";
      model.el(node,"strong",name);
      model.el(node,"small",flow.name+(asleep?" · Sleeping":""));
      addPreviewGrips(node,tab);
      sleepers.set(tab,node);
    }
    const src=tab.getAttribute("image")||"chrome://global/skin/icons/defaultFavicon.svg";
    if (node.firstChild.getAttribute("src")!==src) node.firstChild.src=src;
    model.styleCard(node,tab);
    model.stylePlacement(node,tab);
    node.toggleAttribute("data-active",tab===gBrowser.selectedTab);
    const small=zoom<.19 || h*zoom<100;
    node.toggleAttribute("data-small",small);
    const compact=p.w*zoom<96 || h*zoom<74;
    node.toggleAttribute("data-compact",compact);
    if (!compact) hideCaption(node);
    if (node.title!==(compact?"":label)) node.title=compact?"":label;
    node.toggleAttribute("data-tiny",p.w*zoom<56 || h*zoom<48);
    // Map tiles are rendered at screen scale. Scale the layout inset too,
    // so the visible edge stays aligned with notes across the thumbnail cutoff.
    const inset=Math.floor(model.gap/2);
    Object.assign(node.style,{width:(p.w-2*inset)*zoom+"px",height:(h-2*inset)*zoom+"px",
      transform:"translate("+(p.x-camera+inset)*zoom+"px,"+((p.y??0)+inset)*zoom+"px)"});
  }
  function addPreviewGrips(node,tab) {
    for (const side of resizeSides) {
      const edge=model.el(node,"span",null,"card-grip "+side+"-grip");
      edge.title="Drag to resize · Hold Shift to ignore snapping";
      edge.onclick=e=>e.stopPropagation();
      wireResize(edge,tab,side);
    }
  }
  function showSleeper(tab,p,zoom,h) {
    let node=sleepers.get(tab);
    const label=model.group(tab)?.name||model.cardName(tab);
    if (!node || node.classList.contains("map-tile") || node.title!==label) {
      node?.remove();
      if (node) hideCaption(node);
      node=model.action(sleepLayer,"",()=>openPage(tab),"sleep-card");
      node.title=label;
      node.cardTab=tab;
      model.sleepArt(tab,node);
      addPreviewGrips(node,tab);
      sleepers.set(tab,node);
    }
    model.styleCard(node,tab);
    model.stylePlacement(node,tab);
    node.style.setProperty("--canvas-scale",zoom);
    Object.assign(node.style,{width:p.w+"px",height:h+"px",
      transform:"scale("+zoom+") translate("+(p.x-camera)+"px,"+(p.y??0)+"px)"});
  }
  gBrowser.tabContainer.addEventListener("SSTabRestoring",e=>{
    model.sleepingPane.delete(e.target);
    if (sleepers.has(model.representative(e.target))) model.diagnostics?.event("wake-selected");
    schedule();
  });
  model.sleepingPane=new WeakSet();
  model.unmountForSleep=t=>{
    const item=panels.get(t);
    if (item) {
      gBrowser.cardBrowsers=(gBrowser.cardBrowsers??[]).filter(b=>b!==t.linkedBrowser);
      detach(t,item);
      discardParked(t);
    }
    schedule();
  };
  const minimum=model.minimumZoom=.05;
  function preciseScroll(e) {
    return e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < 60);
  }

  // Both windows use the same world-space camera. The window owns its
  // gesture clock and decides which document receives the resulting action.
  model.canvasInput={
    // Each window supplies hit testing. A null result leaves the event native.
    wheelIntent(e, { hand, gesture, background, header, scrollable, allowPan = true }) {
      // Gecko adapts wheel deltas for legacy listeners. Read deltaMode first.
      const pixels = e.deltaMode === 0;
      // On Mac, Control can accompany a physical wheel as well as a pinch.
      // Only claim it on canvas-owned surfaces or with Option over a page.
      // Smooth-scroll drivers can emit a one-pixel Option notch or a long
      // series of integer Control deltas. Native pinch deltas are fractional.
      const notch = mac && pixels && !e.shiftKey && !e.deltaX && !!e.deltaY &&
        Math.abs(e.deltaY)<60 && Number.isInteger(e.deltaY) && (e.ctrlKey || e.altKey);
      const controlZoom = mac && e.ctrlKey && (notch || !preciseScroll(e));
      const pinch = pixels && e.ctrlKey && !controlZoom;
      const explicit = e.altKey || hand;
      const owns = !!(explicit || background || header || gesture);
      if (e.metaKey || (e.ctrlKey && ((!pinch && !controlZoom) || !owns || e.shiftKey))) return null;
      if (scrollable && !explicit && !pinch) return null;

      let pan = false;
      if (allowPan && owns && !e.ctrlKey && !e.shiftKey) {
        const mode = Services.prefs.getStringPref("cardbrowser.canvasScrolling", "auto");
        const precise = preciseScroll(e) || (pixels && gesture === "pan");
        pan = mode === "pan" || (mode !== "zoom" && precise && !notch);
      }
      const magnify = !pan && !e.shiftKey && !!(explicit || background || pinch || controlZoom);
      return { pixels, pinch, explicit, pan, magnify, owns, notch };
    },
    // null keeps the native delta. Zero consumes a Control-wheel tail.
    // Each window owns its clock so input cannot leak between canvases.
    wheelTicks(clock,e,intent,now=performance.now()){
      if(!intent.notch||intent.pan){clock.burst=null;return null;}
      const direction=Math.sign(e.deltaY),size=Math.abs(e.deltaY);
      const last=clock.burst;
      if(!e.ctrlKey){
        // Option sends a single pixel per isolated click. A fast turn
        // instead produces a smooth ramp at 8–17 ms intervals. Count
        // every delta in that stream, with 24 pixels per extra step.
        clock.burst={direction,at:now,ctrl:false};
        if(last && !last.ctrl && last.direction===direction && now-last.at<25){
          return Math.min(1,size/24);
        }
        return 1;
      }
      if(last && now-last.at<50 && last.direction===direction &&
         last.alt===e.altKey && last.ctrl===e.ctrlKey){
        // A renewed push or sustained scrolling can start a new notch
        // without an idle gap. Ignore +/-1 rounding in a decaying tail.
        const renewed=size>last.size+1 || (now-last.start>=180 && size>=last.peak);
        last.at=now;
        last.size=size;
        last.peak=Math.max(last.peak,size);
        if(!renewed)return 0;
      }
      clock.burst={direction,at:now,start:now,size,peak:size,alt:e.altKey,ctrl:e.ctrlKey};
      return 1;
    },
    unit(e,width){return e.deltaMode===1?32:e.deltaMode===2?width:1;},
    wheelDelta(e,delta,pinch,ticks=null){
      if(ticks!==null)delta=Math.sign(delta)*96*ticks;
      // A single accelerated Mac wheel event can span hundreds of pixels.
      // Bound zoom per event before applying the configured mouse speed.
      if(mac){
        const limit=pinch?20:100;
        delta=Math.max(-limit,Math.min(limit,delta));
      }
      if(pinch || (ticks===null && preciseScroll(e)))return delta;
      return delta*Math.min(200,Math.max(25,Services.prefs.getIntPref("cardbrowser.wheelStep",50)))/100;
    },
    aligned(box){return {x:box.x,y:box.y,zoom:1};},
    zoomAt(start,old,delta,pinch,u,v,box,rect){
      const raw=old*Math.exp(-delta*(pinch ? .01 : .0018));
      const zoom=raw>=1-1e-9?1:Math.max(minimum,raw);
      const change=1/old-1/zoom;
      const view={zoom,x:start.x+u*change,y:start.y+v*change};
      // Keep the hovered card within the viewport while it still fits.
      // Oversized cards may pan within their bounds until explicit alignment.
      if(box){
        for(const [key,size,span] of [["x","w",rect.width],["y","h",rect.height]]){
          const leading=box[key],trailing=leading+box[size]-span/zoom;
          view[key]=Math.max(Math.min(leading,trailing),Math.min(Math.max(leading,trailing),view[key]));
        }
      }
      return view;
    },
    step(clock,e,delta,old,pinch,maximized){
      const now=performance.now();
      const separate=e.deltaMode!==0 || now-clock.out>220;
      const inward=e.deltaMode!==0 || Math.abs(delta)>=80 || now-clock.in>180;
      clock.in=delta<0?now:-Infinity;
      clock.out=delta>0?now:-Infinity;
      if(old===1&&delta<0)return !pinch&&inward&&!maximized?"focus":"stop";
      if(maximized&&delta>0)return "restore";
      if(old===minimum&&delta>0)return separate?"limit":"stop";
      return "zoom";
    },
    sameTarget(focus,x,y){return Math.hypot(x-focus.x,y-focus.y)<=8;}
  };
  const zoomToFlows=()=>Services.prefs.getBoolPref("cardbrowser.zoomToFlows",false);
  model.resumeCard=state=>{
    fitRequest=null;
    canvas=state.canvas && {...state.canvas};
    wheelFocus=state.fit && {...state.fit};
    alignTab=canvas?null:gBrowser.selectedTab;
    resumeOffset=state.offset;
    schedule();
  };
  const indicator=document.createElement("div");
  indicator.id="canvas-controls";
  indicator.hidden=true;
  const status=document.createElement("span");
  indicator.append(status);
  let hintTimer, lastHint="";
  function updateHint(message) {
    if (lastHint===message) return;
    lastHint=message;
    clearTimeout(hintTimer);
    indicator.hidden=!message;
    if (!message) return;
    status.textContent=message;
    hintTimer=setTimeout(()=>{indicator.hidden=true;},3000);
  }
  button(indicator,"\u25ce","Align selected card (Escape)",()=>align(gBrowser.selectedTab));
  surface.append(indicator);
  const available=()=>model.ready && !model.peek && usable(gBrowser.selectedTab) && !document.getElementById("fly") &&
    !deck.querySelector("browser[tabDialogShowing]") && !document.fullscreenElement;
  function origin() {
    if (canvas) return canvas;
    const active=gBrowser.selectedTab;
    if (model.activeSpace().free) {
      // A newly kept card can still need placement around existing notes.
      // Resolve it before saving the camera, just as the renderer does.
      const p=model.coordinates.get(active);
      const box=p&&!p.place&&p.space===model.activeSpace().id?p:
        model.board().find(b=>b.t===model.representative(active));
      if (box) return {x:box.x,y:box.y};
    }
    const rows=canvasRows();
    const r=rows.findIndex(row=>row.includes(active));
    if (r<0) return {x:0,y:0};
    const row=rows[r], i=row.indexOf(active);
    const x=row.slice(0,i).reduce((n,t)=>n+cardWidth(t,deck.clientWidth),0);
    return {x:x-(wheelFocus?.offset??panels.get(active)?.x??0),y:rowBounds(rows,deck.clientHeight)[r]};
  }
  model.keepSleepPosition=()=>{
    canvas={zoom:1,...origin()};
    wheelFocus=null;
  };
  function pointerHit() {
    const {x,y}=pointerPosition();
    return document.elementFromPoint(x,y);
  }
  model.hoveredCard=()=>{
    const hit=pointerHit()?.closest(".live-card,.sleep-card,#fly .tile,#pins-sidebar .pins-grid .nav-card,#pins-sidebar .tree-row,#pins-sidebar .tree-pane");
    if (hit?.cardTab) return hit.cardTab;
    if (hit?.tab) return hit.tab;
    for (const [t,item] of panels) if (item.panel===hit && !item.out) return t;
    return null;
  };
  surface.addEventListener("pointerdown",e=>{
    // Gecko can report a Mac Control-click as a secondary button press.
    const controlOption=mac && e.ctrlKey && e.altKey;
    if (!available() || drag || hand || (e.button>1 && !(controlOption && e.button===2)) ||
        !e.isPrimary || model.placing() || model.movingNote) return;
    if (e.target.closest?.(".card-grip,.note-grip,.wire-port,button:not(.card-site,.sleep-card),#pins-sidebar")) return;
    const page=(e.altKey || e.button===1 || model.handActive()) && !e.shiftKey && !e.metaKey &&
      (!e.ctrlKey || controlOption);
    if (!page) return;
    const start=origin();
    const note=e.target.closest?.(".canvas-note");
    if(e.button===1 || model.handActive() || note){
      e.preventDefault();e.stopPropagation();
    }
    hand={id:e.pointerId,mask:e.button===1?4:controlOption?3:1,x:e.clientX,y:e.clientY,left:start.x,top:start.y,zoom:start.zoom??1,page,note,moved:false};
  },true);
  surface.addEventListener("mousedown",e=>{
    // Focusing another remote browser during an Alt press can transfer
    // capture before the first movement. Keep the click itself intact.
    if (hand?.note || (hand?.page && e.altKey && !e.button && e.target.localName==="browser")) e.preventDefault();
  },true);
  function pan(e) {
    if (!hand || hand.id!==e.pointerId) return;
    if (e.type==="pointermove" && !(e.buttons&hand.mask)) return finish(e);
    const dx=e.clientX-hand.x, dy=hand.page ? e.clientY-hand.y : 0;
    if (!hand.moved && Math.max(Math.abs(dx),Math.abs(dy))<3) return;
    if (!hand.moved) {
      endEditing();
      model.rememberView();
      hand.moved=true;
      model.diagnostics?.event(hand.page?"pan-start":"header-start");
      surface.setPointerCapture(e.pointerId);
      // Only after capture, keep hit testing on a stationary chrome surface.
      // A click or a modifier alone must still reach the real webpage.
      surface.setAttribute("data-pan-capture","");
      surface.setAttribute("panning","");
    }
    e.preventDefault();
    e.stopPropagation();
    model.diagnostics?.input();
    hand.dx=dx;
    hand.dy=dy;
    hand.pending=true;
    schedule(true);
  }
  window.addEventListener("pointermove",pan,true);
  function snapAfterDrag() {
    if (!canvas || !Services.prefs.getBoolPref("cardbrowser.snap",false)) return;
    const rows=canvasRows(), width=deck.clientWidth, height=deck.clientHeight;
    if (!rows.length || !height) return;
    const halfWidth=width/(2*canvas.zoom), halfHeight=height/(2*canvas.zoom);
    if (model.activeSpace().free) {
      let distance=Infinity,nearest;
      for (const b of model.board()) {
        if(model.cardGroups.hidden(b.t))continue;
        const x=b.x+b.w/2-halfWidth,y=b.y+b.h/2-halfHeight;
        const d=Math.hypot(x-canvas.x,y-canvas.y);
        if (d<distance) {distance=d;nearest={x,y};}
      }
      if (nearest) Object.assign(canvas,nearest);
      return;
    }
    const offsets=rowBounds(rows,height);
    const r=rows.findIndex((_,i)=>canvas.y+halfHeight<offsets[i+1]);
    if (r<0) return;
    let left=0, distance=Infinity, best=canvas.x;
    for (const tab of rows[r]) {
      const w=cardWidth(tab,width), x=left+w/2-halfWidth;
      if (Math.abs(x-canvas.x)<distance) {
        best=x;
        distance=Math.abs(x-canvas.x);
      }
      left+=w;
    }
    canvas.x=best;
    canvas.y=offsets[r]+(offsets[r+1]-offsets[r])/2-halfHeight;
  }
  function finish(e) {
    if (!hand || (e.pointerId!=null && hand.id!==e.pointerId)) return;
    if (e.type==="pointerup" && hand.moved) pan(e);
    applyPointer();
    const last=hand;
    hand=null;
    // Gecko can start Alt text selection before the first captured movement.
    if(last.moved && last.note){
      const selection=window.getSelection();
      if(last.note.contains(selection.anchorNode))selection.removeAllRanges();
    }
    releaseFrames();
    surface.removeAttribute("data-pan-capture");
    surface.removeAttribute("panning");
    if (surface.hasPointerCapture(last.id)) surface.releasePointerCapture(last.id);
    if (last.moved) {
      if (e.type==="pointerup") snapAfterDrag();
      model.diagnostics?.event("pan-end");
      schedule();
    }
  }
  for (const type of ["pointerup","pointercancel"]) window.addEventListener(type,finish,true);
  surface.addEventListener("lostpointercapture",e=>{if(e.target===surface) finish(e);});
  window.addEventListener("dragstart",e=>{if(hand?.moved) e.preventDefault();},true);
  window.addEventListener("deactivate",finish);
  const clock={out:-Infinity,in:-Infinity};
  let lastWheel=-Infinity,pageScrollUntil=0;
  function setFitted(fit) {
    // A sidebar-only pin has no aligned card to restore on the canvas.
    if(!fit&&model.cardGroups.pinHidden(wheelFocus.tab))return model.showLibraryCanvas();
    canvas=null;
    wheelFocus.maximized=fit;
    beginTransition();
    alignTab=wheelFocus.tab;
    model.diagnostics?.event(fit?"card-maximize":"card-restore");
    schedule();
  }
  function focusItem(item,x,y,maximized){
    if(!item.g)model.selectCanvasItem(item);
    model.restoreCamera(model.canvasInput.aligned(item));
    itemFocus={item,camera:canvas,x,y,maximized};
    model.diagnostics?.event(maximized?"card-maximize":"card-align");
  }
  model.openGroup=(g,frame)=>{
    const r=frame||model.cardGroups.frames.find(r=>r.g===g&&r.fold);
    if(r){model.rememberView();if(g.space)returnView={t:r,canvas:model.camera()};focusItem(r,0,0,true);}
  };
  model.openGroupMember=b=>{
    const previous=model.camera(),group=focusedItem()?.item.g?focusedItem().item:null;
    if(b.item){model.rememberView();focusItem(b.t,0,0,true);}
    else align(b.t,true,false,true);
    returnView={t:b.t,canvas:previous,group};
  };
  function zoomPastFull(e) {
    const {clientX:x,clientY:y}=e;
    const stack=e.target.closest?.(".cg-frame[data-fold]");
    if(stack){
      const r=model.cardGroups.frames.find(r=>r.g===stack.group&&r.fold);
      if(r)focusItem(r,x,y,focusedItem()?.item.g===r.g);
      return;
    }
    const note=e.target.closest?.(".canvas-note");
    const focus=focusedItem();
    if(focus && (note?.note===focus.item || model.canvasInput.sameTarget(focus,x,y)))
      return focusItem(focus.item,x,y,true);
    if(note) return focusItem(note.note,x,y,false);
    const hit=document.elementsFromPoint(x,y).map(n=>n.closest(".live-card,.sleep-card")).find(Boolean);
    if (hit?.cardTab) {
      align(hit.cardTab);
      wheelFocus={tab:hit.cardTab,x,y,maximized:false};
      model.diagnostics?.event("card-align");
      return;
    }
    const focused=wheelFocus?.tab;
    // Alignment can move a different card beneath a stationary pointer.
    // A deliberate move to another card starts a new alignment instead.
    if (focused && (model.members(focused).some(t=>hit===panels.get(t)?.panel) ||
        model.canvasInput.sameTarget(wheelFocus,x,y))) {
      setFitted(true);
      return;
    }
    if (!hit) return;
    for (const [tab,item] of panels) {
      if (item.panel!==hit || item.out || !usable(tab)) continue;
      align(tab);
      wheelFocus={tab,x,y,maximized:false};
      model.diagnostics?.event("card-align");
      return;
    }
  }
  function wheel(e,leavingFly=false) {
    if (!e.altKey && !e.shiftKey && !panning() && e.target?.localName==="browser") {
      const item=panels.get(gBrowser.getTabForBrowser(e.target));
      if (item && (item.frame || item.request)) {
        dropFrame(item);
        prepareFrames();
      }
    }
    if (e.target.closest?.("#pins-sidebar")) return;
    if (model.movingNote || model.placing() || hand || remote?.moved || drag || (!leavingFly && !available())) return;
    const target=e.target;
    const background=target===deck || target===surface || target===shield ||
      target.closest?.(".cg-frame[data-fold],.sleep-card,#canvas-notes [data-overview] .canvas-note");
    const header=target.closest?.(".card-strip,.canvas-note header");
    const intent = model.canvasInput.wheelIntent(e, {
      hand: model.handActive(),
      gesture,
      background,
      header,
      scrollable: target.closest?.(".cg-list"),
      allowPan: !leavingFly
    });
    if (!intent) return;
    const { pixels, pinch, explicit, pan, magnify } = intent;
    if(!explicit && !gesture && pixels && !e.shiftKey && performance.now()<pageScrollUntil){
      // A page owns this scroll sequence even if the pointer crosses a gap.
      pageScrollUntil=performance.now()+175;
      return;
    }
    const ticks=model.canvasInput.wheelTicks(clock,e,intent);
    if(ticks===0){
      e.preventDefault();e.stopPropagation();return;
    }
    const unit=model.canvasInput.unit(e,deck.clientWidth);
    if (pan) {
      if(!e.deltaX && !e.deltaY)return;
      e.preventDefault();e.stopPropagation();
      endEditing();
      latch("pan");
      const {x,y,zoom=1}=origin();
      wheelFocus=fitRequest=alignTab=null;
      canvas={zoom,x:x+e.deltaX*unit/zoom,y:y+e.deltaY*unit/zoom};
      schedule(true);
      return;
    }
    if (!magnify && (e.altKey || (!e.shiftKey && !target.closest?.(".card-strip")))) return;
    const delta=unit*(!magnify && Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY);
    if (!delta) return;
    e.preventDefault();
    e.stopPropagation();
    endEditing();
    const old=canvas?.zoom??1;
    if(pinch)latch("pinch");
    else if(performance.now()-lastWheel>250)model.rememberView();
    lastWheel=performance.now();
    if (magnify) {
      const focus=focusedItem();
      switch(model.canvasInput.step(clock,e,delta,old,pinch,focus?.maximized||wheelFocus?.maximized)){
        case "focus": if(!leavingFly)zoomPastFull(e);return;
        case "restore": return focus?.maximized?focusItem(focus.item,focus.x,focus.y,false):setFitted(false);
        case "limit": if(zoomToFlows())model.openOverview(true);return;
        case "stop": return;
      }
    }
    const start=origin();
    if (wheelFocus?.maximized) model.diagnostics?.event("card-restore");
    wheelFocus=null;
    model.diagnostics?.event(magnify?(delta>0?"zoom-out":"zoom-in"):"scroll");
    if (magnify) {
      beginTransition();
      const rect=surface.getBoundingClientRect();
      const u=e.clientX-rect.left,v=e.clientY-rect.top;
      let box;
      if(!pinch&&delta<0){
        const x=start.x+u/old,y=start.y+v/old;
        const hit=b=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h;
        const stack=target.closest?.(".cg-frame[data-fold]")?.group;
        box=(stack&&model.cardGroups.frames.find(r=>r.g===stack&&r.fold))||
          model.noteBoxes().find(t=>!model.cardGroups.hidden(t)&&hit(t))||
          model.board().find(b=>!model.cardGroups.hidden(b.t)&&hit(b));
      }
      canvas=model.canvasInput.zoomAt(start,old,model.canvasInput.wheelDelta(e,delta,pinch,ticks),pinch,u,v,box,rect);
    } else {
      canvas={zoom:old,x:start.x+delta/old,y:start.y};
    }
    schedule();
  }
  // A transformed webpage can report coordinates relative to a moving frame.
  // Once the native pointer moves, use the stable top-level window for deltas.
  function pointerPosition() {
    const x={},y={};
    window.windowUtils.getLastOverWindowPointerLocationInCSSPixels(x,y);
    return {x:x.value,y:y.value};
  }
  function endRemote() {
    const moved=remote?.moved;
    remote=null;
    if (moved) {
      releaseFrames();
      model.diagnostics?.event("pan-end");
      surface.removeAttribute("panning");
      schedule();
    }
  }
  function trackRemote(r,inFrame=false) {
    if (remote!==r || !r.moved) return;
    if (currentInputBrowser(r.source)!==r.browser || !deck.contains(r.browser)) {
      endRemote();
      return;
    }
    const point=pointerPosition();
    if (point.x!==r.point.x || point.y!==r.point.y) r.native=true;
    const dx=r.native ? point.x-r.point.x : r.dx;
    const dy=r.native ? point.y-r.point.y : r.dy;
    if (dx!==r.lastX || dy!==r.lastY) {
      r.lastX=dx;
      r.lastY=dy;
      const zoom=r.zoom??1;
      canvas={zoom,x:r.x-dx/zoom,y:r.y-dy/zoom};
      if (inFrame && !scheduled) draw();
      else schedule(true);
    }
    if (!r.ending) requestAnimationFrame(()=>trackRemote(r,true));
  }
  model.cancelPageInput=source=>{
    if (remote && remote.source===source) endRemote();
  };
  model.pageInput=(browser,name,data,source)=>{
    if (name==="pageWheel"){
      if(!gesture && deck.contains(browser))pageScrollUntil=performance.now()+190;
      return;
    }
    if (name==="scrolled") {
      const tab=gBrowser.getTabForBrowser(browser);
      discardParked(tab);
      const item=panels.get(tab);
      if (item && !panning() && (item.frame || item.request)) {
        dropFrame(item);
        prepareFrames();
      }
      return;
    }
    // Only the document that started a pan can move or finish it.
    if (name==="release" && remote?.browser===browser && remote.source===source) {
      remote.ending=true;
      trackRemote(remote);
      if (remote?.moved) snapAfterDrag();
      endRemote();
      return;
    }
    if (hand || drag) return;
    if (name==="pan" && remote?.browser===browser && remote.source===source) {
      model.diagnostics?.input();
      remote.dx=data.dx;
      remote.dy=data.dy;
      if (!remote.moved) {
        endEditing();
        model.rememberView();
        remote.moved=true;
        model.diagnostics?.event("page-pan-start");
        surface.setAttribute("panning","");
        trackRemote(remote);
      }
      return;
    }
    if (!available() || !deck.contains(browser)) return;
    if (name==="press") {
      if(gesture)endGesture();
      endRemote();
      remote={browser,source,point:pointerPosition(),...origin()};
    } else if (name==="wheel") {
      wheel({...data,target:browser,clientX:data.screenX-window.mozInnerScreenX,
        clientY:data.screenY-window.mozInnerScreenY,preventDefault(){},stopPropagation(){}});
    }
  };
  window.addEventListener("deactivate",endRemote);
  gBrowser.tabContainer.addEventListener("TabBrowserDiscarded",e=>discardParked(e.target));
  gBrowser.tabContainer.addEventListener("TabClose",e=>{
    discardParked(e.target);
    if (remote?.browser===e.target.linkedBrowser) endRemote();
  });
  registerCardInput();
  model.leaveCanvas=()=>{wheelFocus=null;canvas=null;schedule();};
  model.zoomFromFly=(e,tab,source)=>{
    // A new trip through Flows can land on the same zoom as the last
    // one, after its transient align control has already disappeared.
    lastHint="";
    const bounds=deck.getBoundingClientRect();
    // The first notch crosses the mode boundary only. Subsequent ticks zoom.
    // Return at a readable scale even when the whole board fits farther out.
    const zoom=.1;
    const rows=canvasRows();
    const r=rows.findIndex(row=>row.includes(tab));
    if (r<0) return model.leaveCanvas();
    const row=rows[r], width=bounds.width;
    const placed=model.activeSpace().free && model.coordinates.get(tab);
    const left=placed?placed.x:row.slice(0,row.indexOf(tab)).reduce((n,t)=>n+cardWidth(t,width),0);
    // Match the fractional point in the preview to the live browser surface.
    const u=clamp((e.clientX-source.x)/source.width,1);
    const v=clamp((e.clientY-source.y)/source.height,1);
    const side=5+model.gap/2, top=37*stripScale(zoom)+model.gap/2, bottom=6+model.gap/2;
    canvas={zoom,
      x:left+side+u*(cardWidth(tab,width)-2*side)-(e.clientX-bounds.x)/zoom,
      y:(placed?placed.y:rowBounds(rows,bounds.height)[r])+top+v*(cardHeight(tab,bounds.height)-top-bottom)-(e.clientY-bounds.y)/zoom};
    clock.out=-Infinity;
    schedule();
  };
  model.continueZoom=e=>wheel(e,true);
  surface.addEventListener("wheel",wheel,{passive:false,capture:true});
  const arrows={ArrowLeft:"left",ArrowRight:"right",ArrowUp:"up",ArrowDown:"down"};
  model.isFitted=t=>!!wheelFocus?.maximized && wheelFocus.tab===t;
  model.cardDimensions=t=>{
    // Use the mounted browser's chrome insets when available. A sleeping
    // card has no panel, so use the border and padding from .live-card.
    const panel=panels.get(t)?.panel, browser=t.linkedBrowser;
    const measured=panel && browser.clientWidth && browser.clientHeight;
    const dw=model.group(t)?0:measured?panel.offsetWidth-browser.clientWidth:10+model.gap;
    const dh=measured?panel.offsetHeight-browser.clientHeight:43+model.gap;
    return {dw,dh,width:cardWidth(t,deck.clientWidth)-dw,height:cardHeight(t,deck.clientHeight)-dh};
  };
  model.toggleFit=()=>{
    if (!available()) return;
    const focus=focusedItem();
    if(focus) return focusItem(focus.item,focus.x,focus.y,!focus.maximized);
    fitRequest=null;
    canvas=null;
    wheelFocus??={tab:gBrowser.selectedTab,x:-Infinity,y:-Infinity};
    setFitted(!wheelFocus.maximized);
  };
  window.addEventListener("keydown",e=>{
    if (model.draggingSidebar?.()) return;
    if (document.getElementById("note-editor")?.open || model.placing() || drag || e.isComposing || e.metaKey ||
        document.querySelector("#card-options:popover-open,.card-popup:popover-open")) return;
    if (document.querySelector("#pinned-cards:popover-open,#card-destinations:popover-open,#card-group-menu:popover-open")) return;
    if (model.ready && model.shortcut(e)==="sleep" && !document.querySelector("#close-card[open],#fly .flow-editor,#kivo-tour[open]")) {
      const row=pointerHit()?.closest("#pins-sidebar .pins-grid .nav-card,#pins-sidebar .tree-row,#pins-sidebar .tree-pane");
      if (row?.cardTab) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) {
          if (row.matches(".tree-pane")) model.togglePageSleep(row.cardTab);
          else model.toggleTileSleep(row.cardTab);
        }
        return;
      }
    }
    if (document.getElementById("fly")) return;
    if(e.key==="Escape" && editor.hasAttribute("data-start") && !gURLBar.view.isOpen &&
        document.getElementById("kivo-start")?.matches(".focus,.palette")){
      endEditing();
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.key==="Escape" && editor.matches(":focus-within") && !e.repeat && cancelBlank()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.key==="Alt" && !e.repeat && !panning() && dense()) prepareFrames(0);
    const binding=model.shortcut(e);
    const typing=e.target.closest?.("input,textarea,select,[contenteditable],[role=textbox]") ||
      document.querySelector("dialog[open],:popover-open") || editor.matches(":focus-within") || model.library?.expanded;
    if(e.code==="Space" && !e.altKey && !e.ctrlKey && !e.shiftKey && !typing &&
       !handButton.hidden && available() && !e.target.closest?.("button,a[href]") &&
       window.windowUtils.IMEStatus===0){
      if(!e.repeat)setHand(handTool,true);
    } else if(e.key==="Escape" && model.handActive()){
      setHand(false,false);
    } else if(["fitWorkspace","fitSelection","previousView","handTool"].includes(binding) &&
              available() && !typing){
      if(!e.repeat){
        if(binding==="handTool"){
          if(handButton.hidden)model.showLibraryCanvas();
          setHand(!handTool,false);
        } else if(binding==="previousView")previousView();
        else model[binding==="fitWorkspace"?"fitCanvas":"fitSelection"]();
      }
    } else if (binding==="sleep" && available() && !editor.matches(":focus-within")) {
      if (!e.repeat) model.togglePageSleep(model.hoveredCard());
    } else if (binding==="fit" && available() && !editor.matches(":focus-within")) {
      if (!e.repeat) model.toggleFit();
    } else if (focusedItem()?.maximized && e.key==="Escape") {
      focusItem(itemFocus.item,itemFocus.x,itemFocus.y,false);
    } else if ((canvas || wheelFocus?.maximized) && e.key==="Escape" && !editor.matches(":focus-within")) {
      align(gBrowser.selectedTab);
    } else if (Object.values(arrows).includes(binding)) move(binding);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },true);
  for (const name of ["TabSelect","TabOpen","TabClose","TabMove","TabShow","TabHide","TabPinned","TabUnpinned","SSTabRestored","SplitViewCreated","SplitViewRemoved"]) {
    gBrowser.tabContainer.addEventListener(name,schedule);
  }
  gBrowser.tabContainer.addEventListener("TabAttrModified",e=>{
    if (parked.has(e.target) && !previewKey(e.target)) discardParked(e.target);
    const item=panels.get(e.target);
    if (item) {
      if (item.frame && previewKey(e.target)!==item.frameKey) dropFrame(item);
      paintTitle(e.target,item);
    }
  });
  const progress={
    onLocationChange(browser,progress,request,uri,flags) {
      if (!progress?.isTopLevel) return;
      const t=gBrowser.getTabForBrowser(browser), item=panels.get(t);
      if (!(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) &&
          uri?.schemeIs("moz-extension")) revealExtension(t);
      discardParked(t);
      if (draft?.tab===t && !blankPage(t)) draft=null;
      if(t===gBrowser.selectedTab)schedule();
      if (item) {
        dropFrame(item);
        paintTitle(t,item);
        if (!panning()) prepareFrames();
      }
    }
  };
  gBrowser.addTabsProgressListener(progress);
  window.addEventListener("unload",()=>gBrowser.removeTabsProgressListener(progress),{once:true});
  new ResizeObserver(schedule).observe(deck);
  document.addEventListener("visibilitychange",()=>prepareFrames());
  window.addEventListener("CardFlowsChanged",schedule);
  document.addEventListener("fullscreenchange",schedule);
  schedule();
})();

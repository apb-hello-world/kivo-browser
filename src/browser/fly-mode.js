// Flows runs in the privileged Firefox window, never in page content.
(() => {
  const altName=Services.appinfo.OS==="Darwin"?"⌥ Option":"Alt";
  // Float and popup windows also host web pages, but skip the workspace UI.
  loadStyle("playback-notice");
  loadScripts("playback-notice");
  // Match Firefox SessionStore's popup test. An auth window can start
  // blank and navigate several times before reporting back to its opener.
  if (document.documentElement.hasAttribute("mini-window") ||
      document.documentElement.hasAttribute("popup-window") ||
      document.documentElement.hasAttribute("web-extension-popup-window")) return;
  const { PageThumbs } = ChromeUtils.importESModule("resource://gre/modules/PageThumbs.sys.mjs");
  const { PrivateBrowsingUtils: privacy } = ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
  function loadStyle(name) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "chrome://browser/content/" + name + ".css";
    document.documentElement.append(link);
  }

  // Script order is significant. Each module registers on CardFlows
  // before later modules consume its helpers in this browser window.
  function loadScripts(...names) {
    for (const name of names) {
      Services.scriptloader.loadSubScript("chrome://browser/content/" + name + ".js", window);
    }
  }

  loadStyle("fly-mode");
  loadStyle("card-groups");
  loadScripts("flows");
  const model = window.CardFlows;
  loadStyle("kivo-about");
  loadScripts("kivo-about","onboarding");

  loadStyle("notes");
  loadStyle("card-tools");
  loadScripts(
    "workspaces", "card-history", "settings-search", "card-settings",
    "fly-settings", "card-tools", "card-menu"
  );
  loadScripts("undo", "notes", "float", "peek", "close-card", "canvas-layout", "card-groups");
  loadStyle("new-tab");
  loadScripts("new-tab", "live-cards", "sleep", "card-diagnostics", "palette");
  loadStyle("card-settings");
  loadScripts("connections", "navigation", "extension-recovery");

  if (!privacy.isWindowPrivate(window)) {
    loadScripts(
      "kivo-storage", "files", "kivo-backup", "sync-options",
      "cloud-devices", "vault-backups", "cloud-account", "sync-review", "kivo-sync"
    );
    loadStyle("library");
    loadScripts("library");
    // Pairing uses the same request surface on every platform.
    loadStyle("mcp");
    if (Services.appinfo.OS === "WINNT") {
      loadScripts("mcp-tools", "mcp-sites", "mcp-pages", "mcp");
    }
  }
  model.buildSettings();
  model.initToolbar();
  let view = null;
  const cache = new Map();
  model.recentPreview=tab=>{
    const cached=cache.get(tab);
    return cached && cached.key===token(tab)?cached.canvas:null;
  };
  gBrowser.tabContainer.addEventListener("TabBrowserDiscarded",e=>cache.delete(e.target));
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const { el } = model;
  function token(tab) {
    if (privacy.isWindowPrivate(window) || tab.hasAttribute("pending") ||
        !Services.prefs.getBoolPref("browser.tabs.hoverPreview.showThumbnails", true)) return null;
    const b = tab.linkedBrowser;
    if (b?.hasAttribute("data-kivo-playback-notice") ||
        !b?.currentURI?.schemeIs("https") && !b?.currentURI?.schemeIs("http")) return null;
    return b.browsingContext?.currentWindowGlobal?.innerWindowId;
  }
  model.previewToken=token;
  // Keep a bounded set of previews in memory. Don't wake an unloaded page
  // or activate a hidden browser to obtain one.
  const resting=new Map();
  model.prepareSleepPreview=async tab=>{
    const key=token(tab);
    if (!key || !tab.linkedBrowser.hasLayers) return;
    const browser=tab.linkedBrowser;
    const height=Math.max(120,Math.min(800,Math.round(640*browser.clientHeight/Math.max(1,browser.clientWidth))));
    const old=cache.get(tab);
    if (old?.key===key && old.canvas.height===height && performance.now()-old.time<2500) return;
    await snapshot(tab,key,height);
  };
  model.rememberPreview=tab=>{
    const old=cache.get(tab);
    if (!old || old.key!==token(tab)) return;
    resting.set(tab,old.canvas);
    if (resting.size>12) resting.delete(resting.keys().next().value);
  };
  for (const event of ["SSTabRestoring","TabClose"]) {
    gBrowser.tabContainer.addEventListener(event,e=>resting.delete(e.target));
  }
  model.sleepArt=(tab,parent,compact=false)=>{
    const g=model.group(tab);
    const photo=resting.get(tab);
    if (photo && Services.prefs.getBoolPref("browser.tabs.hoverPreview.showThumbnails",true)) {
      const layer=el(parent, "canvas", null, "sleep-image");
      layer.width=photo.width;layer.height=photo.height;
      layer.getContext("2d").drawImage(photo,0,0);
    }
    const face=el(parent, "span", null, "sleep-face");
    const icon=el(face, "img");
    icon.alt="";
    icon.src=tab.getAttribute("image")||"chrome://global/skin/icons/defaultFavicon.svg";
    el(face, "strong", g?g.name+" · "+model.cardName(tab):model.cardName(tab));
    const uri=tab.linkedBrowser.currentURI;
    if (["http","https"].includes(uri.scheme)) {
      el(face, "small", uri.displayHostPort+(compact?"":uri.filePath.replace(/\/$/,"")));
    }
    el(face, "span", compact?"Sleeping":"Sleeping   ·   Click to wake");
  };
  async function snapshot(tab, key, height) {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = height;
    try {
      const ok = await PageThumbs.captureTabPreviewThumbnail(tab.linkedBrowser, canvas);
      if (!ok || !tab.isConnected || key !== token(tab)) return null;
      cache.delete(tab);
      cache.set(tab, { key, canvas, time:performance.now() });
      if (cache.size > 16) cache.delete(cache.keys().next().value);
      return canvas;
    } catch (error) {
      console.warn("Fly preview unavailable", error);
      return null;
    }
  }
  // Prepare only the foreground page during idle time. Never activate a hidden tab.
  let pending;
  function prepare() {
    clearTimeout(pending);
    pending = setTimeout(() => window.requestIdleCallback(() => {
      if (view || document.hidden || gBrowser.tabpanels.parentElement.hasAttribute("panning")) return;
      const tab = gBrowser.selectedTab;
      const key = token(tab);
      if (key) snapshot(tab, key, 420);
    }), 850);
  }
  gBrowser.tabContainer.addEventListener("TabSelect", prepare);
  gBrowser.tabContainer.addEventListener("TabAttrModified", e => {
    if (e.target === gBrowser.selectedTab && e.detail.changed.includes("busy")) prepare();
  });
  prepare();
  // Queue only visible tiles. The cache holds a small number of recent
  // previews and the overview releases offscreen canvas elements.
  async function capture(v) {
    if (v.busy || v.entering || v.closing) return;
    v.busy=true;
    while (view===v && !v.closing && v.queue.size) {
      const i=v.queue.has(v.index) ? v.index : v.queue.values().next().value;
      v.queue.delete(i);
      if (v.cards[i]?.closest('.flow[data-layout="Compact"]')) continue;
      const tab = v.tabs[i];
      const group=model.group(tab);
      if (group) {
        const images=[];
        for (const page of group.pages) {
          if (view!==v || v.closing || !v.visible.has(i)) break;
          const id=token(page);
          if (!id) continue;
          const cached=cache.get(page);
          const image=cached?.key===id && performance.now()-cached.time<2500 ?
            cached.canvas : await snapshot(page,id,360);
          if (image) {
            image.style.flexGrow=group.weights?.get(page)??1;
            images.push(image);
          }
        }
        if (view===v && !v.closing && v.tabs[i]===tab && v.visible.has(i) && images.length)
          v.cards[i].firstChild.replaceChildren(...images);
        continue;
      }
      const key = token(tab);
      if (!key) continue;
      const canvas = await snapshot(tab, key, Math.max(180, Math.min(540, Math.round(640 * v.aspect))));
      if (canvas && view === v && !v.closing && v.tabs[i]===tab && v.visible.has(i)) {
        const preview=v.cards[i].firstChild;
        const fresh=!preview.firstElementChild;
        preview.replaceChildren(canvas);
        if (fresh && !reduce.matches) canvas.animate({opacity:[0,1]},{duration:120});
      }
    }
    v.busy=false;
  }
  function highlight(v, i, reveal=true) {
    if (!v.cards[i]) return;
    const prior = v.cards[v.index];
    prior.setAttribute("aria-selected", "false");
    prior.closest(".flow").classList.remove("current");
    const card = v.cards[i];
    if(reveal && !v.filter && card.closest(".web-strip")?.hidden)
      card.closest(".flow").querySelector(".web-toggle").click();
    card.setAttribute("aria-selected", "true");
    card.closest(".flow").classList.add("current");
    v.index = i;
    if (reveal) card.scrollIntoView({block:"nearest",inline:"nearest"});
    if(!v.filter) v.root.setAttribute("aria-activedescendant", card.id);
    if (!v.filter) v.count.textContent = model.find(v.tabs[i]).name + "   ·   " + v.cards.length + " cards";
    if (reveal && i !== v.start && !reduce.matches) {
      card.animate([{transform:"scale(.97)"},{transform:"scale(1)"}], {duration:125});
    }
  }
  function fade(v, entering) {
    if (reduce.matches) return null;
    return v.root.animate({opacity:entering ? [0,1] : [1,0]},
      {duration:120,easing:"ease-out",fill:"forwards"});
  }
  function clear(v, restore) {
    if (view !== v) return;
    model.diagnostics?.event("fly-closed");
    document.querySelector("#fly-settings:popover-open")?.hidePopover();
    view = null;
    v.transition?.cancel();
    v.observer.disconnect();
    v.rowSizes?.disconnect();
    v.stopDrag?.(); v.root.remove();
    // The active page was fitted while the overview still hid its controls.
    model.refreshPageChrome();
    model.preparePan();
    if (restore) {
      if (v.previous?.isConnected) v.previous.focus();
      else gBrowser.selectedBrowser.focus();
    }
  }
  // A committed click zooms the live page up from the overview tile.
  function bridge(v,source,dest) {
    const deck=gBrowser.tabpanels;
    const rect=deck.getBoundingClientRect();
    const sx=source.x+source.width/2-rect.x, sy=source.y+source.height/2-rect.y;
    const dx=dest.x+dest.width/2-rect.x, dy=dest.y+dest.height/2-rect.y;
    const k=Math.min(.94,source.width/dest.width,source.height/dest.height);
    const timing={duration:240,easing:"cubic-bezier(.2,.68,.24,1)"};
    const transform=(x,y,z)=>"translate("+x+"px,"+y+"px) scale("+z+")";
    const deckAnim=deck.animate([
      {transformOrigin:"0 0",transform:transform(sx-k*dx,sy-k*dy,k)},
      {transformOrigin:"0 0",transform:"none"}
    ],timing);
    v.transition=deckAnim;
    const origin=sx+"px "+sy+"px";
    v.root.animate([
      {transformOrigin:origin,transform:"none",opacity:1},
      {transformOrigin:origin,transform:transform(dx-sx,dy-sy,1/k),opacity:0}
    ],{...timing,fill:"forwards"});
    return deckAnim;
  }
  // The overview grid and canvas have different spacing and aspect ratios.
  // Move the visible previews to their individual destinations over a stationary
  // live deck. Never expose a partially scaled deck or resize a webpage mid-fade.
  function revealCanvas(v,activate,done) {
    const deck=gBrowser.tabpanels, root=v.root;
    const bounds=root.getBoundingClientRect();
    const hovered=v.cards[v.index].firstChild.getBoundingClientRect();
    const pivot=(hovered.x+hovered.width/2-bounds.x)+"px "+(hovered.y+hovered.height/2-bounds.y)+"px";
    const lead=root.animate({transformOrigin:[pivot,pivot],transform:["none","scale(1.04)"]},
      {duration:160,easing:"ease-out",fill:"forwards"});
    // Give WebRender a frame to start the overview animation before Firefox
    // changes the selected browser and lays out the newly visible pages.
    let deadline;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if (view!==v) return;
      activate();
      deadline=performance.now()+190;
      requestAnimationFrame(()=>requestAnimationFrame(ready));
    }));
    function ready() {
      if (view!==v) return;
      const browsers=gBrowser.cardBrowsers??[];
      if (performance.now()<deadline && browsers.some(b=>!b.hasLayers)) {
        requestAnimationFrame(ready);
        return;
      }
      const moves=[];
      for (const card of v.cards) {
        const preview=card.firstChild;
        if (!preview.firstElementChild || !browsers.includes(card.tab.linkedBrowser)) continue;
        const a=preview.getBoundingClientRect();
        if (a.right<=bounds.left || a.left>=bounds.right || a.bottom<=bounds.top || a.top>=bounds.bottom) continue;
        const b=(model.group(card.tab)?document.getElementById(card.tab.linkedPanel):card.tab.linkedBrowser).getBoundingClientRect();
        if (a.width && a.height && b.width && b.height) moves.push({preview,a,b,active:card===v.cards[v.index]});
      }
      model.diagnostics?.event("previews-moving");
      lead.cancel();
      const timing={duration:185,easing:"cubic-bezier(.22,.68,.28,1)",fill:"forwards"};
      for (const {preview,a,b,active} of moves) {
        preview.parentElement.style.visibility="hidden";
        root.append(preview);
        Object.assign(preview.style,{position:"absolute",left:(a.x-bounds.x)+"px",top:(a.y-bounds.y)+"px",
          width:a.width+"px",height:a.height+"px",transformOrigin:"0 0",borderRadius:"8px",zIndex:active?"2":"1"});
        const transform="translate("+(b.x-a.x)+"px,"+(b.y-a.y)+"px) scale("+b.width/a.width+","+b.height/a.height+")";
        preview.animate({transform:["none",transform]},timing);
      }
      for (const child of [v.header,v.scene,root.querySelector("footer")]) {
        child.animate({opacity:[1,0]},{duration:90,fill:"forwards"});
      }
      v.transition=root.animate([{opacity:1},{offset:.32,opacity:1},{opacity:0}],
        {duration:timing.duration,fill:"forwards"});
      v.transition.finished.then(done,done);
    }
  }
  function close(commit,scroll=null) {
    const v = view;
    if (!v || v.closing) return;
    v.closing = true;
    model.diagnostics?.event(scroll?"fly-to-canvas":commit?"fly-select":"fly-cancel");
    v.observer.disconnect();
    v.queue.clear();
    if (commit && !scroll) model.leaveCanvas();
    const i = commit ? v.index : v.start;
    const tab = v.tabs[i];
    const source = v.cards[i].firstChild.getBoundingClientRect();
    const done = () => clear(v, true);
    const activate=()=>{
      // Keep sleeping previews asleep when a live card already hosts the canvas.
      // Ctrl+N starts on an unowned placeholder, so first activate the target.
      const keepCurrent = scroll && tab.hasAttribute("pending") && model.find(gBrowser.selectedTab);
      if (commit && !keepCurrent &&
          tab.isConnected && !tab.closing && tab !== gBrowser.selectedTab) {
        gBrowser.selectedTab = tab;
        v.previous = null;
      }
      if (commit && !scroll && tab===gBrowser.selectedTab) model.focusCard(tab,true);
      if (scroll) {
        model.zoomFromFly(scroll,tab,source);
        v.live=true;
        for (const event of v.extra??[]) model.continueZoom(event);
        v.extra=null;
      }
    };
    if (scroll && !reduce.matches) return revealCanvas(v,activate,done);
    activate();
    if (!commit || reduce.matches) {
      const anim = fade(v,false);
      if (anim) anim.finished.then(done,done);
      else done();
      return;
    }
    // Let the live layout settle before measuring. Scale the rendered browser
    // up from the tile, never the low-resolution thumbnail.
    const deadline = performance.now()+180;
    function reveal() {
      if (view !== v) return;
      if (tab !== gBrowser.selectedTab || !tab.isConnected) return done();
      const browser = tab.linkedBrowser;
      if (!browser.hasLayers && performance.now()<deadline) return requestAnimationFrame(reveal);
      const dest = (model.group(tab)?document.getElementById(tab.linkedPanel):browser).getBoundingClientRect();
      if (!dest.width || !dest.height) return done();
      const anim=bridge(v,source,dest);
      anim.finished.then(done,done);
    }
    requestAnimationFrame(()=>requestAnimationFrame(reveal));
  }
  function edit(v,flow,pair=null) {
    if (v.editor) v.editor.remove();
    const form=v.editor=el(v.header, "form", null, "flow-editor");
    const input=el(form, "input");
    input.placeholder=pair?"Split card name":"Flow name";
    if (pair) form.classList.add("group-editor");
    input.maxLength=60;
    input.required=true;
    input.setAttribute("aria-label",input.placeholder);
    input.value=pair?model.group(pair.target)?.name || "":flow?.name || "";
    el(form, "button", pair?"Create split card":flow?"Save":"Create", "action").type="submit";
    const dismiss=()=>{
      form.remove();
      v.editor=null;
      v.root.focus();
    };
    const cancel=el(form, "button", "Cancel", "action");
    cancel.type="button";
    cancel.onclick=dismiss;
    form.onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if (!name) return input.focus();
      if (pair) {
        dismiss();
        model.join(pair.source,pair.target,name);
        clear(v,false);
        open();
        if (view) highlight(view,view.tabs.indexOf(model.representative(pair.target)));
        return;
      }
      const item=flow || model.make(name);
      item.name=name;
      if (!flow) model.flows.push(item);
      dismiss();
      model.save();
      render(v,item);
      if (model.find(v.tabs[v.index])===item) highlight(v,v.index);
    };
    input.focus();
    input.select();
  }

  const foldedSections=new Set();
  function flowIcon(button,shape){
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 16 16");
    svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",shape);
    svg.append(path);
    button.replaceChildren(svg);
  }
  model.plusIcon=button=>flowIcon(button,"M3 8h10M8 3v10");
  function addContent(v,flow,kind){
    clear(v,false);
    if(kind==="Web pages") model.newCard(flow);
    else if(kind==="Notes") model.newNote(null,null,flow);
    else model.files.pick(false,null,null,flow);
  }
  function section(v,parent,flow,kind,count,content){
    const key=(flow?.id||model.activeSpace().id)+"/"+kind;
    const head=el(parent, "div", null, "section-head");
    const toggle=el(head, "button", kind+" · "+count, kind==="Web pages"?"web-toggle":"item-toggle");
    const add=el(head, "button", null, "section-add");
    model.plusIcon(add);
    add.setAttribute("aria-label",add.title=kind==="Files"?"Add file":kind==="Notes"?"New note":"New card");
    add.onclick=()=>addContent(v,flow,kind);
    function update(){
      content.hidden=!v.filter && foldedSections.has(key);
      toggle.disabled=!!v.filter;
      toggle.setAttribute("aria-expanded",String(!content.hidden));
    }
    toggle.onclick=()=>{
      if(content.hidden) foldedSections.delete(key);else foldedSections.add(key);
      update();
    };
    content.updateFold=update;
    update();
    parent.append(content);
  }
  function itemSections(v,parent,flow,items){
    for(const kind of ["Notes","Files"]){
      const list=items.filter(n=>!!n.asset===(kind==="Files"));
      if(!list.length) continue;
      const grid=el(parent, "div", null, "flow-items");
      section(v,parent,flow,kind,list.length,grid);
      for(const n of list){
        const b=el(grid, "button", null, "flow-item");
        b.item=n;
        b.setAttribute("aria-label",b.title=model.noteTitle(n));
        if(n.asset) model.files.picture(el(b, "span", null, "file-thumb"),n.asset);
        else el(b, "span", null, "paper-icon");
        el(b, "span", b.title, "item-title");
        b.onclick=()=>{if(!v.blockClick) model.jumpNote(n);};
        b.oncontextmenu=e=>{
          e.preventDefault();e.stopPropagation();
          model.canvasItems.chooseFlow(n);
        };
      }
    }
  }
  // Search the current workspace in place. Temporarily reveal folded rows
  // without changing their saved state or the order of their cards.
  function applyFilter(v) {
    const {query,kind}=v.filter || {query:"",kind:0};
    const matches=[];
    v.scene.toggleAttribute("data-filtered",!!v.filter);
    for (const line of v.scene.querySelectorAll(".flow")) {
      const start=matches.length;
      const all=!query || line.flow.name.toLowerCase().includes(query);
      for(const card of line.querySelectorAll(".tile,.flow-item")){
        const type=card.tab?1:card.item.asset?3:2;
        const show=(!kind || kind===type) && (all ||
          card.getAttribute("aria-label").toLowerCase().includes(query) ||
          (card.tab && model.members(card.tab).some(t=>
            model.cardName(t).toLowerCase().includes(query) ||
            t.linkedBrowser?.currentURI?.spec.toLowerCase().includes(query))));
        card.toggleAttribute("data-excluded",!show);
        if(show) matches.push(card);
      }
      line.toggleAttribute("data-excluded",!!v.filter && start===matches.length);
      line.classList.toggle("folded",!v.filter && !!line.flow.collapsed && !!line.querySelector(".tile,.flow-item"));
      for(const section of line.querySelectorAll(".web-strip,.flow-items")){
        section.updateFold?.();
        const empty=!!v.filter && !section.querySelector(":is(.tile,.flow-item):not([data-excluded])");
        section.toggleAttribute("data-excluded",empty);
        const head=section.previousElementSibling;
        if(head?.matches(".section-head"))head.toggleAttribute("data-excluded",empty);
      }
      line.webRow.onscroll();
    }
    v.results=v.filter?matches:null;
    if(v.filter){
      v.count.textContent=matches.length+" result"+(matches.length===1?"":"s");
      if(!matches.length) el(v.scene,"div","No matching cards, notes or files","no-results").setAttribute("role","status");
      v.root.removeAttribute("aria-activedescendant");
      v.resultIndex=0;
    }
  }
  model.filterOverview=(text,kind)=>{
    const v=view;
    if(!v || v.closing)return;
    const query=text.trim().toLowerCase();
    v.filter=query || kind?{query,kind}:null;
    v.scene.querySelector(".no-results")?.remove();
    applyFilter(v);
    v.scene.scrollTop=0;
    if(!v.filter)highlight(v,v.start,false);
  };
  model.openFlowResult=()=>view?.results?.[view.resultIndex]?.click();
  function render(v,focusRow) {
    const scroll=v.scene.scrollTop;
    const offsets=new Map([...v.scene.querySelectorAll(".flow")].map(n=>[n.flow,n.webRow.scrollLeft]));
    v.rowSizes??=new ResizeObserver(entries=>{
      for (const {target} of entries) target.onscroll?.();
    });
    v.rowSizes.disconnect();
    v.scene.replaceChildren();
    const groups=new Map();
    for(const n of model.noteBoxes()){
      const f=model.canvasItems.itemFlow(n);
      if(!groups.has(f)) groups.set(f,[]);
      groups.get(f).push(n);
    }
    for(const {flow,tabs} of model.rows()) {
      const items=groups.get(flow)||[];
      const line=el(v.scene, "div", null, "flow");
      line.flow=flow;
      line.classList.toggle("unassigned",!!flow.unassigned);
      line.dataset.layout=flow.layout||v.root.dataset.layout;
      model.styleFlow(line,flow);
      const label=el(line, "div", null, "label");
      const grip=el(label, "button", null, "flow-grip");
      flowIcon(grip,"M5 3h.1M11 3h.1M5 8h.1M11 8h.1M5 13h.1M11 13h.1");
      grip.title="Drag to reorder · "+altName+"+↑ / ↓";
      grip.setAttribute("aria-label","Move "+flow.name);
      const heading=el(label, "div", null, "flow-heading");
      const name=el(heading, "button", flow.name, "flow-name");
      name.title=flow.name+" · Click to rename · Drag to reorder";
      name.onclick=()=>{if (!v.blockClick) edit(v,flow);};
      if(flow.unassigned){
        grip.remove();
        name.disabled=true;
        name.title="This flow stays at the bottom of the workspace";
      }
      grip.onkeydown=e=>{
        if (!e.altKey || !["ArrowUp","ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const to=model.flows.indexOf(flow)+(e.key==="ArrowUp"?-1:1);
        if (!model.flows[to] || model.flows[to].unassigned) return;
        reorder(v,flow,to);
        v.scene.children[to].querySelector(".flow-grip").focus();
      };
      el(heading, "span", tabs.length+(tabs.length===1?" card":" cards"), "flow-count");
      if (tabs.length || items.length) {
        const fold=el(label, "button", null, "fold-flow");
        label.insertBefore(fold,heading);
        flowIcon(fold,"M3.5 6l4.5 4.5L12.5 6");
        fold.disabled=flow===model.current();
        fold.title=fold.disabled?"Select another flow to collapse this one":(flow.collapsed?"Expand ":"Collapse ")+flow.name;
        fold.setAttribute("aria-label",fold.title);
        fold.setAttribute("aria-expanded",String(!flow.collapsed));
        fold.onclick=()=>{
          if (tabs.includes(v.tabs[v.index])) highlight(v,v.start);
          model.fold(flow);
          render(v,flow);
          v.root.focus({preventScroll:true});
        };
      }
      const tools=el(label, "div", null, "flow-tools");
      model.flyGear(tools,flow).replaceChildren();
      const plus=el(tools, "button", null, "add-card");
      model.plusIcon(plus);
      plus.setAttribute("aria-label",plus.title="Add to "+flow.name);
      plus.onclick=()=>{
        const box=model.popup("add-flow-content",plus);
        model.styleFlow(box,flow);
        for(const [label,kind] of [["New web card","Web pages"],["New note","Notes"],["Add files…","Files"]])
          model.action(box,label,()=>{box.hidePopover();addContent(v,flow,kind);});
      };
      if (!flow.unassigned && !flow.tabs.length && !model.canvasItems.local().some(n=>n.flow===flow.id) && model.flows.length>1) {
        const remove=el(tools, "button", null, "delete-flow");
        flowIcon(remove,"M4 4l8 8M12 4l-8 8");
        remove.setAttribute("aria-label","Remove empty flow "+flow.name);
        remove.title="Remove empty flow";
        remove.onclick=()=>{
          const record=model.trackChange("Deleted empty flow",flow.name,[]);
          model.flows.splice(model.flows.indexOf(flow),1);
          record();
          model.save();
          render(v);
        };
      }
      const body=el(line, "div", null, "flow-body");
      const strip=el(body, "div", null, "web-strip");
      if(items.length){
        line.classList.add("has-items");
        if(tabs.length) section(v,body,flow,"Web pages",tabs.length,strip);
        else strip.hidden=true;
        itemSections(v,body,flow,items);
      }
      function arrow(side,direction) {
        const button=el(strip, "button", null, "row-arrow "+side);
        button.hidden=true;
        button.title="Scroll "+flow.name+" "+side;
        button.setAttribute("aria-label",button.title);
        button.onclick=()=>row.scrollBy({
          left:direction*row.clientWidth*.87,
          behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"
        });
        return button;
      }
      const left=arrow("left",-1), right=arrow("right",1);
      const row=line.webRow=el(strip, "div", null, "row");
      row.onscroll=()=>{
        const x=row.scrollLeft, max=row.scrollWidth-row.clientWidth;
        left.hidden=x<=1;
        right.hidden=max-x<=1;
      };
      v.rowSizes.observe(row);
      line.classList.toggle("folded",!!flow.collapsed && !!(tabs.length || items.length));
      for (const t of tabs) row.append(v.cards[v.tabs.indexOf(t)]);
      row.scrollLeft=offsets.get(flow)||0;
      line.classList.toggle("current",tabs.includes(v.tabs[v.index]));
    }
    if(v.filter)applyFilter(v);
    v.scene.scrollTop=scroll;
    if (focusRow) [...v.scene.children].find(n=>n.flow===focusRow)?.scrollIntoView({block:"nearest"});
  }

  function reorder(v,flow,to) {
    if(flow.unassigned) return;
    if(model.flows.at(-1)?.unassigned) to=Math.min(to,model.flows.length-2);
    const from=model.flows.indexOf(flow);
    if (from<0 || from===to) return;
    const record=model.trackChange("Reordered flow",flow.name,flow.tabs);
    model.flows.splice(from,1);
    model.flows.splice(to,0,flow);
    record();
    model.save();
    render(v,flow);
  }

  function wireDrag(v) {
    let drag=null, frame;
    const reset=()=>{
      if (!drag) return;
      if (drag.pan) {
        v.scene.classList.remove("panning");
        drag=null;
        return;
      }
      cancelAnimationFrame(frame);
      drag.ghost?.remove();
      drag.card.classList.remove("dragging");
      drag.line?.classList.remove("over","above","below");
      drag.before?.classList.remove("insert");
      drag.combine?.classList.remove("combine");
      drag=null;
    };
    v.stopDrag=reset;
    function track() {
      const {x,y,ghost,card}=drag;
      ghost.style.transform="translate("+(x+12)+"px,"+(y+12)+"px)";
      const bounds=v.scene.getBoundingClientRect();
      if (y<bounds.top+26) v.scene.scrollTop-=10;
      if (y>bounds.bottom-26) v.scene.scrollTop+=10;
      const line=document.elementFromPoint(x,y)?.closest("#fly .flow");
      drag.line?.classList.remove("over","above","below");
      drag.before?.classList.remove("insert");
      drag.combine?.classList.remove("combine");
      drag.combine=null;
      drag.line=line;
      drag.before=null;
      if (!line) return;
      if (drag.flow) {
        const rect=line.getBoundingClientRect();
        drag.after=!line.flow.unassigned && y>=rect.top+rect.height/2;
        line.classList.add(drag.after?"below":"above");
        return;
      }
      line.classList.add("over");
      if(card.item) return;
      const row=line.webRow;
      const b=row.getBoundingClientRect();
      if (x<b.left+28) row.scrollLeft-=12;
      if (x>b.right-28) row.scrollLeft+=12;
      const tile=document.elementFromPoint(x,y)?.closest(".tile");
      if (tile && tile!==card && tile.tab && !line.flow.collapsed) {
        const rect=tile.getBoundingClientRect();
        const u=(x-rect.left)/rect.width;
        if (u>.27 && u<.73) {
          drag.combine=tile;
          tile.classList.add("combine");
          return;
        }
      }
      drag.before=[...row.children].find(n=>{
        const rect=n.getBoundingClientRect();
        return n!==card && (y<rect.top || (y<=rect.bottom && x<rect.left+rect.width/2));
      });
      drag.before?.classList.add("insert");
    }
    function tick() {
      if (!drag?.ghost) return;
      track();
      frame=requestAnimationFrame(tick);
    }
    v.scene.onpointerdown=e=>{
      if (e.altKey && !e.button && !e.ctrlKey && !e.shiftKey && !v.editor && !v.closing) {
        const row=e.target.closest(".row");
        if (!row) return;
        drag={pan:true,x:e.clientX,row,left:row.scrollLeft};
        v.scene.setPointerCapture(e.pointerId);
        v.scene.classList.add("panning");
        e.preventDefault();
        return;
      }
      const card=e.target.closest(".tile,.flow-grip,.flow-name:enabled,.flow-item");
      if (!card || e.button!==0 || v.closing || v.editor) return;
      drag={card,flow:card.tab||card.item?null:card.closest(".flow").flow,x:e.clientX,y:e.clientY};
      card.setPointerCapture(e.pointerId);
    };
    v.scene.onpointermove=e=>{
      if (!drag) return;
      if (drag.pan) {
        drag.row.scrollLeft=drag.left+drag.x-e.clientX;
        return;
      }
      if (!drag.ghost) {
        if (Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6) return;
        drag.ghost=el(v.root, "div", drag.flow?.name || drag.card.getAttribute("aria-label"), "drag-ghost");
        drag.card.classList.add("dragging");
        tick();
      }
      drag.x=e.clientX;
      drag.y=e.clientY;
    };
    v.scene.onpointerup=e=>{
      if (!drag?.ghost) return reset();
      drag.x=e.clientX;
      drag.y=e.clientY;
      track();
      const {card,line,before,flow,after,combine}=drag;
      v.blockClick=true;
      setTimeout(()=>{v.blockClick=false;},0);
      reset();
      if (!line) return;
      if(card.item) return model.canvasItems.assign(card.item,line.flow||null);
      if (combine) return edit(v,null,{source:card.tab,target:combine.tab});
      if (flow) {
        const slot=model.flows.indexOf(line.flow)+Number(after);
        reorder(v,flow,slot-Number(model.flows.indexOf(flow)<slot));
        v.root.focus({preventScroll:true});
        return;
      }
      line.flow.collapsed=false;
      const source=model.find(card.tab);
      const record=model.trackChange(source===line.flow?"Reordered card":"Moved card",source.name+" to "+line.flow.name,model.members(card.tab));
      model.insert(card.tab,line.flow,before?.tab);
      record();
      render(v);
      highlight(v,v.tabs.indexOf(card.tab));
      v.root.focus({preventScroll:true});
      v.column=null;
    };
    v.scene.onpointercancel=reset;
    v.scene.onlostpointercapture=reset;
  }
  function tileLabel(tab) {
    const g=model.group(tab),pages=model.members(tab);
    const count=pages.filter(t=>t.hasAttribute("pending")).length;
    const suffix=!count?"":count===pages.length?" · Sleeping":" · "+count+" sleeping";
    return (g?g.name+" · "+pages.length+" pages":model.cardName(tab))+suffix;
  }
  function setTileTitle(title,label,tab) {
    const asleep=model.members(tab).every(t=>t.hasAttribute("pending"));
    const suffix=" · Sleeping";
    title.textContent=asleep?label.slice(0,-suffix.length):label;
    if (asleep) el(title, "span", suffix, "sleep-suffix");
  }
  function populateTiles(v,fromCanvas,existing=new Map()) {
    const {tabs,start}=v;
    v.cards=[];
    for (const [i,tab] of tabs.entries()) {
      const old=existing.get(tab);
      if (old && old.getAttribute("aria-label")===tileLabel(tab)) {
        model.decorateLinks(old,tab);
        old.id="fly-card-"+i;
        old.tileIndex=i;
        old.setAttribute("aria-selected","false");
        const bar=old.querySelector(".bar");
        bar.querySelector(".dot")?.remove();
        if (i===start) bar.prepend(el(bar, "span", null, "dot"));
        v.cards.push(old);
        continue;
      }
      const card=document.createElement("button");
      card.className="tile";
      const group=model.group(tab);
      const label=tileLabel(tab);
      card.classList.toggle("grouped",!!group);
      card.tab=tab;
      card.id="fly-card-"+i;
      card.tabIndex=-1;
      card.setAttribute("role","option");
      card.setAttribute("aria-label",label);
      card.tileIndex=i;
      const preview=el(card, "div", label, "preview");
      if (model.members(tab).every(t=>t.hasAttribute("pending"))) {
        preview.replaceChildren();
        preview.classList.add("asleep");
        model.sleepArt(tab,preview,true);
      }
      const prior=cache.get(tab);
      if (fromCanvas && prior && !preview.classList.contains("asleep") && prior.key===token(tab)) preview.replaceChildren(prior.canvas);
      const bar=el(card, "span", null, "bar");
      const icon=el(bar, "img", null, "site-icon");
      icon.alt="";
      icon.src=tab.getAttribute("image")||"chrome://global/skin/icons/defaultFavicon.svg";
      if (i===start) el(bar, "span", null, "dot");
      setTileTitle(el(bar, "span", null, "title"),label,tab);
      model.decorateLinks(card,tab);
      card.onclick=()=>{if (!v.closing && !v.blockClick && !v.editor) {highlight(v,card.tileIndex);close(true);}};
      v.cards.push(card);
    }
  }
  model.layoutOverview=()=>{
    if (!view) return;
    render(view);
    for (const i of view.visible) view.queue.add(i);
    capture(view);
    model.overviewResized();
  };
  model.refreshOverview=()=>{
    const v=view;
    if (!v || v.closing) return;
    const tabs=model.rows().flatMap(r=>r.tabs);
    if (!tabs.length) {clear(v,false);return;}
    const start=Math.max(0,tabs.indexOf(gBrowser.selectedTab));
    const previous=v.tabs[v.index];
    const existing=new Map(v.cards.map(card=>[card.tab,card]));
    v.stopDrag();
    v.observer.disconnect();
    v.queue.clear();
    v.visible.clear();
    v.tabs=tabs;
    v.start=start;
    v.previous=null;
    v.index=tabs.includes(previous)?tabs.indexOf(previous):Math.min(v.index,tabs.length-1);
    if (model.find(tabs[v.index]).collapsed) v.index=start;
    populateTiles(v,true,existing);
    render(v);
    highlight(v,v.index,false);
    for (const card of v.cards) v.observer.observe(card);
    if(!document.activeElement?.closest("#kivo-flows-tools")) v.root.focus({preventScroll:true});
  };
  function open(fromCanvas=false) {
    if (view || document.fullscreenElement) return;
    model.library?.minimize();
    model.diagnostics?.event(fromCanvas?"canvas-to-fly":"fly-open");
    const tabs = model.rows().flatMap(r=>r.tabs);
    if (!tabs.length) return;
    model.files?.pauseCanvas();
    const start = Math.max(0,tabs.indexOf(gBrowser.selectedTab));
    const previous = document.activeElement;
    const deck = gBrowser.tabpanels;
    const root = el(deck.parentElement, "section");
    root.id = "fly";
    model.applyOverviewStyle(root);
    root.addEventListener("wheel",e=>{
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || v.editor) return;
      const item=e.target.closest(".flow-item")?.item;
      if(item && e.deltaY<0){
        e.preventDefault();
        model.jumpNote(item);
        return;
      }
      // Continue scrolling down the overview without releasing Alt.
      // The labels and gaps also allow upward scrolling without entering a card.
      if (!v.closing && (e.deltaY>=0 || !e.target.closest(".tile"))) {
        if (!e.deltaY) return;
        e.preventDefault();
        v.scene.scrollTop+=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?v.scene.clientHeight:1);
        return;
      }
      e.preventDefault();
      if (e.deltaY>=0 || v.blockClick) return;
      if (v.closing) {
        if (v.zooming) {
          // A second wheel tick takes over from the animation. Its target is
          // already in the live canvas coordinate system.
          if (!v.live) (v.extra??=[]).push(e);
          else {
            if (v.transition) v.transition.playbackRate=3;
            model.continueZoom(e);
          }
        }
        return;
      }
      v.zooming=true;
      const tile=document.elementFromPoint(e.clientX,e.clientY)?.closest(".tile");
      if (tile && v.cards.includes(tile)) v.index=tile.tileIndex;
      v.transition?.cancel();
      v.transition=null;
      for (const anim of root.getAnimations()) anim.cancel();
      close(true,e);
    },{passive:false,capture:true});
    root.tabIndex = -1;
    root.setAttribute("role","dialog");
    root.setAttribute("aria-label","Flows");
    const header = el(root, "header");
    el(header, "strong", "Flows");
    const create=el(header, "button", "+ New flow", "action new-flow");
    model.flyGear(header);
    el(header, "button", "Card history", "action card-history").onclick=()=>model.openHistory();
    const count = el(header, "span", null, "count");
    const scene = el(root, "div", null, "scene");
    const v = view = {root,header,scene,count,previous,tabs,start,index:start,cards:[],queue:new Set(),visible:new Set()};
    model.refreshPageChrome();
    create.onclick=()=>edit(v);
    populateTiles(v,fromCanvas);
    render(v);
    wireDrag(v);
    const footer = el(root, "footer");
    for (const [keys,action] of [["W A S D  /  ← ↑ ↓ →","Move"],["Drag","Arrange cards"],[altName+"+drag","Scroll row"],["Enter","Open"],["Esc","Cancel"]]) {
      const item = el(footer, "span");
      el(item, "kbd", keys);
      item.append(action);
    }
    root.focus();
    highlight(v,start);
    const p = v.cards[start].firstChild.getBoundingClientRect();
    v.aspect = p.height / Math.max(1,p.width);
    // Leave the live deck at its final scale throughout entry. A reversed
    // deck animation used to snap back as it finished and exposed empty edges.
    if (fromCanvas && !reduce.matches) {
      v.entering=true;
      const tile=v.cards[start].firstChild.getBoundingClientRect();
      const bounds=root.getBoundingClientRect();
      const pivot=(tile.x+tile.width/2-bounds.x)+"px "+(tile.y+tile.height/2-bounds.y)+"px";
      root.style.transformOrigin=pivot;
      const anim=v.transition=root.animate([
        {opacity:0,transform:"scale(1.075)"},
        {opacity:1,transform:"none"}
      ],{duration:185,easing:"cubic-bezier(.22,.68,.28,1)"});
      const resume=()=>{
        if (view!==v || v.closing) return;
        v.entering=false;
        model.diagnostics?.event("fly-ready");
        capture(v);
      };
      anim.finished.then(resume,resume);
    } else fade(v,true);
    v.observer=new IntersectionObserver(entries=>{
      if (view!==v || v.closing) return;
      for (const {target:card,isIntersecting} of entries) {
        const i=card.tileIndex;
        if (v.cards[i]!==card) continue;
        if (isIntersecting) {
          v.visible.add(i);
          const cached=cache.get(card.tab);
          if (!model.group(card.tab) && cached && cached.key===token(card.tab)) {
            if (card.firstChild.firstChild!==cached.canvas) card.firstChild.replaceChildren(cached.canvas);
            if (performance.now()-cached.time<2500) continue;
          }
          v.queue.add(i);
        } else {
          v.visible.delete(i);
          v.queue.delete(i);
          if (!card.firstChild.classList.contains("asleep")) card.firstChild.textContent=model.cardName(card.tab);
        }
      }
      capture(v);
    },{root:scene});
    for (const card of v.cards) v.observer.observe(card);
  }
  // Firefox needs a selected live tab. Switching it for sleep should not
  // rebuild the overview or change the tile under the pointer.
  model.syncSleepSelection=()=>{
    const v=view;
    if (!v || v.closing) return;
    const selected=gBrowser.selectedTab;
    v.previous=null;
    for (const [i,card] of v.cards.entries()) {
      card.tab=v.tabs[i]=model.representative(card.tab);
      if (card.tab===selected) v.start=i;
      const bar=card.querySelector(".bar");
      bar.querySelector(".dot")?.remove();
      if (card.tab===selected) bar.prepend(el(bar, "span", null, "dot"));
      const fold=card.closest(".flow")?.querySelector(".fold-flow");
      if (fold) {
        const flow=model.find(card.tab);
        fold.disabled=flow===model.current();
        fold.title=fold.disabled?"Select another flow to collapse this one":(flow.collapsed?"Expand ":"Collapse ")+flow.name;
        fold.setAttribute("aria-label",fold.title);
      }
    }
    v.root.focus({preventScroll:true});
  };
  for (const name of ["TabBrowserDiscarded","SSTabRestoring","SSTabRestored"]) {
    gBrowser.tabContainer.addEventListener(name,e=>{
      const v=view, tab=e.target;
      if (!v || v.closing) return;
      const i=v.tabs.indexOf(model.representative(tab));
      if (i<0) return;
      const card=v.cards[i], preview=card.firstChild;
      const pages=model.members(tab);
      const sleeping=pages.filter(p=>p.hasAttribute("pending"));
      const label=tileLabel(card.tab);
      setTileTitle(card.querySelector(".title"),label,card.tab);
      card.setAttribute("aria-label",label);
      preview.classList.toggle("asleep",sleeping.length===pages.length);
      preview.replaceChildren();
      if (sleeping.length===pages.length) model.sleepArt(card.tab,preview,true);
      else {
        preview.textContent=label;
        if (v.visible.has(i)) {v.queue.add(i);capture(v);}
      }
    });
  }
  model.closeOverview=({selectFallback=false}={})=>{
    if (!view) return;
    // Only activate a tile when switching away from a new window's blank
    // placeholder. Otherwise retain the current page and canvas position.
    const fallback=selectFallback && !model.find(gBrowser.selectedTab) && view.tabs[view.index];
    clear(view,false);
    if (fallback?.isConnected && !fallback.closing) gBrowser.selectedTab=fallback;
  };
  model.canCloseHovered=()=>!view || !(view.closing || view.editor || view.blockClick);
  model.openOverview=open;
  model.picker.onclick=()=>view?close(false):open();
  window.addEventListener("keydown", event => {
    // The overview stays mounted behind settings. Never consume modal input.
    if (document.querySelector("dialog:modal, #card-options:popover-open")) return;
    if (model.library?.expanded || document.getElementById("library-form") || event.isComposing || event.metaKey || document.querySelector("#pinned-cards:popover-open,.card-popup:popover-open,#close-card[open],#item-destination[open]") || event.target.closest?.("#pins-sidebar")) return;
    const key = event.key.toLowerCase();
    const binding=model.shortcut(event);
    const quick=binding==="fly" || binding==="alternate";
    if (view && !quick && key!=="tab" && event.target.closest?.("#kivo-context,#urlbar-container,#kivo-view")) return;
    if (view && !view.editor && !view.closing && binding==="sleep") {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) {
        const t=model.hoveredCard();
        if (view.tabs.includes(t)) model.toggleTileSleep(t);
      }
      return;
    }
    if (!quick && (event.ctrlKey || event.altKey)) return;
    if (!view && !quick) return;
    if (view?.editor) {
      if (key==="escape") {
        event.preventDefault();
        view.editor.lastChild.click();
      }
      return;
    }
    if (view && !quick && key==="tab") {
      event.preventDefault();
      event.stopImmediatePropagation();
      const controls=[view.root,...[...document.querySelectorAll("#kivo-context :is(input,select,button),#kivo-view button,#fly button:enabled:not(.tile):not([hidden])")].filter(b=>b.getClientRects().length)];
      const i=controls.indexOf(document.activeElement);
      controls[(i+(event.shiftKey?-1:1)+controls.length)%controls.length].focus();
      return;
    }
    if (view && !quick && (key==="enter" || key===" ") &&
        view.root.contains(event.target) && event.target.matches?.("button:not(.tile)")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (quick) {
      if (!event.repeat) view ? close(false) : open();
      return;
    }
    const v = view;
    if (v.closing) return;
    if (key === "escape") {
      if(v.filter) return model.resetOverviewSearch();
      return close(false);
    }
    if(v.results){
      if(key==="enter" || key===" ")return model.openFlowResult();
      const step={arrowright:1,arrowdown:1,arrowleft:-1,arrowup:-1,d:1,s:1,a:-1,w:-1}[key];
      if(step && v.results.length){
        v.resultIndex=(v.resultIndex+step+v.results.length)%v.results.length;
        v.results[v.resultIndex].focus();
      }
      return;
    }
    if (key === "enter" || key === " ") return close(true);
    const direction={a:"left",arrowleft:"left",d:"right",arrowright:"right",w:"up",arrowup:"up",s:"down",arrowdown:"down"}[key];
    if (!direction) return;
    const t=v.tabs[v.index];
    if (direction==="up" || direction==="down") v.column??=model.rows().find(r=>r.tabs.includes(t)).tabs.indexOf(t);
    else v.column=null;
    const card=v.cards[v.index], row=card.parentElement;
    if (row.parentElement.dataset.layout!=="Rows" && ["up","down"].includes(direction)) {
      const siblings=[...row.children];
      const columns=siblings.filter(n=>n.offsetTop===siblings[0].offsetTop).length;
      const i=siblings.indexOf(card);
      const adjacent=i+(direction==="up"?-columns:columns);
      if (siblings[adjacent]) return highlight(v,siblings[adjacent].tileIndex);
    }
    const next=model.neighbor(t,direction,v.column);
    if (next) {v.root.focus({preventScroll:true});highlight(v,v.tabs.indexOf(next));}
  }, true);
  const cancel = () => { if (view) clear(view,false); };
  model.overviewResized=()=>{
    const v=view;
    if (!v || v.closing || v.resizeFrame) return;
    v.resizeFrame=requestAnimationFrame(()=>{
      v.resizeFrame=null;
      if (view!==v || v.closing) return;
      const tile=v.cards[v.index];
      const rect=tile.firstChild.getBoundingClientRect();
      if (rect.width) v.aspect=rect.height/rect.width;
      if (!v.editor) tile.scrollIntoView({block:"nearest",inline:"nearest"});
    });
  };
  window.addEventListener("resize",model.overviewResized);
  for (const name of ["TabClose","TabSelect","TabOpen","TabMove"]) {
    gBrowser.tabContainer.addEventListener(name, e => {
      if (name==="TabSelect" && model.changingSleepSelection) return;
      if (name === "TabClose") cache.delete(e.target);
      if (!model.keepingView && !view?.closing) cancel();
    });
  }
})();


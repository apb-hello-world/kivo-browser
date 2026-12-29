// Search only the owning Firefox window. No page is activated while filtering.
(() => {
  const m=window.CardFlows;
  const {el,action}=m;
  const privateWindow=PrivateBrowsingUtils.isWindowPrivate(window);
  const sheet=el(document.documentElement,"link");
  sheet.rel="stylesheet";
  sheet.href="chrome://browser/content/palette.css";
  const box=el(document.documentElement,"div",null,"card-popup");
  box.id="card-palette";
  box.setAttribute("popover","auto");
  box.setAttribute("role","dialog");
  box.setAttribute("aria-label","Search and commands");
  const header=el(box,"div",null,"palette-input");
  const input=el(header,"input");
  input.id="palette-query";
  input.placeholder="Find a card or type > for commands";
  input.autocomplete="off";
  input.spellcheck=false;
  input.setAttribute("aria-label","Search cards and commands");
  input.setAttribute("role","combobox");
  input.setAttribute("aria-autocomplete","list");
  input.setAttribute("aria-controls","palette-results");
  input.setAttribute("aria-expanded","true");
  action(header,"Esc",()=>dismiss(true),"palette-escape").title="Dismiss";
  const filters=el(box,"div",null,"palette-filters");
  const normalScopes=["All","Cards","Commands"];
  if (!privateWindow) normalScopes.push("Library");
  let scopes,canvasSpace,canvasItems;
  function configure(canvas){
    scopes=canvas?["All","Cards","Groups","Notes","Files"]:normalScopes;
    filters.replaceChildren();
    for (const name of scopes) action(filters,name,()=>{
      scope=name;
      if (!canvas && name!=="Commands") input.value=input.value.replace(/^\s*>\s*/,"");
      input.focus();
      refresh();
    });
    box.toggleAttribute("data-canvas",canvas);
    box.setAttribute("aria-label",canvas?"Find on Canvas":"Search and commands");
    input.placeholder=canvas?"Find on Canvas":"Find a card or type > for commands";
    input.setAttribute("aria-label",canvas?"Find on Canvas":"Search cards and commands");
    hints.textContent=canvas?"↑ ↓  Navigate     Enter  Zoom to result":"Tab / Shift+Tab  Filter     ↑ ↓  Navigate     Enter  Open";
  }
  const list=el(box,"div");
  list.id="palette-results";
  list.setAttribute("role","listbox");
  // Long result sets have a fixed two-line row. Reserve the full scrollbar
  // range while keeping the active option mounted for assistive technology.
  const rowHeight=62,overscan=8;
  let track=null;
  const rows=new Map();
  const footer=el(box,"div",null,"palette-footer");
  const count=el(footer,"span");
  count.setAttribute("role","status");
  const hints=el(footer,"span");
  let scope,entries=[],selected=0,timer,revision=0,prior,invoker,navigated=false;
  const open=()=>box.matches(":popover-open");
  const normalize=s=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
  function dismiss(restore) {
    if (!open()) return;
    box.hidePopover();
    if (restore && prior?.isConnected) prior.focus({preventScroll:true});
  }
  box.addEventListener("beforetoggle",event=>{
    if (event.newState==="closed") {
      m.diagnostics?.event("palette-close");
      clearTimeout(timer);
      revision++;
      entries=[];
      rows.clear();
      track=null;
      input.value="";
      list.replaceChildren();
      invoker=canvasSpace=canvasItems=null;
    }
  });
  function show(anchor=null) {
    if (open()) {
      if(!!canvasSpace===!!anchor){input.focus();input.select();return;}
      dismiss(false);
    }
    if (!m.ready || document.fullscreenElement || gBrowser.tabpanels.querySelector("browser[tabDialogShowing]")) return;
    gURLBar.view.close();
    prior=anchor||document.activeElement;
    invoker=gBrowser.selectedTab;
    scope="All";
    configure(!!anchor);
    if(anchor){
      canvasSpace=m.activeSpace();
      canvasItems=canvasResults();
    }
    m.diagnostics?.event("palette-open");
    box.showPopover();
    if(anchor){
      if(anchor.id==="kivo-canvas-find"){
        anchor.setAttribute("aria-expanded","true");
        box.addEventListener("beforetoggle",()=>anchor.setAttribute("aria-expanded","false"),{once:true});
      }
      m.placePopup(box,anchor,{fitSide:true});
    }
    input.focus();
    refresh();
  }
  m.openPalette=()=>show();
  m.findOnCanvas=anchor=>show(anchor);
  window.addEventListener("CardFlowsChanged",()=>{
    if(canvasSpace && canvasSpace!==m.activeSpace())dismiss(false);
  });
  window.addEventListener("keydown",e=>{
    if (m.shortcut(e)!=="search") return;
    e.preventDefault();e.stopImmediatePropagation();
    if (!e.repeat) show();
  },true);
  function jump(t) {
    if (!t.isConnected || t.closing || !m.find(t)) return;
    // TabSelect enters the owning workspace, expands the flow and picks
    // the actual group member. Align after its saved camera is restored.
    gBrowser.selectedTab=t;
    m.focusCard(t,true);
  }
  function commands() {
    const t=invoker;
    const fitted=gBrowser.tabpanels.hasAttribute("data-maximized");
    return [
      ...(m.library?[["Open Library","Ctrl+B",()=>m.library.open("Bookmarks"),"bookmarks downloads read later saved flows collections"]]:[]),
      ["New note","Markdown",()=>m.newNote(),"create write canvas notes"],
      ["New card",m.keyLabel("create"),()=>m.newCard(),"tab create"],
      ["Show pinned cards",m.keyLabel("pins"),m.navigationActions.pins,"pins favorites grid"],
      ["Toggle Cards sidebar",m.keyLabel("sidebar"),m.navigationActions.sidebar,"edge navigation"],
      ["Last active card",m.keyLabel("previous"),m.navigationActions.previous,"previous switch back"],
      ["Recent cards",m.keyLabel("recent"),m.navigationActions.recent,"switcher history"],
      ["Open Flows",m.keyLabel("fly"),()=>m.openOverview(),"overview grid fly mode"],
      [fitted?"Restore card size":"Fit card to window",m.keyLabel("fit"),()=>m.toggleFit(),"maximize fullscreen"],
      ["Align selected card","100%",()=>m.focusCard(t),"focus zoom"],
      [m.isPinned(t)?"Unpin card":"Pin card","",()=>m.togglePin(t),"favorite"],
      ...(document.documentElement.getAttribute("kivo-context")==="canvas"?
        [["Find on Canvas","Current workspace",()=>{
          const find=document.getElementById("kivo-canvas-find");
          show(find?.clientWidth?find:document.getElementById("kivo-context"));
        },"search locate jump"]]:[]),
      ["Auto-organize canvas","Arrange by flow",m.organize,"tidy grid layout reset"],
      ["Zoom to fit workspace","Show all visible cards",m.fitCanvas,"canvas zoom out"],
      ...(m.canUndoCanvas()?[["Undo last layout change","Canvas",m.undoCanvas,"restore positions"]]:[]),
      ["Card history","Review moves and closed pages",()=>m.openHistory(),"undo redo recover restore deleted flow workspace"],
      ["Manage workspaces","",()=>document.getElementById("workspace-switch").click(),"switch flow container"],
      ["Kivo settings","",()=>document.getElementById("card-settings").click(),"preferences options"],
      ["Sleep inactive cards",m.keepPinnedAwake()?"Keep visible and pinned cards awake":"Keep visible cards awake",()=>m.sleepInactive(true),"memory unload discard"],
      ["Performance diagnostics",m.keyLabel("diagnostics"),()=>m.openDiagnostics(),"record fps"],
      ["Spotify diagnostics","Playback",()=>m.openSpotifyDiagnostics(),"audio network drm widevine"],
      ["Firefox settings","",()=>window.openPreferences(),"preferences"]
    ].map(([title,detail,run,aliases])=>({title,detail,run,aliases,kind:"Command"}));
  }
  function cards() {
    const results=[];
    for (const space of m.spaces) for (const flow of space.flows) for (const t of flow.tabs) {
      if (!t.isConnected || t.closing) continue;
      const group=m.group(t);
      if (group?.active===t) {
        results.push({title:group.name,kind:"Split card",tab:t,
          detail:[space.name,flow.name,group.pages.length+" pages"].join("  /  "),
          aliases:"group split card",run:()=>jump(group.active)});
      }
      const uri=t.linkedBrowser?.currentURI;
      const address=uri && ["http","https"].includes(uri.scheme)?uri.displaySpec:"";
      const site=address?uri.displayHostPort+uri.filePath.replace(/\/$/,""):"";
      const detail=[space.name,flow.name,group?.name,m.context(t)?m.contextName(m.context(t)):null].filter(Boolean).join("  /  ");
      results.push({title:m.cardName(t)||address||"New card",address,site,detail,kind:"Card",tab:t,
        pin:m.isPinned(t),run:()=>jump(t)});
    }
    return results;
  }
  // Snapshot only searchable canvas metadata while open. Resolve positions
  // afresh on activation so a sync or a resize cannot leave stale coordinates.
  function canvasResults(){
    const results=[],groups=new Set();
    const pins=m.workspacePins();
    if(pins.length)results.push({title:"Pinned",kind:"Group",icon:"pin",target:canvasSpace,
      detail:pins.length+(pins.length===1?" shortcut":" shortcuts"),bucket:"Groups"});
    function location(target,flow){
      const group=m.cardGroups.groupOf(target);
      if(group && !groups.has(group)){
        groups.add(group);
        results.push({title:group.name,kind:"Group",icon:"folder",target:group,bucket:"Groups",
          detail:flow.name+(group.fold?"  /  Folded":""),color:group.color});
      }
      const pinned=target.localName && m.cardGroups.pinHidden(target);
      return {detail:[flow?.name,pinned?"Pinned":group?.name].filter(Boolean).join("  /  "),
        color:group?.color || (flow && m.flowAccent(flow))};
    }
    for(const {t} of m.board()){
      const where=location(t,m.find(t));
      const split=m.group(t);
      if(split)results.push({...where,title:split.name,kind:"Split card",target:t,bucket:"Cards"});
      for(const tab of m.members(t)){
        const uri=tab.linkedBrowser?.currentURI;
        const address=uri && ["http","https"].includes(uri.scheme)?uri.displaySpec:"";
        results.push({...where,kind:"Card",bucket:"Cards",tab,target:tab,address,
          site:address?uri.displayHostPort+uri.filePath.replace(/\/$/,""):"",
          title:m.cardName(tab)||address||"New card",pin:m.isPinned(tab)});
      }
    }
    for(const n of m.noteBoxes()){
      results.push({...location(n,m.canvasItems.itemFlow(n)),title:m.noteTitle(n),target:n,
        kind:n.asset?"File":"Note",bucket:n.asset?"Files":"Notes",icon:n.asset?"download":"note",
        aliases:normalize(n.asset?.name||n.body||"")});
    }
    return results;
  }
  function matches(items,q) {
    const words=q.split(/\s+/);
    for (const item of items) {
      const title=normalize(item.title);
      const url=normalize(item.address||"");
      const text=[title,url,normalize(item.detail),item.aliases].join(" ");
      item.score=!words.every(word=>text.includes(word))?-1:!q?0:
        title===q?100:title.startsWith(q)?80:title.includes(q)?60:url.includes(q)?40:20;
    }
    return items.filter(r=>r.score>=0).sort((a,b)=>b.score-a.score ||
      (b.tab?.lastAccessed||0)-(a.tab?.lastAccessed||0));
  }
  function visit(spec,postData,context) {
    const uri=Services.io.newURI(spec);
    if (!["https","http"].includes(uri.scheme)) return;
    const options={postData};
    m.prepareNewCard(options);
    const override=context!==undefined&&context!==options.userContextId;
    if(override)options.userContextId=context;
    const t=gBrowser.addWebTab(uri.spec,options);
    if(override)m.setExplicitContext(t,true);
    gBrowser.selectedTab=t;
    t.linkedBrowser.focus();
  }
  async function searchWeb(query) {
    const {SearchService}=ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
    const engine=await (privateWindow?SearchService.getDefaultPrivate():SearchService.getDefault());
    const submission=engine?.getSubmission(query,null,"urlbar");
    if (!submission) throw new Error("Search engine unavailable");
    visit(submission.uri.spec,submission.postData);
  }
  async function library(query,context) {
    if(context){
      const {searchContainer}=ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs");
      return (await searchContainer(context,query)).map(({title,url,bookmarked})=>({
        address:url,title,detail:url,kind:bookmarked?"Bookmark":"History",run:()=>visit(url,null,context)
      }));
    }
    const {PlacesUtils}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
    const db=await PlacesUtils.promiseDBConnection();
    const rows=await db.executeCached(`
      SELECT p.url, coalesce(nullif(b.title,''),p.title,p.url) AS title,
             b.id IS NOT NULL AS bookmarked
      FROM moz_places p LEFT JOIN moz_bookmarks b ON b.fk=p.id AND b.type=1
      WHERE (p.url LIKE :https OR p.url LIKE :http)
        AND (b.id IS NOT NULL OR (p.hidden=0 AND p.last_visit_date IS NOT NULL))
        AND (instr(lower(p.url),lower(:q)) OR instr(lower(p.title),lower(:q))
             OR instr(lower(b.title),lower(:q)))
      ORDER BY bookmarked DESC, p.frecency DESC LIMIT 20`,{q:query,https:"https://%",http:"http://%"});
    const results=new Map();
    for (const row of rows) {
      const address=row.getResultByName("url");
      if (results.has(address)) continue;
      results.set(address,{address,title:row.getResultByName("title"),detail:address,
        kind:row.getResultByName("bookmarked")?"Bookmark":"History",run:()=>visit(address,null,context)});
    }
    return [...results.values()];
  }
  function choose(index,scroll=true) {
    if (!entries.length) return;
    rows.get(selected)?.setAttribute("aria-selected","false");
    selected=(index+entries.length)%entries.length;
    if(!rows.has(selected))drawRows();
    const row=rows.get(selected);
    row.setAttribute("aria-selected","true");
    input.setAttribute("aria-activedescendant",row.id);
    if (scroll) row.scrollIntoView({block:"nearest"});
  }
  function drawRows(offset=list.scrollTop){
    const first=track?Math.max(0,Math.floor(offset/rowHeight)-overscan):0;
    const end=track?Math.min(entries.length,first+2*overscan+Math.ceil(window.innerHeight/rowHeight)):entries.length;
    for(const [i,row] of rows){
      if(i!==selected && (i<first || i>=end)){row.remove();rows.delete(i);}
    }
    // Insert backwards so existing nodes keep their DOM order and pointer
    // targets when the visible range moves by just one row.
    let next=null;
    function insert(i){
      if(rows.has(i)){next=rows.get(i);return;}
      const item=entries[i];
      const parent=track||list;
      const row=el(parent,"div",null,"palette-result");
      rows.set(i,row);
      if(next)parent.insertBefore(row,next);
      next=row;
      if(track){
        row.style.top=i*rowHeight+"px";
        row.setAttribute("aria-posinset",i+1);
        row.setAttribute("aria-setsize",entries.length);
      }
      row.id="palette-option-"+i;
      row.setAttribute("role","option");
      row.dataset.kind=item.kind;
      row.onmousedown=e=>e.preventDefault();
      row.onclick=()=>execute(item);
      const icon=el(row,"span",null,"result-icon");
      if(item.color)row.style.setProperty("--result-accent",item.color);
      if (item.icon && m.library) m.library.icon(icon,item.icon);
      else if (item.kind==="Note") icon.textContent="¶";
      else if (item.kind==="Split card") icon.textContent="◫";
      else if (item.tab) {
        const image=el(icon,"img");
        image.alt="";
        image.src=item.tab.getAttribute("image")||"chrome://global/skin/icons/defaultFavicon.svg";
      } else if(item.kind==="Command")icon.classList.add("command-icon");
      else icon.textContent=({Setting:"\u2699",Bookmark:"☆",History:"↶",Web:"↗",Group:"▤",File:"▧"})[item.kind];
      const text=el(row,"div",null,"result-text");
      el(text,"strong",item.title);
      const line=el(text,"small",item.detail);
      if (item.site) el(line,"span","  ·  "+item.site,"result-site");
      row.title=item.address||item.title;
      el(row,"span",item.kind==="Split card"?"Split card":item.tab?.hasAttribute("pending")?"Sleeping":
        item.tab===invoker?"Current":item.pin?"Pinned":item.kind,"result-kind");
    }
    if(selected>=end && entries.length)insert(selected);
    for(let i=end-1;i>=first;i--)insert(i);
    if(selected<first)insert(selected);
  }
  list.addEventListener("scroll",()=>{if(track)drawRows();});
  new ResizeObserver(()=>{if(track)drawRows();}).observe(list);
  function render(items,keep=false) {
    const previous=keep && navigated?entries[selected]:null;
    const offset=keep?list.scrollTop:0;
    entries=items;
    selected=Math.max(0,entries.indexOf(previous));
    rows.clear();
    list.replaceChildren();
    input.removeAttribute("aria-activedescendant");
    track=items.length>80?el(list,"div",null,"palette-track"):null;
    if(track){
      track.style.setProperty("--row-height",rowHeight+"px");
      track.style.height=entries.length*rowHeight+"px";
    }
    count.textContent=items.length+" result"+(items.length===1?"":"s");
    if (!items.length) el(list,"p",scope==="Library" && !input.value.trim()?"Type to search bookmarks and history.":"No matching results.");
    drawRows(offset);
    list.scrollTop=offset;
    choose(selected,false);
  }
  function refresh() {
    clearTimeout(timer);
    navigated=false;
    const version=++revision;
    const text=input.value.trim();
    if(canvasSpace){
      if(canvasSpace!==m.activeSpace())return dismiss(false);
      for(const b of filters.children)b.setAttribute("aria-pressed",String(b.textContent===scope));
      render(matches(scope==="All"?canvasItems:canvasItems.filter(item=>item.bucket===scope),normalize(text)));
      return;
    }
    const mode=text.startsWith(">")?"Commands":scope;
    const query=(text.startsWith(">")?text.slice(1):text).trim();
    for (const b of filters.children) b.setAttribute("aria-pressed",String(b.textContent===mode));
    const q=normalize(query);
    const pages=mode==="All"||mode==="Cards"?matches(mode==="All" && q?cards().concat(m.noteResults()):cards(),q):[];
    const actions=mode==="Commands"||mode==="All"?
      matches(q || mode==="Commands"?commands().concat(m.settingCommands(),m.flyCommands()):commands(),q):[];
    const web=mode==="All" && query?[{kind:"Web",title:"Search the web",detail:query,run:()=>searchWeb(query)}]:[];
    const ordered=/^settings?(?:\s|$)/.test(q)?[...actions,...pages]:[...pages,...actions];
    const items=[...ordered,...web];
    render(items);
    if (!privateWindow && query.length>=2 && (mode==="All"||mode==="Library")) {
      timer=setTimeout(async()=>{
        try {
          const context=m.context(gBrowser.selectedTab),found=await library(query,context);
          if(context!==m.context(gBrowser.selectedTab))return;
          if (version!==revision || !open()) return;
          const urls=new Set(pages.map(item=>item.address));
          const extra=found.filter(item=>!urls.has(item.address));
          if (extra.length) render([...ordered,...extra,...web],true);
        } catch {if (version===revision) count.textContent="Library unavailable";}
      },130);
    }
  }
  async function execute(item) {
    if (!item || !open()) return;
    if(canvasSpace){
      if(canvasSpace!==m.activeSpace())return dismiss(false);
      if(m.cardGroups.locate(item.target))dismiss(true);
      else {canvasItems=canvasResults();refresh();count.textContent="Item no longer on this canvas";}
      return;
    }
    if (item.tab && (!item.tab.isConnected || item.tab.closing)) {refresh();return;}
    m.diagnostics?.event("palette-select-"+item.kind.toLowerCase());
    dismiss(false);
    if (item.kind!=="Setting" && item.title!=="Kivo settings") m.closeOverview();
    try {await item.run();}
    catch {show();count.textContent="Couldn’t open result";}
  }
  input.addEventListener("input",refresh);
  box.addEventListener("keydown",e=>{
    if (e.isComposing) return;
    if (e.key==="Escape") dismiss(true);
    else if (e.key==="Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const mode=!canvasSpace && input.value.trimStart().startsWith(">")?"Commands":scope;
      filters.children[(scopes.indexOf(mode)+(e.shiftKey?-1:1)+scopes.length)%scopes.length].click();
    }
    else if (e.key==="ArrowDown" || e.key==="ArrowUp") {
      navigated=true;
      choose(selected+(e.key==="ArrowDown"?1:-1));
    }
    else if (e.key==="Enter" && e.target===input) {
      if (!canvasSpace && e.ctrlKey && input.value.trim()) {
        const q=input.value.trim();
        execute({run:()=>searchWeb(q)});
      } else execute(entries[selected]);
    } else return;
    e.preventDefault();e.stopPropagation();
  });
})();

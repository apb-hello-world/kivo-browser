// Handle chrome surfaces only. Content and the native URL editor own their menus.
(() => {
  const m=window.CardFlows;
  const {el,action}=m;
  window.addEventListener("contextmenu",event=>{
    if(event.altKey&&m.ready&&gBrowser.tabpanels.parentElement.contains(event.target)&&
       !event.target.closest?.("#pins-sidebar,dialog,input,textarea,[contenteditable],#fly,#kivo-library")){
      event.preventDefault();event.stopImmediatePropagation();
      // macOS also sends contextmenu during a Control-click. Keep Option
      // available for panning while the user releases the zoom modifier.
      if(m.dragging() || (Services.appinfo.OS==="Darwin" && event.ctrlKey))return;
      m.quickFlows(event);return;
    }
    if(event.target.closest?.(".cg-row,.cg-note,.cg-frame"))return;
    const sidebar=event.target.closest?.("#pins-sidebar");
    const overview=event.target.closest?.("#fly .flow > .label")?.parentElement;
    const heading=overview||event.target.closest?.(".side-flow-heading")?.querySelector(".side-flow");
    const entry=event.target.closest?.(".kl-entry")?.libraryEntry;
    if (sidebar && !heading && !entry && !event.target.closest(".nav-card")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      m.sidebarOptions(event.target,event);
      return;
    }
    const target=heading || (entry && event.target.closest(".kl-entry")) || event.target.closest?.(".card-strip,.sleep-card,.live-card[data-picked],#fly .tile,.nav-card");
    const tab=target?.cardTab??target?.tab??target?.querySelector(".card-strip")?.cardTab;
    if (!m.ready || m.dragging() || (!entry&&!heading&&(!tab||!m.find(tab)||tab.closing))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const tile=target.matches(".tile,.nav-card");
    const group=tab&&m.group(tab), flow=heading?.flow || (tab&&m.find(tab));
    // A contextmenu may precede mouseup. Automatic light dismissal
    // would immediately close the menu on that same release.
    const box=m.popup("card-menu",target,"manual");
    const rect=target.getBoundingClientRect();
    const x=event.clientX||rect.left, y=event.clientY||rect.bottom;
    const valid=()=>entry?m.library.active:heading?m.flows.includes(flow):tab.isConnected && !tab.closing && m.find(tab)===flow && m.group(tab)===group;
    const hide=()=>box.hidePopover();
    const outside=e=>{if (!box.contains(e.target)) hide();};
    window.addEventListener("pointerdown",outside,true);
    window.addEventListener("focusin",outside,true);
    window.addEventListener("deactivate",hide);
    const onClose=e=>{if (e.target===tab) hide();};
    gBrowser.tabContainer.addEventListener("TabClose",onClose);
    box.addEventListener("beforetoggle",()=>{
      gBrowser.tabContainer.removeEventListener("TabClose",onClose);
      window.removeEventListener("pointerdown",outside,true);
      window.removeEventListener("focusin",outside,true);
      window.removeEventListener("deactivate",hide);
    },{once:true});
    function place() {
      box.scrollTop=0;
      box.style.left=Math.max(8,Math.min(x,innerWidth-box.offsetWidth-8))+"px";
      box.style.top=Math.max(8,Math.min(y,innerHeight-box.offsetHeight-8))+"px";
      const input=box.querySelector("input");
      if (input) {input.focus();input.select();}
      else box.querySelector("button:enabled")?.focus({preventScroll:true});
    }
    function item(id,label,run,hint="",more=false) {
      const button=action(box,null,()=>{
        if (!valid()) return hide();
        if (!more) hide();
        Promise.resolve(run()).catch(console.error);
      },"choice");
      button.dataset.action=id;
      const glyph=glyphs[id];
      if(glyph) m.library?.icon(button,glyph);
      el(button,"span",label);
      if (hint) el(button,"small",hint);
      if (more) button.classList.add("more");
      return button;
    }
    function page(title,build,back=main) {
      box.replaceChildren();
      box.dataset.page=title;
      box.setAttribute("aria-label",title);
      box.classList.toggle("wide",title==="Dimensions");
      action(box,title,back,"return");
      build();
      place();
    }
    function destinations(space) {
      el(box,"h4","Choose a flow in "+space.name);
      for (const dest of space.flows) {
        if (dest===flow) continue;
        const button=item("destination",dest.name,()=>m.moveCard(tab,dest),m.cardCount(dest));
        m.styleDestination(button,space,dest);
      }
    }
    function workspaces() {
      page("Choose workspace",()=>{
        for (const space of m.spaces) {
          if (space===m.activeSpace()) continue;
          const button=item("workspace",space.name,()=>page(space.name,()=>destinations(space),workspaces),
            m.flowCount(space),true);
          m.styleDestination(button,space);
        }
      },move);
    }
    function groupWith() {
      for (const row of m.rows()) {
        const targets=row.tabs.filter(t=>!m.members(tab).includes(t));
        if (!targets.length) continue;
        el(box,"h4",row.flow.name);
        for (const other of targets) {
          const bundle=m.group(other);
          item("partner",bundle?.name||other.label,()=>page("Name split card",()=>{
            const form=el(box,"form");
            const name=el(form,"input");
            name.setAttribute("aria-label","Split card name");
            name.value=bundle?.name||group?.name||"New split card";
            name.maxLength=80;
            name.required=true;
            el(form,"button","Create split card").type="submit";
            form.onsubmit=e=>{
              e.preventDefault();
              if (!name.value.trim()) return name.focus();
              hide();
              if (!valid() || other.closing || !m.flows.includes(m.find(other))) return;
              m.join(tab,other,name.value.trim());
              m.refreshOverview();
            };
          }),"",true);
        }
      }
    }
    function containers() {
      el(box,"p","Save edits first. Reopening starts a new session without this page’s history.");
      const current=m.context(tab);
      const inherited=m.newContext(flow);
      item("container","Follow Flow",()=>{
        m.keepView(()=>m.reopen(tab,inherited,flow,false));
      },m.contextName(inherited)).disabled=current===inherited&&!m.explicitContext(tab);
      for (const id of [0,...m.identities().map(i=>i.userContextId)]) {
        item("container",m.contextName(id),()=>{
          m.keepView(()=>m.reopen(tab,id));
        },id===current?"Current":id===inherited?"Default":"").disabled=id===current&&m.explicitContext(tab);
      }
    }
    function continuity(){
      if(!m.storageReady || !m.folderSync) return;
      const home=m.cardHome(tab),current=tab.linkedBrowser?.currentURI?.spec;
      const visits=m.folderSync.destinations(m.identity(tab));
      if(!home && !visits.length && !m.portableURL(current)) return;
      if(home && m.portableURL(home.url)&&current!==home.url){
        const button=item("home","Return to home page",()=>m.openDestination(tab,home.url),new URL(home.url).hostname);
        button.title=home.url;
        button.disabled=current===home.url;
      }
      if(m.portableURL(current)&&home?.url!==current)item("set-home","Set current page as home",()=>m.setCardHome(tab));
      if(!visits.length) return;
      item("continue","Continue from",()=>page("Continue from",()=>{
        box.classList.add("wide");
        for(const v of visits){
          const row=el(box,"div",null,"device-visit");
          const open=(newCard=false)=>{
            if(m.folderSync.destinations(m.identity(tab)).some(d=>d.device===v.device && d.url===v.url))
              m.openDestination(tab,v.url,newCard);
          };
          const button=item("visit",v.name,()=>open(),v.platform);
          row.append(button);
          button.title=v.url;
          el(button,"div",v.title||v.url);
          const when=v.at?new Date(v.at).toLocaleString(undefined,{dateStyle:"short",timeStyle:"short"}):"Earlier visit";
          el(button,"div",new URL(v.url).hostname+" · "+when);
          const add=action(row,"",()=>{hide();if(valid()) open(true);});
          m.plusIcon(add);
          add.title="Open in a new card";
          add.setAttribute("aria-label","Open from "+v.name+" in a new card");
        }
      },settings),String(visits.length),true);
    }
    const glyphs={
      "new-group":"folder","card-group":"folder",float:"out","float-copy":"page",send:"send",fit:"expand",sleep:"clock",wake:"play",pin:"pin",library:"bookmark",note:"note",attach:"folder",
      "sleep-site":"clock",connections:"route",move:"out",group:"grid",duplicate:"page",layout:"rows",settings:"settings",
      close:"x",delete:"trash",new:"plus",overview:"flow",canvas:"grid",save:"bookmark",default:"check",
      fold:"down",rename:"edit",pause:"pause",resume:"play",history:"reset",clear:"trash",import:"download",export:"out"
    };
    function move(){
      page("Move to",()=>{
        if(m.spaces.length>1)item("move-workspace","Another workspace",workspaces,"",true);
        if(m.flows.length>1)destinations(m.activeSpace());
      });
    }
    function settings(){
      page("Page settings",()=>{
        continuity();
        if(canReopen())item("containers","Page container",()=>page("Reopen in",containers,settings),m.contextName(m.context(tab)),true);
      });
    }
    function canReopen(){
      const uri=tab.linkedBrowser.currentURI;
      return m.identities().length && (["http","https"].includes(uri.scheme) ||
        ["about:blank","about:home","about:newtab"].includes(uri.spec));
    }
    function layout(){
      page("Card layout",()=>{
        item("align","Align card",()=>{m.closeOverview();m.focusCard(tab,false,true);});
        item("lock",m.coordinates.get(tab)?.locked?"Unlock position":"Lock position",()=>m.toggleLock(tab));
        item("dimensions","Dimensions",()=>page("Dimensions",()=>m.dimensionForm(box,tab),layout),"",true);
      });
    }
    function flowMenu(){
      item("fit","Fit flow on canvas",()=>m.cardGroups.fitFlow(flow));
      item("new-group","New group...",()=>m.cardGroups.editor(flow));
      item("float","Open flow in Float",()=>m.floatFlow(flow));
      el(box,"hr");
      const folded=heading.getAttribute("aria-expanded")==="false";
      item("new","New card",()=>{m.expandSideFlow(flow.id);m.newCard(flow);});
      item("note","New note",()=>m.newNote(null,null,flow));
      if(m.files)item("attach","Add files…",()=>m.files.pick(false,null,null,flow));
      el(box,"hr");
      if(!overview)item("overview","Open in Flows",()=>{
        m.openOverview();
        [...document.querySelectorAll("#fly .flow")].find(r=>r.flow===flow)?.scrollIntoView({block:"nearest"});
      });
      const boxes=m.board().filter(b=>m.find(b.t)===flow).concat(m.noteBoxes().filter(n=>m.canvasItems.itemFlow(n)===flow));
      item("canvas","Show on canvas",()=>m.fitItems(boxes)).disabled=!boxes.length;
      if(m.library)item("save","Save flow to Library…",()=>m.library.saveFlow(flow)).disabled=!flow.tabs.length;
      if(!PrivateBrowsingUtils.isWindowPrivate(window)){
        const current=m.defaultFlow()===flow;
        item("default",current?"Clear default flow":"Set as default flow",()=>{
          if(current)Services.prefs.clearUserPref(m.defaultKey);
          else Services.prefs.setStringPref(m.defaultKey,flow.id);
        });
      }
      el(box,"hr");
      if(flow.tabs.some(t=>!t.hasAttribute("pending")))item("sleep","Sleep all cards",async()=>{
        const pages=[...flow.tabs].sort((a,b)=>Number(a.selected)-Number(b.selected));
        for(const t of pages)if(m.find(t)===flow&&!t.hasAttribute("pending"))await m.sleepBulkPage(t);
      });
      if(flow.tabs.some(t=>t.hasAttribute("pending")))item("wake","Wake all cards",()=>{
        for(const t of [...flow.tabs])if(t.hasAttribute("pending"))m.togglePageSleep(t);
      });
      if(!overview)item("fold",folded?"Expand flow":"Collapse flow",()=>m.foldSideFlows([flow],folded));
      el(box,"hr");
      item("settings","Flow settings…",()=>m.flowSettings(heading,flow));
      if(!flow.unassigned)item("delete","Delete flow…",()=>m.confirmDelete(flow));
    }
    function websiteSleep(pages) {
      const sites=new Map();
      for (const t of pages) {
        const host=m.sleepHost(t);
        if (host && !sites.has(host)) sites.set(host,t);
      }
      function choice(t,host) {
        const keep=!m.keepsSiteAwake(host);
        const label=keep?"Never sleep this website":"Allow sleep for this website";
        item("sleep-site",sites.size===1?label:host,()=>m.setSiteAwake(t,host,keep),
          sites.size===1?"":keep?"Never sleep":"Allow sleep").title=label+" · "+host;
      }
      if (sites.size===1) sites.forEach(choice);
      else if (sites.size>1) item("sleep-site","Website sleep exceptions",()=>
        page("Website sleep exceptions",()=>sites.forEach(choice)),"",true);
    }
    function main() {
      box.replaceChildren();
      box.classList.remove("wide");
      box.dataset.page="main";
      if(entry||heading){
        const name=entry?(entry.group||entry.key):flow.name;
        box.setAttribute("aria-label",name+" actions");
        el(box,"strong",name);
        el(box,"hr");
        if(entry)m.library.context(entry,item,()=>el(box,"hr"));
        else flowMenu();
        return place();
      }
      box.setAttribute("aria-label","Card actions");
      el(box,"strong",group?.name||m.cardName(tab));
      el(box,"small",group?flow.name+" · "+group.pages.length+" pages":flow.name,"location");
      const fit=m.isFitted(tab);
      item("fit",fit?"Restore size":"Maximize card",()=>{
        m.closeOverview();
        if (!fit) m.focusCard(tab,true);else m.toggleFit();
      });
      item("rename","Rename card…",()=>page("Rename card",()=>{
        const form=el(box,"form");
        const name=el(form,"input");
        name.setAttribute("aria-label","Card name");
        name.maxLength=160;
        name.value=group?.name||m.cardName(tab);
        name.placeholder=tab.label;
        const apply=value=>{hide();if(valid())m.nameCard(tab,value);};
        const submit=el(form,"button","Save");
        submit.type="submit";
        form.onsubmit=e=>{e.preventDefault();apply(name.value.trim());};
        if(!group&&m.aliases.has(tab))item("reset-name","Use page title",()=>m.nameCard(tab,""));
      }),"",true);
      item("card-group","Move to group...",()=>m.cardGroups.membership(tab,target));
      if(m.canFloatLive(tab))item("float","Open live in Float",()=>m.floatLive(tab));
      if(m.canFloatPage(tab))item("float-copy","Open independent copy in Float",()=>m.floatPage(tab));
      const whole=group && (tile || m.members(tab).every(t=>t.hasAttribute("pending")));
      const asleep=whole?group.pages.every(t=>t.hasAttribute("pending")):tab.hasAttribute("pending");
      item(asleep?"wake":"sleep",(asleep?"Wake ":"Sleep ")+(whole?"split card":group?"page":"card"),
        ()=>whole?m.toggleTileSleep(tab):m.togglePageSleep(tab),m.keyLabel("sleep"));
      websiteSleep(whole?group.pages:[tab]);
      item("pin",(m.isPinned(tab)?"Unpin ":"Pin ")+(group?"split card":"card"),()=>m.togglePin(tab));
      el(box,"hr");
      if(m.library?.canBookmark(tab))item("library","Bookmark & Library",()=>page("Bookmark & Library",()=>{
        item("bookmark","Save or edit bookmark…",()=>m.library.bookmarkCard(tab));
        item("collection","Add to collection…",()=>m.library.bookmarkCard(tab,true));
        item("later","Read later…",()=>m.library.bookmarkCard(tab,false,true));
      }),"",true);
      if(m.folderSync?.devices().length&&m.portableURL(tab.linkedBrowser.currentURI.spec))
        item("send","Send to device…",()=>m.library.sendLink({url:tab.linkedBrowser.currentURI.spec,title:tab.label}));
      item("note","Add linked note",()=>m.newNote(null,tab));
      if(m.files)item("attach","Attach file…",()=>m.files.pick(false,null,tab));
      const notes=m.notesFor(tab);
      const links=()=>m.openLinks(tab,target,target.reference);
      if(notes.length)item("connections","Connections",()=>page("Connections",()=>{
        item("links","Manage connections...",links);
        for(const note of notes)item("linked-note",m.noteTitle(note),()=>m.jumpNote(note),note.asset?"File":"Note");
      }),String(notes.length),true);
      else item("connections",target.reference?"Reference options":"Connections",links);
      el(box,"hr");
      if(m.flows.length>1||m.spaces.length>1)item("move","Move to",move,"",true);
      item("group","Create split card with",()=>page("Create split card with",groupWith),"",true)
        .disabled=!m.rows().some(r=>r.tabs.some(t=>!m.members(tab).includes(t)));
      if (group) item("ungroup","Separate pages",()=>{m.ungroup(tab);m.refreshOverview();});
      item("duplicate",group?"Duplicate page":"Duplicate card",()=>m.duplicatePage(tab));
      el(box,"hr");
      item("layout","Card layout",layout,"",true);
      const current=tab.linkedBrowser.currentURI.spec,home=m.cardHome?.(tab)?.url;
      const hasDestinations=m.storageReady && m.folderSync && (m.folderSync.destinations(m.identity(tab)).length ||
        home!==current && (m.portableURL(current)||m.portableURL(home)));
      if(canReopen() || hasDestinations)
        item("settings","Page settings",settings,"",true);
      el(box,"hr");
      if (target.reference) item("unlink","Remove connection",()=>m.unlink(target.reference));
      else item("close",group?"Close page":"Close card",()=>m.requestClose(tab),m.keyLabel("close"));
      place();
    }
    box.onkeydown=e=>{
      if (e.key==="Escape" && box.dataset.page==="main") {
        e.preventDefault();
        hide();
        target.focus({preventScroll:true});
      } else if ((e.key==="Escape" || e.key==="ArrowLeft") && box.dataset.page!=="main" &&
          (e.key==="Escape" || e.target.localName!=="input")) {
        e.preventDefault();
        box.querySelector(".return").click();
      } else if (e.target.localName==="button") {
        const buttons=[...box.querySelectorAll("button:enabled")];
        const i=buttons.indexOf(e.target);
        if (e.key==="ArrowRight" && e.target.classList.contains("more")) e.target.click();
        else if (e.key==="ArrowDown" || e.key==="ArrowUp") {
          e.preventDefault();
          buttons[(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length].focus();
        }
      }
    };
    main();
  },true);
})();

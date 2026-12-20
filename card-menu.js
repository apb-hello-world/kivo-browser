// Handle chrome surfaces only. Content and the native URL editor own their menus.
(() => {
  const m=window.CardFlows;
  const {el,action}=m;
  window.addEventListener("contextmenu",event=>{
    const sidebar=event.target.closest?.("#pins-sidebar");
    if (sidebar && !event.target.closest(".nav-card")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      m.sidebarOptions(event.target,event);
      return;
    }
    const target=event.target.closest?.(".card-strip,.sleep-card,#fly .tile,.nav-card");
    const tab=target?.cardTab??target?.tab;
    if (!tab || !m.ready || !m.find(tab) || tab.closing || m.dragging()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const tile=target.matches(".tile,.nav-card");
    const group=m.group(tab), flow=m.find(tab);
    // A contextmenu may precede mouseup. Automatic light dismissal
    // would immediately close the menu on that same release.
    const box=m.popup("card-menu",target,"manual");
    const rect=target.getBoundingClientRect();
    const x=event.clientX||rect.left, y=event.clientY||rect.bottom;
    const valid=()=>tab.isConnected && !tab.closing && m.find(tab)===flow && m.group(tab)===group;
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
        run();
      },"choice");
      button.dataset.action=id;
      el(button,"span",label);
      if (hint) el(button,"small",hint);
      if (more) button.classList.add("more");
      return button;
    }
    function page(title,build,back=main) {
      box.replaceChildren();
      box.dataset.page=title;
      box.setAttribute("aria-label",title);
      if (title==="Dimensions") box.classList.add("wide");
      action(box,"‹   "+title,back,"return");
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
      });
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
      for (const id of [0,...m.identities().map(i=>i.userContextId)]) {
        item("container",m.contextName(id),()=>{
          m.keepView(()=>m.reopen(tab,id));
        },id===current?"Current":id===m.newContext(flow)?"Default":"").disabled=id===current;
      }
    }
    function continuity(){
      if(!m.storageReady || !m.folderSync) return;
      const home=m.cardHome(tab),current=tab.linkedBrowser?.currentURI?.spec;
      const visits=m.folderSync.destinations(m.identity(tab));
      if(!home && !visits.length && !m.portableURL(current)) return;
      el(box,"hr");
      if(home && m.portableURL(home.url)){
        const button=item("home","Return to home page",()=>m.openDestination(tab,home.url),new URL(home.url).hostname);
        button.title=home.url;
        button.disabled=current===home.url;
      }
      item("set-home","Set current page as home",()=>m.setCardHome(tab)).disabled=
        !m.portableURL(current) || home?.url===current;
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
      }),String(visits.length),true);
    }
    function main() {
      box.replaceChildren();
      box.classList.remove("wide");
      box.dataset.page="main";
      box.setAttribute("aria-label","Card actions");
      el(box,"strong",group?.name||tab.label);
      el(box,"small",group?flow.name+" · "+group.pages.length+" pages":flow.name,"location");
      item("align","Align card",()=>{m.closeOverview();m.focusCard(tab);});
      const fit=m.isFitted(tab);
      item("fit",fit?"Restore size":"Maximize card",()=>{
        m.closeOverview();
        if (!fit) m.focusCard(tab);
        m.toggleFit();
      });
      const whole=group && (tile || m.members(tab).every(t=>t.hasAttribute("pending")));
      const asleep=whole?group.pages.every(t=>t.hasAttribute("pending")):tab.hasAttribute("pending");
      item("sleep",(asleep?"Wake ":"Sleep ")+(whole?"split card":group?"page":"card"),
        ()=>whole?m.toggleTileSleep(tab):m.togglePageSleep(tab),m.keyLabel("sleep"));
      item("pin",(m.isPinned(tab)?"Unpin ":"Pin ")+(group?"split card":"card"),()=>m.togglePin(tab));
      continuity();
      el(box,"hr");
      if(m.library){
        const available=m.library.canBookmark(tab);
        item("bookmark","Save or edit bookmark…",()=>m.library.bookmarkCard(tab)).disabled=!available;
        item("collection","Add to collection…",()=>m.library.bookmarkCard(tab,true)).disabled=!available;
      }
      item("note","Add linked note",()=>m.newNote(null,tab));
      if(m.files) item("attach","Attach file…",()=>m.files.pick(false,null,tab));
      for (const note of m.notesFor(tab)) item("linked-note",m.noteTitle(note),()=>m.jumpNote(note),note.asset?"File":"Note");
      const moveLabel=group?"Move split card to ":"Move card to ";
      item("move",moveLabel+"flow",()=>page("Choose flow",()=>destinations(m.activeSpace())),"",true)
        .disabled=m.flows.length<2;
      item("move-workspace",moveLabel+"workspace",workspaces,"",true).disabled=m.spaces.length<2;
      item("group","Create split card with",()=>page("Create split card with",groupWith),"",true)
        .disabled=!m.rows().some(r=>r.tabs.some(t=>!m.members(tab).includes(t)));
      if (group) item("ungroup","Separate pages",()=>{m.ungroup(tab);m.refreshOverview();});
      if (sidebar) item("sidebar","Sidebar settings",()=>m.sidebarOptions(target));
      item("connections",target.reference?"Reference options":"Connections",()=>m.openLinks(tab,target,target.reference));
      item("lock",m.coordinates.get(tab)?.locked?"Unlock position":"Lock position",()=>m.toggleLock(tab));
      item("dimensions","Dimensions",()=>page("Dimensions",()=>m.dimensionForm(box,tab)),"",true);
      el(box,"hr");
      if (group) el(box,"h4","Page · "+tab.label);
      item("duplicate",group?"Duplicate page":"Duplicate card",()=>m.duplicatePage(tab));
      const uri=tab.linkedBrowser.currentURI;
      if (m.identities().length && (["http","https"].includes(uri.scheme) ||
          ["about:blank","about:home","about:newtab"].includes(uri.spec))) {
        item("containers","Page container",()=>page("Reopen in",containers),m.contextName(m.context(tab)),true);
      }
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

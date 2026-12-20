// Regular windows share membership. The container belongs to Firefox.
(() => {
  const m=window.CardFlows;
  const {ContextualIdentityService:ids}=ChromeUtils.importESModule(
    "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs");
  const permitted=!PrivateBrowsingUtils.isWindowPrivate(window) &&
    Services.prefs.getBoolPref("privacy.userContext.enabled",true);
  const identities=()=>permitted?ids.getPublicIdentities():[];
  const context=t=>Number(t.getAttribute("usercontextid"))||0;
  const validContext=id=>id && identities().some(i=>i.userContextId===id)?id:0;
  const contextName=id=>validContext(id)?ids.getUserContextLabel(id):"No container";
  function el(parent,tag,text,cls) {
    const node=document.createElement(tag);
    if (text!=null) node.textContent=text;
    if (cls) node.className=cls;
    parent.append(node);
    return node;
  }
  function action(parent,label,fn,cls) {
    const b=el(parent,"button",label,cls);
    b.type="button"; b.onclick=fn;
    return b;
  }
  function popup(id,anchor,mode="auto") {
    document.querySelector(".card-popup:popover-open")?.hidePopover();
    const box=el(document.documentElement,"div",null,"card-popup");
    box.id=id;
    box.setAttribute("popover",mode);
    box.setAttribute("role","dialog");
    const r=anchor.getBoundingClientRect();
    box.setAttribute("aria-label",id==="workspace-menu"?"Workspaces":"Card options");
    box.style.left=Math.max(8,Math.min(r.left,innerWidth-384))+"px";
    box.style.top=Math.max(8,Math.min(r.bottom+6,innerHeight-520))+"px";
    box.addEventListener("toggle",()=>{if (!box.matches(":popover-open")) box.remove();});
    box.showPopover();
    return box;
  }
  // Keep the choices in the owning popover. Native select popups can
  // dismiss a chrome popover before its change handler runs.
  function picker(parent,title,cls,options,selected,commit) {
    const field=el(parent,"div",null,"workspace-field");
    const line=el(field,"div",null,"field-line");
    el(line,"span",title);
    const trigger=action(line,"",()=>expand(list.hidden),cls);
    const list=el(field,"div",null,"field-list");
    list.hidden=true;
    trigger.setAttribute("aria-expanded","false");
    function expand(open) {
      list.hidden=!open;
      trigger.setAttribute("aria-expanded",String(open));
      if (open) {
        for (const other of parent.querySelectorAll(".field-line [aria-expanded=true]")) {
          if (other!==trigger) other.click();
        }
        field.scrollIntoView({block:"nearest"});
      }
    }
    function render() {
      const value=selected();
      list.replaceChildren();
      for (const [id,name] of options()) {
        const item=action(list,name,()=>{
          expand(false);
          commit(id);
          render();
          trigger.focus({preventScroll:true});
        });
        item.dataset.value=String(id);
        item.setAttribute("aria-pressed",String(id===value));
        if (id===value) {
          trigger.textContent=name;
          trigger.title=title+" · "+name;
          trigger.setAttribute("aria-label",trigger.title);
        }
      }
    }
    field.onkeydown=e=>{
      if (e.key==="Escape" && !list.hidden) {
        e.preventDefault(); e.stopPropagation();
        expand(false);trigger.focus();
      }
    };
    render();
    return {trigger,render};
  }
  function chooser(parent,title,record,workspace,refresh) {
    const options=()=>{
      const choices=[[0,"No container"]];
      if (workspace) choices.unshift([undefined,"Inherit · "+contextName(workspace.context)]);
      for (const id of identities()) choices.push([id.userContextId,ids.getUserContextLabel(id.userContextId)]);
      return choices;
    };
    const field=picker(parent,title,workspace?"flow-context":"space-context",options,
      ()=>workspace && record.context==null?undefined:validContext(record.context),
      value=>{record.context=value;m.save();refresh?.();});
    field.trigger.disabled=!permitted;
    return field;
  }
  const dock=document.getElementById("flow-dock");
  const toggle=action(dock,"Home",openSpaces);
  toggle.id="workspace-switch";
  dock.prepend(toggle);
  toggle.title="Workspaces and containers";
  toggle.setAttribute("aria-haspopup","dialog");
  m.updateSpace=()=>{
    const {name}=m.activeSpace();
    m.styleWorkspace(toggle,m.activeSpace());
    toggle.textContent=name;
    toggle.title=name+" · Workspaces and containers";
  };
  m.cardCount=f=>{
    const count=f.tabs.filter(t=>m.representative(t)===t).length;
    return count+(count===1?" card":" cards");
  };
  m.flowCount=w=>w.flows.length+(w.flows.length===1?" flow":" flows");
  function deleteButton(parent,source) {
    const whole=m.spaces.includes(source), kind=whole?"workspace":"flow";
    const button=action(parent,"Delete "+kind+"...",()=>confirmDelete(source),"delete-collection");
    if (whole && m.spaces.length===1) {
      button.disabled=true;
      el(parent,"p","Create another workspace before deleting this one.");
    }
  }
  function confirmDelete(source) {
    const {whole,w,tabs,items,commit}=m.planDelete(source);
    const kind=whole?"workspace":"flow";
    const box=popup("delete-collection",toggle);
    m.styleWorkspace(box,w);
    const title="Delete "+kind+" "+source.name+"?";
    box.setAttribute("aria-label",title);
    el(box,"h3",title);
    const cards=m.cardCount({tabs});
    const count=cards+(tabs.length!==Number.parseInt(cards,10)?" ("+tabs.length+" pages)":"");
    el(box,"p",(whole?m.flowCount(w)+" / ":w.name+" / ")+count);
    const targets=m.spaces.filter(x=>whole?x!==w:x.flows.some(f=>f!==source));
    let next=targets.includes(w)?w:targets[0];
    const flows=()=>next?.flows.filter(f=>f!==source);
    let dest=flows()?.[0];
    const canMove=!!next && (whole || tabs.length>0);
    const move=el(box,"div",null,"delete-target");
    if (canMove) {
      el(move,"strong",whole?"Keep flows together":"Keep all cards");
      el(move,"p",whole?"Each flow moves intact. Matching names get a number.":"Cards and split cards go to the end of the destination flow.");
      picker(move,"Workspace","move-space",()=>targets.map(x=>[x.id,x.name]),()=>next.id,id=>{
        next=targets.find(x=>x.id===id);
        dest=flows()[0];
        row?.render();
      });
      const row=whole?null:picker(move,"Flow","move-row",()=>flows().map(f=>[f.id,f.name]),
        ()=>dest.id,id=>dest=flows().find(f=>f.id===id));
    }
    const label=el(box,"label",null,"close-option");
    const close=el(label,"input");
    close.type="checkbox";
    el(label,"span","Close "+count+(canMove?" instead":""));
    label.hidden=!tabs.length;
    const warning=el(box,"p","This closes every page, including pinned and sleeping pages. Save any edits first.","close-warning");
    let itemTarget=null;
    const active=items.filter(n=>!n.archived);
    if(active.length){
      const notes=active.filter(n=>!n.asset).length,files=active.length-notes;
      el(box,"h3",notes+(notes===1?" note":" notes")+" · "+files+(files===1?" file":" files"));
      if(whole){
        el(box,"p","Moving flows keeps their notes and files. Closing all pages moves these items to Unassigned in "+targets[0].name+".");
      }else{
        const destinations=m.spaces.flatMap(s=>s.flows.filter(f=>f!==source && !(s===w && f.unassigned)).map(f=>[f,s]));
        picker(box,"Notes and files","item-target",()=>[
          ["none","Keep in Unassigned"],
          ...destinations.map(([f,s])=>[f.id,"Move to "+s.name+" / "+f.name]),
          ["trash","Move to Trash"]
        ],()=>itemTarget?.id||itemTarget||"none",id=>{
          itemTarget=id==="trash"?id:destinations.find(([f])=>f.id===id)?.[0]||null;
          close.onchange();
        });
      }
    }
    if (!whole && w.flows.length===1) el(box,"p","An empty Home flow will take its place.");
    const actions=el(box,"div",null,"delete-actions");
    const cancel=action(actions,"Cancel",()=>box.hidePopover(),"cancel-delete");
    const confirm=action(actions,"",async()=>{
      const target=canMove && !close.checked?(whole?next:dest):null;
      confirm.disabled=true;
      box.hidePopover();
      try {
        if (await commit(target,itemTarget)) return;
      } catch (error) {console.error(error);}
      const notice=popup("delete-canceled",toggle);
      el(notice,"h3","Deletion stopped");
      el(notice,"p","The "+kind+" was kept. Check for unsaved work or changes to its cards.");
      action(notice,"OK",()=>notice.hidePopover()).focus();
    },"confirm-delete");
    close.onchange=()=>{
      const moving=canMove && !close.checked;
      move.hidden=!moving;
      warning.hidden=!close.checked;
      confirm.disabled=!canMove && !!tabs.length && !close.checked;
      confirm.classList.toggle("primary",moving && itemTarget!=="trash");
      confirm.textContent=itemTarget==="trash"?"Trash items and delete flow":moving?"Move and delete "+kind:close.checked?"Close and delete "+kind:"Delete "+kind;
    };
    close.onchange();
    cancel.focus();
  }
  function configure(box,w) {
    box.replaceChildren();
    m.styleWorkspace(box,w);
    const back=action(box,"‹  Workspaces",()=>list(box),"back-spaces");
    el(box,"h3","Workspace settings");
    const rename=el(el(box,"label","Name"),"input");
    rename.setAttribute("aria-label","Workspace name");rename.value=w.name;rename.maxLength=48;
    rename.onchange=()=>{w.name=rename.value=rename.value.trim()||w.name;m.save();};
    const controls={};
    const refresh=()=>{
      const colors=m.workspaceColors(w);
      for (const id of Object.keys(controls)) controls[id].display(colors[id]);
      reset.disabled=!w.accent && !w.surface;
      m.styleWorkspace(box,w);
    };
    for (const [id,name] of [["accent","Accent color"],["surface","Canvas background"]]) {
      controls[id]=m.colorField(box,"workspace-"+id,name,m.workspaceColors(w)[id],value=>{
        w[id]=value;
        m.commitColors();
        refresh();
      });
    }
    const reset=action(box,"Use default colors",()=>{
      delete w.accent;delete w.surface;
      m.commitColors();
      refresh();
    },"reset-size");
    refresh();
    el(box,"h3","New cards");
    const base=chooser(box,"Default container",w,null,()=>fields.forEach(field=>field.render()));
    base.trigger.id="space-context";
    el(box,"h3","Flow defaults");
    const fields=w.flows.map(f=>chooser(box,f.name,f,w));
    el(box,"p",permitted?"Container changes apply to new cards only.":"Containers are unavailable in private windows or when disabled.");
    if (permitted) action(box,"Manage Firefox containers",()=>{box.hidePopover();window.openPreferences("paneContainers");});
    if(w.localOnly && m.database && w!==m.activeSpace()) {
      const current=m.activeSpace();
      action(box,"Replace current workspace…",async()=>{
        if(!Services.prompt.confirm(window,"Replace workspace",
          "Use "+w.name+" in place of "+current.name+"? The previous workspace will remain as a separate local copy.")) return;
        try {await m.database.snapshot();}
        catch {Services.prompt.alert(window,"Kivo","Could not save a safety snapshot. No workspace changed.");return;}
        if(!m.spaces.includes(w) || current!==m.activeSpace()) return;
        const original=current.name;
        current.name=original+" — Previous";
        current.localOnly=true;
        w.name=original;
        const a=m.spaces.indexOf(current),b=m.spaces.indexOf(w);
        m.spaces[a]=w;m.spaces[b]=current;
        box.hidePopover();
        m.save();
        m.switchSpace(w);
      });
    }
    deleteButton(box,w);
    back.focus();
  }
  function openSpaces() {
    const box=popup("workspace-menu",toggle);
    box.onkeydown=e=>{
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key==="Escape" && box.querySelector(".back-spaces")) {
        e.preventDefault();list(box);return;
      }
      if (e.key!=="Tab" && !e.key.startsWith("Arrow")) return;
      if (e.target.localName==="input" && e.key!=="Tab") return;
      e.preventDefault();
      const nodes=[...box.querySelectorAll("button:enabled,input:enabled")].filter(n=>n.getClientRects().length);
      const step=e.shiftKey || ["ArrowLeft","ArrowUp"].includes(e.key)?-1:1;
      nodes[(nodes.indexOf(e.target)+step+nodes.length)%nodes.length].focus();
    };
    list(box);
  }
  function list(box) {
    box.replaceChildren();
    m.styleWorkspace(box,m.activeSpace());
    el(box,"h3","Workspaces");
    for (const w of m.spaces) {
      const row=el(box,"div",null,"workspace-entry");
      m.styleWorkspace(row,w);
      const b=action(row,"",()=>{box.hidePopover();m.switchSpace(w);},"space-link");
      m.styleDestination(b,w);
      el(b,"span",w.name);
      b.setAttribute("aria-pressed",String(w===m.activeSpace()));
      el(b,"small",m.flowCount(w)+(w.localOnly?" · Local copy":""));
      const gear=action(row,"⚙",()=>configure(box,w),"workspace-settings");
      gear.title="Workspace settings · "+w.name;
      gear.setAttribute("aria-label",gear.title);
    }
    const create=el(box,"form");
    const input=el(create,"input");
    input.placeholder="New workspace";input.maxLength=48;input.required=true;
    el(create,"button","Create").type="submit";
    create.onsubmit=e=>{
      e.preventDefault();
      if (!input.value.trim()) return;
      const next=m.makeSpace(input.value.trim());
      next.flows.push(m.make("Home"));
      m.spaces.push(next);
      box.hidePopover();
      m.switchSpace(next);
    };
    box.querySelector(".space-link[aria-pressed=true]").focus();
  }
  Object.assign(m,{confirmDelete,deleteButton,el,action,popup,choice:picker,chooser,context,contextName,validContext,identities});
})();

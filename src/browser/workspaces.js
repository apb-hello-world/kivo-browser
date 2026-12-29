// Regular windows share membership. The container belongs to Firefox.
(() => {
  const m=window.CardFlows;
  const {ContextualIdentityService:ids}=ChromeUtils.importESModule(
    "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs");
  const permitted=!PrivateBrowsingUtils.isWindowPrivate(window) &&
    Services.prefs.getBoolPref("privacy.userContext.enabled",true);
  const containersEnabled=()=>permitted && Services.prefs.getBoolPref("privacy.userContext.enabled",true);
  const identities=()=>containersEnabled()?ids.getPublicIdentities():[];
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
  // Remember the anchor before a parent popover closes. Observe only while
  // open, since search results and submenus can change the size in place.
  function placePopup(box,anchor,{point,end=false,gap=6,fitSide=false}={}) {
    let last=anchor.getBoundingClientRect();
    if(!last.width && anchor.closest("#flow-dock"))
      last=document.getElementById("kivo-menu-button")?.getBoundingClientRect() ?? last;
    function place() {
      if (!box.matches(":popover-open")) return;
      const r=anchor.getBoundingClientRect();
      if (r.width && r.height) last=r;
      const edge=8;
      if(fitSide) {
        const room=Math.max(last.top,innerHeight-last.bottom)-edge-gap;
        box.style.setProperty("--popup-room",Math.max(100,Math.floor(room))+"px");
      }
      const w=box.offsetWidth, h=box.offsetHeight;
      const below=last.bottom+gap, above=last.top-gap-h;
      const x=point?.x ?? (end?last.right-w:last.left);
      const y=point?.y ?? (below+h>innerHeight-edge && last.top>innerHeight-last.bottom?above:below);
      const clamp=(n,max)=>Math.round(Math.max(edge,Math.min(n,max-edge)))+"px";
      box.style.left=clamp(x,innerWidth-w);
      box.style.top=clamp(y,innerHeight-h);
    }
    const observer=new ResizeObserver(place);
    observer.observe(box);
    observer.observe(anchor);
    window.addEventListener("resize",place);
    box.addEventListener("beforetoggle",()=>{
      observer.disconnect();
      window.removeEventListener("resize",place);
      box.style.removeProperty("left");
      box.style.removeProperty("top");
      if(fitSide)box.style.removeProperty("--popup-room");
    },{once:true});
    // A beforetoggle listener can run before the box has a layout.
    queueMicrotask(place);
  }
  function popupStep(rows,active,key) {
    if(key==="Home")return rows[0];
    if(key==="End")return rows.at(-1);
    const i=rows.indexOf(active);
    if(key==="ArrowDown")return rows[i+1]??rows[0];
    if(key==="ArrowUp")return rows[i-1]??rows.at(-1);
    return null;
  }
  function popup(id,anchor,mode="auto",position) {
    document.querySelector(".card-popup:popover-open")?.hidePopover();
    const box=el(document.documentElement,"div",null,"card-popup");
    box.id=id;
    box.setAttribute("popover",mode);
    box.setAttribute("role","dialog");
    box.setAttribute("aria-label",id==="workspace-menu"?"Workspaces":"Card options");
    box.addEventListener("toggle",()=>{if (!box.matches(":popover-open")) box.remove();});
    box.showPopover();
    if (position!==false) placePopup(box,anchor,position);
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
  function mark(node,identity) {
    node.classList.toggle("container-mark",!!identity);
    if(!identity)return;
    node.style.setProperty("--container-color",ids.getContainerColorCode(identity.color));
    node.style.setProperty("--container-icon",'url("'+ids.getContainerIconURL(identity.icon)+'")');
  }
  function manage(box,back) {
    if(!containersEnabled())return;
    box.replaceChildren();
    const leave=action(box,"Workspaces",back,"back-spaces");
    el(box,"h3","Containers");
    el(box,"p","Use a container for a workspace, a Flow or just one card. Each container has its own bookmarks and history.");
    for(const identity of identities()){
      const id=identity.userContextId;
      const row=action(box,contextName(id),()=>editContainer(box,identity,back),"edit-container");
      row.dataset.context=id;
      mark(row,identity);
      const count=m.spaces.filter(w=>w.context===id).length;
      if(count)el(row,"small",count+(count===1?" workspace":" workspaces"));
    }
    action(box,"＋ New container",()=>editContainer(box,null,back),"primary new-container");
    action(box,"Firefox container settings",()=>{box.hidePopover();window.openPreferences("paneContainers");});
    leave.focus();
  }
  function editContainer(box,identity,back) {
    box.replaceChildren();
    const done=()=>manage(box,back);
    action(box,"Containers",done,"back-spaces");
    el(box,"h3",identity?"Edit container":"New container");
    const form=el(box,"form",null,"container-form");
    const label=el(form,"label","Name");
    const input=el(label,"input");
    input.maxLength=48;input.required=true;
    input.value=identity?contextName(identity.userContextId):"";
    input.setAttribute("aria-label","Container name");
    const preview=el(form,"span",null,"container-preview");
    const draft={color:identity?.color??ids.containerColors[0],icon:identity?.icon??"circle"};
    const update=()=>{
      preview.textContent=input.value.trim()||"Container";
      mark(preview,draft);
      for(const node of form.querySelectorAll(".container-option")){
        const {key,value}=node.dataset;
        mark(node,{...draft,[key]:value});
        node.setAttribute("aria-pressed",String(draft[key]===value));
      }
    };
    for(const [key,title,items] of [["color","Color",ids.containerColors],["icon","Icon",ids.containerIcons]]){
      el(form,"h3",title);
      const choices=el(form,"div",null,"container-options");
      for(const value of items){
        const button=action(choices,"",()=>{draft[key]=value;update();},"container-option");
        button.dataset.key=key;button.dataset.value=value;
        button.title=value;
        button.setAttribute("aria-label",title+" "+value);
      }
    }
    const warning=el(form,"p");
    warning.setAttribute("role","alert");
    el(form,"button","Save container","primary").type="submit";
    input.oninput=()=>{warning.textContent="";update();};
    form.onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if(!containersEnabled()||!name){warning.textContent="Enter a container name.";return;}
      if(identities().some(i=>i.userContextId!==identity?.userContextId &&
        contextName(i.userContextId).toLocaleLowerCase()===name.toLocaleLowerCase())){
        warning.textContent="That name is already in use.";return;
      }
      try{
        const saved=identity?validContext(identity.userContextId)&&ids.update(identity.userContextId,name,draft.icon,draft.color):
          ids.create(name,draft.icon,draft.color);
        if(saved){done();return;}
      }catch(error){console.error(error);}
      warning.textContent="Couldn’t save this container. Check Firefox container settings.";
    };
    update();
    input.focus();
  }
  function chooser(parent,title,record,workspace,refresh,draft=false) {
    const options=()=>{
      const choices=[[0,"No container"]];
      if (workspace) choices.unshift([undefined,"Inherit · "+contextName(workspace.context)]);
      for (const id of identities()) choices.push([id.userContextId,ids.getUserContextLabel(id.userContextId)]);
      return choices;
    };
    const field=picker(parent,title,workspace?"flow-context":"space-context",options,
      ()=>workspace && record.context==null?undefined:validContext(record.context),
      change);
    const holder=field.trigger.closest(".workspace-field");
    function paint(){
      const id=record.context??workspace?.context;
      mark(field.trigger,identities().find(i=>i.userContextId===id));
      for(const b of holder.querySelectorAll(".field-list button"))mark(b,identities().find(i=>String(i.userContextId)===b.dataset.value));
    }
    const render=field.render;
    field.render=()=>{render();paint();};
    function change(value){
      parent.querySelector(".change-container")?.remove();
      queueMicrotask(paint);
      if(draft){record.context=value;return;}
      const space=workspace||record;
      const original=record.context;
      const target=value??space.context??0;
      const eligible=()=>m.spaces.includes(space)&&(!workspace||space.flows.includes(record))&&
        containersEnabled()&&record.context===original&&target===m.validContext(target)&&
        target===(value??space.context??0);
      if(!eligible()||original===value)return;
      const collect=()=>space.flows.filter(f=>workspace?f===record:f.context==null).flatMap(f=>f.tabs);
      const follows=t=>!m.explicitContext(t)&&m.context(t)===m.newContext(m.find(t));
      const tabs=collect().filter(t=>follows(t)&&m.context(t)!==target);
      const commit=()=>{
        record.context=value;
        m.save();field.render();refresh?.();
      };
      if(!tabs.length){commit();return;}
      const prompt=el(holder,"div",null,"change-container");
      const message=el(prompt,"p","Reopen "+tabs.length+(tabs.length===1?" card":" cards")+" in "+contextName(target)+
        "? Save edits first. Back and Forward history and unsaved forms won’t transfer. Explicit overrides and old sign-ins stay in place.");
      message.setAttribute("role","status");
      const valid=()=>{
        if(!eligible()||!prompt.isConnected)return false;
        const now=collect().filter(t=>follows(t)&&m.context(t)!==target);
        return now.length===tabs.length&&tabs.every((t,i)=>now[i]===t);
      };
      action(prompt,"Cancel",()=>prompt.remove());
      action(prompt,"Reopen cards",()=>{
        let changed=false;
        if(valid())m.keepView(()=>{
          if(m.replaceContexts(tabs,target,false,valid)){
            commit();changed=true;
          }
        });
        if(changed)prompt.remove();
        else message.textContent="Couldn’t switch. Check for unsaved edits or unsupported internal pages, then select the container again.";
      },"confirm-container");
      prompt.scrollIntoView({block:"nearest"});
    }
    field.trigger.disabled=!containersEnabled();
    paint();
    return field;
  }
  const dock=document.getElementById("flow-dock");
  const toggle=action(dock,"",toggleSpaces);
  const workspaceLabel=el(toggle,"strong","Home");
  toggle.id="workspace-switch";
  dock.prepend(toggle);
  toggle.title="Workspaces and containers";
  toggle.setAttribute("aria-haspopup","dialog");
  toggle.setAttribute("aria-expanded","false");
  // Auto popovers can light-dismiss between the press and the click.
  let openAtPress=false;
  toggle.addEventListener("pointerdown",event=>{
    if (event.button===0) openAtPress=!!document.querySelector("#workspace-menu:popover-open");
  });
  m.updateSpace=()=>{
    const {name}=m.activeSpace();
    m.styleWorkspace(toggle,m.activeSpace());
    if(workspaceLabel.textContent!==name)workspaceLabel.textContent=name;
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
    const close=m.checkbox(label);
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
    const back=action(box,"Workspaces",()=>list(box),"back-spaces");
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
    el(box,"h3","Workspace container");
    const base=chooser(box,"Default container",w,null,()=>fields.forEach(field=>field.render()));
    base.trigger.id="space-context";
    el(box,"h3","Flow defaults");
    const fields=w.flows.map(f=>chooser(box,f.name,f,w));
    el(box,"p",containersEnabled()?"Cards follow their Flow unless you choose a separate page container. Each container has its own bookmarks and history.":"Containers are unavailable in private windows or when disabled.");
    if (containersEnabled()) action(box,"Manage containers",()=>manage(box,()=>configure(box,w)),"manage-containers");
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
  function toggleSpaces(event) {
    const open=document.querySelector("#workspace-menu:popover-open");
    const closing=open || (event.detail && openAtPress);
    openAtPress=false;
    if (closing) {
      open?.hidePopover();
      return;
    }
    const box=popup("workspace-menu",toggle);
    toggle.setAttribute("aria-expanded","true");
    box.addEventListener("beforetoggle",event=>{
      if (event.newState==="closed") toggle.setAttribute("aria-expanded","false");
    });
    box.onkeydown=e=>{
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key==="Escape" && box.querySelector(".back-spaces")) {
        e.preventDefault();box.querySelector(".back-spaces").click();return;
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
  function list(box,draft={context:0,name:""}) {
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
    if (containersEnabled()) {
      action(box,"Manage containers",()=>{
        draft.name=input.value;
        manage(box,()=>list(box,draft));
      },"manage-containers");
      const field=chooser(box,"New workspace container",draft,null,null,true);
      el(box,"small","Containers separate sign-ins, site data, bookmarks and history.");
      field.trigger.classList.add("new-space-context");
    }
    const create=el(box,"form");
    const input=el(create,"input");
    input.value=draft.name;
    input.placeholder="New workspace";input.maxLength=48;input.required=true;
    el(create,"button","Create").type="submit";
    create.onsubmit=e=>{
      e.preventDefault();
      if (!input.value.trim()) return;
      if (draft.context!==validContext(draft.context)) {
        input.setCustomValidity("That container was removed. Choose another container.");
        input.reportValidity();
        input.setCustomValidity("");
        return;
      }
      const next=m.makeSpace(input.value.trim());
      next.context=draft.context;
      next.flows.push(m.make("Home"));
      m.spaces.push(next);
      box.hidePopover();
      m.switchSpace(next);
    };
    box.querySelector(".space-link[aria-pressed=true]").focus();
  }
  Object.assign(m,{confirmDelete,deleteButton,el,action,popup,placePopup,popupStep,choice:picker,chooser,context,contextName,validContext,identities,containersEnabled});
})();

// Organizational groups belong to a flow. A split is one member, keyed by
// its first pane so changing the active pane never changes its membership.
(()=>{
  const m=window.CardFlows,{el,action}=m,deck=gBrowser.tabpanels,surface=deck.parentElement;
  const colors=["#b3a1ff","#ffb472","#77ecda","#80bcff","#ff92b1","#c0dc7a"];
  const paths={
    pin:"M15 3l6 6-3 1-5 5v4l-8-8h4l5-5zM9 15l-6 6",
    folder:"M3 6a2 2 0 012-2h5l2 3h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 10h18",
    layers:"M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
    code:"M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18",
    star:"M12 2l3 7 7 .5-5.4 5 1.8 7-6.4-4-6.4 4 1.8-7-5.4-5L9 9z",
    grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    spark:"M12 1Q13 11 23 12Q13 13 12 23Q11 13 1 12Q11 11 12 1Z",
    search:"M17 10a7 7 0 11-14 0 7 7 0 0114 0zm-2 5 6 6",
    fold:"M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6",
    expand:"M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6",
    focus:"M8 3H5a2 2 0 00-2 2v3m13-5h3a2 2 0 012 2v3M3 16v3a2 2 0 002 2h3m8 0h3a2 2 0 002-2v-3M16 12a4 4 0 11-8 0 4 4 0 018 0",
    more:"M5 12h.01M12 12h.01M19 12h.01",right:"M9 6l6 6-6 6",down:"M6 9l6 6 6-6",back:"M20 12H4m7-7-7 7 7 7"
  };
  function icon(node,id){
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",paths[id]);if(id==="more")path.style.strokeWidth=3;
    svg.append(path);node.prepend(svg);
  }
  function control(parent,id,title,run,label=""){
    const b=action(parent,label,run,"cg-action");
    b.title=title;b.setAttribute("aria-label",title);b.dataset.cmd=id;icon(b,id);return b;
  }
  const read=f=>Array.isArray(f?.cardGroups)?f.cardGroups:[];
  const flowOf=t=>t?.localName?m.find(t):m.canvasItems.itemFlow(t);
  const key=t=>t.localName?"p:"+m.identity(m.members(t)[0]):"n:"+t.id;
  const parent=g=>m.flows.find(f=>read(f).includes(g));
  const groupOf=t=>{
    if(!t)return;
    const groups=read(flowOf(t));
    if(groups.length){const id=key(t);return groups.find(g=>g.ids.includes(id));}
  };
  // Like web cards, stacks have a minimum in canvas units only.
  const minStack={w:620,h:440};
  function stackSize(v){
    if(!v||![v.x,v.y,v.w,v.h].every(Number.isFinite))return;
    return {x:v.x,y:v.y,w:Math.max(minStack.w,v.w),h:Math.max(minStack.h,v.h)};
  }
  function load(values){
    if(!Array.isArray(values))return;
    const seen=new Set();
    return values.filter(g=>g&&typeof g.id==="string"&&typeof g.name==="string"&&Array.isArray(g.ids))
      .map(g=>({id:g.id,name:g.name.slice(0,80),color:/^#[0-9a-f]{6}$/i.test(g.color)?g.color:colors[0],
        area:g.area&&[g.area.x,g.area.y,g.area.w,g.area.h].every(Number.isFinite)&&g.area.w>0&&g.area.h>0?
          {x:g.area.x,y:g.area.y,w:g.area.w,h:g.area.h}:undefined,
        stack:stackSize(g.stack),icon:Object.hasOwn(paths,g.icon)?g.icon:"folder",side:!!g.side,fold:!!g.fold,
        links:Array.isArray(g.links)?[...new Set(g.links.filter(k=>typeof k==="string"&&/^[gpn]:.+/.test(k)&&k!=="g:"+g.id))]:[],
        ids:g.ids.filter(k=>typeof k==="string"&&!seen.has(k)&&seen.add(k))}));
  }
  const item=t=>({t,item:true,x:t.x,y:t.y,w:t.w,h:t.h});
  const all=()=>m.board().concat(m.noteBoxes().map(item));
  // Store a direct link once on its owning group. Never redirect it to a
  // first member, or rewrite Markdown to represent a group relationship.
  const folders=()=>m.flows.flatMap(read);
  const endpoint=t=>parent(t)?"g:"+t.id:key(t);
  function linkOwner(a,b){
    if(!a||!b||a===b||a.space===m.activeSpace()||b.space===m.activeSpace())return null;
    if(!parent(a))return parent(b)?linkOwner(b,a):null;
    if(parent(b)&&a.id>b.id)return linkOwner(b,a);
    if(!parent(b)&&groupOf(b)===a)return null;
    return {group:a,id:endpoint(b)};
  }
  function linked(a,b){
    const record=linkOwner(a,b);
    return !!record?.group.links?.includes(record.id);
  }
  function link(a,b,remove=false){
    const record=linkOwner(a,b);
    if(!record||linked(a,b)!==remove)return false;
    const {group,id}=record;
    const other=group===a?b:a;
    if(!parent(other)&&!all().some(box=>box.t===other))return false;
    if(remove)group.links=group.links.filter(k=>k!==id);
    else (group.links??=[]).push(id);
    refresh();
    return true;
  }
  function groupEdges(rects){
    const edges=[],targets=new Map();
    if(!frames.some(r=>r.g.links?.length))return edges;
    for(const t of rects.keys())targets.set(endpoint(t),t);
    for(const {g} of frames){
      if(g.space||!g.links?.length)continue;
      for(const id of g.links){
        const to=targets.get(id);
        if(to&&to!==g&&(parent(to)||groupOf(to)!==g))edges.push({from:g,to,folder:true});
      }
    }
    return edges;
  }
  function linkMenu(g,anchor){
    const box=choices("cg-links",anchor,"Connections · "+g.name);
    const options=frames.filter(r=>!r.g.space).map(r=>r.g)
      .concat(all().map(b=>b.t).filter(t=>!hidden.has(t)||linked(g,t)));
    for(const other of options.filter(t=>linkOwner(g,t)).sort((a,b)=>Number(linked(g,b))-Number(linked(g,a)))){
      const remove=linked(g,other);
      const name=parent(other)?other.name:other.localName?other.label:other.name||other.body?.split("\n")[0]||"Note";
      choice(box,(remove?"Disconnect · ":"Connect · ")+name,()=>{
        box.hidePopover();
        if(parent(g)&&(parent(other)||all().some(b=>b.t===other)))link(g,other,remove);
      },parent(other)?"folder":"route");
    }
    if(!box.querySelector("button"))el(box,"small","Add another card or group to connect.");
  }
  function boxes(g,source=all()){
    if(g.space)return g.space===m.activeSpace()?m.workspacePins().map(t=>({t})):[];
    const flow=parent(g),ids=new Set(g.ids);
    return source.filter(b=>flowOf(b.t)===flow&&ids.has(key(b.t)));
  }
  function frame(list,fold,stack){
    const x=Math.min(...list.map(b=>b.x))-24,y=Math.min(...list.map(b=>b.y))-68;
    if(fold&&stack)return {x:x+stack.x,y:y+stack.y,w:stack.w,h:stack.h};
    return {x,y,w:fold?1060:Math.max(384,Math.max(...list.map(b=>b.x+b.w))-x+24),
      h:fold?800:Math.max(...list.map(b=>b.y+b.h))-y+24};
  }
  // A resized frame reserves space without clipping cards moved beyond it.
  function expanded(g,list){
    const a=g.area,b=frame(list,false);
    if(!a)return b;
    const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
    return {x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y};
  }
  let focus=null,drag=null;
  const layer=el(surface,"div",null,"cg-layer");
  // The viewport clips. Only the inner plane moves, just like canvas notes.
  const plane=el(layer,"div",null,"cg-plane");
  const back=control(surface,"back","Previous canvas view · "+m.keyLabel("previousView"),()=>leave(true),"All cards");
  back.id="cg-back";back.hidden=layer.hidden=true;
  const nodes=new Map();
  const focusPref="kivo.groups.hideFocusExplanation";
  let notice,explained=false;
  function explainFocus(){
    if(!focus||explained||Services.prefs.getBoolPref(focusPref,false))return;
    explained=true;
    notice=el(surface,"section",null,"cg-explanation");
    notice.setAttribute("role","region");
    notice.setAttribute("aria-label","Group opened in Focus mode");
    el(notice,"strong","Opened in Focus mode");
    el(notice,"p","There wasn't room to expand this group without covering nearby cards. Choose All cards to return to your layout.");
    const foot=el(notice,"footer"),label=el(foot,"label");
    const check=el(label,"input");check.type="checkbox";
    el(label,"span","Don't show this again");
    check.onchange=()=>Services.prefs.setBoolPref(focusPref,check.checked);
    action(foot,"Dismiss",()=>notice.remove());
  }
  function leave(restore){
    if(!focus)return false;
    const old=focus;focus=null;back.hidden=true;notice?.remove();
    if(restore&&old.space===m.activeSpace())m.restoreCamera(old.view);
    m.refreshSidebar();m.redrawBoard();return true;
  }
  function fit(g,isolate=false,keepView=false){
    if(isolate&&focus?.g===g)return leave(true);
    const list=boxes(g);
    if(!list.length)return;
    if(!isolate&&g.fold&&crowded(g))isolate=true;
    m.clearCardSelection();m.closeOverview();m.library?.minimize();
    if(isolate)focus={g,space:m.activeSpace(),view:focus?.view||m.camera()};
    else {leave(false);m.rememberView();if(g.fold){g.fold=false;m.savePositions();}}
    const r=expanded(g,list);
    if(isolate){r.y-=48;r.h+=48;}
    const v=m.camera();
    const fits=keepView&&v.zoom<1&&r.x>=v.x&&r.y>=v.y&&
      (r.x+r.w-v.x)*v.zoom<=deck.clientWidth&&(r.y+r.h-v.y)*v.zoom<=deck.clientHeight;
    m.restoreCamera(fits?v:m.fitBounds([r],deck.clientWidth,deck.clientHeight));m.refreshSidebar();
  }
  function refresh(){
    for(const [g,node] of nodes)if(!g.space&&!parent(g)){node.remove();nodes.delete(g);}
    // A membership change already refreshes the sidebar via CardFlowsChanged.
    m.save();m.redrawBoard();
  }
  function change(label,flows,fn,relocate=[],destination=null,layout=[],pins){
    const space=m.activeSpace(),before=flows.map(f=>structuredClone(read(f)));
    const moved=relocate.filter(b=>flowOf(b.t)!==destination).map(({t,item})=>{
      const f=flowOf(t),pages=item?[]:m.members(t);
      return {t,item,f,pages:[...pages],index:item?-1:f.tabs.indexOf(pages[0])};
    });
    if(moved.length){
      m.freezeLayout(m.board());
      for(const {t,f,item} of moved){
        assign(f,null,[{t}]);
        if(item)t.flow=destination.unassigned?null:destination.id;
        else m.insert(t,destination,null,false);
      }
    }
    const prior=layout.length?all().filter(b=>layout.some(c=>c.t===b.t)):[];
    fn();
    const priorPins=pins&&{x:space.quickAccess.x,y:space.quickAccess.y};
    const positioned=layout.length&&m.moveBoxes(layout,pins);
    if(moved.some(b=>b.item))m.canvasItems.change();
    refresh();
    // View changes between an edit and Undo do not invalidate the edit.
    const signature=f=>JSON.stringify(read(f).map(({side,fold,...record})=>record));
    const after=flows.map(signature);
    m.offerUndo("card-groups",n=>n===1?label:n+" group changes",[{name:label,restore(){
      if(space!==m.activeSpace()||flows.some((f,i)=>!m.flows.includes(f)||signature(f)!==after[i]))return false;
      if(moved.some(({t,item,pages})=>flowOf(t)!==destination||
        (item?!m.noteBoxes().includes(t):m.members(t).length!==pages.length||pages.some((p,i)=>p!==m.members(t)[i]))))return false;
      if(positioned){
        const board=all();
        if(pins&&(space.quickAccess?.x!==pins.x||space.quickAccess.y!==pins.y))return false;
        if(!layout.every(c=>board.some(b=>b.t===c.t&&b.x===c.x&&b.y===c.y))||!m.moveBoxes(prior,priorPins))return false;
      }
      for(const {t,item,f,index} of moved.sort((a,b)=>a.index-b.index)){
        if(item)t.flow=f.unassigned?null:f.id;
        else m.insert(t,f,f.tabs[index],false);
      }
      const views=new Map(flows.flatMap(f=>read(f).map(g=>[g.id,{side:g.side,fold:g.fold}])));
      flows.forEach((f,i)=>f.cardGroups=before[i].map(g=>Object.assign(g,views.get(g.id))));
      if(moved.some(b=>b.item))m.canvasItems.change();
      leave(false);refresh();return true;
    }}]);
  }
  const folded=g=>g?.fold;
  // Build from the supplied boxes. The rendered frames can be empty in Page
  // view and asking for the board here would recurse during placement.
  function footprints(source,expanding=null){
    const space=m.activeSpace(),pins=m.workspacePins(),excluded=hiddenPins(space,pins);
    const groups=new Map(),loose=[];
    for(const b of source){
      const group=groupOf(b.t);
      if(excluded.has(b.t)&&(!group?.fold||group===expanding))continue;
      if(!group){loose.push(b);continue;}
      if(!groups.has(group))groups.set(group,[]);
      groups.get(group).push(b);
    }
    for(const [g,list] of groups){
      const bounds=g.fold&&g!==expanding?frame(list,true,g.stack):expanded(g,list);
      loose.push({...bounds,g});
    }
    const stack=pins.length&&stackSize(space.quickAccess);
    if(stack)loose.push(stack);
    return loose;
  }
  function placementBoxes(pages){
    return footprints(pages.concat(m.noteBoxes().map(item))).map(b=>({
      ...b,flow:b.g?parent(b.g):b.t?flowOf(b.t):null
    }));
  }
  // Only isolate the group when expanding it would cover a visible neighbor.
  function crowded(g){
    const layout=footprints(all(),g),a=layout.find(b=>b.g===g);
    if(!a)return false;
    const z=m.camera().zoom;
    const gap=Math.ceil(12/z),top=Math.max(gap,Math.ceil(38/z)-68);
    const overlaps=b=>a.x-gap<b.x+b.w&&a.x+a.w+gap>b.x&&
      a.y-top<b.y+b.h&&a.y+a.h+gap>b.y;
    return layout.some(b=>b!==a&&overlaps(b));
  }
  function saveFold(g,fold,side=g.side){
    const changed=g.side!==side;
    g.fold=fold;g.side=side;
    m.savePositions();
    if(changed)m.refreshSidebar();
    m.redrawBoard();
  }
  function toggle(g,both=false){
    if(!parent(g))return;
    const fold=focus?.g===g||!folded(g);
    if(focus)leave(true);
    if(!m.itemPicked(g))m.clearCardSelection();
    if(!fold&&crowded(g)){
      if(both){g.side=false;m.savePositions();}
      fit(g,true,true);
      explainFocus();
      return;
    }
    saveFold(g,fold,both?fold:g.side);
  }
  function assign(flow,g,list){
    const ids=new Set(list.map(b=>key(b.t)));
    for(const other of read(flow)){
      if(!other.ids.some(k=>ids.has(k)))continue;
      const before=other.fold?boxes(other):[];
      other.ids=other.ids.filter(k=>!ids.has(k));
      const rest=before.filter(b=>!ids.has(key(b.t)));
      if(rest.length){
        const old=frame(before,true,other.stack),base=frame(rest,true);
        other.stack={x:old.x-base.x,y:old.y-base.y,w:old.w,h:old.h};
      }
    }
    if(g){
      g.ids.push(...ids);g.side=false;
      if(g.links)g.links=g.links.filter(k=>!ids.has(k));
    }
  }
  function editor(flow,list=[],g=null){
    if(!flow||!m.flows.includes(flow))return;
    const d=el(document.documentElement,"dialog",null,"cg-editor");
    const form=el(d,"form");
    el(form,"h2",g?"Edit group":"New group");
    const label=el(form,"label","Group name"),name=el(label,"input");
    name.required=true;name.maxLength=80;name.value=g?.name||"New group";
    let color=g?.color||colors[read(flow).length%colors.length],symbol=g?.icon||"folder";
    for(const [kind,choices] of [["Icon",Object.keys(paths).slice(0,6)],["Color",colors]]){
      el(form,"strong",kind);
      const row=el(form,"div",null,"cg-choices");
      for(const v of choices){
        const choose=action(row,"",()=>{
          for(const b of row.children)b.setAttribute("aria-pressed",String(b===choose));
          if(kind==="Icon")symbol=v;else color=v;
        });
        choose.type="button";choose.title=kind==="Icon"?v:["Lilac","Orange","Mint","Blue","Rose","Lime"][colors.indexOf(v)];
        choose.setAttribute("aria-label",choose.title);
        choose.setAttribute("aria-pressed",String(v===symbol||v===color));
        if(kind==="Icon")icon(choose,v);else el(choose,"span").style.background=v;
      }
    }
    const sources=list.map(b=>flowOf(b.t)),mixed=sources.some(f=>f!==flow);
    const destination=mixed&&m.dialogField(form,"cg-destination","Move selected cards to",
      [["","Choose a flow"],...m.flows.map(f=>[f.id,f.name])]);
    const foot=el(form,"footer");
    el(foot,"small",flow.name+" · "+(g?boxes(g):list).length+" cards");
    action(foot,"Cancel",()=>d.close()).type="button";
    const submit=el(foot,"button",g?"Save":"Create group","primary");submit.type="submit";submit.disabled=mixed;
    if(mixed)destination.onchange=()=>{
      flow=m.flows.find(f=>f.id===destination.value);
      submit.disabled=!flow;
    };
    if(mixed)foot.querySelector("small").textContent=list.length+" cards";
    form.onsubmit=e=>{
      e.preventDefault();
      if(!name.value.trim())return name.focus();
      if(!m.flows.includes(flow)||g&&!parent(g)||submit.disabled||list.some((b,i)=>!all().some(v=>v.t===b.t)||flowOf(b.t)!==sources[i]))return d.close();
      const target=g||{id:crypto.randomUUID(),ids:[],side:false,fold:false};
      change(g?"Group updated":"Group created",[...new Set([flow,...sources])],()=>{
        Object.assign(target,{name:name.value.trim(),color,icon:symbol});
        if(!g){
          m.freezeLayout(m.board());
          (flow.cardGroups??=[]).push(target);
          assign(flow,target,list);
          m.expandSideFlow(flow.id);
        }
      },list,flow);
      d.close();m.clearCardSelection();
      if(!g&&list.length)fit(target);
    };
    d.onclose=()=>d.remove();d.showModal();name.select();
  }
  function create(list){
    if(list.length)editor(flowOf(list[0].t),list);
  }
  function choices(id,anchor,title){
    const p=m.popup(id,anchor);
    p.classList.add("cg-menu");
    p.setAttribute("aria-label",title);
    el(p,"strong",title);
    p.addEventListener("keydown",e=>{
      if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return;
      const buttons=[...p.querySelectorAll("button:enabled")],i=buttons.indexOf(e.target);
      e.preventDefault();e.stopPropagation();
      buttons[e.key==="Home"?0:e.key==="End"?buttons.length-1:
        (i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus();
    });
    queueMicrotask(()=>{
      if(!p.matches(":popover-open"))return;
      p.querySelector("button:enabled")?.focus({preventScroll:true});
    });
    return p;
  }
  function choice(p,label,run,glyph){
    const b=action(p,"",run,"choice");
    if(Object.hasOwn(paths,glyph))icon(b,glyph);
    else m.library.icon(b,glyph);
    el(b,"span",label);
    return b;
  }
  function menu(g,anchor){
    const f=parent(g);if(!f)return;
    const p=choices("cg-menu",anchor,g.name);
    function add(glyph,text,fn,enabled=true){
      const b=choice(p,text,()=>{p.hidePopover();if(parent(g)===f)fn();},glyph);b.disabled=!enabled;
    }
    const has=boxes(g).length>0;
    add("grid",m.itemPicked(g)?"Deselect group":"Select group",()=>m.selectFolder(g),has);
    add("layers","Select members",()=>{
      if(g.fold)fit(g);
      m.selectFolderMembers(g);
    },has);
    add("route","Connections",()=>linkMenu(g,anchor),has);
    add("search","Search group",()=>search(g,anchor),has);
    add("focus",focus?.g===g?"Exit focus":"Focus group",()=>fit(g,true),has);
    add(folded(g)?"expand":"fold",folded(g)?"Expand on canvas":"Collapse on canvas",()=>toggle(g),has);
    add("layers",folded(g)&&g.side?"Expand everywhere":"Collapse everywhere",()=>{
      if(focus)leave(true);
      if(folded(g)&&g.side)return toggle(g,true);
      m.clearCardSelection();saveFold(g,true,true);
    },has);
    add("expand","Fit group",()=>fit(g),has);
    if(g.area)add("fold","Fit frame to contents",()=>change("Frame fitted",[f],()=>{delete g.area;}));
    add("out","Open group in Float",()=>m.floatSelection(boxes(g),g),has);
    el(p,"hr");
    add("edit","Edit group…",()=>editor(f,[],g));
    add("note","New note",()=>{
      const list=boxes(g),r=list.length&&frame(list,false);
      const n=m.newNote(r?{x:r.x+24,y:r.y+r.h+8}:null,null,f,{floating:true});
      g.ids.push(key(n));g.side=false;refresh();m.jumpNote(n);m.editNote(n);
    });
    add("route","Move group to flow\u2026",()=>{
      const picker=choices("cg-destinations",anchor,"Move group and cards to");
      for(const dest of m.flows)choice(picker,dest.name,()=>{
        picker.hidePopover();
        if(!m.flows.includes(dest)||parent(g)!==f)return;
        const list=boxes(g),ids=list.map(b=>key(b.t));
        change("Group moved",[f,dest],()=>{
          f.cardGroups=f.cardGroups.filter(v=>v!==g);
          g.ids=ids;
          assign(dest,null,list);
          (dest.cardGroups??=[]).push(g);m.expandSideFlow(dest.id);
        },list,dest);
      },"layers").disabled=dest===f;
    },has);
    add("grid","Tidy into a grid",()=>tidy(g),has);
    el(p,"hr");
    add("folder","Ungroup cards",()=>change("Cards ungrouped",m.flows.filter(v=>v===f||read(v).some(a=>a.links?.includes("g:"+g.id))),()=>{
      if(focus?.g===g)leave(true);
      f.cardGroups=read(f).filter(a=>a!==g);
      for(const other of folders())if(other.links?.includes("g:"+g.id))other.links=other.links.filter(k=>k!=="g:"+g.id);
      m.clearCardSelection();
    }));
  }
  function tidy(g){
    const list=g.space?[]:boxes(g);if((!list.length&&!g.space)||list.some(b=>b.locked))return;
    const r=frame(list,false),cols=Math.ceil(Math.sqrt(list.length));
    const w=Math.max(...list.map(b=>b.w))+32,h=Math.max(...list.map(b=>b.h))+32;
    move(list.map((b,i)=>({...b,x:r.x+24+i%cols*w,y:r.y+68+Math.floor(i/cols)*h})));
    fit(g);
  }
  function move(changes,pins){
    const before=all().filter(b=>changes.some(c=>c.t===b.t)),space=m.activeSpace();
    const priorPins=pins&&{x:space.quickAccess.x,y:space.quickAccess.y};
    if(!m.moveBoxes(changes,pins))return;
    m.offerUndo("move-group",()=>"Group layout changed",[{name:"Group layout",restore(){
      if(space!==m.activeSpace()||changes.some(c=>!all().some(b=>b.t===c.t&&c.x===b.x&&c.y===b.y)))return false;
      if(pins&&(space.quickAccess?.x!==pins.x||space.quickAccess.y!==pins.y))return false;
      return m.moveBoxes(before,priorPins);
    }}]);
  }
  // A projection only. Keep the complete board for storage, Float and recovery.
  let hidden=new Set(),proxies=new Map(),frames=[];
  function project(board,enabled){
    hidden=new Set();proxies=new Map();frames=[];
    if(focus&&(!parent(focus.g)||focus.space!==m.activeSpace()))focus=null;
    if(!enabled)return board;
    const pins=m.workspacePins(),space=m.activeSpace();
    if(!pins.length&&!m.flows.some(f=>read(f).length))return board;
    const source=[...board,...m.noteBoxes().map(item)];
    const excluded=hiddenPins(space,pins);
    const index=new Map(source.map(b=>[key(b.t),b]));
    if(focus&&!focus.g.ids.some(id=>index.has(id)&&flowOf(index.get(id).t)===parent(focus.g)))focus=null;
    if(focus)for(const b of source)hidden.add(b.t);
    for(const flow of m.flows)for(const g of read(flow)){
      if(focus&&focus.g!==g)continue;
      const list=g.ids.map(id=>index.get(id)).filter(b=>b&&flowOf(b.t)===flow&&(focus||g.fold||!excluded.has(b.t)));
      if(!list.length)continue;
      const fold=!focus&&folded(g),r={...(fold?frame(list,true,g.stack):expanded(g,list)),g,list,fold};
      // Use spare space above the group for a readable header at small
      // scales, without moving stored cards or covering the previous row.
      if(!fold)r.room=source.reduce((gap,b)=>b.y+b.h<=r.y+68&&b.x<r.x+r.w&&b.x+b.w>r.x?
        Math.min(gap,Math.max(0,r.y-b.y-b.h)):gap,Infinity);
      if(drag?.g===g&&drag.bounds)Object.assign(r,drag.bounds);
      frames.push(r);
      for(const b of list){
        if(fold){hidden.add(b.t);proxies.set(b.t,r);}
        else hidden.delete(b.t);
      }
    }
    if(!focus&&pins.length){
      const r=pinFrame(space,source.concat(frames));
      frames.push(r);
      for(const t of excluded)hidden.add(t);
    }
    return hidden.size?board.filter(b=>!hidden.has(b.t)):board;
  }
  function projectLines(rects,view){
    if(!view)return;
    const cache=new Map();
    for(const r of frames)if(r.linkRect){
      rects.set(r.g,r.linkRect);
      if(r.fold)cache.set(r,r.linkRect);
    }
    for(const t of hidden){
      const r=proxies.get(t);
      if(!r){rects.delete(t);continue;}
      if(!cache.has(r))cache.set(r,{x:(r.x-view.x)*view.zoom,y:(r.y-view.y)*view.zoom,w:r.w*view.zoom,h:r.h*view.zoom});
      rects.set(t,cache.get(r));
    }
  }
  function search(g,anchor){
    const popup=m.popup("cg-search",anchor);
    popup.setAttribute("aria-label","Search "+g.name);
    popup.style.setProperty("--cg",g.color);
    const input=el(popup,"input");
    input.type="search";input.placeholder="Search names and URLs";
    input.setAttribute("aria-label",input.placeholder);
    const results=el(popup,"div",null,"cg-list");
    const empty=el(popup,"div","No matching cards","cg-empty");
    empty.setAttribute("role","status");
    const lookup=new Map(boxes(g).map(b=>[key(b.t),b]));
    const list=g.ids.map(id=>lookup.get(id)).filter(Boolean);
    drawList(results,list,popup);
    const terms=list.map(({t,item},i)=>{
      const fields=[results.children[i].title];
      if(!item)for(const page of m.members(t)){
        const url=page.linkedBrowser?.currentURI?.spec||"";
        fields.push(page.label,url);
        try{fields.push(decodeURI(url));}catch{}
      }
      return fields.join(" ").toLowerCase();
    });
    input.oninput=()=>{
      const query=input.value.trim().toLowerCase();
      for(const [i,row] of [...results.children].entries())row.hidden=!terms[i].includes(query);
      empty.hidden=!!results.querySelector("button:not([hidden])");
      results.scrollTop=0;
    };
    popup.onkeydown=e=>{
      const rows=[...results.querySelectorAll("button:not([hidden])")];
      const index=rows.indexOf(e.target);
      if(e.key==="Escape"){popup.hidePopover();anchor.focus();}
      else if(e.key==="Enter"&&e.target===input)rows[0]?.click();
      else if(e.key==="ArrowDown")(rows[index+1]||rows[0])?.focus();
      else if(e.key==="ArrowUp")(rows[index-1]||input).focus();
      else return;
      e.preventDefault();e.stopPropagation();
    };
    input.oninput();
    input.focus();
  }

  // The sidebar and folded canvas list use the same stable member IDs.
  // Changing their order must leave canvas coordinates and links untouched.
  function reorder(g,source,anchor,after){
    const f=parent(g),src=key(source),dest=key(anchor);
    if(!f||src===dest||!g.ids.includes(src)||!g.ids.includes(dest))return;
    const ids=g.ids.filter(k=>k!==src);
    ids.splice(ids.indexOf(dest)+Number(after),0,src);
    if(ids.indexOf(src)!==g.ids.indexOf(src))return change("Group reordered",[f],()=>{g.ids=ids;});
  }
  function beginOrder(e,row,root){
    if(e.button||!e.isPrimary||e.altKey||m.handActive())return;
    const g=root.parentNode.group,id=e.pointerId;
    const source=frames.find(r=>r.g===g)?.list.find(b=>b.t===row.source);
    if(!source)return;
    let marker,after,frame,y,active=false;
    const outside=p=>{
      const r=root.parentNode.getBoundingClientRect();
      return p.clientX<r.left||p.clientX>r.right||p.clientY<r.top||p.clientY>r.bottom;
    };
    function update(){
      const rect=root.getBoundingClientRect();
      const speed=y<rect.top+20?-7:y>rect.bottom-20?7:0;
      if(speed)root.scrollTop+=speed;
      marker?.removeAttribute("data-insert");
      marker=[...root.children].find(n=>n.getBoundingClientRect().bottom>y)||root.lastChild;
      const r=marker.getBoundingClientRect();
      after=y>r.top+r.height/2;
      marker.dataset.insert=after?"after":"before";
      if(speed)frame=requestAnimationFrame(update);
    }
    function move(p){
      if(p.pointerId!==id||(!active&&Math.hypot(p.clientX-e.clientX,p.clientY-e.clientY)<5))return;
      if(!active){
        active=true;row.setPointerCapture(id);row.setAttribute("data-moving","");
        row.suppress=true;
      }
      cancelAnimationFrame(frame);
      if(outside(p)){
        marker?.removeAttribute("data-insert");
        hover(p,[source],false,true);
        return;
      }
      clearTarget();
      y=p.clientY;update();
    }
    function finish(p){
      if(p.type==="keydown"&&p.key!=="Escape"||p.pointerId!=null&&p.pointerId!==id)return;
      if(p.type==="keydown"){p.preventDefault();p.stopImmediatePropagation();}
      for(const type of ["pointerup","pointercancel","deactivate","keydown"])window.removeEventListener(type,finish,true);
      window.removeEventListener("pointermove",move,true);
      cancelAnimationFrame(frame);
      marker?.removeAttribute("data-insert");row.removeAttribute("data-moving");
      if(row.hasPointerCapture(id))row.releasePointerCapture(id);
      clearTarget();
      if(!active||p.type!=="pointerup"||!root.isConnected||groupOf(row.source)!==g)return;
      if(outside(p)){
        hover(p,[source],false,true);
        return drop([source],p,true);
      }
      if(!marker||marker===row)return;
      const r=root.getBoundingClientRect();
      if(p.clientX<r.left||p.clientX>r.right||p.clientY<r.top||p.clientY>r.bottom)return;
      reorder(g,row.source,marker.source,after);
    }
    row.suppress=false;
    window.addEventListener("pointermove",move,true);
    for(const type of ["pointerup","pointercancel","deactivate","keydown"])window.addEventListener(type,finish,true);
  }
  function drawList(root,list,popup=null){
    // Keep rows and scroll position stable across camera updates.
    for(const [i,b] of list.entries()){
      const t=b.t,title=b.item?m.noteTitle(t):m.cardName(t);
      const image=b.item?t.icon:t.image,old=root.children[i];
      if(old?.source===t&&old.title===title&&old.image===image)continue;
      const row=action(root,"",e=>{
        if(row.suppress&&e.detail)return;
        popup?.hidePopover();
        m.openGroupMember(b);
      },"cg-member");
      if(!popup)row.onpointerdown=e=>beginOrder(e,row,root);
      row.ondragstart=e=>e.preventDefault();
      row.source=t;row.title=title;row.image=image;
      el(row,"small",String(i+1).padStart(2,"0"));
      if(b.item)m.canvasItems.noteIcon(row,t);
      else row.append(m.pageIcon(t));
      el(row,"span",title);
      icon(el(row,"span",null,"cg-next"),"right");
      if(old)old.replaceWith(row);
    }
  }
  // Keep resize offsets relative to the stack origin. Expanding never
  // writes the thumbnail dimensions into the underlying cards.
  function resizeStart(e,g,side,grip){
    if(e.button||!e.isPrimary||e.altKey||m.dragging()||focus)return;
    const r=frames.find(v=>v.g===g),flow=parent(g);
    if(!r||(!flow&&!g.space))return;
    e.stopPropagation();e.preventDefault();
    const view=m.camera(),base=frame(r.list,true);
    const rest=all().filter(b=>!hidden.has(b.t)).concat(frames.filter(v=>v!==r));
    const sx=Number(side.includes("e"))-Number(side.includes("w"));
    const sy=Number(side.includes("s"))-Number(side.includes("n"));
    const content=frame(r.list,false);
    const min=r.fold?minStack:{
      w:sx<0?r.x+r.w-content.x:content.x+content.w-r.x,
      h:sy<0?r.y+r.h-content.y:content.y+content.h-r.y
    };
    const d=drag={g},id=e.pointerId;
    grip.setPointerCapture(id);
    function motion(p){
      if(p.pointerId!==id)return;
      const x=p.clientX-e.clientX,y=p.clientY-e.clientY;
      if(!d.bounds&&Math.hypot(x,y)<4)return;
      const {gx,gy,...bounds}=m.dragBounds(r,{},view,rest,true,sx,sy,x,y,p,min.w,min.h);
      d.bounds=bounds;
      m.resizeGuides(view,gx,gy);m.redrawBoard();
    }
    function finish(p){
      if(d!==drag||(p.type==="keydown"?p.key!=="Escape":p.pointerId!==id))return;
      if(p.type==="keydown"){p.preventDefault();p.stopImmediatePropagation();}
      drag=null;
      window.removeEventListener("keydown",finish,true);
      grip.onpointermove=grip.onpointerup=grip.onlostpointercapture=null;
      if(grip.hasPointerCapture(id))grip.releasePointerCapture(id);
      m.resizeGuides(null);
      if(p.type==="pointerup"&&d.bounds&&parent(g)===flow&&g.fold===r.fold){
        const {x,y,w,h}=d.bounds;
        if(g.space)return savePins(g.space,{x,y,w,h});
        if(!r.fold){
          if(x===r.x&&y===r.y&&w===r.w&&h===r.h)return m.redrawBoard();
          return change("Group resized",[flow],()=>{g.area={x,y,w,h};});
        }
        const original=frame(r.list,true,g.stack);
        // Ignore subpixel rounding on the untouched axis.
        const width=Math.abs(w-r.w)*view.zoom<1?original.w:Math.round(w);
        const height=Math.abs(h-r.h)*view.zoom<1?original.h:Math.round(h);
        if(width===original.w&&height===original.h)return m.redrawBoard();
        change("Stack resized",[flow],()=>{g.stack={x:x-base.x,y:y-base.y,w:width,h:height};});
      }else m.redrawBoard();
    }
    grip.onpointermove=motion;
    grip.onpointerup=grip.onlostpointercapture=finish;
    window.addEventListener("keydown",finish,true);
  }
  function dragStart(e,g,node=nodes.get(g),card=null){
    if(!node||e.button||e.altKey||(!card&&e.target.closest("button,.cg-list,[data-full]"))||focus||drag)return;
    if(e.shiftKey){
      e.stopPropagation();e.preventDefault();m.selectFolder(g);return;
    }
    const picked=m.itemPicked(g);
    const groups=picked?frames.map(r=>r.g).filter(m.itemPicked):[g];
    const folders=groups.filter(v=>!v.space);
    const pin=frames.find(r=>r.g.space&&groups.includes(r.g));
    // Pinned is a shortcut surface. Its tabs have independent positions.
    const list=folders.flatMap(v=>boxes(v)).concat(picked?m.cardSelection():[]);
    if((!list.length&&!g.space)||list.some(b=>b.locked))return;
    e.stopPropagation();e.preventDefault();
    const view=m.camera(),z=view.zoom;
    const moving=new Set(list.map(b=>b.t));
    const pages=m.boardNodes(list.filter(b=>!b.item&&!hidden.has(b.t)).map(b=>b.t));
    const notes=[...surface.querySelectorAll(".canvas-note")].filter(n=>moving.has(n.note)&&!hidden.has(n.note));
    const elements=[...groups.map(v=>nodes.get(v)),...pages,...notes];
    const id=e.pointerId;
    node.setPointerCapture(id);
    const rest=all().filter(b=>!hidden.has(b.t)&&!moving.has(b.t)).concat(frames.filter(r=>!groups.includes(r.g)));
    const d=drag={g,view,anchor:list.find(b=>b.t===card)||frames.find(r=>r.g===g)||frame(list,folded(g),g.stack),rest};let dx=0,dy=0;
    function motion(event){
      if(event.pointerId!==id)return;
      const x=event.clientX-e.clientX,y=event.clientY-e.clientY;
      if(!dx&&!dy&&Math.hypot(x,y)<4)return;
      const delta=m.guidedMove(d,x,y,event.shiftKey);
      dx=Math.round(delta.dx);dy=Math.round(delta.dy);
      for(const n of elements){
        const s=n.note?1:z;
        n.style.translate=dx*s+"px "+dy*s+"px";
      }
      m.moveLines(list.concat(groups.map(t=>({t}))),dx*z,dy*z);
    }
    function end(event){
      if(event.pointerId!==id||drag!==d)return;
      drag=null;
      m.resizeGuides(null);
      window.removeEventListener("keydown",cancel,true);
      if(node.hasPointerCapture(id))node.releasePointerCapture(id);
      node.removeEventListener("pointermove",motion);
      node.removeEventListener("pointerup",end);
      node.removeEventListener("lostpointercapture",end);
      for(const n of elements)n.style.removeProperty("translate");
      if(event.type==="pointerup"&&g.space&&!list.length){
        const {x,y}=d.anchor;
        if(dx||dy)savePins(g.space,{x:x+dx,y:y+dy});
        else if(!node.hasAttribute("data-detail"))managePins();
        return;
      }
      if(event.type==="pointerup"&&(parent(g)||g.space===m.activeSpace())&&(dx||dy)){
        const pins=pin&&{x:pin.x+dx,y:pin.y+dy};
        const moved=list.map(b=>({...b,x:b.x+dx,y:b.y+dy}));
        if(folders.some(v=>v.area))change("Group moved",[...new Set(folders.map(parent))],()=>{
          for(const v of folders)if(v.area)v.area={...v.area,x:v.area.x+dx,y:v.area.y+dy};
        },[],null,moved,pins);
        else move(moved,pins);
      }
      m.redrawBoard();
    }
    function cancel(event){
      if(event.key==="Escape"){event.preventDefault();event.stopImmediatePropagation();end({pointerId:id});}
    }
    window.addEventListener("keydown",cancel,true);
    node.addEventListener("pointermove",motion);
    node.addEventListener("pointerup",end);
    node.addEventListener("lostpointercapture",end);
  }
  // Quick access shares stack geometry and gestures but never owns the tabs.
  const collections=new WeakMap();
  function savePins(space,props){
    space.quickAccess={...space.quickAccess,...props};
    m.savePositions();m.redrawBoard();
  }
  function hiddenPins(space,pins){
    const ids=new Set(Array.isArray(space?.quickAccess?.hidden)?space.quickAccess.hidden:[]);
    return new Set(ids.size?pins.filter(t=>ids.has(m.identity(t))).map(m.representative):[]);
  }
  function pinHidden(t){
    if(!m.isPinned(t))return false;
    const ids=m.owner(m.find(t))?.quickAccess?.hidden;
    return Array.isArray(ids)&&m.members(t).some(page=>ids.includes(m.identity(page)));
  }
  function setPinVisible(t,visible){
    const space=m.owner(m.find(t));
    if(!space)return;
    const hidden=space.quickAccess?.hidden;
    const ids=new Set(Array.isArray(hidden)?hidden:[]);
    const id=m.identity(t);
    const wasVisible=!ids.has(id);
    if(wasVisible===visible)return;
    if(visible)ids.delete(id);
    else ids.add(id);
    savePins(space,{hidden:[...ids]});
  }
  const pinTipPref="kivo.pins.explainedCanvas";
  function explainPin(){
    if(Services.prefs.getBoolPref(pinTipPref,false))return;
    // Let the invoking menu close and the Pinned section finish rendering.
    requestAnimationFrame(()=>{
      if(!m.workspacePins().length||Services.prefs.getBoolPref(pinTipPref,false))return;
      const tip=el(document.documentElement,"section",null,"cg-explanation qa-tip");
      tip.popover="auto";
      tip.setAttribute("aria-label","Pinned to the sidebar");
      el(tip,"strong","Pinned to the sidebar");
      el(tip,"p","Pinned cards stay in their Flow. To show a pin on the canvas too, choose Manage pins and turn on Canvas.");
      const foot=el(tip,"footer");
      action(foot,"Got it",()=>tip.hidePopover());
      action(foot,"Manage pins",()=>{tip.hidePopover();managePins();});
      tip.addEventListener("toggle",e=>{if(e.newState==="closed")tip.remove();});
      tip.showPopover();
      Services.prefs.setBoolPref(pinTipPref,true);
    });
  }
  function pinFrame(space,occupied){
    if(!collections.has(space))collections.set(space,{space,name:"Pinned",color:"#78efda",fold:true});
    const g=collections.get(space);
    if(!stackSize(space.quickAccess)){
      const x=occupied.length?Math.max(...occupied.map(b=>b.x+b.w))+100:0;
      const y=occupied.length?Math.min(...occupied.map(b=>b.y)):0;
      space.quickAccess={...space.quickAccess,x,y,w:1060,h:800};
      queueMicrotask(()=>m.savePositions());
    }
    return {...stackSize(space.quickAccess),...(drag?.g===g?drag.bounds:null),g,list:[],fold:true};
  }
  const pinnedFrame=()=>pinFrame(m.activeSpace(),all().concat(frames));
  function managePins(){
    if(!m.workspacePins().length)return;
    leave(true);m.closeOverview();m.library?.minimize();m.clearCardSelection();
    const frame=pinnedFrame();
    m.openGroup(frame.g,frame);
  }
  function buildPins(node,g){
    node.group=g;node.className="cg-frame cg-pinned";node.style.setProperty("--cg",g.color);
    node.setAttribute("data-fold","");
    const bar=el(node,"div",null,"cg-title");
    control(bar,"back","Back to canvas",()=>m.showLibraryCanvas());
    icon(bar,"pin");el(bar,"strong","Pinned");node.count=el(bar,"small");
    control(bar,"expand","Manage pinned cards",managePins);
    const face=el(node,"div",null,"cg-face");icon(face,"pin");el(face,"strong","Pinned");
    node.total=el(face,"small");node.icons=el(face,"div",null,"qa-icons");
    node.rows=el(node,"div",null,"cg-list");
    node.onpointerdown=e=>dragStart(e,g,node);
    m.resizeHandles(node,"Resize Pinned",(grip,side)=>grip.onpointerdown=e=>resizeStart(e,g,side,grip));
  }
  function drawPins(node,space,detail){
    const pins=m.workspacePins(),off=hiddenPins(space,pins);
    const rows=pins.map(t=>[m.identity(t),m.cardName(t),m.find(t)?.name,t.image,off.has(m.representative(t))]);
    const signature=JSON.stringify([detail,rows]);
    if(node.signature===signature&&pins.every((t,i)=>node.pins[i]===t))return;
    node.signature=signature;node.pins=pins;
    node.count.textContent=pins.length;
    node.total.textContent=pins.length+(pins.length===1?" shortcut":" shortcuts");
    node.icons.replaceChildren(...pins.slice(0,5).map(t=>m.pageIcon(t)));
    const root=node.rows,scroll=root.scrollTop,active=document.activeElement;
    const index=[...root.children].indexOf(active?.parentElement);
    root.replaceChildren();
    if(!detail)return;
    const intro=el(root,"div",null,"qa-intro");
    el(intro,"h2","Quick access");
    el(intro,"p","Choose which pinned sites also appear as cards on your canvas. Unpinning restores the card in its flow.");
    for(const [i,t] of pins.entries()){
      const [,title,flow,,disabled]=rows[i];
      const row=el(root,"div",null,"qa-row");
      const open=action(row,"",()=>m.openGroupMember({t}),"qa-open");
      open.title=title;open.append(m.pageIcon(t,20));
      const label=el(open,"span",title);el(label,"small",flow);
      const toggle=action(row,"Canvas",()=>setPinVisible(t,disabled),"qa-toggle");
      toggle.setAttribute("role","switch");toggle.setAttribute("aria-checked",String(!disabled));
      toggle.title="Show "+title+" on canvas";toggle.setAttribute("aria-label",toggle.title);
      toggle.prepend(document.createElement("i"));
      const unpin=action(row,"Unpin",()=>{
        if(!t.isConnected||!m.isPinned(t))return;
        if(pins.length===1&&node.hasAttribute("data-full"))m.showLibraryCanvas();
        m.togglePin(t);
      },"qa-unpin");
      unpin.setAttribute("aria-label","Unpin "+title);
    }
    if(index>0)root.children[Math.min(index,pins.length)].querySelector("."+active.className)?.focus({preventScroll:true});
    root.scrollTop=scroll;
  }
  function build(node,r){
    const {g,fold,list}=r;
    node.rows=null;node.replaceChildren();node.group=g;node.className="cg-frame";
    node.toggleAttribute("data-fold",fold);node.style.setProperty("--cg",g.color);
    const bar=el(node,"div",null,"cg-title");
    if(!focus)bar.title="Drag to move group · Shift-click to select";
    icon(bar,g.icon);el(bar,"strong",g.name).title=focus?g.name:g.name+" · Drag to move group";el(bar,"small",list.length+"");
    control(bar,"search","Search group",e=>search(g,e.currentTarget));
    const button=control(bar,"focus",focus?"Exit focus":"Focus group",()=>fit(g,true));
    if(!fold)el(button,"span",focus?"Exit focus":"Focus");
    control(bar,fold?"expand":"fold",fold?"Expand group":"Collapse group",()=>toggle(g));
    control(bar,"more","Group options",e=>menu(g,e.currentTarget));
    node.onpointerdown=e=>dragStart(e,g,node);
    node.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();menu(g,bar.offsetHeight?bar:node);};
    node.ondblclick=e=>{if(!e.target.closest("button,.note-grip,.cg-list"))fold?m.openGroup(g):toggle(g);};
    if(fold){
      const face=el(node,"div",null,"cg-face");
      icon(face,g.icon);
      el(face,"strong",g.name);
      el(face,"small",parent(g)?.name);
      const badge=el(face,"div",String(list.length),"cg-count");
      el(badge,"span",list.length===1?" card":" cards");
      node.rows=el(node,"div",null,"cg-list");
    }
    if(!focus)m.resizeHandles(node,"Resize group",(grip,side)=>{
      grip.onpointerdown=e=>resizeStart(e,g,side,grip);
    });
  }
  let found=null;
  // Finding something changes the camera only. In particular a saved stack
  // stays folded, even when there is enough room to expand it permanently.
  function locate(target){
    const space=m.activeSpace(),source=all();
    const pins=target===space || (target.localName && pinHidden(target));
    let rect,inside;
    if(pins){
      if(!m.workspacePins().length)return false;
      rect=pinnedFrame();
    }else if(parent(target)){
      const list=boxes(target,source);
      if(!list.length)return false;
      rect=folded(target)?frame(list,true,target.stack):expanded(target,list);
    }else{
      const member=target.localName?m.representative(target):target;
      rect=source.find(b=>b.t===member);
      if(!rect)return false;
      inside=groupOf(member);
    }
    m.clearCardSelection();
    m.library?.minimize();
    if(focus && focus.g!==inside)leave(true);
    if(!focus){
      if(folded(inside)){
        focus={g:inside,space,view:m.camera()};
        m.refreshSidebar();
      }else m.rememberView();
    }
    const view=m.fitBounds([rect],deck.clientWidth,deck.clientHeight);
    m.restoreCamera(view);
    found?.remove();
    const ring=el(plane,"div",null,"cg-found");
    found=ring;
    ring.setAttribute("aria-hidden","true");
    Object.assign(ring.style,{
      left:(rect.x-view.x)*view.zoom+"px",top:(rect.y-view.y)*view.zoom+"px",
      width:rect.w*view.zoom+"px",height:rect.h*view.zoom+"px"
    });
    ring.view=view;
    setTimeout(()=>{if(found===ring){ring.remove();found=null;}},1500);
    return true;
  }
  function draw(view,full=null){
    if(found && (!view || view.x!==found.view.x || view.y!==found.view.y || view.zoom!==found.view.zoom)){
      found.remove();found=null;
    }
    layer.toggleAttribute("data-full",!!full);
    layer.hidden=!view;back.hidden=!view||!focus;
    if(!focus)notice?.remove();
    if(notice)notice.hidden=!view;
    if(!view)return;
    plane.style.removeProperty("translate");
    const seen=new Set();
    for(const r of frames){
      const {g,list,fold}=r,z=view.zoom;
      seen.add(g);
      let node=nodes.get(g);
      if(!node){node=el(plane,"div");nodes.set(g,node);}
      node.hidden=!!full&&full!==g;
      node.toggleAttribute("data-picked",m.itemPicked(g));
      if(node.hidden)continue;
      const token=JSON.stringify([g.name,g.icon,g.color,fold,!!focus,list.length,parent(g)?.name]);
      if(node.token!==token){
        const animate=node.token&&node.hasAttribute("data-fold")!==fold;
        const motion=animate&&matchMedia("(prefers-reduced-motion: no-preference)").matches;
        if(g.space)buildPins(node,g);else build(node,r);
        node.token=token;
        if(motion)
          node.animate([{opacity:.4,scale:".85"},{opacity:1,scale:"1"}],{duration:230,easing:"ease-out"});
      }
      // Expand the outline in screen pixels only. Keep card coordinates,
      // snapping and the saved size of a collapsed stack unchanged.
      const inset=fold?0:Math.max(4,11-Math.round(24*z));
      const width=Math.round(r.w*z)+2*inset,height=Math.round(r.h*z)+inset;
      // Reserve the painted stack edge inside the same footprint as a card.
      const depth=fold&&!full?Math.min(5,Math.max(2,Math.round(Math.min(width,height)*.05))):0;
      const w=full?deck.clientWidth:width-depth,h=full?deck.clientHeight:height-depth;
      const x=full?0:Math.round((r.x-view.x)*z)-inset,y=full?0:Math.round((r.y-view.y)*z);
      const detail=fold&&(!!full||m.webPanels.liveAt(z)&&(!g.space||w>=305&&h>=180));
      node.toggleAttribute("data-mini",fold&&!detail&&(w<200||h<125));
      node.toggleAttribute("data-icon",fold&&!detail&&(w<100||h<72));
      node.toggleAttribute("data-detail",detail);
      node.toggleAttribute("data-full",!!full);
      node.style.setProperty("--depth",depth+"px");
      if(g.space)drawPins(node,g.space,detail);
      else if(detail)drawList(node.rows,list);
      const extra=fold?0:Math.min(Math.max(0,Math.floor(r.room*z)-3),Math.max(0,36-Math.round(68*z)));
      const band=fold?Math.min(h-2,44):Math.round(68*z)+extra-2;
      // Include the extra header room above small groups in the drop target.
      if(!g.space&&!full)r.linkRect={x,y:y-extra,w,h:fold?h:band};
      // Use the same header geometry for pointer and keyboard interaction.
      const compact=!fold&&band<35;
      const scale=Math.min(1,Math.max(.01,band/(compact?16:44)),Math.max(.01,(w-2)/155));
      Object.assign(node.style,{width:w+"px",height:(h+extra)+"px",transform:"translate("+x+"px,"+(y-extra)+"px)"});
      node.style.setProperty("--cg-scale",scale);
      node.style.setProperty("--cg-radius",Math.min(21,Math.round(24*z)+3)+"px");
      node.toggleAttribute("data-small",w<300);node.toggleAttribute("data-tiny",w<160);
      node.toggleAttribute("data-compact",compact);
      node.style.setProperty("--cg-band",Math.max(1,band)+"px");
    }
    for(const [g,node] of nodes)if(!seen.has(g)){node.remove();nodes.delete(g);}
  }
  function putIn(g,list){
    const f=parent(g);
    if(!f||!list?.length)return false;
    const flows=new Set([f,...list.map(b=>flowOf(b.t))]);
    if([...flows].some(v=>!m.flows.includes(v)))return false;
    const additions=list.filter(b=>groupOf(b.t)!==g);
    if(!additions.length)return false;
    // Append below existing members, keeping the stack origin and their layout.
    const current=boxes(g),layout=[];
    if(current.length){
      const r=frame(current,false);
      let x=r.x+24;
      for(const b of additions){
        if(b.locked)continue;
        layout.push({...b,x,y:r.y+r.h+8});
        x+=b.w+32;
      }
    }
    change("Group membership changed",[...flows],()=>{
      m.freezeLayout(m.board());
      const foldedSide=g.side;
      assign(f,g,additions);g.side=foldedSide;
      m.clearCardSelection();
    },additions,f,layout);
    return true;
  }
  function toFlow(f,list,before){
    if(!list?.length||!m.flows.includes(f))return false;
    const flows=new Set([f,...list.map(b=>flowOf(b.t))]);
    if([...flows].some(v=>!m.flows.includes(v)))return false;
    if(flows.size===1&&list.every(b=>!groupOf(b.t)))return false;
    change(flows.size===1?"Removed from group":"Cards moved",[...flows],()=>{
      assign(f,null,list);
      if(before!==undefined){
        m.freezeLayout(m.board());
        m.insert(list[0].t,f,before,false);
      }
      m.clearCardSelection();m.expandSideFlow(f.id);
    },list,f);
    return true;
  }
  function membership(t,anchor){
    const f=flowOf(t),current=groupOf(t);
    const p=choices("cg-menu",anchor,"Group in "+f.name);
    const list=all().filter(b=>b.t===(t.localName?m.representative(t):t));
    for(const g of read(f))choice(p,g.name,()=>{p.hidePopover();putIn(g,list);},g.icon).disabled=g===current;
    choice(p,"New group…",()=>{p.hidePopover();editor(f,list);},"folder");
    if(current)choice(p,"Remove from group",()=>{
      p.hidePopover();change("Removed from group",[f],()=>assign(f,null,list));
    },"back");
  }
  function sidebar(root,f,tabs,render){
    const groups=read(f);
    if(!groups.length)return;
    const list=tabs.map(m.representative).filter((t,i,a)=>a.indexOf(t)===i).concat(m.noteBoxes().filter(n=>flowOf(n)===f));
    const lookup=new Map(list.map(t=>[key(t),t]));
    for(const g of groups){
      const members=g.ids.map(id=>lookup.get(id)).filter(Boolean);
      const section=el(root,"div",null,"cg-folder");
      section.style.setProperty("--cg",g.color);section.group=g;
      const row=el(section,"div",null,"cg-row");
      const fold=control(row,g.side?"right":"down","Toggle sidebar group",()=>{g.side=!g.side;m.savePositions();m.refreshSidebar();});
      fold.setAttribute("aria-expanded",String(!g.side));
      const name=action(row,"",()=>members.length?fit(g,true):menu(g,row),"cg-name");
      icon(name,g.icon);el(name,"span",g.name);name.title=g.name;
      name.setAttribute("aria-pressed",String(focus?.g===g));
      el(row,"small",String(members.length));
      control(row,"more","Group options",()=>menu(g,row));
      row.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();menu(g,row);};
      if(g.side)continue;
      const body=el(section,"div",null,"cg-children");
      for(const t of members){
        if(t.localName)render(t,body);
        else{
          const n=action(body,"",()=>m.jumpNote(t),"cg-note");
          m.canvasItems.noteIcon(n,t);el(n,"span",m.noteTitle(t));
          n.noteItem=t;
          m.wireSidebarDrag(n,t);
          n.oncontextmenu=e=>{e.preventDefault();membership(t,n);};
        }
      }
    }
  }
  let target=null;
  const hint=el(document.documentElement,"div",null,"cg-drop-hint");
  hint.hidden=true;
  function clearTarget(){
    target?.removeAttribute("data-drop");target=null;hint.hidden=true;
  }
  function insideCanvas(e){
    const r=layer.getBoundingClientRect();
    return !layer.hidden&&!m.peek&&!layer.hasAttribute("data-full")&&
      e.clientX>=r.left&&e.clientX<r.right&&e.clientY>=r.top&&e.clientY<r.bottom;
  }
  function hover(e,list,fromPin=false,extract=false){
    clearTarget();
    const x=e.clientX,y=e.clientY;
    const hit=document.elementFromPoint(x,y);
    const side=hit?.closest?.("#pins-sidebar");
    if(side){
      const pins=hit.closest(".pins-grid,.side-pins-heading");
      if(pins&&!fromPin&&list.every(b=>b.t.localName)&&list.some(b=>!m.isPinned(b.t)))target=pins;
      else target=hit.closest(".cg-folder")||hit.closest(".side-flow-heading")?.querySelector(".side-flow");
    }else if(!layer.hidden&&!m.peek&&!layer.hasAttribute("data-full")){
      // Expanded frames pass pointer input through to their pages. Use bounds
      // so a dragged card, the capture shield and gaps are all valid targets.
      const r=layer.getBoundingClientRect();
      if(x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom){
        for(const node of [...plane.children].reverse()){
          if(node.hidden||list.every(b=>groupOf(b.t)===node.group))continue;
          const box=node.getBoundingClientRect();
          if(x>=box.left&&x<box.right&&y>=box.top&&y<box.bottom){target=node;break;}
        }
      }
    }
    if(!target&&!side&&!fromPin&&(extract||e.shiftKey)&&insideCanvas(e)&&
      list.some(b=>groupOf(b.t))&&!list.some(b=>b.locked))target=layer;
    if(!target)return false;
    const g=target.group,f=target.flow;
    if(g?.space&&(fromPin||list.some(b=>!b.t.localName)||list.every(b=>m.isPinned(b.t)))){target=null;return false;}
    if(g&&list.every(b=>groupOf(b.t)===g)){target=null;return false;}
    target.dataset.drop=f?"flow":"";
    const dest=g?parent(g):f;
    const cross=dest&&list.some(b=>flowOf(b.t)!==dest);
    hint.textContent=target===layer?"Remove from group":g?.space?"Pin to sidebar":g?(cross?"Move to "+dest.name+" / ":"Add to ")+g.name:
      f?"Move to "+f.name:"Pin to sidebar";
    hint.style.setProperty("--cg",g?.color||"var(--card-accent)");
    hint.hidden=false;
    hint.style.left=Math.max(4,Math.min(x+14,innerWidth-hint.offsetWidth-6))+"px";
    hint.style.top=Math.min(y+16,innerHeight-hint.offsetHeight-6)+"px";
    return true;
  }
  function detach(list,layout){
    const flows=[...new Set(list.map(b=>flowOf(b.t)))];
    if(flows.some(f=>!m.flows.includes(f)))return false;
    change("Removed from group",flows,()=>{
      for(const f of flows)assign(f,null,list.filter(b=>flowOf(b.t)===f));
      m.clearCardSelection();
    },[],null,layout);
    return true;
  }
  function drop(list,e,extract=false,layout=[]){
    const node=target;
    clearTarget();
    if(!node?.isConnected||!list?.length)return false;
    if(node===layer){
      if(!e||!(extract||e.shiftKey)||!insideCanvas(e))return false;
      if(extract){
        const [b]=list,r=layer.getBoundingClientRect(),v=m.camera();
        layout=[{...b,x:Math.round(v.x+(e.clientX-r.left)/v.zoom-b.w/2),
          y:Math.round(v.y+(e.clientY-r.top)/v.zoom-b.h/2)}];
      }
      if(!layout.length)return false;
      return detach(list,layout);
    }
    if(node.flow)return toFlow(node.flow,list);
    if(node.group&&!node.group.space)return putIn(node.group,list);
    for(const b of list)if(b.t.localName&&!m.isPinned(b.t))m.togglePin(b.t);
    return true;
  }
  window.addEventListener("keydown",e=>{
    if(e.target.closest?.("input,textarea,[contenteditable=true]")||document.querySelector("dialog[open],:popover-open,#fly"))return;
    if(m.draggingSidebar?.())return;
    if(e.key==="Escape"&&focus&&!m.cardSelection().length){
      e.preventDefault();e.stopImmediatePropagation();leave(true);
    }else if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.code==="KeyG"&&m.cardSelection().length){
      e.preventDefault();e.stopImmediatePropagation();create(m.cardSelection());
    }
  },true);
  function reveal(t){
    const g=groupOf(t);
    if(focus&&focus.g!==g)leave(false);
    // Member navigation must respect the same clearance as the expand button.
    // Keep the saved stack compact while the member is temporarily in focus.
    if(g&&folded(g)&&!focus){
      if(crowded(g))fit(g,true,true);
      else saveFold(g,false);
    }
  }
  function fitFlow(flow){
    const board=all().filter(b=>flowOf(b.t)===flow);
    const list=board.filter(b=>!folded(groupOf(b.t)));
    for(const g of read(flow))if(folded(g)){
      const members=boxes(g,board);if(members.length)list.push(frame(members,true,g.stack));
    }
    if(!list.length)return;
    leave(false);m.closeOverview();m.clearCardSelection();m.rememberView();
    m.restoreCamera(m.fitBounds(list,deck.clientWidth,deck.clientHeight));
  }
  m.cardGroups={parent,link,linked,linkOwner,linkMenu,groupEdges,placementBoxes,managePins,pinnedFrame,pinHidden,setPinVisible,explainPin,load,fit,boxes,reveal,fitFlow,toFlow,groupOf,create,editor,project,draw,projectLines,sidebar,membership,hover,drop,reorder,item,
    locate,dragSelection:(e,g,t)=>dragStart(e,g,nodes.get(g),t),
    exit:()=>leave(true),hidden:t=>hidden.has(t),pan:offset=>plane.style.translate=offset,
    get frames(){return frames;},get focused(){return focus?.g;},get dragging(){return !!drag;}};
})();

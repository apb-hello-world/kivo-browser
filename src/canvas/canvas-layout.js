// Positions are workspace CSS pixels at 100%. Flow order is a separate index.
(() => {
  const m=window.CardFlows, xy=m.coordinates;
  const deck=gBrowser.tabpanels, surface=deck.parentElement;
  const selected=new Set(), undo=new WeakMap();
  const alive=t=>t?.isConnected && !t.closing;
  const snap=()=>Services.prefs.getBoolPref("cardbrowser.gridSnap",true);
  const grid=m.canvasGrid=32;
  const intersects=(a,b)=>a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y;
  function put(b) {
    const p={space:m.activeSpace().id,x:b.x,y:b.y,locked:!!b.locked};
    for (const page of m.members(b.t)) xy.set(page,p);
  }
  // Tab selection switches to Page before the next layout. Remember the view
  // that requested the card, without changing any saved or explicit positions.
  const requests=new WeakMap();
  m.planNewCard=(tab,flow)=>{
    const space=m.activeSpace();
    if(!space.free){
      const emptyFlow=!flow.tabs.length&&(space.canvas||m.noteBoxes().length);
      if(emptyFlow||m.workspacePins().length)m.freezeLayout(m.board());
    }
    if(space.free)requests.set(tab,{space,view:space.canvas});
  };
  function median(values){
    values.sort((a,b)=>a-b);
    return (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2;
  }
  function placeNear(b,layout,view,width,height){
    const viewport=view&&{x:view.x,y:view.y,w:width/view.zoom,h:height/view.zoom};
    const visible=viewport?layout.filter(a=>intersects(a,viewport)):layout;
    const flow=m.find(b.t),peers=visible.filter(a=>a.flow===flow);
    const anchors=peers.length?peers:visible;
    const available=rect=>!layout.some(a=>intersects(a,rect));
    if(!anchors.length){
      const x=viewport?Math.round(viewport.x+(viewport.w-b.w)/2):0;
      const y=viewport?Math.round(viewport.y+(viewport.h-b.h)/2):0;
      if(available({...b,x,y})){Object.assign(b,{x,y});return;}
    }
    // A distant outlier shouldn't pull the target away from a cluster.
    const near=anchors.length?anchors:layout;
    const cx=median(near.map(a=>a.x+a.w/2)),cy=median(near.map(a=>a.y+a.h/2));
    const candidates=[];
    for(const a of layout){
      const gap=a.g&&!a.g.fold?Math.max(48,Math.ceil(12/(view?.zoom||1))):48;
      for(const [x,y] of [[a.x+a.w+gap,a.y],[a.x,a.y+a.h+gap],[a.x-b.w-gap,a.y],[a.x,a.y-b.h-gap]]){
        const rect={x,y,w:b.w,h:b.h};
        const outside=viewport&&!intersects(rect,viewport);
        const rank=outside?2:peers.length&&a.flow!==flow?1:0;
        candidates.push({rect,rank,distance:(x+b.w/2-cx)**2+(y+b.h/2-cy)**2});
      }
    }
    candidates.sort((a,b)=>a.rank-b.rank||a.distance-b.distance);
    // At least the slot beyond the rightmost edge is always available.
    const {rect}=candidates.find(c=>available(c.rect));
    b.x=rect.x;b.y=rect.y;
  }
  function boxes(rows,width,height,cardWidth,cardHeight,arrange=false) {
    const free=m.activeSpace().free;
    const output=[],placed=[],missing=[];
    let y=0,dirty=false;
    const columns=Math.ceil(Math.sqrt(rows.reduce((n,r)=>n+r.length,0)));
    for (const row of rows) {
      let x=0,h=0;
      for (const [i,t] of row.entries()) {
        if (arrange && i && !(i%columns)) {x=0;y+=h+48;h=0;}
        const w=cardWidth(t,width),heightPx=cardHeight(t,height);
        const saved=free && xy.get(t);
        const p=saved?.space && saved.space!==m.activeSpace().id ? null : saved;
        const b={t,w,h:heightPx,x,y,i,locked:!!p?.locked};
        if (p && (!arrange || p.locked)) {
          b.x=p.x;b.y=p.y;
          (p.place ? missing : placed).push(b);
        } else if (free || arrange) missing.push(b);
        output.push(b);
        x+=w+(arrange?48:0);
        h=Math.max(h,heightPx);
      }
      y+=h+(arrange?128:0);
    }
    // Notes and files occupy workspace coordinates too, even offscreen or
    // in a different flow. Only move cards that still need a position.
    let layout,fixed;
    for (const b of missing) {
      const request=!arrange&&requests.get(b.t);
      if(!arrange)requests.delete(b.t);
      if(request&&request.space===m.activeSpace()&&!xy.has(b.t)){
        layout??=m.cardGroups.placementBoxes(placed);
        placeNear(b,layout,request.view,width,height);
      }else{
        fixed??=placed.concat(m.noteBoxes());
        let obstacle;
        while ((obstacle=fixed.find(p=>intersects(p,b)))) {
          const below=obstacle.y+obstacle.h+48,right=obstacle.x+obstacle.w+48;
          if (!arrange && below-b.y<right-b.x) b.y=below;
          else b.x=right;
        }
      }
      placed.push(b);
      fixed?.push(b);
      if(layout)layout.push({...b,flow:m.find(b.t)});
      if (!arrange) {put(b);dirty=true;}
    }
    if (dirty) m.save();
    return output;
  }
  m.canvasBoxes=boxes;
  m.freezeLayout=before=>{
    const space=m.activeSpace();
    if (space.free) return;
    before.forEach(put);
    space.free=true;
  };
  m.placeResizedCard=put;
  function visible() {return m.board().filter(b=>!m.cardGroups.hidden(b.t));}
  function items(){
    return m.noteBoxes().filter(t=>!m.cardGroups.hidden(t)).map(t=>({t,item:true,x:t.x,y:t.y,w:t.w,h:t.h}));
  }
  function saveLayout(before,changes,pins) {
    const space=m.activeSpace();
    const moved=changes.filter(b=>b.item);
    const previous=moved.map(({t})=>({t,x:t.x,y:t.y}));
    const priorPins=pins&&{x:space.quickAccess.x,y:space.quickAccess.y};
    undo.set(space,{free:!!space.free,before,previous,view:m.camera(),priorPins,pins});
    if(pins)Object.assign(space.quickAccess,pins);
    // The first manual move stores every previously automatic position.
    const positions=space.free?changes:before;
    m.freezeLayout(before);
    for(const b of changes){
      if(b.item) Object.assign(b.t,{x:b.x,y:b.y});
      else put(b);
    }
    if(moved.length) m.canvasItems.savePositions();
    m.saveCanvasPositions(positions);
    refreshActions();
    m.redrawBoard();
  }
  m.moveBoxes=(changes,pins)=>{
    const all=m.board(),local=new Set(m.noteBoxes());
    if(!changes.length||!changes.every(b=>b.item?local.has(b.t):all.some(a=>a.t===b.t&&!a.locked)))return false;
    saveLayout(all,changes,pins);
    return true;
  };
  function revert() {
    const space=m.activeSpace(),state=undo.get(space);
    if (!state) return;
    undo.delete(space);
    if(state.pins&&space.quickAccess?.x===state.pins.x&&space.quickAccess.y===state.pins.y)
      Object.assign(space.quickAccess,state.priorPins);
    const current=m.board();
    for (const b of state.before) {
      if (!alive(b.t) || !space.flows.includes(m.find(b.t))) continue;
      const item=current.find(c=>c.t===m.representative(b.t));
      if (item) put({...b,t:item.t});
    }
    if (!state.free) current.forEach(b=>m.members(b.t).forEach(t=>xy.delete(t)));
    space.free=state.free;
    if(state.previous.length){
      const currentItems=new Set(m.noteBoxes());
      for(const {t,x,y} of state.previous) if(currentItems.has(t)) Object.assign(t,{x,y});
      m.canvasItems.savePositions();
    }
    m.restoreCamera(state.view);
    m.saveCanvasPositions(current);
    refreshActions();
  }
  function fit(list=[...visible(),...items(),...m.cardGroups.frames]) {
    if (!list.length) return;
    m.rememberView();
    m.restoreCamera(m.fitBounds(list,deck.clientWidth,deck.clientHeight));
  }
  m.fitBounds=(list,width,height)=>{
    const x=Math.min(...list.map(b=>b.x)),y=Math.min(...list.map(b=>b.y));
    const w=Math.max(...list.map(b=>b.x+b.w))-x,h=Math.max(...list.map(b=>b.y+b.h))-y;
    const zoom=Math.max(m.minimumZoom,Math.min(1,(width-64)/w,(height-64)/h));
    return {x:x+(w-width/zoom)/2,y:y+(h-height/zoom)/2,zoom};
  };
  m.organize=()=>{
    m.closeOverview();
    saveLayout(m.board(),m.board(true));
    fit();
  };
  m.selectBranch=tabs=>{
    m.closeOverview();
    selected.clear();
    for (const t of tabs) selected.add(t);
    const cards=selection();
    if (cards.length) fit(cards);
    changed();
  };
  m.arrangeBranch=tabs=>{
    m.closeOverview();
    const all=m.board(), moving=all.filter(b=>tabs.includes(b.t));
    const fixed=all.filter(b=>!tabs.includes(b.t)||b.locked).concat(m.noteBoxes());
    const root=moving.find(b=>b.t===tabs[0]);
    if (!root) return;
    const graph=m.graph(),columns=[],points=[];
    for (const t of tabs) {
      const b=moving.find(p=>p.t===t);
      if (!b) continue;
      const depth=points.find(p=>p.t===graph.parent.get(t))?.depth;
      const d=depth==null?0:depth+1;
      points.push({...b,depth:d});
      columns[d]=Math.max(columns[d]||0,b.w+96);
    }
    for (const b of points) {
      if (b.locked) continue;
      b.x=root.x+columns.slice(0,b.depth).reduce((a,w)=>a+w,0);
      b.y=root.y;
      let hit;
      while ((hit=fixed.find(p=>intersects(p,b)))) b.y=hit.y+hit.h+64;
      fixed.push(b);
    }
    saveLayout(all,points);
    fit(points);
  };
  m.fitCanvas=()=>{m.closeOverview();fit();};
  m.fitSelection=()=>fit(selection().concat(selectedFrames()));
  m.fitItems=items=>{m.closeOverview();fit(items);};
  m.undoCanvas=revert;
  m.canUndoCanvas=()=>undo.has(m.activeSpace());
  m.toggleLock=t=>{
    const all=m.board(),b=all.find(b=>b.t===m.representative(t));
    if (!b) return;
    saveLayout(all,[{...b,locked:!b.locked}]);
  };
  function selection() {return visible().concat(items()).filter(b=>selected.has(b.t));}
  // Frame selections must never implicitly pin, delete or regroup their members.
  const selectedFrames=()=>m.cardGroups.frames.filter(r=>selected.has(r.g));
  function toggleCard(t){
    if(selected.delete(t))return;
    selected.delete(m.cardGroups.groupOf(t));
    selected.add(t);
  }
  m.selectFolder=g=>{
    if(!m.cardGroups.parent(g)&&g.space!==m.activeSpace())return;
    if(!selected.delete(g)){
      if(!g.space)for(const b of m.cardGroups.boxes(g))selected.delete(b.t);
      selected.add(g);
    }
    changed();
  };
  let refreshAfterProjection=false;
  m.selectFolderMembers=g=>{
    selected.clear();
    for(const b of m.cardGroups.boxes(g))selected.add(b.t);
    // Expanding a compact group can change visibility on the next board draw.
    refreshAfterProjection=true;
    m.redrawBoard();
  };
  const toolbar=m.el(surface,"div");
  toolbar.id="canvas-selection";
  toolbar.hidden=true;
  toolbar.setAttribute("role","group");
  toolbar.setAttribute("aria-label","Canvas selection");
  const count=m.el(toolbar,"strong");
  const fitButton=m.action(toolbar,"Fit",m.fitSelection);
  m.cardSelection=selection;m.clearCardSelection=clear;
  const groupButton=m.action(toolbar,"Group",()=>m.cardGroups.create(selection()));
  groupButton.id="group-selection";
  const floatButton=m.action(toolbar,"Float",()=>m.floatSelection(selection()));
  const pair=m.action(toolbar,"Connect pair",()=>{
    if(selected.size!==2)return;
    const [a,b]=selected;
    m.cardGroups.link(a,b,m.cardGroups.linked(a,b));
    refreshActions();
  });
  fitButton.title="Zoom to fit selection";
  const moveButton=m.action(toolbar,"Move to flow",()=>{
    const box=m.popup("selection-flow",moveButton);
    box.setAttribute("aria-label","Move selection to flow");
    m.el(box,"strong","Move selection to flow");
    const list=selection();
    for(const f of m.flows){
      const moving=list.filter(b=>(b.item?m.canvasItems.itemFlow(b.t):m.find(b.t))!==f);
      const button=m.action(box,f.name,()=>{
        box.hidePopover();
        if(!m.flows.includes(f))return;
        const current=selection().filter(b=>moving.some(prev=>prev.t===b.t));
        if(!current.length)return;
        // Freeze row positions before reordering tabs so the board stays put.
        const view=m.camera();
        m.freezeLayout(m.board());
        const tabs=current.filter(b=>!b.item).map(b=>b.t);
        const record=tabs.length && m.trackChange("Moved cards",f.name,tabs.flatMap(t=>m.members(t)));
        for(const t of tabs)m.insert(t,f,null,false);
        if(record)record();
        const notes=current.filter(b=>b.item);
        for(const b of notes)b.t.flow=f.unassigned?null:f.id;
        if(notes.length)m.canvasItems.change();
        m.save();
        m.renderPins();
        m.refreshOverview();
        m.restoreCamera(view);
      });
      button.disabled=!moving.length;
    }
    const r=moveButton.getBoundingClientRect();
    box.style.top=Math.max(6,r.top-box.offsetHeight-8)+"px";
    box.querySelector("button:enabled")?.focus();
  });
  const movable=()=>selection().filter(b=>!b.locked);
  function align(axis){
    const list=movable();
    if(list.length<2)return;
    const start=Math.min(...list.map(b=>b[axis]));
    saveLayout(m.board(),list.map(b=>({...b,[axis]:start})));
  }
  const left=m.action(toolbar,"Align left",()=>align("x"));
  const topEdge=m.action(toolbar,"Align top",()=>align("y"));
  const pages=()=>selection().filter(b=>!b.item);
  const pin=m.action(toolbar,"",()=>{
    const list=pages(),value=list.some(b=>!m.isPinned(b.t));
    for(const b of list)if(m.isPinned(b.t)!==value)m.togglePin(b.t);
    refreshActions();
  });
  const lock=m.action(toolbar,"",()=>{
    const list=pages(),locked=list.some(b=>!b.locked);
    if(list.length)saveLayout(m.board(),list.map(b=>({...b,locked})));
  });
  const undoButton=m.action(toolbar,"Undo layout",revert);
  const remove=m.action(toolbar,"Delete",async()=>{
    const list=selection(),space=m.activeSpace();
    if(!list.length)return;
    const notes=list.filter(b=>b.item).map(b=>b.t);
    const tabs=list.filter(b=>!b.item).flatMap(b=>m.members(b.t));
    const docs=tabs.map(t=>t.linkedBrowser?.browsingContext?.currentWindowGlobal);
    const unchanged=()=>space===m.activeSpace()&&!m.keepingView&&
      list.length===selection().length&&list.every(b=>selected.has(b.t))&&
      notes.every(n=>m.noteBoxes().includes(n)&&!m.canvasItems.editing(n))&&
      tabs.every((t,i)=>t.isConnected&&!t.closing&&m.find(t)&&!m.floatBrowser?.(t)&&
        t.linkedBrowser?.browsingContext?.currentWindowGlobal===docs[i]&&m.members(t).every(p=>tabs.includes(p)));
    if(!unchanged())return;
    const ok=await m.confirmSync("Delete selected cards?","Delete",box=>{
      if(tabs.length)m.el(box,"p","Close "+tabs.length+(tabs.length===1?" page.":" pages.")+" You can reopen closed pages from Card history.");
      if(tabs.some(t=>m.isPinned(t)))m.el(box,"strong","This includes pinned cards.");
      if(notes.length)m.el(box,"p","Move "+notes.length+(notes.length===1?" note or file":" notes and files")+" to Trash.");
    });
    if(!ok||!unchanged())return;
    if(tabs.length&&await gBrowser.runBeforeUnloadForTabs(tabs))return;
    if(!unchanged())return;
    clear();
    if(tabs.length)m.closeSelection(tabs);
    if(notes.length)m.canvasItems.bulk(notes,"trash");
  });
  remove.id="delete-selection";
  m.action(toolbar,"Clear",clear);
  let onCanvas=false;
  function refreshActions(){
    toolbar.hidden=!onCanvas || !selected.size || !!drag;
    if(toolbar.hidden)return;
    const list=selection(),web=list.filter(b=>!b.item);
    const frames=selectedFrames(),size=list.length+frames.length;
    if(!size){toolbar.hidden=true;return;}
    count.textContent=size+" selected";
    const [a,b]=selected;
    pair.hidden=size!==2||selected.size!==2||!m.cardGroups.linkOwner(a,b);
    if(!pair.hidden)pair.textContent=m.cardGroups.linked(a,b)?"Disconnect pair":"Connect pair";
    groupButton.hidden=floatButton.hidden=remove.hidden=moveButton.hidden=!!frames.length;
    remove.disabled=list.some(b=>b.item?m.canvasItems.editing(b.t):m.members(b.t).some(t=>m.floatBrowser?.(t)));
    remove.title=remove.disabled?"Finish editing or return live pages from Float first":"Delete selected cards";
    left.hidden=topEdge.hidden=!!frames.length||list.filter(b=>!b.locked).length<2;
    pin.hidden=lock.hidden=!!frames.length||!web.length;
    const suffix=web.length===list.length?"":" "+web.length+(web.length===1?" web card":" web cards");
    pin.textContent=(web.every(b=>m.isPinned(b.t))?"Unpin":"Pin")+suffix;
    lock.textContent=(web.every(b=>b.locked)?"Unlock":"Lock")+suffix;
    undoButton.hidden=!m.canUndoCanvas();
  }
  m.showSelection=visible=>{
    if(visible===onCanvas&&!refreshAfterProjection)return;
    refreshAfterProjection=false;
    onCanvas=visible;
    if(!visible && !drag)selected.clear();
    refreshActions();
  };
  m.itemPicked=n=>selected.has(n);
  function changed(){
    refreshActions();
    m.redrawBoard();
  }
  m.stylePlacement=(node,t)=>{
    const card=m.representative(t);
    node.toggleAttribute("data-front",card===gBrowser.selectedTab);
    node.toggleAttribute("data-picked",selected.has(card));
    node.toggleAttribute("data-locked",!!xy.get(card)?.locked);
  };
  function clear() {selected.clear();changed();}
  window.addEventListener("CardFlowsChanged",()=>{
    if(!selected.size)return;
    const valid=new Set([...m.noteBoxes(),...m.flows.flatMap(f=>f.tabs.map(m.representative).concat(f.cardGroups||[]))]);
    if(m.workspacePins().length)for(const {g} of m.cardGroups.frames)if(g.space===m.activeSpace())valid.add(g);
    for(const t of selected)if(!valid.has(t))selected.delete(t);
    refreshActions();
  });
  const openSwitcher=()=>document.querySelector("#quick-flow-menu:popover-open");
  let closingSwitcher=false;
  const switcher=m.action(m.picker.parentElement,"",e=>{
    const menu=openSwitcher();
    if(menu)menu.hidePopover();
    else if(!e.detail||!closingSwitcher)m.quickFlows();
    closingSwitcher=false;
  });
  // Native light-dismiss may close the popover before click fires.
  switcher.onpointerdown=()=>{closingSwitcher=!!openSwitcher();};
  switcher.setAttribute("aria-expanded","false");
  switcher.id="quick-flows";
  switcher.title="Switch flow ("+(Services.appinfo.OS==="Darwin"?"Option":"Alt")+" + right-click on canvas)";
  switcher.setAttribute("aria-label","Switch flow");
  switcher.setAttribute("aria-haspopup","dialog");
  m.picker.after(switcher);
  m.quickFlows=(event=null)=>{
    if(!m.ready||m.peek)return;
    const canvas=onCanvas,space=m.activeSpace();
    const box=m.popup("quick-flow-menu",switcher);
    switcher.setAttribute("aria-expanded","true");
    box.addEventListener("beforetoggle",e=>{
      if(e.newState==="closed")switcher.setAttribute("aria-expanded","false");
    });
    box.setAttribute("aria-label","Switch flow");
    const input=m.el(box,"input");input.placeholder="Find a flow";
    input.setAttribute("aria-label",input.placeholder);
    const list=m.el(box,"div",null,"quick-list");
    const empty=m.el(box,"small","No matching flows");empty.hidden=true;
    const point=event&&canvas?{x:m.camera().x+(event.clientX-deck.getBoundingClientRect().left)/m.camera().zoom,
      y:m.camera().y+(event.clientY-deck.getBoundingClientRect().top)/m.camera().zoom}:null;
    for(const flow of m.flows){
      const row=m.el(list,"div");
      const active=flow===m.current();
      row.toggleAttribute("data-current",active);
      row.style.setProperty("--tint",m.flowAccent(flow));
      function choose(fn){
        return ()=>{
          box.hidePopover();
          if(space!==m.activeSpace()||!m.flows.includes(flow))return;
          m.expandSideFlow(flow.id);
          m.library?.minimize();m.closeOverview();
          fn();
        };
      }
      const go=m.action(row,flow.name,choose(()=>{
        const tab=alive(flow.last)&&flow.tabs.includes(flow.last)?flow.last:flow.tabs.find(alive);
        if(!tab&&!m.noteBoxes().some(n=>m.canvasItems.itemFlow(n)===flow))return m.newCard(flow);
        if(!canvas&&tab)return m.jumpCard(tab);
        if(tab&&tab!==gBrowser.selectedTab)gBrowser.selectedTab=tab;
        m.cardGroups.fitFlow(flow);
      }),"quick-go");
      go.title=flow.name;
      for(const [label,fn] of [["Note",()=>m.newNote(point,null,flow)],["Card",()=>m.newCard(flow)]]){
        const add=m.action(row,"+ "+label,choose(fn));
        add.title="New "+label.toLowerCase()+" in "+flow.name;add.setAttribute("aria-label",add.title);
      }
    }
    input.oninput=()=>{
      const query=input.value.trim().toLowerCase();
      for(const row of list.children)row.hidden=!row.firstChild.textContent.toLowerCase().includes(query);
      empty.hidden=!!list.querySelector("div:not([hidden])");
    };
    box.onkeydown=e=>{
      const rows=[...list.querySelectorAll("div:not([hidden]) .quick-go")];
      if(e.key==="Enter"&&e.target===input)rows[0]?.click();
      else if(rows.length&&["ArrowDown","ArrowUp"].includes(e.key)){
        const i=rows.indexOf(e.target.closest("div")?.querySelector(".quick-go"));
        rows[(e.key==="ArrowDown"?i+1:i<0?rows.length-1:i+rows.length-1)%rows.length].focus();
      }else return;
      e.preventDefault();e.stopPropagation();
    };
    box.style.left=Math.max(6,Math.min(event?.clientX??m.picker.getBoundingClientRect().left,innerWidth-box.offsetWidth-8))+"px";
    box.style.top=Math.max(6,Math.min(event?.clientY??switcher.getBoundingClientRect().bottom+6,innerHeight-box.offsetHeight-8))+"px";
    input.focus();
  };
  function commands() {
    const list=selection();
    return [
      ["Auto-organize canvas",m.organize],
      ["Zoom to fit workspace",m.fitCanvas],
      ...(list.length&&!selectedFrames().length?[["Group selection...",()=>m.cardGroups.create(list)]]:[]),
      ...(selected.size?[["Zoom to fit selection",m.fitSelection],["Clear selection",clear]]:[]),
      ...(m.canUndoCanvas()?[["Undo last layout change",revert]]:[]),
      [snap()?"Disable snapping":"Enable snapping",()=>Services.prefs.setBoolPref("cardbrowser.gridSnap",!snap())]
    ];
  }
  surface.addEventListener("contextmenu",e=>{
    const note=e.target.closest?.(".canvas-note header, [data-overview] .canvas-note,.canvas-file")?.closest(".canvas-note")?.note;
    if (!m.ready || (!note && e.target!==deck && e.target!==surface) || document.getElementById("fly")) return;
    e.preventDefault();e.stopPropagation();
    const bend=!note && m.bendCommands(e);
    const box=m.popup("canvas-menu",deck,"manual");
    const close=()=>box.hidePopover();
    const outside=event=>{if (!box.contains(event.target)) close();};
    window.addEventListener("pointerdown",outside,true);
    window.addEventListener("focusin",outside,true);
    window.addEventListener("deactivate",close);
    box.addEventListener("beforetoggle",()=>{
      window.removeEventListener("pointerdown",outside,true);
      window.removeEventListener("focusin",outside,true);
      window.removeEventListener("deactivate",close);
    },{once:true});
    box.addEventListener("keydown",event=>{
      const buttons=[...box.querySelectorAll("button")];
      if (event.key==="Escape") close();
      else if (["ArrowDown","ArrowUp"].includes(event.key)) {
        const i=buttons.indexOf(event.target)+(event.key==="ArrowDown"?1:-1);
        buttons[(i+buttons.length)%buttons.length].focus();
      } else return;
      event.preventDefault();event.stopPropagation();
    });
    const label=bend?"Connection":note?.asset?"File":note?"Note":"Canvas";
    box.setAttribute("aria-label",label);
    m.el(box,"strong",label);
    if(!note && !bend){
      const view=m.camera(),rect=deck.getBoundingClientRect();
      const point={x:view.x+(e.clientX-rect.x)/view.zoom,y:view.y+(e.clientY-rect.y)/view.zoom};
      m.action(box,"Switch flow...",()=>{close();m.quickFlows(e);});
      m.action(box,"New note",()=>{close();m.newNote(point,null,m.current());},"new-note");
      m.action(box,"New note in flow...",()=>{
        close();
        const picker=m.popup("cg-flows",deck);picker.classList.add("cg-menu");
        m.el(picker,"strong","New note in");
        for(const flow of m.flows)m.action(picker,flow.name,()=>{
          picker.hidePopover();if(m.flows.includes(flow))m.newNote(point,null,flow);
        },"choice");
        picker.style.left=Math.max(4,Math.min(e.clientX,innerWidth-picker.offsetWidth-8))+"px";
        picker.style.top=Math.max(4,Math.min(e.clientY,innerHeight-picker.offsetHeight-8))+"px";
      });
      if(m.files) for(const images of [true,false])
        m.action(box,images?"Add image…":"Add file…",()=>{close();m.files.pick(images,point);});
    }
    for (const [title,run] of bend || (note?m.noteCommands(note):commands())) m.action(box,title,()=>{close();run();});
    box.style.left=Math.max(4,Math.min(e.clientX,innerWidth-box.offsetWidth-8))+"px";
    box.style.top=Math.max(4,Math.min(e.clientY,innerHeight-box.offsetHeight-8))+"px";
    box.querySelector("button").focus();
  },true);

  // Drag compositor translations only. Commit the logical positions once on drop.
  let drag=null;
  const guides=m.el(surface,"div",null,"canvas-guides");
  const gx=m.el(guides,"div"),gy=m.el(guides,"div");
  guides.hidden=true;
  m.resizeGuides=(view,x,y)=>{
    guides.hidden=x==null && y==null;
    gx.hidden=x==null;
    gy.hidden=y==null;
    if (x!=null) gx.style.left=(x-view.x)*view.zoom+"px";
    if (y!=null) gy.style.top=(y-view.y)*view.zoom+"px";
  };
  m.placing=()=>!!drag||!!m.cardGroups?.dragging;
  m.moveDelta=(d,x,y,z,shift,gx,gy)=>{
    const snapping=snap()&&!shift;
    return {
      dx:snapping?axis(d,"x","w",x/z,z,gx):x/z,
      dy:snapping?axis(d,"y","h",y/z,z,gy):y/z,
      snapping
    };
  };
  m.guidedMove=(d,x,y,shift)=>{
    const delta=m.moveDelta(d,x,y,d.view.zoom,shift,gx,gy);
    guides.hidden=!delta.snapping;
    return delta;
  };
  function axis(drag,name,size,delta,zoom,guide){
    const anchor=drag.anchor;
    let best=8/zoom,adjust=0,line;
    for (const other of drag.rest) {
      for (const start of [anchor[name],anchor[name]+anchor[size]]) {
        for (const end of [other[name],other[name]+other[size]]) {
          const d=end-start-delta;
          if (Math.abs(d)<best) {adjust=d;best=Math.abs(d);line=end;}
        }
      }
    }
    if(guide)guide.hidden=line==null;
    if (line==null) return Math.round((anchor[name]+delta)/grid)*grid-anchor[name];
    if(guide)guide.style[name==="x"?"left":"top"]=(line-drag.view[name])*zoom+"px";
    return delta+adjust;
  }
  const marquee=m.el(surface,"div",null,"canvas-marquee");
  marquee.hidden=true;
  m.selectionRect=(d,e)=>{
    const r=d.rect;
    const endX=Math.max(r.left,Math.min(r.right,e.clientX));
    const endY=Math.max(r.top,Math.min(r.bottom,e.clientY));
    const x=Math.min(d.x,endX),y=Math.min(d.y,endY);
    const w=Math.abs(d.x-endX),h=Math.abs(d.y-endY);
    const next=new Set(d.add?d.previous:[]);
    for(const {t,rect} of d.targets){
      if(x<rect.right && x+w>rect.left && y<rect.bottom && y+h>rect.top)next.add(t);
    }
    return {x,y,w,h,next};
  };
  function selectArea(d,e){
    const {rect:r}=d,{x,y,w,h,next}=m.selectionRect(d,e);
    if(marquee.hidden && Math.hypot(w,h)<5)return;
    marquee.hidden=false;
    suppress=true;
    Object.assign(marquee.style,{left:x-r.left+"px",top:y-r.top+"px",width:w+"px",height:h+"px"});
    selected.clear();
    for(const t of next)selected.add(t);
    for(const {g} of selectedFrames())if(!g.space)for(const b of m.cardGroups.boxes(g))selected.delete(b.t);
    for(const {t,node} of d.targets)node.toggleAttribute("data-picked",selected.has(t));
    e.preventDefault();
    e.stopPropagation();
  }
  function beginArea(e){
    const targets=[];
    for(const node of surface.querySelectorAll(".cg-frame:not([hidden])")){
      const rect=(node.hasAttribute("data-fold")?node:node.querySelector(".cg-title"))?.getBoundingClientRect();
      if(rect?.width&&rect.height)targets.push({node,t:node.group,rect});
    }
    for(const node of surface.querySelectorAll(".live-card:not(.card-out),.sleep-card,.canvas-note")){
      const t=node.note || m.representative(node.cardTab || node.querySelector(".card-strip")?.cardTab);
      if(!t)continue;
      const rect=node.getBoundingClientRect();
      if(rect.width && rect.height)targets.push({node,t,rect});
    }
    drag={area:true,targets,previous:new Set(selected),add:e.shiftKey,id:e.pointerId,
      x:e.clientX,y:e.clientY,rect:surface.getBoundingClientRect(),space:m.activeSpace()};
    surface.setPointerCapture(e.pointerId);
    surface.setAttribute("data-pan-capture","");
    toolbar.hidden=true;
    e.preventDefault();
  }
  let suppress=false;
  surface.addEventListener("pointerdown",e=>{
    suppress=false;
    if (m.handActive?.() || e.target.closest?.(".wire-port,.card-grip") || e.button || !e.isPrimary || e.altKey || !m.ready || m.dragging() || document.getElementById("fly")) return;
    if(m.peek || m.movingNote)return;
    // A connector owns its drag before the empty-canvas selection can capture it.
    if(onCanvas && m.beginBend(e))return;
    if(e.ctrlKey || e.metaKey)return;
    if (e.target===deck || e.target===surface) {
      if(onCanvas)beginArea(e);
      return;
    }
    const node=e.target.closest?.(".card-strip,.sleep-card,.canvas-note,.live-card[data-picked]");
    if (!node || e.target.closest("button:not(.card-site,.sleep-card),.note-grip,input,textarea,audio,video,a") ||
        deck.hasAttribute("data-maximized") || node.hasAttribute("data-full")) return;
    const t=node.note || m.representative(node.cardTab||node.querySelector(".card-strip")?.cardTab);
    if(node.note && !selected.has(t) && !e.shiftKey && !e.target.closest("header,.canvas-file,[data-overview]"))return;
    if (!t) return;
    if(e.shiftKey&&onCanvas&&m.cardGroups.groupOf(t)&&!xy.get(t)?.locked){
      // Defer selection until release so Shift can precede the drag.
      drag={id:e.pointerId,t,x:e.clientX,y:e.clientY,space:m.activeSpace(),shiftClick:true};
      suppress=true;e.preventDefault();e.stopPropagation();
      return;
    }
    if (e.shiftKey && onCanvas) {
      toggleCard(t);
      suppress=true;
      changed();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!selected.has(t) && selected.size) clear();
    if(selected.has(t)&&selectedFrames().length)return m.cardGroups.dragSelection(e,selectedFrames()[0].g,t);
    if(node.note && !selected.has(t))return;
    if (xy.get(t)?.locked) return;
    drag={id:e.pointerId,t,x:e.clientX,y:e.clientY,space:m.activeSpace()};
    if(selected.has(t))e.preventDefault();
  },true);
  window.addEventListener("click",e=>{
    if (!suppress || !e.detail) return;
    suppress=false;e.preventDefault();e.stopImmediatePropagation();
  },true);
  window.addEventListener("pointerdown",()=>{suppress=false;},true);
  function update(e) {
    const d=drag;
    if (!d || e.pointerId!==d.id) return;
    if(d.area)return selectArea(d,e);
    const x=e.clientX-d.x,y=e.clientY-d.y;
    if (!d.anchor) {
      if (Math.hypot(x,y)<5) return;
      if(d.shiftClick&&!selected.has(d.t))clear();
      d.all=m.board();
      const boxes=d.all.concat(items());
      d.anchor=boxes.find(b=>b.t===d.t);
      if (!d.anchor) {drag=null;return;}
      d.view=m.camera();
      d.moves=boxes.filter(b=>!b.locked && (b===d.anchor || selected.has(b.t)));
      d.rest=boxes.filter(b=>!d.moves.includes(b)&&!m.cardGroups.hidden(b.t)).concat(m.cardGroups.frames.filter(r=>!r.list.some(b=>d.moves.some(v=>v.t===b.t))));
      d.nodes=m.boardNodes(d.moves.filter(b=>!b.item).map(b=>b.t));
      const movingItems=new Set(d.moves.filter(b=>b.item).map(b=>b.t));
      for(const node of surface.querySelectorAll(".canvas-note"))if(movingItems.has(node.note))d.nodes.push(node);
      toolbar.hidden=true;
      surface.setPointerCapture(d.id);
      surface.setAttribute("data-pan-capture","");
      suppress=true;
    }
    const z=d.view.zoom;
    const delta=m.guidedMove(d,x,y,e.shiftKey);
    d.dx=delta.dx;d.dy=delta.dy;
    for (const node of d.nodes) {
      node.setAttribute("data-placing","");
      const scale=node.note?1:z;
      node.style.translate=d.dx*scale+"px "+d.dy*scale+"px";
    }
    m.moveLines(d.moves,d.dx*z,d.dy*z);
    m.cardGroups.hover(e,d.moves);
    e.preventDefault();e.stopPropagation();
  }
  function finish(e) {
    const d=drag;
    if (!d || (e.pointerId!=null && e.pointerId!==d.id)) return;
    const commit=e.type==="pointerup" && d.space===m.activeSpace();
    if ((d.anchor || d.area) && commit) update(e);
    drag=null;
    if(d.area){
      if(!commit || marquee.hidden){
        selected.clear();
        if(d.space===m.activeSpace() && (!commit || d.add))for(const t of d.previous)selected.add(t);
      }
      marquee.hidden=true;
      surface.removeAttribute("data-pan-capture");
      if(surface.hasPointerCapture(d.id))surface.releasePointerCapture(d.id);
      changed();
      return;
    }
    if(!d.anchor){
      if(d.shiftClick&&commit){
        toggleCard(d.t);
        changed();
      }
      return;
    }
    m.moveLines([],0,0);
    guides.hidden=true;
    surface.removeAttribute("data-pan-capture");
    if (surface.hasPointerCapture(d.id)) surface.releasePointerCapture(d.id);
    for (const node of d.nodes) {
      node.removeAttribute("data-placing");
      node.style.removeProperty("translate");
    }
    refreshActions();
    const layout=d.moves.map(b=>({...b,x:b.x+d.dx,y:b.y+d.dy}));
    if(m.cardGroups.drop(commit?d.moves:null,e,false,layout))return;
    const notes=new Set(m.noteBoxes());
    if (commit && d.moves.every(b=>b.item?notes.has(b.t):alive(b.t) && m.flows.includes(m.find(b.t)))) {
      saveLayout(d.all,layout);
      m.restoreCamera(d.view);
    }
  }
  window.addEventListener("pointermove",update,true);
  for (const type of ["pointerup","pointercancel","deactivate"]) window.addEventListener(type,finish,true);
  surface.addEventListener("lostpointercapture",e=>{if (e.target===surface) finish(e);});
  window.addEventListener("keydown",e=>{
    if((e.key==="Escape" && m.cancelBend?.()) || (e.key==="Delete" && m.deleteDraggedBend?.())){
      e.preventDefault();e.stopImmediatePropagation();
      return;
    }
    if (m.handActive?.() || e.key!=="Escape" || (!drag && (!selected.size || document.querySelector("#fly,:popover-open,dialog[open]") ||
        e.target.closest?.("input,textarea,[contenteditable=true]")))) return;
    e.preventDefault();e.stopImmediatePropagation();
    if (drag) finish(e); else clear();
  },true);
})();

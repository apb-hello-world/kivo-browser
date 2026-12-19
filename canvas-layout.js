// Positions are workspace CSS pixels at 100%. Flow order is a separate index.
(() => {
  const m=window.CardFlows, xy=m.coordinates;
  const deck=gBrowser.tabpanels, surface=deck.parentElement;
  const selected=new Set(), undo=new WeakMap();
  const alive=t=>t?.isConnected && !t.closing;
  const snap=()=>Services.prefs.getBoolPref("cardbrowser.gridSnap",true);
  const grid=32;
  const intersects=(a,b)=>a.x<b.x+b.w && a.x+a.w>b.x && a.y<b.y+b.h && a.y+a.h>b.y;
  function put(b) {
    const p={space:m.activeSpace().id,x:b.x,y:b.y,locked:!!b.locked};
    for (const page of m.members(b.t)) xy.set(page,p);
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
    if (missing.length) placed.push(...m.noteBoxes());
    for (const b of missing) {
      let obstacle;
      while ((obstacle=placed.find(p=>intersects(p,b)))) {
        const below=obstacle.y+obstacle.h+48,right=obstacle.x+obstacle.w+48;
        if (!arrange && below-b.y<right-b.x) b.y=below;
        else b.x=right;
      }
      placed.push(b);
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
  function visible() {return m.board().filter(b=>!m.find(b.t)?.collapsed);}
  function saveLayout(before,changes) {
    const space=m.activeSpace();
    undo.set(space,{free:!!space.free,before,view:m.camera()});
    m.freezeLayout(before);
    changes.forEach(put);
    m.save();
  }
  function revert() {
    const space=m.activeSpace(),state=undo.get(space);
    if (!state) return;
    undo.delete(space);
    const current=m.board();
    for (const b of state.before) {
      if (!alive(b.t) || !space.flows.includes(m.find(b.t))) continue;
      const item=current.find(c=>c.t===m.representative(b.t));
      if (item) put({...b,t:item.t});
    }
    if (!state.free) current.forEach(b=>m.members(b.t).forEach(t=>xy.delete(t)));
    space.free=state.free;
    m.restoreCamera(state.view);
    m.save();
  }
  function fit(list=[...visible(),...m.noteBoxes()]) {
    if (!list.length) return;
    const x=Math.min(...list.map(b=>b.x)),y=Math.min(...list.map(b=>b.y));
    const w=Math.max(...list.map(b=>b.x+b.w))-x,h=Math.max(...list.map(b=>b.y+b.h))-y;
    const zoom=Math.max(m.minimumZoom,Math.min(1,(deck.clientWidth-64)/w,(deck.clientHeight-64)/h));
    m.restoreCamera({x:x+(w-deck.clientWidth/zoom)/2,y:y+(h-deck.clientHeight/zoom)/2,zoom});
  }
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
    m.redrawBoard();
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
  m.fitItems=items=>{m.closeOverview();fit(items);};
  m.undoCanvas=revert;
  m.canUndoCanvas=()=>undo.has(m.activeSpace());
  m.toggleLock=t=>{
    const all=m.board(),b=all.find(b=>b.t===m.representative(t));
    if (!b) return;
    saveLayout(all,[{...b,locked:!b.locked}]);
  };
  function selection() {return visible().filter(b=>selected.has(b.t));}
  m.stylePlacement=(node,t)=>{
    const card=m.representative(t);
    node.toggleAttribute("data-front",card===gBrowser.selectedTab);
    node.toggleAttribute("data-picked",selected.has(card));
    node.toggleAttribute("data-locked",!!xy.get(card)?.locked);
  };
  function clear() {selected.clear();m.redrawBoard();}
  window.addEventListener("CardFlowsChanged",()=>{
    for (const t of selected) if (!alive(t) || !m.flows.includes(m.find(t))) selected.delete(t);
  });
  function commands() {
    const list=selection();
    return [
      ["Auto-organize canvas",m.organize],
      ["Zoom to fit workspace",m.fitCanvas],
      ...(list.length?[["Zoom to fit selection",()=>fit(list)],["Clear selection",clear]]:[]),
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
      m.action(box,"New note",()=>{close();m.newNote(point);},"new-note");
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
  m.placing=()=>!!drag;
  function axis(name,size,delta,zoom,guide) {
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
    guide.hidden=line==null;
    if (line==null) return Math.round((anchor[name]+delta)/grid)*grid-anchor[name];
    guide.style[name==="x"?"left":"top"]=(line-drag.view[name])*zoom+"px";
    return delta+adjust;
  }
  let suppress=false;
  surface.addEventListener("pointerdown",e=>{
    suppress=false;
    if (e.target.closest?.(".wire-port,.card-grip") || e.button || !e.isPrimary || e.altKey || !m.ready || m.dragging() || document.getElementById("fly")) return;
    if (e.target===deck || e.target===surface) {if (selected.size) clear();return;}
    const node=e.target.closest?.(".card-strip,.sleep-card");
    if (!node || e.target.closest("button:not(.card-site,.sleep-card)") || deck.hasAttribute("data-maximized")) return;
    const t=m.representative(node.cardTab);
    if (!t) return;
    if (e.shiftKey) {
      if (!selected.delete(t)) selected.add(t);
      suppress=true;
      m.redrawBoard();
      e.preventDefault();
      return;
    }
    if (!selected.has(t) && selected.size) clear();
    if (xy.get(t)?.locked) return;
    drag={id:e.pointerId,t,x:e.clientX,y:e.clientY};
  },true);
  window.addEventListener("click",e=>{
    if (!suppress || !e.detail) return;
    suppress=false;e.preventDefault();e.stopImmediatePropagation();
  },true);
  window.addEventListener("pointerdown",()=>{suppress=false;},true);
  function update(e) {
    const d=drag;
    if (!d || e.pointerId!==d.id) return;
    const x=e.clientX-d.x,y=e.clientY-d.y;
    if (!d.anchor) {
      if (Math.hypot(x,y)<5) return;
      d.all=m.board();
      d.anchor=d.all.find(b=>b.t===d.t);
      if (!d.anchor) {drag=null;return;}
      d.view=m.camera();
      d.moves=d.all.filter(b=>!b.locked && (b===d.anchor || selected.has(b.t)) && !m.find(b.t).collapsed);
      d.rest=d.all.filter(b=>!d.moves.includes(b) && !m.find(b.t).collapsed);
      d.nodes=m.boardNodes(d.moves.map(b=>b.t));
      surface.setPointerCapture(d.id);
      surface.setAttribute("data-pan-capture","");
      suppress=true;
    }
    const z=d.view.zoom;
    const snapping=snap() && !e.shiftKey;
    guides.hidden=!snapping;
    d.dx=snapping?axis("x","w",x/z,z,gx):x/z;
    d.dy=snapping?axis("y","h",y/z,z,gy):y/z;
    for (const node of d.nodes) {
      node.setAttribute("data-placing","");
      node.style.translate=d.dx*z+"px "+d.dy*z+"px";
    }
    m.moveLines(d.moves,d.dx*z,d.dy*z);
    e.preventDefault();e.stopPropagation();
  }
  function finish(e) {
    const d=drag;
    if (!d || (e.pointerId!=null && e.pointerId!==d.id)) return;
    if (d.anchor && e.type==="pointerup") update(e);
    drag=null;
    if (!d.anchor) return;
    m.moveLines([],0,0);
    guides.hidden=true;
    surface.removeAttribute("data-pan-capture");
    if (surface.hasPointerCapture(d.id)) surface.releasePointerCapture(d.id);
    for (const node of d.nodes) {
      node.removeAttribute("data-placing");
      node.style.removeProperty("translate");
    }
    if (e.type==="pointerup" && d.moves.every(b=>alive(b.t) && m.flows.includes(m.find(b.t)))) {
      saveLayout(d.all,d.moves.map(b=>({...b,x:b.x+d.dx,y:b.y+d.dy})));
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
    if (e.key!=="Escape" || (!drag && !selected.size) || document.querySelector("#fly,:popover-open")) return;
    e.preventDefault();e.stopImmediatePropagation();
    if (drag) finish(e); else clear();
  },true);
})();

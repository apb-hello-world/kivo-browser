// Edges use SessionStore page IDs. Project onto split cards only for display.
(() => {
  const { reachablePorts, portAt } =
    ChromeUtils.importESModule("chrome://browser/content/CanvasGeometry.sys.mjs");
  const m=window.CardFlows,{el,action,links,identity,representative:rep}=m;
  const prefs=Services.prefs, host=gBrowser.tabpanels.parentElement;
  const name=t=>m.group(t)?.name||t.label||"New card";
  let cache;
  function graph() {
    const space=m.activeSpace();
    if (cache?.space===space) return cache;
    const rows=m.rows(),cards=rows.flatMap(r=>r.tabs);
    const pages=cards.flatMap(t=>m.members(t));
    const lookup=new Map(pages.map(t=>[identity(t),rep(t)]));
    const parent=new Map(),children=new Map(),related=new Map(),edges=[];
    const add=(map,t,value)=>{
      if (!map.has(t)) map.set(t,[]);
      map.get(t).push(value);
    };
    function cycle(a,b) {
      for (let p=a;p;p=parent.get(p)) if (p===b) return true;
      return false;
    }
    function edge(from,to,page,id,tree) {
      if (!from || !to || from===to) return;
      let e=edges.find(k=>k.from===from && k.to===to || k.from===to && k.to===from);
      if (!e) {
        const branch=tree && !parent.has(to) && !cycle(from,to);
        e={from,to,branch,records:[]};
        edges.push(e);
        if (branch) {parent.set(to,from);add(children,from,to);}
        else {add(related,from,to);add(related,to,from);}
      }
      e.records.push({page,id,tree});
    }
    for (const t of pages) {
      const id=links.get(t)?.parent;
      if (id) edge(lookup.get(id),rep(t),t,id,true);
    }
    for (const t of pages) for (const id of links.get(t)?.related||[])
      edge(rep(t),lookup.get(id),t,id,false);
    const branch=t=>[t,...(children.get(t)||[]).flatMap(branch)];
    const incident=t=>edges.filter(e=>e.from===t||e.to===t);
    return cache={space,rows,cards,lookup,parent,children,related,edges,branch,incident,cycle};
  }
  m.graph=graph;
  window.addEventListener("CardFlowsChanged",()=>{cache=null;m.redrawBoard();});
  function commit() {
    cache=null;
    m.save();
    m.refreshOverview();
  }
  function remove(e) {
    for (const {page,id,tree} of e.records) {
      const data=links.get(page);
      if (!data) continue;
      if (tree && data.parent===id) delete data.parent;
      if (!tree) data.related=data.related.filter(k=>k!==id);
    }
  }
  function connect(a,b,tree=false,save=true) {
    const g=graph(),from=rep(a),to=rep(b);
    if (from===to || !g.cards.includes(from)||!g.cards.includes(to)||tree && g.cycle(from,to)) return false;
    const existing=g.incident(from).find(e=>e.from===to||e.to===to);
    if (existing && !tree) return false;
    if (tree) {
      if (existing) remove(existing);
      for (const p of m.members(to)) if (links.has(p)) delete links.get(p).parent;
      links.set(to,{...links.get(to),parent:identity(from)});
    } else {
      links.set(from,{...links.get(from),related:[...(links.get(from)?.related||[]),identity(to)]});
    }
    if (save) commit();
    return true;
  }
  m.connect=connect;
  m.unlink=e=>{remove(e);commit();};
  m.decorateLinks=(tile,t)=>{
    tile.querySelector(".link-count")?.remove();
    const n=graph().incident(rep(t)).length;
    if (n) {
      const badge=el(tile,"span","↗ "+n,"link-count");
      badge.title=n+" connections · Right-click for options";
    }
  };

  // One SVG layer follows the compositor pan. Do not read website geometry.
  const svg=(p,tag)=>{
    const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
    p.append(node);
    return node;
  };
  const layer=svg(host,"svg"), paths=svg(layer,"g"), overlay=svg(host,"svg"),draft=svg(overlay,"path");
  overlay.id="wire-overlay";
  layer.id="connection-lines";
  draft.classList.add("draft");
  let rects=new Map(),lines=[],wire,hover;
  function curve(a,b) {
    const ax=a.x+a.w/2,ay=a.y+a.h/2,bx=b.x+b.w/2,by=b.y+b.h/2;
    const dx=bx-ax,dy=by-ay;
    if (Math.abs(dx)-(a.w+b.w)/2>=Math.abs(dy)-(a.h+b.h)/2) {
      const x=ax+Math.sign(dx)*(a.w/2-2),u=bx-Math.sign(dx)*(b.w/2-2);
      const mid=(x+u)/2;
      return "M"+x+" "+ay+" C"+mid+" "+ay+" "+mid+" "+by+" "+u+" "+by;
    }
    const y=ay+Math.sign(dy)*(a.h/2-2),v=by-Math.sign(dy)*(b.h/2-2);
    const mid=(y+v)/2;
    return "M"+ax+" "+y+" C"+ax+" "+mid+" "+bx+" "+mid+" "+bx+" "+v;
  }
  // A manual bend stores a canvas coordinate, independent of zoom or pan.
  const {SessionStore:store}=ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const {PrivateBrowsingUtils}=ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
  const routeKey="kivo-connection-bends-v1";
  const privateWindow=PrivateBrowsingUtils.isWindowPrivate(window);
  let bends,viewState,adjust;
  m.receiveRoutes=items=>{bends=new Map(items);cache=null;viewState=null;};
  function savedRoute(e){
    if(!bends) bends=new Map(privateWindow?[]:JSON.parse(store.getCustomWindowValue(window,routeKey)||"[]"));
    const id=t=>t.localName?identity(t):t.id;
    const key=[id(e.from),id(e.to)].sort().join("/");
    return {key,from:id(e.from),bend:bends.get(key)};
  }
  function saveRoute(line,bend){
    line.bend=bend;
    if(bend) bends.set(line.key,bend);
    else bends.delete(line.key);
    if(!privateWindow) store.setCustomWindowValue(window,routeKey,JSON.stringify([...bends]));
    m.storageChanged?.();
  }
  // Each straight run has one coordinate. Adjacent runs define a corner.
  // End runs follow the card as fractions, interior runs use canvas units.
  const axis=v=>v?"x":"y", size=v=>v?"w":"h";
  const center=(r,v)=>r[axis(v)]+r[size(v)]/2;
  const run=(vertical,value)=>({vertical,value});
  function encode(line,runs,a,b){
    return {from:line.from,runs:runs.map(({vertical:v,value},i)=>{
      const r=runs.length===1?null:i===0?a:i===runs.length-1?b:null;
      if(r && Math.abs(value-center(r,v))<=r[size(v)]/2)
        return {vertical:v,fraction:(value-r[axis(v)])/r[size(v)]};
      return run(v,value/viewState.zoom+viewState[axis(v)]);
    })};
  }
  function decode(line,a,b){
    const saved=line.bend;
    // Preview 24 stored a single draggable run.
    const list=!saved.runs?[saved]:saved.from===line.from?saved.runs:[...saved.runs].reverse();
    return list.map(({vertical:v,value,fraction},i)=>{
      const r=i===0?a:b;
      return run(v,fraction==null?(value-viewState[axis(v)])*viewState.zoom:r[axis(v)]+fraction*r[size(v)]);
    });
  }
  function trace(line,a,b,runs,radius=15){
    const first=runs[0],last=runs.at(-1);
    if(Math.abs(first.value-center(a,first.vertical))>a[size(first.vertical)]/2)
      runs.unshift(run(!first.vertical,center(a,!first.vertical)));
    if(Math.abs(last.value-center(b,last.vertical))>b[size(last.vertical)]/2)
      runs.push(run(!last.vertical,center(b,!last.vertical)));
    const points=[];
    for(let i=0;i<=runs.length;i++){
      const l=runs[i-1],r=runs[i],s=l||r;
      const other=l&&r?r.value:center(i?b:a,!s.vertical);
      points.push(s.vertical?[s.value,other]:[other,s.value]);
    }
    line.corners=[];
    line.points=points;
    line.runs=runs;
    let d="M"+points[0];
    for(let i=1;i<points.length-1;i++){
      const [x,y]=points[i], [px,py]=points[i-1], [nx,ny]=points[i+1];
      const rad=Math.min(radius,Math.hypot(px-x,py-y)/2,Math.hypot(nx-x,ny-y)/2);
      const start=[x+Math.sign(px-x)*rad,y+Math.sign(py-y)*rad];
      const end=[x+Math.sign(nx-x)*rad,y+Math.sign(ny-y)*rad];
      line.corners.push({start,end});
      d+=" L"+start+" Q"+points[i]+" "+end;
    }
    return d+" L"+points.at(-1);
  }
  function direct(line,a,b){
    const vertical=Math.abs(center(a,true)-center(b,true))-(a.w+b.w)/2 <
      Math.abs(center(a,false)-center(b,false))-(a.h+b.h)/2;
    const v=vertical,k=axis(v),s=size(v);
    const low=Math.max(a[k],b[k]),high=Math.min(a[k]+a[s],b[k]+b[s]);
    // A shared port within the overlapping edges gives differently sized
    // cards a perfectly straight connection without moving either card.
    if(high-low>=Math.min(24,Math.min(a[s],b[s])*.45))
      return trace(line,a,b,[run(v,(low+high)/2)]);
    const end=a[axis(!v)]<b[axis(!v)]?a:b,other=end===a?b:a;
    const mid=(end[axis(!v)]+end[size(!v)]+other[axis(!v)])/2;
    return trace(line,a,b,[run(v,center(a,v)),run(!v,mid),run(v,center(b,v))]);
  }
  const clearances=[18,10,5,2];
  // A vertical channel can detour arbitrarily far left or right, but the
  // whole path stays within the two cards' combined vertical span. The
  // horizontal case is symmetric. Allow for the widest clearance we try.
  function obstaclesInSpan(a,b,boxes,vertical){
    const axis=vertical?"y":"x",size=vertical?"h":"w";
    const low=Math.min(a[axis],b[axis])-clearances[0];
    const high=Math.max(a[axis]+a[size],b[axis]+b[size])+clearances[0];
    return boxes.filter(p=>p!==a && p!==b && p[axis]<=high && p[axis]+p[size]>=low);
  }
  function route(a,b,boxes,line,channels){
    if(viewState && line.bend) return trace(line,a,b,decode(line,a,b));
    const ax=a.x+a.w/2,ay=a.y+a.h/2,bx=b.x+b.w/2,by=b.y+b.h/2;
    const verticalFirst=Math.abs(ay-by)>Math.abs(ax-bx);
    const primary=obstaclesInSpan(a,b,boxes,verticalFirst);
    let secondary;

    const blocked=(x,y,u,v,list,pad)=>list.some(p=>Math.min(x,u)<p.x+p.w+pad && Math.max(x,u)>p.x-pad &&
      Math.min(y,v)<p.y+p.h+pad && Math.max(y,v)>p.y-pad);
    // Prefer a wide channel. Relax clearance only for tightly packed cards.
    for(const pad of clearances){
      if(!blocked(ax,ay,bx,by,primary,pad)) return direct(line,a,b);
      for(const vertical of [verticalFirst,!verticalFirst]){
        const obstacles=vertical===verticalFirst?primary:(secondary??=obstaclesInSpan(a,b,boxes,vertical));
        const [x,u]=vertical?[ax,bx]:[ay,by];
        const size=vertical?"w":"h",axis=vertical?"x":"y";
        const point=(i,j)=>vertical?[i,j]:[j,i];
        const starts=reachablePorts(a,vertical,obstacles,pad);
        if(!starts.length) continue;
        const ends=reachablePorts(b,vertical,obstacles,pad);
        if(!ends.length) continue;
        // Edges in this draw share the same obstacles. Keep the original
        // candidate order for ties when sorting for each pair of endpoints.
        const key=axis+pad;
        let candidates=channels?.get(key);
        if(!candidates){
          candidates=[...new Set(boxes.flatMap(r=>[r[axis]-pad,r[axis]+r[size]+pad]))];
          channels?.set(key,candidates);
        }
        const routes=candidates.toSorted((l,r)=>Math.abs(l-x)+Math.abs(l-u)-Math.abs(r-x)-Math.abs(r-u));
        for(const k of routes){
          if(Math.abs(k-x)<a[size]/2+pad || Math.abs(k-u)<b[size]/2+pad) continue;
          const start=portAt(starts,k),end=portAt(ends,k);
          if(start==null || end==null || blocked(...point(k,start),...point(k,end),obstacles,pad)) continue;
          return trace(line,a,b,[run(!vertical,start),run(vertical,k),run(!vertical,end)],Math.min(15,pad));
        }
      }
    }
    return direct(line,a,b);
  }
  function drawLine(line,a,b,boxes,channels){
    const d=route(a,b,boxes,line,channels);
    line.path.setAttribute("d",d);
    line.hit=new Path2D(d);
  }

  // Hit-test only empty canvas space. Invisible SVG targets must never
  // intercept a page click, a note interaction or an Alt-pan.
  const hitContext=document.createElementNS("http://www.w3.org/1999/xhtml","canvas").getContext("2d");
  hitContext.lineWidth=16;
  const grip=svg(overlay,"circle");
  grip.setAttribute("r",6);
  grip.style.display="none";
  grip.setAttribute("fill","#162238");
  grip.setAttribute("stroke-width",2.5);
  const deck=gBrowser.tabpanels;
  let hot;
  function clearGrip(){
    grip.style.display="none";
    hot?.path.classList.remove("adjustable");
    hot=null;
    deck.removeAttribute("data-bend");
  }
  // Project to the same trimmed runs and quadratic corners used by trace.
  // Eight chords per corner stay within a tenth of a pixel at radius 15.
  function project(line,p){
    const {points,corners}=line;
    let [x,y]=points[0],best=Infinity,hit;
    function segment(u,v,index,corner=false){
      const dx=u-x,dy=v-y;
      const t=Math.max(0,Math.min(1,((p.x-x)*dx+(p.y-y)*dy)/(dx*dx+dy*dy||1)));
      const a=x+t*dx,b=y+t*dy,d=(a-p.x)**2+(b-p.y)**2;
      if(d<best){best=d;hit={line,index,corner,p:{x:a,y:b},distance:d};}
      x=u;y=v;
    }
    for(let i=1;i<points.length-1;i++){
      const {start:[ax,ay],end:[bx,by]}=corners[i-1];
      const [cx,cy]=points[i];
      segment(ax,ay,i-1);
      for(let j=1;j<=8;j++){
        const t=j/8,u=1-t;
        segment(u*u*ax+2*u*t*cx+t*t*bx,u*u*ay+2*u*t*cy+t*t*by,i-1,true);
      }
    }
    segment(...points.at(-1),points.length-2);
    return hit;
  }
  function handleAt(e){
    if(!viewState || !lines.length || e.altKey || m.handActive?.() || wire || ![deck,host].includes(e.target)) return null;
    const matrix=paths.getScreenCTM();
    if(!matrix) return null;
    const cursor=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    let hit;
    for(const line of lines){
      if(!line.hit||!hitContext.isPointInStroke(line.hit,cursor.x,cursor.y))continue;
      const candidate=project(line,cursor);
      if(!hit||candidate.distance<hit.distance)hit=candidate;
    }
    if(!hit||hit.corner)return hit;
    const {line,index,p}=hit,{runs}=line;
    if(runs.length===1){
      const v=runs[0].vertical,along=axis(!v),a=rects.get(line.e.from),b=rects.get(line.e.to);
      const sign=Math.sign(center(b,!v)-center(a,!v));
      const start=center(a,!v)+sign*a[size(!v)]/2,end=center(b,!v)-sign*b[size(!v)]/2;
      const limit=Math.min(24,Math.abs(end-start)/3);
      for(const [n,port] of [start,end].entries()){
        if(Math.abs(p[along]-port)<limit)
          return {line,index,corner:false,p,endpoint:n,mid:(start+end)/2};
      }
    }
    return {line,index,corner:false,p};
  }
  function showGrip(handle,e){
    const line=handle?.line;
    if(hot!==line) clearGrip();
    if(!line) return;
    hot=line;
    const matrix=paths.getScreenCTM();
    const point=handle.p||project(line,new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())).p;
    const pos=new DOMPoint(point.x,point.y).matrixTransform(matrix).matrixTransform(overlay.getScreenCTM().inverse());
    grip.setAttribute("cx",pos.x);
    grip.setAttribute("cy",pos.y);
    grip.setAttribute("stroke",getComputedStyle(line.path).stroke);
    grip.style.display="";
    grip.setAttribute("r",handle.corner?7:5);
    grip.setAttribute("fill",handle.endpoint!=null?getComputedStyle(line.path).stroke:"#162238");
    const vertical=handle.vertical??line.runs[handle.index].vertical;
    deck.setAttribute("data-bend",handle.corner?"corner":vertical?"vertical":"horizontal");
    line.path.classList.add("adjustable");
  }
  function saveRuns(line,runs){
    // When a detour rejoins the original straight, merge both halves.
    for(let i=runs.length-3;i>=0;i--){
      if(i+2<runs.length && Math.abs(runs[i].value-runs[i+2].value)<.01) runs.splice(i,2);
    }
    saveRoute(line,encode(line,runs,rects.get(line.e.from),rects.get(line.e.to)));
  }
  function finishBend(commit){
    if(!adjust) return;
    const {line,old,id}=adjust;
    adjust=null;
    if(commit && line.bend!==old) saveRuns(line,line.runs.slice());
    else line.bend=old;
    if(deck.hasPointerCapture(id)) deck.releasePointerCapture(id);
    clearGrip();
    m.redrawBoard();
  }
  function removeBend({line,index,corner,runs=line.runs}){
    if(!lines.includes(line)) return;
    if(runs.length<=3){
      // The last manual bend can return to obstacle-aware routing.
      saveRoute(line,null);
    } else {
      // Runs alternate X/Y. Remove a pair so the adjacent runs intersect
      // at a new corner. Keep both card attachments wherever possible.
      const remaining=runs.slice();
      const clamp=i=>Math.max(1,Math.min(i,runs.length-3));
      let cut=clamp(index);
      if(!corner && index>1 && index<runs.length-2){
        const before=Math.abs(runs[index-2].value-runs[index].value);
        const after=Math.abs(runs[index+2].value-runs[index].value);
        if(after<before) cut=clamp(index-1);
      }
      // A Shift-drag creates a four-turn detour. Picking any of its
      // corners should remove the detour without shifting the main line.
      for(let i=Math.max(0,index-3);i<=Math.min(index,runs.length-5);i++){
        if(Math.abs(runs[i].value-runs[i+4].value)>.01) continue;
        if(!corner && i===index) continue;
        cut=i+1;
        break;
      }
      remaining.splice(cut,2);
      saveRuns(line,remaining);
    }
    clearGrip();
    m.redrawBoard();
  }
  m.deleteDraggedBend=()=>{
    if(!adjust) return false;
    const {original,old}=adjust;
    // Use the target from pointer-down, even if the drag crossed a card.
    finishBend(false);
    if(old && original.runs.length>1) removeBend(original);
    return true;
  };
  m.bendCommands=e=>{
    const handle=handleAt(e);
    if(!handle || adjust) return null;
    const {line}=handle,items=[];
    if(line.bend && line.runs.length>1){
      const target={...handle,runs:line.runs.slice()};
      items.push(["Remove bend",()=>removeBend(target)]);
    }
    if(line.bend)items.push(["Reset entire connection",()=>{
      saveRoute(line,null);
      clearGrip();
      m.redrawBoard();
    }]);
    if(line.e.note){
      // These links are part of the note's Markdown. Never silently edit it.
      items.push(["Edit source note",()=>m.editNote(line.e.from)]);
    }else{
      items.push(["Remove connection",()=>{
        if(line.bend)saveRoute(line,null);
        clearGrip();
        m.unlink(line.e);
        m.redrawBoard();
      }]);
    }
    return items;
  };
  host.addEventListener("pointermove",e=>{
    if(!adjust){
      if(!e.buttons && (hot || lines.length && viewState)) showGrip(handleAt(e),e);
      return;
    }
    if(e.pointerId!==adjust.id) return;
    const {line,x,y,index,corner,runs}=adjust;
    if(Math.hypot(e.clientX-x,e.clientY-y)<3) return;
    const a=rects.get(line.e.from),b=rects.get(line.e.to);
    const next=runs.map(r=>({...r}));
    for(let i=index;i<=index+Number(corner);i++){
      const r=next[i],v=r.vertical;
      r.value+=v?e.clientX-x:e.clientY-y;
      if(!e.ctrlKey){
        // Snap to a card center or straighten with a parallel segment.
        const guides=[center(a,v),center(b,v),runs[i-2]?.value,runs[i+2]?.value];
        const near=guides.find(k=>Math.abs(k-r.value)<6);
        if(near!=null) r.value=near;
      }
    }
    line.bend=encode(line,next,a,b);
    drawLine(line,a,b,[]);
    showGrip(adjust,e);
  },true);
  m.beginBend=e=>{
    if(e.button || !e.isPrimary || adjust) return;
    const handle=handleAt(e);
    if(!handle) return;
    e.preventDefault();e.stopPropagation();
    const {line,corner,p}=handle;
    let {index}=handle;
    const runs=line.runs.slice(),segment=runs[index],vertical=segment.vertical;
    // Shift-drag a span to add two independently adjustable turns on each side.
    if(e.shiftKey && !corner){
      const j=vertical?1:0,lo=line.points[index][j],hi=line.points[index+1][j];
      const at=vertical?p.y:p.x;
      const span=Math.sign(hi-lo)*Math.min(36,Math.abs(at-lo)*.6,Math.abs(hi-at)*.6);
      runs.splice(index,1,segment,run(!vertical,at-span),segment,run(!vertical,at+span),segment);
      index+=2;
    } else if(handle.endpoint!=null){
      runs.push(run(!vertical,handle.mid),segment);
      index=handle.endpoint*2;
    }
    const original={...handle,runs:line.runs.slice()};
    adjust={line,original,endpoint:handle.endpoint,old:line.bend,id:e.pointerId,vertical,x:e.clientX,y:e.clientY,runs,index,corner};
    deck.setPointerCapture(e.pointerId);
    return true;
  };
  deck.addEventListener("pointerup",e=>{if(e.pointerId===adjust?.id) finishBend(true);});
  deck.addEventListener("lostpointercapture",()=>finishBend(false));
  host.addEventListener("pointerleave",()=>{if(!adjust) clearGrip();});
  host.addEventListener("dblclick",e=>{
    const line=handleAt(e)?.line;
    if(line){e.preventDefault();saveRoute(line,null);clearGrip();m.redrawBoard();}
  },true);
  m.cancelBend=()=>{
    if(!adjust) return false;
    finishBend(false);
    return true;
  };
  window.addEventListener("deactivate",()=>finishBend(false));
  function highlight(t) {
    hover=t;
    for (const {path,e} of lines) {
      path.classList.toggle("lit",!!t && (e.from===t||e.to===t));
      path.classList.toggle("dim",!!t && e.from!==t && e.to!==t);
    }
  }
  m.panLines=offset=>paths.style.translate=offset;
  // Coalesce pointer samples and use the same translated boxes for endpoints
  // and obstacles. Fall back to cheap curves on very dense boards.
  let routeFrame=0, pendingMove;
  function drawMove() {
    routeFrame=0;
    const {moves,dx,dy}=pendingMove;
    const moving=new Set(moves.map(b=>b.t));
    const positions=new Map(rects);
    for (const t of moving) {
      const b=rects.get(t);
      if (b) positions.set(t,{...b,x:b.x+dx,y:b.y+dy});
    }
    const boxes=[...positions.values()];
    const deadline=performance.now()+1.25;
    for (const line of lines) {
      const {path,e}=line;
      const attached=moving.has(e.from)||moving.has(e.to);
      const full=boxes.length<=48 && performance.now()<deadline;
      if (!attached && !full) continue;
      const a=positions.get(e.from),b=positions.get(e.to);
      if(full) drawLine(line,a,b,boxes);
      else path.setAttribute("d",curve(a,b));
    }
  }
  m.moveLines=(moves,dx,dy)=>{
    if (moves.length && lines.length) {
      pendingMove={moves,dx,dy};
      if (!routeFrame) routeFrame=requestAnimationFrame(drawMove);
      return;
    }
    cancelAnimationFrame(routeFrame);
    routeFrame=0;
    pendingMove=null;
    if (!lines.length) return;
    const boxes=[...rects.values()],channels=new Map();
    for (const line of lines) drawLine(line,rects.get(line.e.from),rects.get(line.e.to),boxes,channels);
  };
  m.drawLines=(entries,view)=>{
    if(adjust) finishBend(false);
    clearGrip();
    viewState=view;
    rects=new Map(entries);
    if(view) for(const n of m.noteBoxes()){
      const z=view.zoom;
      rects.set(n,{x:(n.x-view.x)*z,y:(n.y-view.y)*z,w:n.w*z,h:n.h*z});
    }
    m.cardGroups.projectLines(rects,view);
    paths.style.removeProperty("translate");
    const edges=prefs.getBoolPref("cardbrowser.showConnections",true)&&rects.size?
      graph().edges.concat(view?m.noteEdges(graph()):[]).filter(e=>rects.has(e.from)&&rects.has(e.to)&&rects.get(e.from)!==rects.get(e.to)):[];
    if (edges.length!==lines.length || edges.some((e,i)=>e!==lines[i].e)) {
      paths.replaceChildren();
      lines=edges.map(e=>{
        const path=svg(paths,"path");
        if(e.note) path.classList.add("note-reference");
        else path.classList.toggle("related",!e.branch);
        return {path,e,...savedRoute(e)};
      });
      highlight(hover);
    }
    // Markdown references point from a note or file to a tab or another
    // workspace item. Refresh cached paths too when a flow changes color.
    for(const {path,e} of lines){
      const tab=e.note?e.to:e.from;
      if(tab.localName) m.styleCard(path,tab);
      else m.canvasItems.styleItem(path,e.from);
    }
    m.moveLines([],0,0);
  };
  m.port=(node,t)=>{
    if (node.wirePort) return;
    const port=el(node,node.matches("button")?"span":"button","", "wire-port");
    node.wirePort=port;
    port.title="Drag to connect · Click for connections";
    port.setAttribute("aria-label","Connections");
    port.onclick=e=>{e.stopPropagation();if (!moved) openLinks(t,port);};
    port.onpointerdown=e=>{
      if (e.button || e.altKey) return;
      e.preventDefault();e.stopPropagation();
      const r=host.getBoundingClientRect();
      moved=false;
      wire={t,port,id:e.pointerId,r,x:e.clientX-r.x,y:e.clientY-r.y};
      port.setPointerCapture(e.pointerId);
      host.setAttribute("data-pan-capture","");
    };
    port.onlostpointercapture=()=>{if (wire?.port===port) cancel();};
  };
  let moved=false;
  function cancel() {
    if (!wire) return;
    const {port,id}=wire;
    wire=null;
    host.removeAttribute("data-pan-capture");
    draft.removeAttribute("d");
    if (port.hasPointerCapture(id)) port.releasePointerCapture(id);
    setTimeout(()=>{moved=false;},0);
  }
  window.addEventListener("pointermove",e=>{
    if (!wire || wire.id!==e.pointerId) return;
    const {x,y,r}=wire,u=e.clientX-r.x,v=e.clientY-r.y;
    if (!moved && Math.hypot(x-u,y-v)<5) return;
    moved=true;
    draft.setAttribute("d",curve({x,y,w:0,h:0},{x:u,y:v,w:0,h:0}));
    e.stopImmediatePropagation();
  },true);
  window.addEventListener("pointerup",e=>{
    if (!wire || wire.id!==e.pointerId) return;
    const {t,r}=wire,x=e.clientX-r.x,y=e.clientY-r.y;
    cancel();
    if (!moved) return;
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) return;
    const target=[...rects].reverse().find(([other,p])=>(other.localName || other.asset) && other!==rep(t) && x>=p.x&&x<=p.x+p.w&&y>=p.y&&y<=p.y+p.h);
    if (target?.[0].asset) m.files.link(target[0],t);
    else if (target) connect(t,target[0]);
    e.stopImmediatePropagation();
  },true);
  window.addEventListener("deactivate",cancel);
  window.addEventListener("pointercancel",cancel);
  window.addEventListener("keydown",e=>{
    if (wire && e.key==="Escape") {moved=true;cancel();e.preventDefault();e.stopImmediatePropagation();}
  },true);
  host.parentElement.addEventListener("pointerover",e=>{
    const node=e.target.closest?.(".live-card,.sleep-card,.nav-card");
    const t=node?.cardTab||node?.querySelector(".card-strip")?.cardTab;
    if (t!==hover) highlight(t&&rep(t));
  });

  function openLinks(t,anchor,reference) {
    const g=graph(),tab=rep(t);
    if (!g.cards.includes(tab)) return;
    const box=m.popup("connections-menu",anchor);
    box.setAttribute("aria-label","Connections");
    el(box,"h3",name(tab));
    const option=(label,fn,parent=box)=>action(parent,label,()=>{
      box.hidePopover();
      if (tab.isConnected && m.flows.includes(m.find(tab))) fn();
    });
    if (reference) {
      option("Go to original",()=>m.jumpCard(tab));
      option("Remove connection",()=>{remove(reference);commit();});
    } else {
      for (const edge of g.incident(tab)) {
        const out=edge.from===tab, other=out?edge.to:edge.from;
        const line=el(box,"div",null,"edge-row");
        const link=option((edge.branch?(out?"Child":"Parent"):"Related")+" · "+name(other),()=>m.jumpCard(other),line);
        link.title=m.find(other).name+" / "+name(other);
        const del=option("×",()=>{remove(edge);commit();},line);
        del.title="Remove connection";
        del.setAttribute("aria-label","Remove connection to "+name(other));
      }
      const more=el(box,"details");
      el(more,"summary","Connect to another card");
      for (const other of g.cards) {
        if (other===tab || g.incident(tab).some(e=>e.from===other||e.to===other)) continue;
        option(m.find(other).name+" · "+name(other),()=>connect(tab,other),more);
      }
      const branch=g.branch(tab);
      if (branch.length>1) {
        const pages=branch.flatMap(c=>m.members(c));
        el(box,"h3","Branch · "+branch.length+" cards");
        option("Select and zoom to branch",()=>m.selectBranch(branch));
        option("Organize branch",()=>m.arrangeBranch(branch));
        option("Sleep branch",async()=>{
          for (const p of pages.sort((a,b)=>Number(a.selected)-Number(b.selected))) {
            if (p.isConnected&&!p.hasAttribute("pending")) await m.sleepBulkPage(p);
          }
          m.refreshSidebar();
        });
        option("Wake branch",()=>{for(const p of pages) if (p.hasAttribute("pending")) m.togglePageSleep(p);});
        option("Close branch…",()=>{
          if (!Services.prompt.confirm(window,"Close branch","Close all "+pages.length+" pages in this branch, including cards in other flows?")) return;
          m.keepView(()=>{
            for (const page of pages.reverse()) if (page.isConnected && !page.closing)
              gBrowser.removeTab(page,{animate:false,closeWindowWithLastTab:false});
          });
        });
      }
    }
    const rect=anchor.getBoundingClientRect();
    box.style.left=Math.max(8,Math.min(innerWidth-box.offsetWidth-10,rect.left))+"px";
    box.style.top=Math.max(8,Math.min(innerHeight-box.offsetHeight-10,rect.bottom+5))+"px";
    box.querySelector("button,summary")?.focus();
  }
  m.openLinks=openLinks;
  const side=document.getElementById.bind(document);
  const collapsed=()=>m.activeSpace().folded??=[];
  const key=t=>identity(m.members(t)[0]);
  let lastActive,drag;
  // A page title can change between the press and the first five pixels
  // of movement. Keep the original row mounted through that interval too.
  m.draggingSidebar=()=>!!drag;
  function visibleParent(card){
    const parent=graph().parent.get(card);
    return parent&&m.find(parent)===m.find(card)&&
      m.cardGroups.groupOf(parent)===m.cardGroups.groupOf(card)?parent:null;
  }
  function placeRow(source,t,kind){
    const groups=m.cardGroups,group=groups.groupOf(t);
    if(group&&kind!=="child")return groups.reorder(group,source,t,kind==="after");
    const flow=m.find(t);
    if(!flow||!m.flows.includes(flow))return;
    if(kind==="child"){
      if(!connect(t,source,true,false))return;
      expand(key(t));
    }else{
      const index=flow.tabs.indexOf(m.members(t).at(-1))+1;
      const before=kind==="before"?t:flow.tabs.slice(index).find(c=>!m.members(source).includes(c))??null;
      if(groups.groupOf(source))return groups.toFlow(flow,[{t:source}],before);
      const from=visibleParent(source),to=visibleParent(t);
      if(from!==to){
        if(to&&!connect(to,source,true,false))return;
        if(!to)for(const page of m.members(source))if(links.has(page))delete links.get(page).parent;
      }
      m.freezeLayout(m.board());
      m.insert(source,flow,before,false);
      if(source===gBrowser.selectedTab)flow.last=source;
    }
    expand(flow.id);
    commit();
  }
  // Keep internal drag state in the browser window. No native transfer
  // or user-provided drag payload is needed to move a sidebar item.
  function previewRow(e){
    const {source,box}=drag;
    const groups=m.cardGroups;
    cancelAnimationFrame(drag.frame);
    drag.marker?.removeAttribute("data-drop");
    drag.marker=null;
    groups.drop(null);
    const hit=document.elementFromPoint(e.clientX,e.clientY);
    const list=hit?.closest("#pins-sidebar .side-list");
    if(list&&e.type!=="pointerup"){
      const r=list.getBoundingClientRect();
      const step=e.clientY<r.top+18?-7:e.clientY>r.bottom-18?7:0;
      if(step&&(step<0?list.scrollTop>0:list.scrollTop<list.scrollHeight-list.clientHeight)){
        drag.frame=requestAnimationFrame(()=>{
          list.scrollTop+=step;
          previewRow(e);
        });
      }
    }
    const row=hit?.closest(".home-card,.cg-note");
    const anchor=row?.cardTab||row?.noteItem;
    if(anchor===source)return;
    const folder=groups.groupOf(anchor);
    if(!anchor||(folder&&groups.groupOf(source)!==folder)||(!folder&&!source.localName)){
      groups.hover(e,[box]);
      return;
    }
    const r=row.getBoundingClientRect();
    const child=e.shiftKey&&source.localName&&anchor.localName;
    if(child&&graph().cycle(anchor,source))return;
    const kind=child?"child":e.clientY<r.top+r.height/2?"before":"after";
    row.dataset.drop=kind;
    Object.assign(drag,{marker:row,anchor,kind});
  }
  function finishRow(e){
    if(!drag||(e.pointerId!=null&&e.pointerId!==drag.id))return;
    const d=drag;
    const apply=d.active&&e.type==="pointerup"&&d.link.isConnected&&
      (d.source.localName?graph().cards.includes(d.source):m.noteBoxes().includes(d.source));
    if(apply)previewRow(e);
    drag=null;
    if(!d.active){
      if(d.link.hasPointerCapture(d.id))d.link.releasePointerCapture(d.id);
      return;
    }
    cancelAnimationFrame(d.frame);
    d.marker?.removeAttribute("data-drop");
    d.link.removeAttribute("data-moving");
    if(d.link.hasPointerCapture(d.id))d.link.releasePointerCapture(d.id);
    if(apply&&d.marker)placeRow(d.source,d.anchor,d.kind);
    else m.cardGroups.drop(apply?[d.box]:null,e);
    m.refreshSidebar();
  }
  m.wireSidebarDrag=(link,source)=>{
    link.draggable=false;
    link.ondragstart=e=>e.preventDefault();
    link.onpointerdown=e=>{
      if(e.button||!e.isPrimary||drag)return;
      link.suppressClick=false;
      link.setPointerCapture(e.pointerId);
      drag={link,source,id:e.pointerId,x:e.clientX,y:e.clientY};
    };
    link.onlostpointercapture=e=>{if(drag?.link===link)finishRow(e);};
    link.addEventListener("click",e=>{
      if(link.suppressClick&&e.detail){e.preventDefault();e.stopImmediatePropagation();}
    },true);
  };
  window.addEventListener("pointermove",e=>{
    const d=drag;
    if(!d||d.id!==e.pointerId)return;
    if(!d.active){
      if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<5)return;
      if(!d.link.isConnected||!(e.buttons&1))return finishRow(e);
      d.box=d.source.localName?m.board().find(b=>b.t===d.source):m.cardGroups.item(d.source);
      if(!d.box)return finishRow(e);
      d.active=d.link.suppressClick=true;
      d.link.setAttribute("data-moving","");
    }
    previewRow(e);
  },true);
  for(const type of ["pointerup","pointercancel","deactivate"])window.addEventListener(type,finishRow,true);
  window.addEventListener("keydown",e=>{
    if(drag?.active&&e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();finishRow(e);}
  },true);
  function expand(id) {
    const list=collapsed(),i=list.indexOf(id);
    if (i!==-1) list.splice(i,1);
  }
  function toggle(id) {
    if (collapsed().includes(id)) expand(id);else collapsed().push(id);
    m.savePositions();
    m.refreshSidebar();
  }
  m.expandSideFlow=id=>{
    if (!collapsed().includes(id)) return;
    expand(id);
    m.savePositions();
  };
  m.foldSideFlows=(flows,open)=>{
    for (const f of flows) {
      if (open) expand(f.id);
      else if (!collapsed().includes(f.id)) collapsed().push(f.id);
    }
    m.savePositions();
    m.refreshSidebar();
  };
  m.renderTree=(sidebar,filter)=>{
    if (!m.ready) return;
    const g=graph(),home=new Map();
    function card(t,parent,reference=null) {
      const f=m.find(t),id=key(t),bundle=m.group(t);
      // A pinned child has its own grid entry and its own branch at flow level.
      const children=(g.children.get(t)||[]).filter(c=>!m.isPinned(c)&&(m.find(c)!==m.find(t)||m.cardGroups.groupOf(c)===m.cardGroups.groupOf(t))),related=g.related.get(t)||[];
      const originOnly=!reference && m.isPinned(t);
      const expandable=!reference && (children.length||related.length||bundle);
      if (originOnly && !expandable) return;
      if (expandable) parent=el(parent,"div",null,"tree-branch");
      const row=el(parent,"div",null,"tree-row");
      row.cardTab=t;
      m.styleFlow(row,f);
      if (!reference) {
        home.set(t,row);
        if (expandable) {
          const button=action(row,"",()=>toggle(id),"tree-switch");
          button.setAttribute("aria-expanded",String(!collapsed().includes(id)));
          button.setAttribute("aria-label",(collapsed().includes(id)?"Expand ":"Collapse ")+name(t));
        }
      }
      const link=m.pinLink(t,true);
      link.className="nav-card side-link";
      if (originOnly) {
        row.classList.add("pin-origin");
        link.replaceChildren();
        el(link,"span","From "+name(t));
        link.setAttribute("aria-label","From "+name(t));
      }
      if (!reference) link.title+="\nDrag above or below a site to reorder · Shift-drag onto a site to make it the parent · Drag to a flow to move";
      link.setAttribute("aria-current",String(t===gBrowser.selectedTab));
      row.append(link);
      if (reference) {
        row.classList.add("reference");
        link.reference=reference;
        el(link,"i","↗ "+f.name).title="Go to original in "+f.name;
        link.onmouseenter=()=>home.get(t)?.classList.add("referred");
        link.onmouseleave=()=>home.get(t)?.classList.remove("referred");
      } else {
        row.classList.add("home-card");
        const origin=g.parent.get(t);
        if (origin && m.find(origin)!==f) {
          const incoming=el(link,"i","↙");
          incoming.title="Opened from "+name(origin)+" in "+m.find(origin).name;
        }
        m.wireSidebarDrag(link,t);
      }
      const opts=action(row,"⋯",()=>openLinks(t,opts,reference),"tree-options");
      opts.title=reference?"Reference options":"Connections and branch actions";
      if (!reference && !bundle && !originOnly) m.pageCloseButton(row,t);
      if (reference || collapsed().includes(id)) return;
      function limb() {
        const wrap=el(parent,"div",null,"tree-limb");
        m.styleFlow(wrap,f);
        const stem=action(wrap,"",()=>toggle(id),"tree-stem");
        stem.tabIndex=-1;
        stem.setAttribute("aria-label","Collapse "+name(t));
        return wrap;
      }
      if (bundle) for (const page of bundle.pages) {
        const wrap=limb();
        const pane=action(wrap,"",()=>m.jumpCard(page),"tree-pane");
        pane.append(m.pageIcon(page));
        el(pane,"span",page.label);
        m.pageCloseButton(wrap,page);
        pane.cardTab=page;
        pane.title=page.label+(page.hasAttribute("pending")?" · Sleeping":"");
        pane.setAttribute("aria-label",pane.title);
      }
      for (const child of children) {
        card(child,limb(),m.find(child)===f?null:g.incident(child).find(e=>e.branch&&e.to===child));
      }
      if (related.length) {
        const list=el(limb(),"details",null,"tree-related");
        el(list,"summary","Related · "+related.length);
        const relatedId="related-"+id;
        list.open=!!m.activeSpace().relatedOpen?.includes(relatedId);
        list.ontoggle=()=>{
          if (!list.isConnected) return;
          const ids=new Set(m.activeSpace().relatedOpen);
          if (list.open) ids.add(relatedId);else ids.delete(relatedId);
          m.activeSpace().relatedOpen=[...ids];m.savePositions();
        };
        for (const other of related) {
          card(other,list,g.incident(other).find(e=>e.from===t||e.to===t));
        }
      }
    }
    for (const {flow,tabs} of g.rows) {
      if (filter && flow!==filter) continue;
      const heading=el(sidebar,"div",null,"side-flow-heading");
      m.styleFlow(heading,flow);
      const head=action(heading,"",()=>toggle(flow.id),"side-flow");
      head.flow=flow;
      head.toggleAttribute("data-active",flow===m.current());
      m.styleFlow(head,flow);
      head.setAttribute("aria-expanded",String(!collapsed().includes(flow.id)));
      el(head,"span",flow.name);
      el(head,"small",tabs.filter(t=>!m.isPinned(t)).length);
      const plus=action(heading,"",()=>{m.expandSideFlow(flow.id);m.newCard(flow);},"side-flow-add");
      plus.title="New card in "+flow.name;
      plus.setAttribute("aria-label",plus.title);
      if (collapsed().includes(flow.id)) continue;
      const root=(t,node)=>{
        const from=g.parent.get(t);
        if(m.isPinned(t)||m.find(from)!==flow||m.cardGroups.groupOf(from)!==m.cardGroups.groupOf(t))card(t,node);
      };
      m.cardGroups.sidebar(sidebar,flow,tabs,root);
      for(const t of tabs)if(!m.cardGroups.groupOf(t))root(t,sidebar);
    }
    if (lastActive!==gBrowser.selectedTab) m.followCard();
  };
  m.followCard=()=>{
    const t=gBrowser.selectedTab,sidebar=side("pins-sidebar");
    if (!t || !m.ready || sidebar.hidden) return;
    const flow=m.find(t);
    if (!m.flows.includes(flow)) return;
    lastActive=t;
    const headings=Array.from(sidebar.querySelectorAll(".side-flow"));
    for (const h of headings) h.toggleAttribute("data-active",h.flow===flow);
    if (m.isPinned(t) || !prefs.getBoolPref("cardbrowser.followCard",true) ||
        !headings.some(h=>h.flow===flow)) return;
    const n=collapsed().length;
    expand(flow.id);
    for (let p=graph().parent.get(t);p && m.find(p)===flow;p=graph().parent.get(p)) expand(key(p));
    if (n!==collapsed().length) {m.savePositions();m.refreshSidebar();}
    requestAnimationFrame(()=>sidebar.querySelector('.home-card [aria-current="true"]')?.scrollIntoView({block:"nearest"}));
  };
})();

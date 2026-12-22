// Retain the last address and layout for portable recovery. Firefox alone
// keeps navigation history, cookies, page content and form values.
(() => {
  const m=window.CardFlows,{el,action}=m;
  const {SessionStore:store}=ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const key="cardbrowser-actions-v1", persistent=!PrivateBrowsingUtils.isWindowPrivate(window);
  const closedPages=new Map();
  m.rememberClosed=(layout,t)=>{
    if (!persistent) return;
    closedPages.set(layout.closedToken,{layout,url:t.linkedBrowser.currentURI.spec,title:t.label,context:t.userContextId||0});
  };
  m.loadClosedRecords=list=>{
    for (const item of store.getClosedTabDataForWindow(window)) {
      const raw=item.state?.extData?.["cardbrowser-closed-layout-v1"];
      if(!raw) continue;
      const layout=JSON.parse(raw), nav=item.state.entries?.[(item.state.index||1)-1];
      if(nav?.url) closedPages.set(layout.closedToken,{layout,url:nav.url,title:nav.title||item.title||nav.url,context:item.state.userContextId||0});
    }
    for(const e of list) addPages(e);
    entries=undefined;
    closedPages.clear();
  };
  function addPages(e) {
    const saved=(e.tokens??[e.token]).map(k=>closedPages.get(k)).filter(Boolean);
    if(saved.length) e.closed=saved;
    for(const p of saved) closedPages.delete(p.layout.closedToken);
  }
  let entries;
  m.receiveHistory=list=>{entries=list;};
  function history() {
    if (!entries) {
      entries=[];
      if (persistent) {
        try {entries=JSON.parse(store.getCustomWindowValue(window,key)||"[]");}
        catch (error) {console.error(error);}
        // Earlier versions stored a page event alongside its deletion.
        // Match by close token so independent closes of the same URL survive.
        const children=new Set(), byToken=new Map(entries.filter(e=>e.token).map(e=>[e.token,e]));
        entries.forEach((e,i)=>{
          const tokens=batchTokens(e,i);
          if (!tokens?.length) return;
          e.tokens=tokens;
          e.titles??=tokens.map(t=>byToken.get(t)?.titles?.[0]);
          if (!e.paths && e.title==="Deleted workspace") e.paths=tokens.map(t=>byToken.get(t)?.detail);
          for (const token of tokens) children.add(token);
        });
        entries=entries.filter(e=>!children.has(e.token));
      }
    }
    return entries;
  }
  function clear() {
    entries=[];
    closedPages.clear();
    if (persistent) store.deleteCustomWindowValue(window,key);
    m.storageChanged?.();
    document.querySelector("#card-history:popover-open")?.hidePopover();
  }
  Services.obs.addObserver(clear,"browser:purge-session-history");
  window.addEventListener("unload",()=>Services.obs.removeObserver(clear,"browser:purge-session-history"),{once:true});
  m.logActivity=(title,detail,extra={})=>{
    const list=history();
    list.unshift({syncId:crypto.randomUUID(),localOnly:!!m.activeSpace()?.localOnly,time:Date.now(),title,detail,...extra});
    addPages(list[0]);
    list.splice(150);
    if (persistent) store.setCustomWindowValue(window,key,JSON.stringify(list));
    m.storageChanged?.();
  };

  function layout() {
    const spaces=[],rows=[];
    m.spaces.forEach(({id,name,context,accent,surface,flows},index)=>{
      spaces.push({id,name,context,accent,surface,index});
      flows.forEach((f,i)=>rows.push({
        id:f.id,layout:f.layout,space:id,name:f.name,context:f.context,accent:f.accent,index:i,unassigned:f.unassigned,
        collapsed:!!f.collapsed,last:f.last && f.tabs.includes(f.last)?m.identity(f.last):null,offset:f.offset,
        pages:f.tabs.map(t=>m.identity(t)),groups:f.tabs.map(t=>m.group(t)?.id??null)
      }));
    });
    const items=m.canvasItems.all().map(n=>({id:n.id,space:n.space,flow:n.flow??null,removedAt:n.removedAt??null,archived:!!n.archived}));
    return {spaces,rows,items};
  }
  // Live selection, camera, and folding can change freely between edits.
  const signature=({collapsed,last,offset,...rest})=>JSON.stringify(rest);
  function changed(a,b) {
    const map=new Map(b.map(x=>[x.id,signature(x)]));
    return a.filter(x=>signature(x)!==map.get(x.id));
  }
  m.trackChange=(title,detail,tabs)=>{
    const before=layout(), titles=tabs.map(t=>String(t.label).slice(0,180));
    return ()=>{
      const after=layout();
      for (const part of ["spaces","rows","items"]) {
        const a=before[part],b=after[part];
        before[part]=changed(a,b);
        after[part]=changed(b,a);
      }
      if (before.rows.length || after.rows.length || before.spaces.length || after.spaces.length)
        m.logActivity(title,detail,{titles,before,after});
    };
  };
  function compatible(current,from,to) {
    // Never replace a changed group or remove a workspace containing a new row.
    for (const part of ["spaces","rows"]) {
      const ids=new Set([...from[part],...to[part]].map(x=>x.id));
      const found=current[part].filter(x=>ids.has(x.id));
      if (found.length!==from[part].length || changed(found,from[part]).length) return false;
    }
    const removed=from.spaces.filter(w=>!to.spaces.some(x=>x.id===w.id));
    if (current.rows.some(r=>removed.some(w=>w.id===r.space) && !from.rows.some(x=>x.id===r.id))) return false;
    return to.rows.every(r=>[...current.spaces,...to.spaces].some(w=>w.id===r.space));
  }
  function replay(entry) {
    const {before,after,undone}=entry;
    const [from,to]=undone?[before,after]:[after,before];
    const current=layout();
    if (!compatible(current,from,to) || m.keepingView) return false;
    const expected=from.items||[],desired=to.items||[];
    if(changed(expected,current.items).length || desired.some(n=>!expected.some(x=>x.id===n.id))) return false;
    const affected=new Set(expected.map(n=>n.id));
    if(current.items.some(n=>!affected.has(n.id) && (
      from.spaces.some(w=>w.id===n.space&&!to.spaces.some(t=>t.id===w.id)) ||
      from.rows.some(r=>r.id===n.flow&&!to.rows.some(t=>t.id===r.id&&t.space===n.space))
    ))) return false;
    const tabs=new Map(),rows=new Map(),spaces=new Map(m.spaces.map(w=>[w.id,w]));
    for (const w of m.spaces) for (const f of w.flows) {
      rows.set(f.id,f);
      for (const t of f.tabs) tabs.set(m.identity(t),t);
    }
    // Validate all references before touching the live model.
    const ids=state=>state.rows.flatMap(r=>r.pages).sort();
    const pages=ids(from);
    if (JSON.stringify(pages)!==JSON.stringify(ids(to)) || new Set(pages).size!==pages.length ||
        pages.some(id=>!tabs.get(id)?.isConnected || tabs.get(id).closing)) return false;
    for (const r of from.rows) {
      const list=spaces.get(r.space).flows;
      list.splice(list.indexOf(rows.get(r.id)),1);
    }
    for (const w of from.spaces) m.spaces.splice(m.spaces.indexOf(spaces.get(w.id)),1);
    for (const {index,...w} of to.spaces) {
      const target=spaces.get(w.id)??{...w,flows:[]};
      m.spaces.splice(index,0,target);
      spaces.set(w.id,target);
    }
    for (const r of to.rows) {
      const f=rows.get(r.id)??{id:r.id,layout:r.layout,context:r.context,accent:r.accent,collapsed:r.collapsed,unassigned:r.unassigned};
      f.name=r.name;
      f.tabs=r.pages.map(id=>tabs.get(id));
      f.last=tabs.get(r.last);
      f.offset=r.offset;
      spaces.get(r.space).flows.splice(r.index,0,f);
    }
    for (const w of m.spaces) if (!w.flows.some(f=>f.tabs.includes(w.selected))) w.selected=undefined;
    if(desired.length){
      for(const item of desired) Object.assign(m.canvasItems.all().find(n=>n.id===item.id),item);
      m.canvasItems.change();
    }
    entry.undone=!undone;
    m.applySelection();
    m.renderPins();
    m.save();
    m.refreshOverview();
    m.logActivity((undone?"Redid":"Undid")+" · "+entry.title,entry.detail);
    return true;
  }

  // Match a specific close, even if the same tab was closed more than once.
  m.restoreToken=token=>{
    const position=closed().get(token);
    if(position==null||m.keepingView)return false;
    m.keepView(()=>{
      if(typeof position==="number")store.undoCloseTab(window,position,window);
      else m.restoreClosedPage(position);
    });
    return true;
  };
  function closed() {
    const result=new Map();
    const live=new Set(m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs.map(t=>m.identity(t)))));
    for(const item of history()) for(const page of item.closed??[]) {
      if(!live.has(page.layout.id)) result.set(page.layout.closedToken,page);
    }
    for (const [index,item] of store.getClosedTabDataForWindow(window).entries()) {
      const raw=item.state?.extData?.["cardbrowser-closed-layout-v1"];
      if (raw) result.set(JSON.parse(raw).closedToken,index);
    }
    return result;
  }
  // Older builds logged the summary immediately after the page records.
  // Only link a complete contiguous batch with the same path and timestamp range.
  function batchTokens(entry,index) {
    if (entry.tokens) return entry.tokens;
    if (entry.title!=="Deleted flow" && entry.title!=="Deleted workspace") return null;
    const match=/^(.*) \((\d+) pages closed\)$/.exec(entry.detail);
    if (!match) return null;
    const count=Number(match[2]), pages=history().slice(index+1,index+1+count);
    if (pages.length!==count || !pages.every(p=>p.token && entry.time-p.time<30000 &&
        (entry.title==="Deleted flow"?p.detail===match[1]:p.detail.startsWith(match[1]+" / ")))) return null;
    // Old closes removed the first page repeatedly, so reopen newest first.
    return pages.map(p=>p.token);
  }
  const filters=[
    ["All",()=>true],
    ["Deleted flows",e=>/^Deleted (empty )?flow\b/.test(e.title)],
    ["Deleted workspaces",e=>e.title.startsWith("Deleted workspace")],
    ["Closed pages",e=>!!e.token || !!e.tokens],
    ["Moves",e=>/^(Moved|Reordered) | and moved /.test(e.title)]
  ];
  m.openHistory=()=>{
    const box=m.popup("card-history",m.picker);
    box.setAttribute("aria-label","Card history");
    const header=el(box,"div",null,"history-head");
    el(header,"strong","Card history");
    const reset=action(header,"Clear history",()=>{
      if (reset.dataset.confirm) {clear();return;}
      reset.dataset.confirm="yes";
      reset.textContent="Confirm clear";
      status.textContent="Clears this action list only. Firefox keeps its own closed pages.";
    });
    action(header,"Done",()=>box.hidePopover());
    const search=el(box,"input");
    search.placeholder="Search pages, flows, workspaces or actions";
    search.setAttribute("aria-label",search.placeholder);
    const bar=el(box,"div",null,"history-filters");
    bar.setAttribute("role","group");
    bar.setAttribute("aria-label","Filter history");
    let selected=0;
    const buttons=filters.map(([label],i)=>action(bar,label,()=>{
      selected=i;
      render();
    }));
    const status=el(box,"p");
    status.setAttribute("role","status");
    const list=el(box,"div",null,"history-items");
    let current=layout(),available=closed();
    function restore(tokens) {
      const now=closed(),remaining=tokens.filter(t=>now.has(t));
      if (!remaining.length) return render("These pages are no longer available.");
      box.hidePopover();
      m.keepView(()=>{
        // Firefox renumbers its list after each restore.
        for (const token of remaining) {
          const position=closed().get(token);
          if (typeof position==="number") store.undoCloseTab(window,position,window);
          else if(position) m.restoreClosedPage(position);
        }
      });
    }
    function render(message) {
      list.replaceChildren();
      reset.textContent="Clear history";
      delete reset.dataset.confirm;
      if (message) {current=layout();available=closed();}
      const query=search.value.toLowerCase().trim().split(/\s+/);
      let day="";
      buttons.forEach((b,i)=>b.setAttribute("aria-pressed",String(i===selected)));
      for (const e of history()) {
        if (!filters[selected][1](e)) continue;
        const time=new Date(e.time),date=time.toLocaleDateString(undefined,{dateStyle:"long"});
        const text=[e.title,e.detail,date,...(e.titles??[]),...(e.paths??[])].join(" ").toLowerCase();
        if (!query.every(term=>text.includes(term))) continue;
        if (date!==day) el(list,"h3",day=date);
        const item=el(list,"div",null,"history-entry");
        const info=el(item,"div");
        el(info,"small",time.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"}));
        el(info,"strong",e.title);
        el(info,"p",e.detail);
        if (e.tokens) {
          const details=el(item,"details",null,"history-pages");
          const n=e.tokens.length;
          el(details,"summary",n+(n===1?" page":" pages"));
          details.open=!!search.value.trim();
          e.tokens.forEach((token,i)=>{
            const row=el(details,"div",null,"history-child");
            const name=el(row,"div");
            const title=e.titles[i]||"Untitled page";
            el(name,"span",title);
            if (e.paths?.[i]) el(name,"small",e.paths[i]);
            if (available.has(token)) {
              const button=action(row,"Restore",()=>restore([token]),"history-restore");
              button.setAttribute("aria-label","Restore "+title);
            } else el(row,"small","Unavailable");
          });
        } else if (e.titles?.length>1) {
          const details=el(info,"details");
          el(details,"summary",e.titles.length+" pages");
          for (const title of e.titles) el(details,"p",title);
          details.open=!!search.value.trim();
        } else if (e.titles?.length) el(info,"p",e.titles[0],"history-page");
        if (e.before) {
          const b=action(item,e.undone?"Redo":"Undo",()=>{
            render(replay(e)?"Layout updated.":"The affected cards have changed. No changes made.");
            search.focus();
          },"history-replay");
          if (!compatible(current,e.undone?e.before:e.after,e.undone?e.after:e.before)) {
            b.disabled=true;
            el(info,"p","Layout changed. Undo newer changes to these rows first.");
          }
        } else {
          const tokens=e.token?[e.token]:e.tokens;
          if (!tokens) continue;
          const count=tokens.filter(t=>available.has(t)).length;
          if (!count) {
            el(info,"small","No longer in Firefox's closed pages");
            continue;
          }
          if (!e.token) el(info,"small",count+" of "+tokens.length+" available to restore");
          action(item,"Restore",()=>restore(tokens),e.token?"history-restore":"history-restore-batch");
        }
      }
      if (!list.childElementCount) el(list,"p",history().length?"No matching actions.":"Moves and closed pages will appear here.");
      status.textContent=message||"Last 150 actions in this window · Restore uses Firefox’s closed pages";
    }
    box.onkeydown=e=>{
      if (e.key!=="Tab") return;
      const controls=[...box.querySelectorAll("button:enabled,input,summary")].filter(n=>n.getClientRects().length);
      const index=controls.indexOf(document.activeElement);
      e.preventDefault();
      controls[(index+(e.shiftKey?-1:1)+controls.length)%controls.length].focus();
    };
    search.oninput=()=>render();
    render();
    search.focus();
  };
})();

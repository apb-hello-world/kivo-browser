// A fixed vocabulary, confined to the actor's current top-level document.
// Never evaluate client code or return raw markup, form values or storage.
export function pageQuery(actor,{origin,name,args:a,describe}){
  const w=actor.contentWindow,d=w.document;
  const fail=error=>({error});
  if(w.top!==w||w.location.origin!==origin||d.nodePrincipal.originNoSuffix!==origin)
    return fail("Document changed.");
  const trim=(s,n=200)=>String(s||"").replace(/\s+/g," ").trim().slice(0,n);
  const blocked="input[type=password],input[type=hidden],[autocomplete*=password i],[autocomplete*=cc- i],[autocomplete*=one-time-code i],[contenteditable],iframe,object,embed";
  const visible=e=>!!e?.isConnected&&!e.closest(blocked)&&e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});
  const rect=e=>{
    const {x,y,width,height}=e.getBoundingClientRect();
    return {x,y,width,height};
  };
  const label=e=>trim(e.getAttribute("aria-label")||e.getAttribute("placeholder")||
    (e.matches("input,textarea,select")?"":e.innerText));
  const url=s=>{
    try{const u=new URL(s);if(/^https?:$/.test(u.protocol))return u.origin+u.pathname.slice(0,500);}catch{}
    return null;
  };
  const page=()=>({title:trim(d.title),address:url(d.URL),state:d.readyState,
    width:w.innerWidth,height:w.innerHeight,scrollX:w.scrollX,scrollY:w.scrollY});
  const readable=p=>p&&!p.closest("script,style,template,noscript,textarea,select,input")&&visible(p);
  const text=()=>{
    const walker=d.createTreeWalker(d.body||d.documentElement,4);
    let s="";
    for(let i=0;i<20000&&s.length<50000;i++){
      const node=walker.nextNode();if(!node)break;
      const p=node.parentElement;
      if(!readable(p))continue;
      const t=trim(node.nodeValue,5000);
      if(t)s+=(p.matches("h1,h2,h3")?"\n"+"#".repeat(Number(p.localName[1]))+" ":p.matches("li")?"\n- ":" ")+t+(p.matches("p,h1,h2,h3,li")?"\n":"");
    }
    return s.trim().slice(0,50000);
  };
  switch(name){
    case "get_console_logs":{
      const storage=Cc["@mozilla.org/consoleAPI-storage;1"].getService(Ci.nsIConsoleAPIStorage);
      return storage.getEvents(w.windowUtils.currentInnerWindowID).slice(-80).map(e=>({
        level:e.level,line:e.lineNumber,column:e.columnNumber,time:e.timeStamp
      }));
    }
    case "get_page_errors":{
      const id=w.windowUtils.currentInnerWindowID;
      return Services.console.getMessageArray().filter(e=>e instanceof Ci.nsIScriptError&&e.innerWindowID===id)
        .slice(-50).map(e=>({category:e.category,line:e.lineNumber,column:e.columnNumber,warning:!!(e.flags&Ci.nsIScriptError.warningFlag)}));
    }
    case "wait_for_element":{
      for(const el of d.querySelectorAll("a[href],button,input,textarea,select,[role=button],summary")){
        if(visible(el)&&label(el).toLowerCase().includes(a.label.toLowerCase()))return {found:true};
      }
      return {found:false};
    }
    case "get_page_info":return page();
    case "read_page":return {...page(),text:text()};
    case "read_selection":{
      const sel=w.getSelection();
      if(!sel.rangeCount||sel.isCollapsed)return {text:""};
      if(d.activeElement?.closest("input,textarea,select,[contenteditable]"))
        return fail("Selection unavailable.");
      // A selection can span both visible text and excluded descendants.
      // Only copy the selected portion of each readable text node.
      const r=sel.getRangeAt(0),root=r.commonAncestorContainer;
      const walker=d.createTreeWalker(root,4);
      let node=root.nodeType===3?root:walker.nextNode(),selected="";
      for(let i=0;node&&i<20000&&selected.length<12000;i++,node=walker.nextNode()){
        if(!r.intersectsNode(node)||!readable(node.parentElement))continue;
        const start=node===r.startContainer?r.startOffset:0;
        const end=node===r.endContainer?r.endOffset:node.length;
        selected+=node.data.slice(start,Math.min(end,start+12000-selected.length));
      }
      return {text:selected};
    }
    case "find_on_page":{
      const s=text(),i=s.toLowerCase().indexOf(a.text.toLowerCase());
      return {found:i>=0,excerpt:i<0?"":s.slice(Math.max(0,i-100),i+a.text.length+100)};
    }
    case "scroll_page":w.scrollBy({top:a.delta,behavior:"instant"});return page();
    case "get_performance":{
      const n=w.performance.getEntriesByType("navigation")[0];
      return {...page(),domReadyMs:n?.domContentLoadedEventEnd,loadMs:n?.loadEventEnd,
        responseMs:n?.responseStart,resources:w.performance.getEntriesByType("resource").length};
    }
    case "get_network_requests":return w.performance.getEntriesByType("resource").slice(-100).map(r=>({
      type:r.initiatorType,origin:url(r.name)?.split("/").slice(0,3).join("/"),durationMs:Math.round(r.duration),
      status:r.responseStatus||null,transferBytes:r.transferSize}));
    case "inspect_page":case "get_links":{
      const list=[];
      const selector=name==="get_links"?"a[href]":"a[href],button,input,textarea,select,[role=button],summary";
      actor.kivoRefs=new Map();
      for(const e of d.querySelectorAll(selector)){
        if(!visible(e))continue;
        const ref=Services.uuid.generateUUID().toString();
        actor.kivoRefs.set(ref,new WeakRef(e));
        list.push({ref,tag:e.localName,label:label(e),link:e.matches("a[href]")?url(e.href):undefined});
        if(list.length===150)break;
      }
      return list;
    }
  }
  const e=actor.kivoRefs?.get(a.ref)?.deref();
  if(name.startsWith("screenshot_")){
    if(d.querySelector(blocked+",input,textarea,select"))return fail("Capture unavailable on pages with forms or embedded content.");
    if(name==="screenshot_card")return {x:0,y:0,width:w.innerWidth,height:w.innerHeight};
    if(visible(e))return rect(e);
  }
  if(!visible(e)||e.ownerDocument!==d)return fail("Inspect this page again for current element references.");
  const info={tag:e.localName,label:label(e),bounds:rect(e)};
  if(describe)return info;
  if(name==="inspect_element"||name==="get_element_bounds")return info;
  if(name==="press_key"&&["ArrowLeft","ArrowRight","ArrowDown","ArrowUp","Home","End"].includes(a.key)){
    for(const type of ["keydown","keyup"])e.dispatchEvent(new w.KeyboardEvent(type,{key:a.key,bubbles:true,cancelable:true}));
    return {dispatched:true};
  }
  if(name==="get_computed_styles"){
    const style=w.getComputedStyle(e);
    return Object.fromEntries(["display","position","fontSize","fontWeight","color","backgroundColor","padding","margin","gap","borderRadius","overflow","alignItems","justifyContent"].map(k=>[k,style[k]]));
  }
  if(name==="click_element"&&e.matches("button:not(:disabled),summary,[role=button]")&&!e.closest("a,form")&&!e.form){
    e.click();return {clicked:true};
  }
  if(name==="fill_field"&&e.matches("input,textarea")&&["text","search","textarea"].includes(e.type)&&!e.disabled&&!e.readOnly){
    e.value=a.text;
    e.dispatchEvent(new w.Event("input",{bubbles:true}));
    return {filled:true};
  }
  if(name==="select_option"&&e.matches("select:not(:disabled)")&&e.options[a.index]&&!e.options[a.index].disabled){
    e.selectedIndex=a.index;
    for(const type of ["input","change"])e.dispatchEvent(new w.Event(type,{bubbles:true}));
    return {selected:true};
  }
  return fail("This control is unsupported. Continue manually in Kivo.");
}

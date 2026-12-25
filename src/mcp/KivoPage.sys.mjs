// A fixed vocabulary, confined to the actor's current top-level document.
// Never evaluate client code or return raw markup, form values or storage.
const widgets=["button","tab","switch","checkbox","radio","menuitem","menuitemcheckbox",
  "menuitemradio","option","combobox","treeitem"].map(role=>`[role="${role}"]`).join(",");
const controls="a[href],button,input,textarea,select,summary,"+widgets;
const editableTypes=new Set(["text","textarea","email","url","tel","number","search",
  "date","datetime-local","month","week","time","range","color"]);

export function pageQuery(actor,request){
  const {origin,name,args:a,describe}=request;
  if(name==="discardReview"){
    if(reviews.get(actor)?.ticket===request.ticket)reviews.delete(actor);
    return;
  }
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
  const label=e=>controlLabel(e,trim);
  if(edits.has(name)||name==="submit_form"||name==="click_element"){
    return formAction(actor,request,visible,label);
  }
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
      for(const el of d.querySelectorAll(controls)){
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
      const selector=name==="get_links"?"a[href]":controls;
      actor.kivoRefs=new Map();
      for(const e of d.querySelectorAll(selector)){
        if(!visible(e)||protectedControl(e,label(e)))continue;
        const ref=Services.uuid.generateUUID().toString();
        actor.kivoRefs.set(ref,new WeakRef(e));
        list.push({ref,...controlInfo(e,label),link:e.matches("a[href]")?url(e.href):undefined});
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
  const info={...controlInfo(e,label),bounds:rect(e)};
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
  return fail("This control is unsupported. Continue manually in Kivo.");
}

// Never use a control's current value as its accessible name. A wrapping
// label may contain a textarea or select with private, user-entered text.
function controlLabelText(node,trim){
  if(!node||node.matches("input,select,textarea,script,style,[hidden],[contenteditable]"))return "";
  const clone=node.cloneNode(true);
  for(const child of clone.querySelectorAll("input,textarea,select,script,style,[hidden],[contenteditable]"))child.remove();
  return trim(clone.textContent);
}

function controlLabel(e,trim){
  const text=node=>controlLabelText(node,trim);
  const ids=e.getAttribute("aria-labelledby")?.trim().split(/\s+/).slice(0,8)||[];
  const referenced=ids.map(id=>text(e.ownerDocument.getElementById(id))).join(" ").trim();
  const explicit=referenced||e.getAttribute("aria-label")||text(e.labels?.[0]);
  if(explicit)return trim(explicit);
  // Some forms put an unassociated label beside a wrapper for the control.
  // Never borrow a caption from a different field or expose a control value.
  if(e.matches("input,textarea,select")){
    for(let node=e,depth=0;node&&depth<3;depth++,node=node.parentElement){
      if(node!==e&&(node.matches("form,fieldset,body")||
          node.querySelectorAll("input,textarea,select,button").length!==1))break;
      const caption=node.previousElementSibling;
      if(!caption)continue;
      if(caption.matches("label:not([for]),h2,h3,h4,h5,h6,strong")&&
         !caption.querySelector("input,textarea,select,button,[contenteditable]")&&
         caption.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})){
        const title=trim(caption.innerText);
        if(title)return title;
      }
      break;
    }
  }
  return trim(e.getAttribute("placeholder")||e.getAttribute("title")||
    (e.matches("input,textarea,select")?"":e.innerText));
}

const privateHint=/password|passcode|passkey|one.time|security.code|verification.code|credit.card|card.number|cardholder|card.expir|payment|cvv|cvc|ccnum|(?:^|\W)(?:otp|pin|cc|iban|ssn)(?:\W|$)|secret|api.key|token/i;
function protectedControl(e,label){
  if(!e.matches("input,select,textarea"))return false;
  return e.matches("input:is([type=password],[type=file]),[autocomplete*=password i],[autocomplete*=cc- i],[autocomplete*=one-time-code i],[autocomplete*=webauthn i]")||
    privateHint.test([e.id,e.getAttribute("name"),e.getAttribute("placeholder"),label].join(" ").replaceAll("_"," "));
}

function controlInfo(e,label){
  const info={tag:e.localName,label:label(e)};
  if(e.matches(widgets))info.role=e.getAttribute("role");
  if(e.matches("input,textarea,select,button")){
    info.type=e.type;
    info.disabled=e.matches(":disabled")||!!e.readOnly;
    info.required=!!e.required;
    if(e.matches("select")){
      info.options=Array.from(e.options).slice(0,501).map(o=>({
        label:o.label.slice(0,160),disabled:o.matches(":disabled")
      }));
    }
    const legend=e.closest("fieldset")?.querySelector(":scope > legend");
    if(legend)info.group=controlLabel(legend,s=>String(s||"").trim().slice(0,160));
  }
  return info;
}

// Treat hints from both the client and the page as untrusted. Either can
// require more review. Neither can remove a requirement imposed by Kivo.
const reviewRules=[
  ["Money or subscription",/\b(?:buy|purchase|pay|charge|checkout|order now|place order|place your order|transfer funds|send money|donate|subscribe|start trial|start free trial|renew|upgrade plan|bid now)\b/i],
  ["Deletion or loss of access",/\b(?:delete|remove|erase|wipe|purge|destroy|revoke|terminate|close account|cancel subscription|reset account|discard|permanent(?:ly)?)\b/i],
  ["Access or account change",/\b(?:authorize|authorise|grant|allow access|give access|permissions?|admin(?:istrator)?|ownership|make public|share|invite|register|disable security|security settings|change email|two factor|2fa)\b/i],
  ["Send or publish",/\b(?:send|publish|post now|submit|upload|deploy|sign document)\b/i],
  ["Declaration or agreement",/\b(?:confirm|confirmation|certify|declare|attest|consent|accept|agree|acknowledge|understand|terms|conditions|policy|waive|legally|binding|signature|i have read|i am|i hereby|my app)\b/i]
];

function reviewField(e,field,row){
  const choice=e.matches('select,input[type=checkbox],input[type=radio],[role=checkbox],[role=radio],[role=switch],[role=menuitemcheckbox],[role=menuitemradio]');
  const action=e.matches("button,summary,input[type=button],input[type=submit],"+widgets);
  // Include visible wording even when an aria-label masks the actual label.
  // Never include typed values, page markup or form identifiers in the prompt.
  const captions=[...e.labels||[]];
  const legend=e.closest("fieldset")?.querySelector(":scope > legend");
  if(legend)captions.push(legend);
  if(action&&!e.matches("input,select,textarea"))captions.push(e);
  for(const id of (e.getAttribute("aria-describedby")||"").split(/\s+/).slice(0,8)){
    const node=e.ownerDocument.getElementById(id);
    if(node)captions.push(node);
  }
  const words=new Set();
  for(const node of captions){
    if(!node.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}))continue;
    const value=controlLabelText(node,s=>String(s||"").replace(/\s+/g," ").trim());
    if(value&&value!==field.label&&value!==field.group)words.add(value);
  }
  if(e.matches("input[type=button],input[type=submit]")&&e.value)words.add(e.value);
  const context=[...words].join("\n");
  if(context.length>4096)return false;
  if(context)field.context=context;
  const hints=[field.label,field.group,context,e.id,e.getAttribute("name"),e.getAttribute("title")];
  if(choice)hints.push(field.change);
  const text=hints.filter(Boolean).join(" ").normalize("NFKC").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g,"")
    .replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]/g," ");
  const rule=reviewRules.find(([,pattern])=>pattern.test(text));
  if(rule)field.review=rule[0];
  else if(choice&&((e.required||e.getAttribute("aria-required")==="true")&&e.matches('input[type=checkbox],[role=checkbox],[role=switch]')||
      field.label==="Unlabeled control"||
      ((!field.group||e.required)&&/^(yes|no|ok)$/i.test(field.label))))field.review="Required or unclear choice";
  else if(action&&field.label==="Unlabeled control")field.review="Unlabeled action";
  if(row.reviewReason?.trim()){
    field.review||="Agent requests confirmation";
    field.reason=row.reviewReason.trim();
  }
  return true;
}

const edits=new Set(["fill_field","select_option","set_checked","fill_form"]);
const reviews=new WeakMap();
const changed="The page or a field changed. Inspect the form again.";

// Keep the approval bound to live DOM nodes and their pre-edit state. The
// snapshot stays inside this actor until application or explicit cleanup.
function formAction(actor,{name,args,describe,ticket,origin},visible,label){
  const w=actor.contentWindow,d=w.document;
  const fail=error=>({error});
  const toggle=name==="click_element"&&actor.kivoRefs?.get(args.ref)?.deref()?.matches("input[type=checkbox],input[type=radio]");
  const isEdit=edits.has(name)||toggle,submit=name==="submit_form";
  const rows=name==="fill_form"?args.fields:[args];
  const fields=[],seen=new Set(),radios=new Set();
  const infoFor=e=>controlInfo(e,node=>controlLabel(node,s=>String(s||"").replace(/\s+/g," ").trim()));
  let form;
  for(const row of rows){
    const e=actor.kivoRefs?.get(row.ref)?.deref();
    if(!visible(e)||e.ownerDocument!==d||seen.has(e)||e.matches(":disabled,[aria-disabled=true]")||
       e.closest("[inert]")||protectedControl(e,label(e)))return fail("Field unavailable. Inspect the page again.");
    seen.add(e);
    const owner=e.form||e.closest("form");
    if(fields.length&&owner!==form)return fail("Only one form can be reviewed at a time.");
    form=owner;
    const info=infoFor(e);
    if(info.label.length>4096)return fail("Review this long statement directly on the page.");
    const preview={label:info.label||"Unlabeled control",type:info.role||info.type||info.tag,group:info.group};
    if(isEdit){
      // Legacy clients can request a native toggle through click_element.
      // Use the same checked-state edit and review path as set_checked.
      if(toggle)row.checked=e.type==="radio"||!e.checked;
      if(e.readOnly||["text","checked","index"].filter(k=>Object.hasOwn(row,k)).length!==1)
        return fail("Specify exactly one supported change per editable field.");
      if(Object.hasOwn(row,"text")){
        if(!e.matches("input,textarea")||!editableTypes.has(e.type)||
           (e.maxLength>=0&&row.text.length>e.maxLength))return fail("Unsupported field or text length.");
        const probe=e.cloneNode(false);
        probe.value=row.text;
        if(probe.value!==row.text)return fail("The field cannot accept that text unchanged.");
        preview.change=row.text||"(Clear field)";
      }else if(Object.hasOwn(row,"index")){
        const option=e.options?.[row.index];
        if(!e.matches("select")||e.multiple||!option||option.matches(":disabled"))return fail("Option unavailable.");
        if(option.label.length>4096)return fail("Review this long option directly on the page.");
        preview.change=option.label+" (option "+(row.index+1)+")";
      }else{
        if(!e.matches("input")||!["radio","checkbox"].includes(e.type))return fail("Expected a checkbox or radio button.");
        if(e.type==="radio"){
          if(!row.checked||radios.has(e.name))return fail("Choose one radio button per group.");
          radios.add(e.name);
        }
        preview.change=row.checked?"Check":"Uncheck";
      }
    }else if(submit){
      if(!form||!e.matches("button,input")||e.type!=="submit"||e.form!==form)return fail("Choose a form submit button.");
      preview.change="Submit form";
    }else{
      if(e.type==="submit"&&form)return fail("Use submit_form for a separate submission review.");
      if(!e.matches("button,summary,input[type=button],"+widgets)||e.closest("a,label")||
         e.parentElement?.closest("button")||e.type==="reset"||
         e.matches("select,textarea,input:not([type=button])"))return fail("Unsupported control.");
      preview.change="Activate control";
    }
    if(!reviewField(e,preview,row))return fail("Review this long statement directly on the page.");
    fields.push({e,row,preview,initialType:e.type,initialName:e.name,initialValue:e.value});
  }

  const button=fields[0].e;
  const destination=form&&(button.hasAttribute("formaction")?button.formAction:form.action);
  const method=form&&(button.hasAttribute("formmethod")?button.formMethod:form.method);
  if(submit){
    let url;
    try{url=new URL(destination);}catch{return fail("Missing form destination.");}
    if(url.origin!==origin||url.username||url.password||!["get","post"].includes(method)||
       form.elements.length>500||Array.from(form.elements).some(e=>!e.matches("input[type=hidden]")&&protectedControl(e,label(e))))
      return fail("Complete this form yourself in Kivo.");
  }
  const preview={fields:fields.map(f=>f.preview)};
  if(toggle)preview.nativeToggle=true;
  // A positive list for plain navigation controls. A submit button, an
  // ambiguous widget or an agent flag still requires an individual review.
  if(!isEdit&&!submit&&!preview.fields[0].review){
    const caption=preview.fields[0].label;
    const step=button.matches('button[type=button],input[type=button]')&&
      /^(?:next(?: step| page)?|continue|back|previous(?: step| page)?|show more|show less|expand|collapse|show search)$/i.test(caption);
    const sensitive=form?.querySelector('input[type=password],input[type=file],[autocomplete*=cc- i],[autocomplete*=one-time-code i]');
    if(!sensitive&&(step||button.matches("summary")))preview.routineStep=true;
  }
  if(submit)preview.destination=method.toUpperCase()+" "+origin;
  const snapshot=()=>{
    const nodes=submit?Array.from(form.elements):fields.map(f=>f.e);
    return {nodes,form,state:JSON.stringify([d.URL,destination,method,preview,nodes.map(e=>[
      e.type,e.name,e.disabled,e.readOnly,e.checked,e.indeterminate,e.value,e.selectedIndex,e.required,
      e.getAttribute("aria-checked"),e.getAttribute("aria-selected"),e.getAttribute("aria-expanded"),
      e.getAttribute("formtarget"),e.getAttribute("formnovalidate"),e.getAttribute("formenctype"),
      e.options&&Array.from(e.options,o=>[o.label,o.value,o.matches(":disabled")])
    ]),form?.target,form?.enctype,form?.noValidate])};
  };
  if(describe){
    reviews.set(actor,{ticket,...snapshot()});
    return preview;
  }
  const before=reviews.get(actor);
  if(!before||before.ticket!==ticket)return fail(changed);
  reviews.delete(actor);
  const after=snapshot();
  if(before.form!==form||before.state!==after.state||before.nodes.length!==after.nodes.length||
     before.nodes.some((node,i)=>node!==after.nodes[i]))return fail(changed);

  if(!isEdit){
    button.click();
    return submit?{requested:true}:{clicked:true};
  }
  // Native activation drives click-based frameworks and emits input/change
  // exactly once. Never force a value after a site vetoes the click.
  const partial="The page changed or rejected a choice. Some edits may have applied. Inspect before retrying.";
  const address=d.URL;
  const choices=fields.filter(({row})=>Object.hasOwn(row,"checked"));
  const modified=[];
  for(const {e,row} of fields){
    if(Object.hasOwn(row,"checked"))continue;
    if(Object.hasOwn(row,"index")){
      if(e.selectedIndex===row.index)continue;
      e.selectedIndex=row.index;
    }else{
      if(e.value===row.text)continue;
      e.value=row.text;
    }
    modified.push(e);
  }
  for(const e of modified){
    for(const type of ["input","change"]){
      if(e.isConnected&&e.ownerDocument===d)e.dispatchEvent(new w.Event(type,{bubbles:true}));
    }
  }
  let activated=0;
  for(const {e,row,preview,initialType,initialName,initialValue} of choices){
    // Earlier handlers may have replaced or repurposed the reviewed input.
    if(d.URL!==address||!e.isConnected||e.ownerDocument!==d||!visible(e)||
       e.type!==initialType||e.name!==initialName||e.value!==initialValue||
       !e.matches("input[type=checkbox],input[type=radio]")||e.readOnly||
       e.matches(":disabled,[aria-disabled=true]")||e.closest("[inert],a,button")||
       (e.form||e.closest("form"))!==form||protectedControl(e,label(e)))return fail(partial);
    const info=infoFor(e);
    const now={label:info.label||"Unlabeled control",type:info.role||info.type||info.tag,
      group:info.group,change:preview.change};
    if(!reviewField(e,now,row)||JSON.stringify(now)!==JSON.stringify(preview))return fail(partial);
    if(e.checked===row.checked){
      if(e.indeterminate)return fail(partial);
      continue;
    }
    e.click();
    activated++;
    if(!e.isConnected||e.checked!==row.checked||e.indeterminate)return fail(partial);
  }
  if(choices.some(({e,row})=>!e.isConnected||e.checked!==row.checked))return fail(partial);
  if(toggle)return {clicked:true};
  if(name==="fill_field")return {filled:true};
  if(name==="select_option")return {selected:true};
  return {updated:modified.length+activated};
}

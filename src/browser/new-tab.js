// New card surfaces live in browser chrome. Never place Library data in web content.
(()=>{
  const m=window.CardFlows,{el,action}=m,prefs=Services.prefs;
  const enabled=!PrivateBrowsingUtils.isWindowPrivate(window);
  const key="cardbrowser.newTab.";
  const designs={
    quiet:["Kivo Quiet","Search, notes and a few shortcuts."],
    workspace:["Kivo Workspace","Recent flows, received links and Read Later."],
    focus:["Firefox Focus","One address bar over a dimmed Firefox Home."],
    palette:["Firefox Palette","Firefox Home with quick actions below search."],
    custom:["Custom URL","Open a website in each new card."]
  };
  function mode(){
    const id=prefs.getStringPref(key+"page","quiet");
    return Object.hasOwn(designs,id)?id:"quiet";
  }
  function safe(value){
    try{
      const u=new URL(value);
      if(["http:","https:"].includes(u.protocol)&&!u.username&&!u.password)return u.href;
    }catch{}
    return "";
  }
  const customURL=()=>enabled&&mode()==="custom"?safe(prefs.getStringPref(key+"url","")):"";
  const label=()=>designs[mode()][0];
  function logo(root){
    const img=el(root,"img");
    img.src="chrome://browser/content/kivo.svg";
    img.alt="";
  }
  function choose(done){
    if(document.getElementById("start-picker"))return;
    const box=el(document.documentElement,"dialog");
    box.id="start-picker";
    box.setAttribute("aria-label","New Card layout");
    const heading=el(box,"div",null,"nt-row");
    el(heading,"strong","New Card layout");
    action(heading,"×",()=>box.close()).title="Close";
    const grid=el(box,"div",null,"nt-grid");
    const buttons=new Map();
    let selected=mode();
    for(const [id,[name,description]] of Object.entries(designs)){
      const btn=action(grid,"",()=>select(id));
      buttons.set(id,btn);
      if(id!=="custom"){
        const mini=el(btn,"div",null,"mini "+id);
        if(id==="quiet")logo(mini);
        el(mini,"i");
        if(id!=="focus")el(mini,"em");
      }
      el(btn,"strong",name+(id==="quiet"?"  ·  Default":""));
      el(btn,"small",description);
    }
    const url=el(box,"input");
    url.type="url";url.placeholder="https://example.com/";
    url.setAttribute("aria-label","Custom web address");
    url.value=prefs.getStringPref(key+"url","");
    const options=el(box,"div");
    function range(title,name,fallback,min,max,unit){
      const row=el(options,"label",null,"nt-row");
      el(row,"span",title);
      const input=el(row,"input");
      input.type="range";input.min=min;input.max=max;
      input.value=prefs.getIntPref(key+name,fallback);
      const amount=el(row,"span");
      input.oninput=()=>amount.textContent=input.value+unit;
      input.oninput();
      return input;
    }
    const dim=range("Dimming","dim",83,45,100,"%"),blur=range("Blur","blur",5,0,14," px");
    function select(id){
      selected=id;
      for(const [k,b] of buttons)b.setAttribute("aria-pressed",String(k===id));
      url.hidden=id!=="custom";
      options.hidden=id!=="focus"&&id!=="palette";
    }
    select(selected);
    const error=el(box,"small");
    error.setAttribute("role","alert");
    action(box,"Save",()=>{
      if(selected==="custom"){
        const href=safe(url.value.trim());
        if(!href){error.textContent="Enter an HTTP or HTTPS address without credentials.";url.focus();return;}
        prefs.setStringPref(key+"url",href);
      }
      prefs.setIntPref(key+"dim",+dim.value);
      prefs.setIntPref(key+"blur",+blur.value);
      prefs.setStringPref(key+"page",selected);
      box.close();
      done?.();
      if(layer&&!layer.hidden&&selected!=="custom")gURLBar.select();
    },"nt-save");
    box.onclose=()=>box.remove();
    box.showModal();
  }
  const deck=gBrowser.tabpanels,editor=document.getElementById("urlbar-container");
  let layer,slot,lastTab,lastMode,lastFlow,trigger;
  function quick(parent){
    const row=el(parent,"div",null,"nt-quick");
    const add=(name,text,fn)=>{
      const b=action(row,text,()=>{gURLBar.inputField.blur();fn();});
      m.library?.icon(b,name);
    };
    add("note","New note",()=>m.newNote(null,null,m.current()));
    add("grid","Canvas",()=>m.showLibraryCanvas());
    if(lastMode==="quiet")add("send","Received",()=>m.library.open("Received"));
    add("clock","Read later",()=>m.library.open("Read later"));
  }
  function workspace(root){
    el(root,"h3","Recent flows");
    const grid=el(root,"div",null,"nt-grid");
    const recency=f=>f.tabs.reduce((latest,t)=>Math.max(latest,t.lastAccessed||0),0);
    const current=m.current();
    const recent=m.flows.filter(f=>f!==current&&f.tabs.length).sort((a,b)=>recency(b)-recency(a));
    for(const f of [current,...recent.slice(0,2)]){
      const b=action(grid,"",()=>{
        const tab=f.tabs.includes(f.last)?f.last:f.tabs[0];
        if(!tab)return m.newCard(f);
        gURLBar.inputField.blur();
        m.jumpCard(tab);
        requestAnimationFrame(()=>{if(gBrowser.selectedTab===tab)m.showLibraryCanvas();});
      },"nt-flow");
      b.title="Show "+f.name+" on canvas";
      b.style.setProperty("--mint",m.flowAccent(f));
      const map=el(b,"div",null,"nt-map");
      for(const tab of f.tabs.slice(0,3))el(map,"div").append(m.pageIcon(tab));
      const caption=el(b,"div",null,"nt-row");
      el(caption,"strong",f.name);
      el(caption,"small",f.tabs.length+(f.tabs.length===1?" card":" cards"));
    }
    const lists=el(root,"div",null,"nt-lists");
    function list(name,section,empty){
      const box=el(lists,"div");
      action(box,name,()=>m.library.open(section),"nt-heading");
      const content=el(box,"div","Loading…");
      return items=>{
        content.replaceChildren();
        if(!items.length)el(content,"small",empty);
        for(const x of items){
          const row=action(content,"",()=>{
            const tab=gBrowser.selectedTab;
            if(tab!==lastTab||layer.hidden)return;
            gURLBar.inputField.blur();
            openWebLinkIn(x.url,"current",{});
          },"nt-row");
          row.title=x.url;
          m.library.icon(row,x.name?"send":"clock");
          el(row,"span",x.title||x.url);
          el(row,"small",x.name||new URL(x.url).hostname);
        }
      };
    }
    const received=list("From your devices","Received","No received links yet.");
    const saved=list("Read later","Read later","Your reading list is empty.");
    m.startLinks().then(({inbox,later})=>{
      if(!lists.isConnected)return;
      received(inbox);saved(later);
    }).catch(()=>lists.textContent="Couldn’t load Library links.");
  }
  function draw(tab,id,f){
    lastTab=tab;lastMode=id;lastFlow=f;
    layer.replaceChildren();
    layer.className=id;
    const root=el(layer,"div",null,"nt-body");
    if(id==="quiet"){
      const wave=document.createElementNS("http://www.w3.org/2000/svg","svg");
      wave.setAttribute("viewBox","0 0 1440 900");
      wave.setAttribute("preserveAspectRatio","none");
      wave.classList.add("nt-wave");
      for(let i=0;i<60;i++){
        const path=document.createElementNS(wave.namespaceURI,"path");
        path.setAttribute("d",`M-10 ${560+i*6} C350 ${300+i*13} 470 ${1100-i*5} 915 ${726+i*3} S1330 ${405+i*9} 1460 ${490+i*5}`);
        path.setAttribute("opacity",.25-i*.0036);
        wave.append(path);
      }
      layer.prepend(wave);
    }
    let title;
    if(id!=="focus"){
      title=el(root,"div",null,"nt-brand");
      logo(title);
      el(title,"strong",id==="quiet"?"Kivo":id==="palette"?"New card":m.activeSpace().name);
    }
    const line=el(root,"div",null,"nt-line");
    slot=action(line,"Search or enter an address",()=>gURLBar.select(),"nt-slot");
    const parent=id==="palette"?title:line;
    if(id==="palette")el(title,"small","Open in");
    trigger.textContent=f.name;
    m.styleFlow(trigger,f);
    trigger.title="Choose destination Flow · "+f.name;
    trigger.setAttribute("aria-label",trigger.title);
    parent.append(trigger);
    const go=action(line,"",e=>{
      if(!gURLBar.inputField.value)return gURLBar.select();
      gURLBar.handleCommand(e);
    },"nt-go");
    go.title="Open";
    go.setAttribute("aria-label",go.title);
    m.library.icon(go,"next");
    go.onmousedown=e=>e.preventDefault();
    if(id==="workspace")workspace(root);
    else if(id==="focus")el(root,"small","Enter to open     ·     Esc to show Firefox Home","nt-hint");
    else quick(root);
    const edit=action(layer,"",()=>choose(),"nt-edit");
    edit.title="Customize New Card";
    edit.setAttribute("aria-label",edit.title);
    m.library.icon(edit,"settings");
  }
  function update(visible,button){
    trigger=button;
    const tab=gBrowser.selectedTab;
    // Changing to a custom URL affects future cards only.
    const selected=mode(),id=selected==="custom"?"quiet":selected;
    const fox=id==="focus"||id==="palette";
    const focus=editor.matches(":focus-within");
    const show=enabled&&visible&&m.library&&!m.library.expanded&&!m.peek&&m.current()&&
      ["about:newtab","about:home"].includes(tab.linkedBrowser?.currentURI?.spec)&&(!fox||focus);
    if(!show){
      if(layer)layer.hidden=true;
      if(button.parentElement!==editor)editor.append(button);
      if(lastTab){
        for(const name of ["--card-text","--card-accent","--card-ink"])button.style.removeProperty(name);
        button.removeAttribute("data-own-accent");
        button.title="Choose destination flow";
        button.setAttribute("aria-label",button.title);
      }
      lastTab=null;
      editor.removeAttribute("data-start");
      return;
    }
    if(!layer){
      layer=el(deck.parentElement,"div");
      layer.id="kivo-start";
      layer.addEventListener("mousedown",e=>{if(e.target.closest("button"))e.preventDefault();});
      layer.addEventListener("scroll",()=>{if(focusActive())gURLBar.inputField.blur();});
    }
    layer.hidden=false;
    if(lastTab!==tab||lastMode!==id||lastFlow!==m.current())draw(tab,id,m.current());
    if(fox){
      layer.style.setProperty("--nt-dim",prefs.getIntPref(key+"dim",83)/100);
      layer.style.setProperty("--nt-blur",prefs.getIntPref(key+"blur",5)+"px");
    }
    layer.toggleAttribute("editing",focus);
    editor.toggleAttribute("data-start",focus);
  }
  const focusActive=()=>editor.matches(":focus-within");
  function rect(){
    if(!layer||layer.hidden||!slot)return null;
    const r=slot.getBoundingClientRect();
    return r.width>0?r:null;
  }
  const changed=()=>{
    lastTab=null;
    const row=document.querySelector("#new-tab-setting span:last-child");
    if(row)row.textContent=label();
    m.refreshPageChrome?.();
  };
  prefs.addObserver(key,changed);
  window.addEventListener("unload",()=>prefs.removeObserver(key,changed),{once:true});
  m.startPage={enabled,customURL,choose,label,update,rect};
})();

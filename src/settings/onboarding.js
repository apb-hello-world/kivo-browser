// First Flight is browser chrome. The practice scene owns no tabs or URLs.
(() => {
  const altName=Services.appinfo.OS==="Darwin"?"⌥ Option":"Alt";
  const m=window.CardFlows, prefs=Services.prefs;
  const {PrivateBrowsingUtils}=ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
  // Keep activation local to a profile. A pending profile stays gated across
  // restarts even if startup created settings or opened additional pages.
  const activated="cardbrowser.beta.activated";
  const pending="cardbrowser.beta.pending";
  const profile="cardbrowser.beta.profile";
  // The random ID only exists to retry a redemption whose response was lost.
  function finishActivation(){
    prefs.clearUserPref(profile);
    prefs.clearUserPref(pending);
    prefs.savePrefFile(null);
  }
  const activeProfile=prefs.getBoolPref(activated,false);
  if(activeProfile&&(prefs.prefHasUserValue(profile)||prefs.prefHasUserValue(pending)))
    finishActivation();
  const needsCode=!activeProfile &&
    (prefs.getBoolPref(pending,false) ||
      (!prefs.getBoolPref("cardbrowser.firstFlight.v1",false) &&
       !prefs.prefHasUserValue("cardbrowser.settings.v1")));
  if(needsCode){
    prefs.setBoolPref(pending,true);
    if(!prefs.prefHasUserValue(profile))
      prefs.setStringPref(profile,Services.uuid.generateUUID().toString().slice(1,-1));
    prefs.savePrefFile(null);
    m.betaReady=new Promise(resolve=>{
      function el(parent,name,text){
        const node=document.createElementNS("http://www.w3.org/1999/xhtml",name);
        if(text)node.textContent=text;
        parent.append(node);
        return node;
      }
      const d=el(document.documentElement,"dialog");
      d.id="kivo-beta";
      d.setAttribute("aria-label","Activate Kivo beta");
      d.style.cssText="position:fixed;inset:0;margin:0;padding:0;border:0;width:100vw;height:100vh;max-width:none;max-height:none;background:#091220;color:#f6f8ff;font:16px system-ui;overflow:auto";
      const form=el(d,"form");
      form.style.cssText="width:min(410px,88vw);margin:clamp(20px,20vh,220px) auto;display:grid;gap:18px";
      const logo=el(form,"img");
      logo.src="chrome://browser/content/kivo.svg";logo.width=50;logo.height=50;logo.alt="Kivo";
      el(form,"h1","Welcome to Kivo").style.cssText="margin:4px 0 0;font-size:34px;letter-spacing:-1px";
      el(form,"p","Enter the beta code from your invitation email to activate this profile.").style.cssText="color:#bdcbe0;margin:0;line-height:1.5";
      const label=el(form,"label","Beta code");
      const input=el(label,"input");
      input.style.cssText="display:block;box-sizing:border-box;width:100%;margin-top:9px;padding:14px;color:white;font:16px monospace;letter-spacing:1px;border:1px solid #738ba8;background:#152138;border-radius:10px;outline-color:#76f4cf";
      input.placeholder="XXXX-XXXX-XXXX-XXXX-XXXX";input.maxLength=40;
      input.autocomplete="off";input.spellcheck=false;input.required=true;
      const submit=el(form,"button","Activate Kivo");
      submit.style.cssText="border:0;background:#76f4cf;color:#092023;cursor:pointer;padding:14px;font:600 16px system-ui;border-radius:10px";
      const status=el(form,"div");
      status.setAttribute("role","status");
      el(form,"small","Need an invitation? Join the waitlist at kivo-browser.app in another browser.").style.color="#bdcbe0";
      const quit=el(form,"button","Close window");
      quit.type="button";quit.style.cssText="border:0;background:none;color:#76f4cf;cursor:pointer;padding:10px";
      quit.onclick=()=>window.close();
      const editCommands=new Set(["cmd_undo","cmd_redo","cmd_cut","cmd_copy","cmd_paste","cmd_delete","cmd_selectAll"]);
      const block=e=>{
        // Gecko routes the textbox menu through the window's edit command set.
        if(e.type==="command" && document.activeElement===input && editCommands.has(e.target.id))return;
        if(e.type==="command" || !d.contains(e.target) || e.key==="Escape" ||
           ((e.ctrlKey||e.metaKey)&&!["a","c","x","v","z","y"].includes(e.key.toLowerCase())))
          e.preventDefault();
        e.stopImmediatePropagation();
      };
      const observe=()=>{
        if(!prefs.getBoolPref(activated,false))return;
        input.value="";
        cleanup();d.close();d.remove();resolve();
      };
      function cleanup(){
        prefs.removeObserver(activated,observe);
        window.removeEventListener("keydown",block,true);
        window.removeEventListener("command",block,true);
        window.removeEventListener("unload",cleanup);
      }
      prefs.addObserver(activated,observe);
      window.addEventListener("unload",cleanup,{once:true});
      window.addEventListener("keydown",block,true);
      window.addEventListener("command",block,true);
      d.oncancel=e=>e.preventDefault();
      form.onsubmit=async e=>{
        e.preventDefault();
        if(submit.disabled)return;
        const code=input.value.toUpperCase().replace(/[-\s]/g,"");
        if(!/^[A-HJ-NP-Z2-9]{20}$/.test(code)){
          status.textContent="Check all 20 characters of your code.";return;
        }
        submit.disabled=true;status.textContent="Checking your code…";
        try{
          const res=await window.fetch("https://kivo-browser.app/api/redeem",{
            method:"POST",credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",
            signal:AbortSignal.timeout(15000),headers:{"Content-Type":"application/json"},
            body:JSON.stringify({code,profile:prefs.getStringPref(profile)})});
          if(res.status===429){status.textContent="Please wait a minute before trying again.";return;}
          if(res.status===400||res.status===403){status.textContent="That code is invalid, expired or already used.";return;}
          if(!res.ok||(await res.json()).ok!==true)throw Error();
          prefs.setBoolPref(activated,true);
          finishActivation();
        }catch{status.textContent="Couldn’t reach Kivo. Check your connection and try again.";}
        finally{submit.disabled=false;}
      };
      d.showModal();input.focus();
    });
  }
  if (PrivateBrowsingUtils.isWindowPrivate(window) || !window.toolbar.visible) return;
  const seen="cardbrowser.firstFlight.v1";
  const preview=prefs.getBoolPref("cardbrowser.firstFlight.preview",false);
  const base="chrome://browser/content/";
  let active=null;
  // Register before the canvas keyboard shortcuts. Leave native focus traversal alone.
  window.addEventListener("keydown",e=>{
    if (!active) return;
    const binding=m.shortcut(e);
    if (["search","create","fly","alternate"].includes(binding)){
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) active.command(binding);
      return;
    }
    if (active.searching() && e.key!=="Escape") return;
    if (["Tab","Enter"," "].includes(e.key) || (e.key.startsWith("Arrow") && active.inMenu())) return;
    e.stopImmediatePropagation();
    if (!e.altKey && !e.ctrlKey && !e.metaKey && ["+","=","-"].includes(e.key) && active.zoomKey(e.key,e.repeat)) e.preventDefault();
    if (e.key==="Escape") {e.preventDefault();active.escape();}
    if (e.key.startsWith("Arrow") && active.pan(e.key)) e.preventDefault();
  },true);
  // Firefox's reserved XUL keys can also dispatch a command directly.
  window.addEventListener("command",e=>{
    if (!active) return;
    const id=e.target.id;
    if (!["cmd_newNavigatorTabNoEvent","cmd_newNavigatorTab","Tools:Search"].includes(id)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    active.command(id==="Tools:Search"?"search":"create");
  },true);

  function start(firstRun=false){
    if (active || !m.ready) return;
    // Only the automatic first run owns the initial empty page. A replay
    // must never navigate, resize or replace the user's selected card.
    const initial=firstRun===true && gBrowser.tabs.length===1 && m.spaces.length===1 &&
      m.flows.filter(f=>!f.unassigned).length===1 ? gBrowser.selectedTab : null;
    const ownsInitial=()=>initial && gBrowser.tabs.length===1 && gBrowser.selectedTab===initial &&
      ["about:blank","about:home","about:newtab"].includes(gBrowser.currentURI.spec);
    const {el,action}=m;
    const dialog=el(document.documentElement,"dialog");
    dialog.id="kivo-tour";
    dialog.setAttribute("aria-label","Welcome to Kivo");
    dialog.style.cssText="position:fixed;inset:0;margin:0;padding:0;border:0;width:100vw;height:100vh;max-width:none;max-height:none;background:#0b1121;color:#f5f7ff;overflow:auto";
    const host=el(dialog,"div");
    const root=host.attachShadow({mode:"open"});
    const css=el(root,"link");
    const app=el(root,"main");
    function image(parent,name){
      const node=el(parent,"img");
      node.alt="";
      node.src=base+name+".svg";
      return node;
    }
    const header=el(app,"header");
    image(header,"kivo");
    el(header,"strong","Kivo");
    const steps=el(header,"div",null,"progress");
    const skip=action(header,"Skip tour",exit,"skip");
    const body=el(app,"section");
    const info=el(body,"div",null,"info");
    const counter=el(info,"small");
    const title=el(info,"h1");
    title.tabIndex=-1;
    const text=el(info,"p");
    const controls=el(info,"div",null,"controls");
    const status=el(info,"div",null,"status");
    status.setAttribute("role","status");
    const nav=el(info,"nav");
    const back=action(nav,"Back",()=>render(index-1),"back");
    const next=action(nav,"Continue",()=>{
      if (index===pages.length-1) exit();
      else if (index<3) render(index+1);
    },"primary");
    const skipLesson=action(nav,"Skip lesson",()=>render(index+1),"skip-lesson");
    const scene=el(body,"div",null,"scene");
    const bar=el(scene,"div",null,"bar");
    const flowButton=action(bar,"",switchView,"tour-flows");
    image(flowButton,"kivo-star");
    const mode=el(flowButton,"b","Flows");
    const wheelFlows=()=>prefs.getBoolPref("cardbrowser.zoomToFlows",false);
    const pinned=el(bar,"div",null,"pins");
    const viewport=el(scene,"div",null,"viewport");
    const board=el(viewport,"div",null,"board");
    const foot=el(scene,"div",null,"foot");
    if (!m.createTourArt) Services.scriptloader.loadSubScript(base+"onboarding-art.js",window);
    const artwork=m.createTourArt();
    const intro=el(app,"canvas",null,"intro");
    intro.setAttribute("aria-hidden","true");
    let introFrame=0;
    function stopIntro(){
      if (introFrame) cancelAnimationFrame(introFrame);
      introFrame=0;
      intro.hidden=true;
      intro.width=intro.height=1;
      artwork.release();
    }
    intro.onclick=stopIntro;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const colors=m.tourColors();
    const samples=[
      ["Coastlines","Field notes","coast"],["Aa","Type library","type"],
      ["Orbit","Design journal","orbit"],["Sol","Solar calendar","sun"],
      ["Flora","Plant index","leaf"],["12:48","World clock","night"]
    ];
    const rows=[samples.slice(0,3),samples.slice(3)];
    const pins=new Set();
    const pages=[
      ["Welcome to Kivo","See your pages side by side. Zoom out for the big picture, then move straight to the page you need."],
      ["Make it yours","Choose your default colors and new tab page. You can change them anytime in Settings."],
      ["Bring your browsing with you","Choose a browser and what to bring over in the import window. You can also continue with what you have."],
      ["Meet the canvas","Hold "+altName+" while you drag or scroll over the practice cards. Pause after each checkmark."],
      ["Organize with Flows","Each row is a flow of related cards. Move a card, then zoom back into the canvas."],
      ["Explore your canvas","Try these shortcuts here. In Kivo, hover over a card and drag the link button to connect it to a note, page or group."]
    ];
    let index=0, moving=false, scale=.5, x=0, y=0, drag=null, panned=false, zoomed=false;
    let canvas=false, aligned=null, fitted=false, anchor=null;
    let wheelDistance=0,lastWheel=-Infinity, moved=false, selected=null;
    let waitingForPause=false;
    let palette=null, created=0, landingUntil=0;
    const done=new Set();
    function progress(){
      const lessons=controls.querySelectorAll(".lesson");
      let current=false;
      for (const row of lessons){
        const complete=done.has(row.dataset.step);
        row.classList.toggle("complete",complete);
        row.classList.toggle("current",!current && !complete);
        row.firstChild.textContent=complete?"✓":row.dataset.number;
        if (!complete) current=true;
      }
    }
    function lesson(key,label,detail){
      const row=el(controls,"div",null,"lesson");
      row.dataset.step=key;
      row.dataset.number=String(controls.querySelectorAll(".lesson").length);
      el(row,"i");
      el(row,"b",label);
      el(row,"span",detail);
    }
    function enterFlows(){
      if (!panned || !done.has("fit")){
        status.textContent=!panned?"Pan first with "+altName+" + drag or the arrow keys.":"Zoom in and fit a card before opening Flows.";
        return;
      }
      render(4);
    }
    function returnToCard(item){
      if (!moved){
        status.textContent="Move a card to the other row first.";
        return;
      }
      selected=item;
      render(5);
    }
    function switchView(){
      if (index===3) {enterFlows();return true;}
      if (index===5) {
        showView(!canvas);
        return true;
      }
      if (index===4) status.textContent=altName+"+scroll up on a card or focus it and press + to continue.";
      else return false;
      return true;
    }
    active={command,searching:()=>!!palette,inMenu:()=>!!context,zoomKey(key,repeat){
      if (index<3 || context) return false;
      if (index===3 && repeat) return true;
      zoomButton(key!=="-");
      return true;
    },escape(){
      if (!intro.hidden) stopIntro();
      else if (palette) closeSearch();
      else if (context) closeMenu(true);
      else if (pickup) endDrag();
      else if (index===5 && root.activeElement!==next) next.focus();
      else exit();
    },pan(key){
      if (!canvas || fitted) return false;
      releaseAlign();
      x+=({ArrowLeft:50,ArrowRight:-50}[key]||0);
      y+=({ArrowUp:50,ArrowDown:-50}[key]||0);
      panned=true;
      position();
      return true;
    }};
    function closeSearch(){
      if (!palette) return;
      const {overlay,previous}=palette;
      palette=null;
      overlay.remove();
      header.inert=body.inert=false;
      (previous?.isConnected?previous:title).focus({preventScroll:true});
    }
    function reveal(item){
      selected=item;
      showView(true,item,false,true);
      status.textContent=item[1]+" is in focus.";
    }
    function command(key){
      if (moving) return;
      if (key==="fly" || key==="alternate"){
        closeSearch();
        switchView();
        return;
      }
      if (index!==5) return;
      if (key==="search"){
        if (palette) closeSearch();
        else openSearch();
        return;
      }
      if (key==="create"){
        closeSearch();
        const row=rows.find(r=>r.includes(selected)) || rows[0];
        const item=["+","New card "+(++created),"new-page"];
        row.push(item);
        reveal(item);
        status.textContent=item[1]+" added to "+(row===rows[0]?"Explore":"Research")+".";
      }
    }
    function openSearch(){
      const previous=root.activeElement;
      const overlay=el(app,"div",null,"scrim");
      const box=el(overlay,"div",null,"finder");
      box.setAttribute("role","dialog");
      box.setAttribute("aria-label","Search practice cards and commands");
      const input=el(box,"input");
      input.placeholder="Find a card or command";
      input.setAttribute("aria-label",input.placeholder);
      input.autocomplete="off";
      const list=el(box,"div",null,"results");
      el(box,"div","↑ ↓  Navigate     Enter  Open     Esc  Close","keys");
      palette={overlay,previous};
      header.inert=body.inert=true;
      overlay.onpointerdown=e=>{if (e.target===overlay) closeSearch();};
      let results=[],cursor=0;
      function highlight(){
        results.forEach((b,i)=>b.classList.toggle("chosen",i===cursor));
        results[cursor]?.scrollIntoView({block:"nearest"});
      }
      function refresh(){
        list.replaceChildren();
        results=[];
        cursor=0;
        const query=input.value.toLowerCase().trim();
        function add(label,detail,run){
          if (!(label+" "+detail).toLowerCase().includes(query)) return;
          const b=action(list,label,()=>{closeSearch();run();});
          el(b,"span",detail);
          results.push(b);
        }
        rows.forEach((row,i)=>row.forEach(item=>add(item[1],i?"Research":"Explore",()=>reveal(item))));
        add("New card",m.keyLabel("create"),()=>command("create"));
        add(canvas?"Open Flows":"Return to Canvas",m.keyLabel("fly"),switchView);
        if (!results.length) el(list,"p","No matching cards or commands.");
        highlight();
      }
      input.oninput=refresh;
      input.onkeydown=e=>{
        if (!results.length || e.isComposing) return;
        if (e.key==="Enter"){e.preventDefault();results[cursor].click();}
        else if (e.key==="ArrowDown" || e.key==="ArrowUp"){
          e.preventDefault();
          cursor=(cursor+results.length+(e.key==="ArrowDown"?1:-1))%results.length;
          highlight();
        }
      };
      refresh();
      input.focus();
    }
    function exit(){
      if (moving) return;
      closeSearch();
      closeMenu();
      stopIntro();
      resize.disconnect();
      moving=true;
      if (ownsInitial()){
        m.sizeCard(initial,null,null);
        m.toggleFit();
        gURLBar.view.close();
      }
      if (!preview) prefs.setBoolPref(seen,true);
      const close=()=>{
        dialog.close();
        dialog.remove();
        active=null;
        if(ownsInitial()){
          const custom=m.startPage.customURL();
          if(custom)openWebLinkIn(custom,"current",{});
          else if(["focus","palette"].includes(Services.prefs.getStringPref("cardbrowser.newTab.page","quiet")))gURLBar.select();
          else gBrowser.selectedBrowser.focus();
        }else gBrowser.selectedBrowser.focus();
      };
      if (reduced) close();
      else dialog.animate([{opacity:1},{opacity:0}],{duration:240,fill:"forwards"}).finished.then(close,close);
    }
    dialog.oncancel=e=>{e.preventDefault();exit();};
    function paint(){
      app.style.setProperty("--mint",colors.accent);
      scene.style.setProperty("--paper",colors.surface);
    }
    function colorChoices(label,key,values){
      const group=el(controls,"fieldset");
      el(group,"legend",label);
      for (const color of new Set([colors[key],...values])){
        const b=action(group,"",()=>{
          colors[key]=color;
          paint();
          for (const swatch of group.querySelectorAll("button"))
            swatch.setAttribute("aria-pressed",String(swatch===b));
          status.textContent="Preview only until you apply colors.";
        },"swatch");
        b.style.background=color;
        b.title=label+" "+color;
        b.setAttribute("aria-label",b.title);
        b.setAttribute("aria-pressed",String(color===colors[key]));
      }
    }
    let context=null, pickup=null;
    function closeMenu(restore=false){
      if (!context) return;
      const {box,card}=context;
      context=null;
      box.remove();
      if (restore) card.focus({preventScroll:true});
    }
    app.addEventListener("pointerdown",e=>{
      if (context && !context.box.contains(e.target)) closeMenu();
    },true);
    function paintPins(){
      pinned.replaceChildren();
      for (const [art,label,kind] of pins){
        const icon=el(pinned,"span",art[0],"mini "+kind);
        icon.title=label;
      }
    }
    function toggle(item){
      if (pins.has(item)) pins.delete(item); else pins.add(item);
      paintPins();
      status.textContent=item[1]+(pins.has(item)?" pinned.":" unpinned.");
    }
    function move(item,to,before=null){
      const from=rows.find(row=>row.includes(item));
      if (before===item || !from) return;
      from.splice(from.indexOf(item),1);
      const row=rows[to];
      row.splice(before?row.indexOf(before):row.length,0,item);
      if (from!==row){
        moved=true;
        selected=item;
        done.add("move");
        progress();
        foot.textContent=altName+"+scroll up over a card to return to Canvas";
      }
      draw();
      const targetCard=[...board.querySelectorAll("article")].find(c=>c.item===item);
      targetCard.focus({preventScroll:true});
      targetCard.scrollIntoView({block:"nearest",inline:"nearest"});
      status.textContent=from===row?"Drag to the other row to change flows.":item[1]+" moved to "+(to?"Research":"Explore")+".";
    }
    function menu(card,r,x,y){
      closeMenu();
      const item=card.item;
      const box=el(app,"div",null,"actions");
      context={box,card};
      box.setAttribute("role","group");
      box.setAttribute("aria-label",item[1]);
      action(box,pins.has(item)?"Unpin card":"Pin card",()=>{
        toggle(item);
        closeMenu(true);
      });
      action(box,"Move card to flow",()=>{
        box.replaceChildren();
        el(box,"small","Choose flow");
        action(box,r?"Explore":"Research",()=>{
          closeMenu();
          move(item,1-r);
        }).focus();
      },"more");
      box.onkeydown=e=>{
        if (!["ArrowUp","ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        const buttons=[...box.querySelectorAll("button")];
        buttons[(buttons.indexOf(root.activeElement)+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length].focus();
      };
      box.onfocusout=e=>{if (!box.contains(e.relatedTarget) && e.relatedTarget) closeMenu();};
      box.style.left=Math.max(8,Math.min(x,innerWidth-box.offsetWidth-10))+"px";
      box.style.top=Math.max(8,Math.min(y,innerHeight-box.offsetHeight-10))+"px";
      box.querySelector("button").focus({preventScroll:true});
    }
    function clearTarget(){
      board.querySelectorAll(".drop,.insert").forEach(n=>n.classList.remove("drop","insert"));
    }
    function endDrag(){
      if (!pickup) return;
      pickup.ghost?.remove();
      pickup.card.classList.remove("lifting");
      pickup=null;
      clearTarget();
    }
    function destination(e){
      clearTarget();
      const line=root.elementFromPoint(e.clientX,e.clientY)?.closest(".line");
      if (!line) return null;
      line.classList.add("drop");
      const before=[...line.querySelectorAll("article")].find(c=>{
        const rect=c.getBoundingClientRect();
        return c!==pickup.card && e.clientX<rect.left+rect.width/2;
      });
      before?.classList.add("insert");
      return {row:[...board.children].indexOf(line),before:before?.item};
    }
    function organize(card,r){
      card.tabIndex=0;
      card.setAttribute("aria-label",card.item[1]+", open card menu");
      card.setAttribute("aria-haspopup","true");
      card.oncontextmenu=e=>{
        e.preventDefault();
        endDrag();
        menu(card,r,e.clientX,e.clientY);
      };
      card.onkeydown=e=>{
        if (!["Enter"," "].includes(e.key)) return;
        e.preventDefault();
        const rect=card.getBoundingClientRect();
        menu(card,r,rect.left+10,rect.top+10);
      };
      card.onpointerdown=e=>{
        if (e.button!==0 || e.altKey) return;
        endDrag();
        card.setPointerCapture(e.pointerId);
        pickup={card,id:e.pointerId,x:e.clientX,y:e.clientY};
      };
      card.onpointermove=e=>{
        if (pickup?.id!==e.pointerId) return;
        if (!pickup.ghost){
          if (Math.hypot(e.clientX-pickup.x,e.clientY-pickup.y)<6) return;
          pickup.ghost=el(app,"div",card.item[1],"ghost");
          card.classList.add("lifting");
        }
        pickup.ghost.style.transform="translate("+(e.clientX+10)+"px,"+(e.clientY+12)+"px)";
        destination(e);
      };
      card.onpointerup=e=>{
        if (pickup?.id!==e.pointerId) return;
        const dest=pickup.ghost && destination(e);
        endDrag();
        if (dest) move(card.item,dest.row,dest.before);
      };
      card.onlostpointercapture=()=>{if(pickup?.card===card) endDrag();};
    }
    function draw(){
      board.replaceChildren();
      rows.forEach((row,r)=>{
        const line=el(board,"div",null,"line");
        if (!canvas) el(line,"b",(r?"Research":"Explore")+"   ·   "+row.length);
        const strip=el(line,"div",null,"strip");
        if (!row.length) el(strip,"div","Drop a card here","empty");
        for (const item of row){
          const [art,label,kind]=item;
          const card=el(strip,"article");
          card.item=item;
          card.classList.toggle("selected",index===5 && item===selected);
          if (canvas){
            const caption=el(card,"div",null,"caption");
            el(caption,"span",label);
            const pin=action(caption,"",()=>{toggle(item);sync();},"pin");
            function sync(){
              pin.title=(pins.has(item)?"Unpin ":"Pin ")+label;
              pin.setAttribute("aria-label",pin.title);
              pin.setAttribute("aria-pressed",String(pins.has(item)));
            }
            sync();
          }
          const cover=el(card,"div",null,"art "+kind);
          const site=samples.indexOf(item);
          if (site<0) el(cover,"span",art);
          else cover.append(artwork.page(site));
          if (!canvas) el(el(card,"div",null,"caption"),"span",label);
          if (index===4) organize(card,r);
          if (!canvas && index===5){
            card.tabIndex=0;
            card.setAttribute("role","button");
            card.onclick=()=>{selected=item;showView(true,item,true);};
            card.onkeydown=e=>{
              if (e.key==="Enter" || e.key===" "){e.preventDefault();card.click();}
            };
          }
        }
      });
    }
    function releaseAlign(){
      aligned?.classList.remove("aligned","fitted");
      aligned=anchor=null;
      fitted=false;
    }
    function hint(message){
      foot.textContent=message;
      if (index!==3) return;
      const previous=done.size;
      if (panned) done.add("pan");
      if (scale===1) done.add("zoom");
      if (aligned) done.add("align");
      if (fitted) done.add("fit");
      if (previous!==done.size) status.textContent=fitted?"Window fitted. Choose Flows at the top left.":
        aligned?"Card aligned. Pause, then scroll up to fit.":
        scale===1?"100% reached. Pause, then scroll up to align.":
        "Canvas moved. Scroll up over a card.";
      else if (done.has("zoom") && scale<1 || done.has("align") && !aligned || done.has("fit") && !fitted)
        status.textContent="";
      progress();
    }
    function showView(live,item=null,open=false,focus=false){
      const transition=!reduced && (canvas!==live || focus) && index>=3;
      const before=new Map();
      if (transition) for (const card of board.querySelectorAll("article"))
        before.set(card.item,card.getBoundingClientRect());
      closeMenu();
      endDrag();
      releaseAlign();
      drag=null;
      canvas=live;
      mode.textContent=!live && index===5?"Canvas":"Flows";
      flowButton.disabled=index<3 || index===4;
      flowButton.title=flowButton.disabled?"":mode.textContent+" · "+m.keyLabel("fly");
      board.classList.toggle("organize",index===4);
      viewport.classList.toggle("practice",live);
      viewport.classList.toggle("overview",index===5 && !live);
      board.style.transform="";
      draw();
      if (live){
        if (item){
          const card=[...board.querySelectorAll("article")].find(c=>c.item===item);
          selected=item;
          card.classList.add("selected");
          scale=open ? 1 : focus ? .88 : .1;
          if (focus) landingUntil=performance.now()+380;
          x=viewport.clientWidth/2-(card.offsetLeft+card.offsetWidth/2)*scale;
          y=viewport.clientHeight/2-(card.offsetTop+card.offsetHeight/2)*scale;
          if (open) aligned=card;
        }
        position();
      } else if (index===4) hint("Drag between rows   ·   Right-click for card actions");
      else if (index===5) hint("Flows   ·   "+altName+"+scroll up over a card to return");
      else foot.textContent="";
      if (transition){
        const cards=[...board.querySelectorAll("article")];
        const rects=cards.map(c=>c.getBoundingClientRect());
        cards.forEach((card,i)=>{
          const a=before.get(card.item),b=rects[i],s=live?scale:1;
          if (!a || !b.width || !b.height) return;
          const transform="translate("+(a.x-b.x)/s+"px,"+(a.y-b.y)/s+"px) scale("+a.width/b.width+","+a.height/b.height+")";
          card.animate([{transform,transformOrigin:"0 0"},{transform:"none",transformOrigin:"0 0"}],
            {duration:focus?420:280,easing:"cubic-bezier(.2,.8,.2,1)"});
        });
      }
    }
    function position(animate=false){
      if (!canvas) return;
      const from=board.style.transform;
      board.getAnimations().forEach(animation=>animation.cancel());
      if (aligned){
        aligned.classList.add("aligned");
        aligned.classList.toggle("fitted",fitted);
        x=6-aligned.offsetLeft;
        y=6-aligned.offsetTop;
      } else {
        const width=viewport.clientWidth,height=viewport.clientHeight;
        x=Math.max(width*.25-board.scrollWidth*scale,Math.min(width*.75,x));
        y=Math.max(height*.25-board.scrollHeight*scale,Math.min(height*.75,y));
      }
      board.style.transform="translate("+x+"px,"+y+"px) scale("+scale+")";
      if (animate===true && !reduced && from && from!==board.style.transform)
        board.animate([{transform:from},{transform:board.style.transform}],{duration:210,easing:"cubic-bezier(.2,.8,.2,1)"});
      if (fitted) hint("Fit window   ·   "+altName+"+scroll down to restore","fit");
      else if (aligned) hint("Aligned   ·   "+altName+"+scroll up to fit window","align");
      else if (scale===1) hint("100%   ·   "+altName+"+scroll up to align","zoom");
      else if (scale===.05 && index===3 && !done.has("fit")) hint("5%   ·   Zoom in to fit a card first");
      else if (scale===.05) hint(wheelFlows()?"5%   ·   "+altName+"+scroll down again for Flows":
        "5%   ·   Open Flows with the top-left button or "+m.keyLabel("fly"));
      else hint((panned?"✓ ":"")+altName+" + drag     /     "+(zoomed?"✓ ":"")+altName+" + scroll     ·     "+Math.round(scale*100)+"%","zoom");
    }
    const resize=new ResizeObserver(position);
    resize.observe(viewport);
    function zoom(factor,cx,cy,card,step=true){
      const inward=factor>1;
      if (index===3 && !panned){
        status.textContent="First, hold "+altName+" and drag a card, or press an arrow key.";
        return;
      }
      if (!canvas){
        if (inward && card){
          if (index===4) returnToCard(card.item);
          else showView(true,card.item);
        }
        return;
      }
      if (inward && scale===1){
        if (!step || fitted) return;
        if (aligned && (aligned===card || (anchor && Math.hypot(cx-anchor.x,cy-anchor.y)<=8))){
          fitted=true;
        } else if (card){
          releaseAlign();
          aligned=card;
          anchor={x:cx,y:cy};
        } else return;
        position(true);
        return;
      }
      if (!inward && fitted){
        fitted=false;
        position();
        return;
      }
      if (!inward && scale===.05){
        if (step && wheelFlows()){
          if (index===3) enterFlows();
          else showView(false);
        }
        return;
      }
      releaseAlign();
      const raw=scale*factor;
      const z=raw>=1-1e-9?1:Math.max(.05,raw);
      x=cx-(cx-x)*z/scale;
      y=cy-(cy-y)*z/scale;
      scale=z;
      zoomed=true;
      position();
    }
    function zoomButton(inward){
      if (index===4){
        if (inward) returnToCard(root.activeElement?.closest("article")?.item || selected);
        return;
      }
      const rect=viewport.getBoundingClientRect();
      const card=aligned || [...board.querySelectorAll("article")].find(c=>{
        const b=c.getBoundingClientRect();
        return b.right>rect.left && b.left<rect.right && b.top<rect.bottom && b.bottom>rect.top;
      }) || board.querySelector("article");
      const b=card.getBoundingClientRect();
      zoom(inward?1.25:.8,b.left+b.width/2-rect.left,b.top+b.height/2-rect.top,card);
    }
    viewport.onpointerdown=e=>{
      if (!canvas || fitted || !e.altKey || e.button!==0) return;
      e.preventDefault();
      releaseAlign();
      viewport.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX-x,y:e.clientY-y};
    };
    viewport.onpointermove=e=>{
      if (drag?.id!==e.pointerId) return;
      x=e.clientX-drag.x;
      y=e.clientY-drag.y;
      panned=true;
      position();
    };
    viewport.onlostpointercapture=()=>{drag=null;};
    viewport.addEventListener("wheel",e=>{
      if (index<3 || index>5 || !e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || !e.deltaY) return;
      e.preventDefault();
      if (drag || pickup || performance.now()<landingUntil) return;
      const card=e.target.closest("article");
      if (!canvas && (!card || e.deltaY>0)) return;
      const rect=viewport.getBoundingClientRect();
      const delta=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?rect.height:1);
      const now=performance.now();
      // A wheel flick can keep sending momentum events long after the card
      // stops moving. Require a quiet gap, measured from the last event.
      if (index===3 && waitingForPause){
        const stillScrolling=now-lastWheel<350 && delta<0;
        lastWheel=now;
        if (stillScrolling) return;
        waitingForPause=false;
        wheelDistance=0;
      }
      // Trackpads can deliver dozens of small events without a pause.
      const fresh=now-lastWheel>180 || Math.sign(delta)!==Math.sign(wheelDistance);
      if(fresh)wheelDistance=0;
      lastWheel=now;
      wheelDistance+=delta;
      const step=e.deltaMode!==0 || Math.abs(wheelDistance)>=65;
      const previousScale=scale;
      const previousAligned=aligned;
      zoom(Math.exp(-delta*(e.deltaMode===0 && Services.appinfo.OS==="Darwin" ? .0036 : .0018)),e.clientX-rect.left,e.clientY-rect.top,card,step);
      if(index===3 && delta<0 && scale===1 && (previousScale<1 || aligned!==previousAligned))
        waitingForPause=true;
      if(step || previousScale!==scale)wheelDistance=0;
    },{passive:false});
    function render(n){
      closeMenu();
      endDrag();
      const previous=index;
      index=n;
      body.classList.toggle("exercise",n>=3);
      done.clear();
      if (n===4 && previous===5 && moved) done.add("move");
      else if (n<=4){moved=false;selected=null;}
      stopIntro();
      controls.replaceChildren();
      status.textContent="";
      steps.replaceChildren();
      for (let i=0;i<pages.length;i++) el(steps,"i",null,i<=n?"lit":"");
      counter.textContent="STEP 0"+(n+1)+"   /   0"+pages.length;
      [title.textContent,text.textContent]=pages[n];
      back.hidden=n===0;
      next.textContent=n===0?"Get started":n===pages.length-1?"Open Kivo":"Continue";
      skip.hidden=n===pages.length-1;
      next.hidden=n===3 || n===4;
      skipLesson.hidden=!next.hidden;
      if (n===3 || n<3){scale=.5;x=y=0;}
      wheelDistance=0;lastWheel=-Infinity;waitingForPause=false;
      panned=zoomed=false;
      const landing=n===5 && previous===4 && selected;
      showView(n===3 || n===5,landing || null,false,!!landing);
      if (n===1){
        colorChoices("Accent","accent",m.accentPalette);
        colorChoices("Canvas","surface",["#080e1a","#202741","#302335","#123333","#272b30"]);
        action(controls,"Apply colors",()=>{
          m.applyTourColors(colors);
          status.textContent="Colors saved. Change them anytime in Settings.";
        });
        if (m.startPage?.enabled) {
          const pick=action(controls,"New tab · "+m.startPage.label(),()=>m.startPage.choose(()=>{
            pick.textContent="New tab · "+m.startPage.label();
          }));
        }
      } else if (n===2){
        action(controls,"Choose data to import…",async()=>{
          try {
            const {MigrationUtils}=ChromeUtils.importESModule("moz-src:///browser/components/migration/MigrationUtils.sys.mjs");
            await MigrationUtils.showMigrationWizard(null,{});
            status.textContent="Finish or cancel in the import window, then continue here.";
          } catch { status.textContent="Couldn’t open import. Try Import Data in browser preferences."; }
        });
        next.textContent="Continue";
      } else if (n===3){
        lesson("pan","Pan","Drag to move the whole canvas.");
        lesson("zoom","Zoom in","Scroll up over a card until it stops at 100%.");
        lesson("align","Align","Scroll up again to move the card to the top left.");
        lesson("fit","Fit window","Scroll up once more to fill the view.");
        lesson("flows","Open Flows","Click Flows at the top left or press "+m.keyLabel("fly")+".");
        el(controls,"div","Or use arrow keys to pan and press + or − one step at a time.","shortcut");
        action(controls,"−",()=>zoomButton(false)).setAttribute("aria-label","Zoom out");
        action(controls,"+",()=>zoomButton(true)).setAttribute("aria-label","Zoom in");
        action(controls,"Reset view",()=>render(3));
        position();
      } else if (n===4){
        lesson("move","Move a card","Drag it to the other row. Right-click to pin it if you like.");
        lesson("return","Return",altName+"+scroll up over any card to bring it into focus and finish the lesson.");
        if (moved) foot.textContent=altName+"+scroll up over a card to return to Canvas";
        progress();
        el(controls,"div","Keyboard · Tab to a card, Enter for its menu. Choose Move card to flow, then press + on a card to return.","shortcut");
      } else if (n===5){
        for (const [key,label] of [["fly","Flows"],["search","Find a card or command"],["create","New card"]]){
          const line=action(controls,label,()=>command(key),"shortcut");
          el(line,"kbd",m.keyLabel(key));
        }
        if (landing) status.textContent=selected[1]+" is in focus.";
        if (Services.appinfo.name==="Kivo" && Services.appinfo.OS==="WINNT" && !preview){
          action(controls,"Choose default browser…",async()=>{
            try {
              const {ShellService}=ChromeUtils.importESModule("moz-src:///browser/components/shell/ShellService.sys.mjs");
              await ShellService.setDefaultBrowser(false);
              status.textContent="Select Kivo in Windows Default apps.";
            } catch { status.textContent="Open Windows Settings → Apps → Default apps → Kivo."; }
          });
        }
      }
      title.focus({preventScroll:true});
      if (n<3 || previous<3) dialog.scrollTop=0;
      if (!reduced) info.animate([{opacity:.25,transform:"translateY(8px)"},{opacity:1,transform:"none"}],{duration:250});
    }
    function welcome(){
      if (moving || index!==0 || reduced) return;
      intro.hidden=false;
      const start=performance.now();
      function tick(now){
        if (moving || index!==0 || !dialog.open || intro.hidden) return;
        const t=Math.max(0,now-start);
        if (t>=4580) { stopIntro(); return; }
        try {
          artwork.draw(intro,t/1000);
          if (t>4260) intro.style.opacity=(4580-t)/320;
          introFrame=requestAnimationFrame(tick);
        } catch (error) {
          stopIntro();
          console.error("Kivo opening animation failed",error);
        }
      }
      tick(start);
    }
    css.rel="stylesheet";
    css.onload=()=>{
      paint();
      dialog.showModal();
      render(0);
      if (ownsInitial() && gBrowser.currentURI.spec!=="about:newtab"){
        initial.linkedBrowser.loadURI(Services.io.newURI("about:newtab"),{
          triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal(),
          loadFlags:Ci.nsIWebNavigation.LOAD_FLAGS_REPLACE_HISTORY
        });
      }
      welcome();
    };
    css.onerror=()=>{dialog.remove();active=null;};
    css.href=base+"onboarding.css";
  }
  m.showTour=start;
  window.addEventListener("CardFlowsChanged",async function ready(){
    if (!m.ready) return;
    window.removeEventListener("CardFlowsChanged",ready);
    if(m.betaReady)await m.betaReady;
    if (!preview && (Services.appinfo.name!=="Kivo" || prefs.getBoolPref(seen,false))) return;
    if (!preview && (prefs.prefHasUserValue("cardbrowser.settings.v1") || gBrowser.tabs.length>1)){
      prefs.setBoolPref(seen,true);
      return;
    }
    if (!preview && !["about:blank","about:newtab","about:home"].includes(gBrowser.currentURI.spec)) return;
    function afterStartup(){
      if(window.closed)return;
      if(window.kivoOpenExternal){window.setTimeout(afterStartup,100);return;}
      if(m.handlingCloudInvitation){m.pendingCloudTour=true;return;}
      if(preview || !prefs.getBoolPref(seen,false)) start(true);
    }
    requestAnimationFrame(afterStartup);
  });
})();









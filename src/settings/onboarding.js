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
      d.style.cssText="position:fixed;inset:0;margin:0;padding:0;border:0;width:100vw;height:100vh;max-width:none;max-height:none;background:radial-gradient(ellipse at 78% 18%,#18303c,transparent 60%),#0b1121;color:#f6f8ff;font:16px system-ui;overflow:auto";
      const form=el(d,"form");
      form.style.cssText="box-sizing:border-box;width:min(480px,92vw);margin:clamp(12px,calc(50vh - 260px),24vh) auto;display:grid;gap:16px;padding:clamp(20px,4vw,36px);background:#151e30;border:1px solid #3c4962;border-radius:22px;box-shadow:0 24px 72px #02081466";
      const logo=el(form,"img");
      logo.src="chrome://browser/content/kivo.svg";logo.width=50;logo.height=50;logo.alt="Kivo";
      el(form,"h1","Welcome to Kivo").style.cssText="margin:4px 0 0;font-size:34px;letter-spacing:-1px";
      el(form,"p","Enter the beta code from your invitation email. Then take a short tour or go straight to browsing.").style.cssText="color:#bdcbe0;margin:0;line-height:1.5";
      const label=el(form,"label","Beta code");
      const input=el(label,"input");
      input.style.cssText="display:block;box-sizing:border-box;width:100%;margin-top:9px;padding:14px;color:white;font:clamp(12px,3.2vw,16px) monospace;letter-spacing:.5px;border:1px solid #657c97;background:#0b1324;border-radius:10px;outline-color:#76f4cf";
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
    if (!active || document.querySelector("#start-picker[open]") || e.composedPath()[0]?.matches?.(".sample-find")) return;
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
    const demo=el(scene,"div",null,"demo");
    demo.setAttribute("role","group");
    demo.setAttribute("aria-label","Interactive sample workspace");
    const home=el(bar,"strong");
    image(home,"kivo");
    el(home,"span","Home");
    const more=action(bar,"⋯",()=>toggleFlyout(flyout.hidden),"tour-more");
    more.setAttribute("aria-label","Kivo menu");
    const flyout=el(bar,"div",null,"flyout");
    flyout.hidden=true;
    const flowButton=action(flyout,"",switchView,"tour-flows");
    image(flowButton,"kivo-star");
    const mode=el(flowButton,"b","Flows overview");
    function toggleFlyout(open){
      flyout.hidden=!open;
      more.setAttribute("aria-expanded",String(open));
      if(open)flowButton.focus({preventScroll:true});
    }
    app.addEventListener("pointerdown",e=>{
      if(!flyout.hidden && !flyout.contains(e.target) && e.target!==more)toggleFlyout(false);
    },true);
    bar.addEventListener("focusout",e=>{
      if(e.relatedTarget && !bar.contains(e.relatedTarget))toggleFlyout(false);
    });
    const wheelFlows=()=>prefs.getBoolPref("cardbrowser.zoomToFlows",false);
    const pinned=el(bar,"div",null,"pins");
    const practiceZoom=el(bar,"div",null,"practice-zoom");
    action(practiceZoom,"−",()=>zoomButton(false)).setAttribute("aria-label","Zoom out");
    const percent=action(practiceZoom,"100%",()=>{if(scale!==1)zoomButton(scale<1,1/scale);});
    percent.title="Zoom to 100%";
    action(practiceZoom,"+",()=>zoomButton(true)).setAttribute("aria-label","Zoom in");
    const practice=el(bar,"div",null,"sample-toggle practice-views");
    const practiceSwitch=action(practice,"Flows",()=>{if(canvas)switchView();},"practice-switch");
    const practicePage=action(practice,"Page",()=>{
      if(!canvas || fitted)return;
      if(index===3 && !aligned){
        status.textContent="Try panning, zooming and aligning a card first.";
        return;
      }
      if(!aligned)aligned=board.querySelector("article.selected") || board.querySelector("article");
      if(aligned){scale=1;fitted=true;position(true);}
    });
    const practiceCanvas=action(practice,"Canvas",()=>{
      if(!canvas)switchView();
      else if(fitted){releaseAlign();position();}
    });
    function practiceState(){
      practiceSwitch.setAttribute("aria-pressed",String(!canvas));
      practicePage.setAttribute("aria-pressed",String(canvas && fitted));
      practiceCanvas.setAttribute("aria-pressed",String(canvas && !fitted));
      practicePage.disabled=!canvas;
      practiceZoom.hidden=!canvas || fitted;
      percent.textContent=Math.round(scale*100)+"%";
    }
    const viewport=el(scene,"div",null,"viewport");
    const board=el(viewport,"div",null,"board");
    const foot=el(scene,"div",null,"foot");
    if (!m.createTourArt) Services.scriptloader.loadSubScript(base+"onboarding-art.js",window);
    const artwork=m.createTourArt();
    const intro=el(app,"canvas",null,"intro");
    intro.setAttribute("aria-hidden","true");
    const skipIntro=action(app,"Skip animation",stopIntro,"skip-intro");
    let introFrame=0;
    function stopIntro(){
      if (introFrame) cancelAnimationFrame(introFrame);
      introFrame=0;
      const returnFocus=root.activeElement===skipIntro;
      intro.hidden=skipIntro.hidden=true;
      header.inert=body.inert=false;
      if(returnFocus)title.focus({preventScroll:true});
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
      ["Welcome to Kivo","Every page is a card. Choose Flows to find and organize cards, Page to browse, or Canvas to arrange them. Try all three in the toolbar."],
      ["Make it yours","Preview colors on the sample Canvas and choose what opens when you create a card."],
      ["Bring your browsing with you","Import bookmarks and other data from another browser, or start fresh. Your bookmarks, history and downloads live in Library."],
      ["Meet the Canvas","The toolbar now controls the Canvas. In Kivo, click a web card’s address to edit it right on the card."],
      ["Organize with Flows","A Flow keeps related cards together. Try moving a card between the two rows in Flows overview."],
      ["Ready to browse","Try a shortcut on these samples. When you open Kivo, the + beside your workspace creates a real card."]
    ];
    let index=0, moving=false, scale=.5, x=0, y=0, drag=null, panned=false;
    let canvas=false, aligned=null, fitted=false, anchor=null;
    let wheelDistance=0,lastWheel=-Infinity, moved=false, selected=null;
    let waitingForPause=false;
    let palette=null, created=0, landingUntil=0;
    const done=new Set();
    function progress(){
      const lessons=controls.querySelectorAll(".lesson");
      let current=null;
      for (const row of lessons){
        const complete=done.has(row.dataset.step);
        row.classList.toggle("complete",complete);
        row.classList.toggle("current",!current && !complete);
        row.firstChild.textContent=complete?"✓":row.dataset.number;
        if (!complete && !current)current=row;
      }
      if(!current)return;
      const key=current.dataset.step;
      const helper=controls.querySelector(".show-me");
      if(helper)helper.textContent={
        pan:"Show me how",zoom:"Zoom to 100%",align:"Align card",fit:"Fit window",
        flows:"Open Flows overview",move:"Move a sample card",return:"Return to Canvas"
      }[key];
      practiceSwitch.classList.toggle("suggest",key==="flows");
      practiceCanvas.classList.toggle("suggest",key==="return");
    }
    function demonstrate(e){
      if(e.detail>1)return;
      const key=controls.querySelector(".lesson.current")?.dataset.step;
      if(key==="pan"){
        x+=viewport.clientWidth*.14;
        y+=viewport.clientHeight*.12;
        panned=true;
        position(true);
      }else if(key==="move"){
        const from=rows[0].length?0:1;
        move(rows[from][0],1-from);
      }else if(key==="return")returnToCard(selected);
      else if(key==="flows")enterFlows();
      else if(key){
        // Use the same camera transitions as the wheel. Recover if someone
        // zoomed back out after finishing a previous part of the lesson.
        if(scale<1)zoomButton(true,1/scale);
        if(key!=="zoom" && !aligned)zoomButton(true);
        if(key==="fit" && !fitted)zoomButton(true);
      }
    }
    function lesson(key,label,detail){
      let track=controls.querySelector(".lessons");
      if(!track){
        track=el(controls,"div",null,"lessons");
        track.setAttribute("aria-live","polite");
      }
      const row=el(track,"div",null,"lesson");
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
      toggleFlyout(false);
      if (index===3) {enterFlows();return true;}
      if (index===5) {
        showView(!canvas);
        return true;
      }
      if (index===4) returnToCard(selected);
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
      else if (!flyout.hidden) {toggleFlyout(false);more.focus();}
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
      if (key==="create" && index<3) {previewView("new");return;}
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
        if (!m.isFitted(initial)) m.toggleFit();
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
    // Use only the six illustrations from the intro. Never open tabs, search
    // the real Library or send a sample action through the browser's URL bar.
    let example=0;
    const flowNames=["Explore","Research"];
    const shelves=[
      ["Bookmarks","bookmark","Save a page to find it again.",[0,2]],
      ["Read later","clock","Save an article to read when you have time.",[1]],
      ["Received","send","Find links sent from your other devices.",[3]],
      ["History","reset","Revisit pages you opened earlier.",[5,4]],
      ["Notes","note","Write notes and link them to cards on your Canvas.",[]],
      ["Files","folder","Add images and documents to your Canvas and open them here.",[]],
      ["Trash","trash","Recover closed cards and deleted notes or files.",[]]
    ];
    function previewView(view,site=example){
      example=site;
      const library=view==="library", grid=view==="canvas", flows=view==="flows";
      const previous=root.activeElement?.dataset.demo;
      demo.replaceChildren();
      demo.dataset.view=view;
      function control(parent,id,label,icon,run){
        const b=action(parent,"",run);
        b.dataset.demo=id;
        b.setAttribute("aria-label",label);
        b.title=label;
        if(id==="flows")image(b,"kivo-star");
        else if(icon)m.library?.icon(b,icon);
        if(id!=="add")el(b,"span",label);
        return b;
      }
      const toolbar=el(demo,"div",null,"sample-toolbar");
      if(grid){
        const zoom=el(toolbar,"div",null,"sample-zoom");
        let z=65;
        const set=value=>{
          z=Math.min(100,Math.max(35,value));
          readout.textContent=z+"%";
          content.style.setProperty("--sample-scale",z/65);
        };
        action(zoom,"−",()=>set(Math.round(z*.8))).title="Zoom out";
        const readout=action(zoom,"65%",()=>set(100));
        readout.title="Zoom to 100%";
        action(zoom,"+",()=>set(Math.round(z*1.25))).title="Zoom in";
        action(zoom,"Fit",()=>set(65));
      }else{
        const address=el(toolbar,"div",null,"sample-address");
        m.library?.icon(address,"search");
        if(flows){
          const find=el(address,"input",null,"sample-find");
          find.placeholder="Find cards";
          find.setAttribute("aria-label","Find sample cards");
          find.oninput=()=>{
            const term=find.value.trim().toLowerCase();
            for(const tile of content.querySelectorAll("button"))
              tile.hidden=!tile.title.toLowerCase().includes(term);
            for(const label of content.querySelectorAll("b")){
              let next=label.nextElementSibling;
              while(next?.hidden && next.localName==="button")next=next.nextElementSibling;
              label.hidden=next?.localName!=="button";
            }
            foot.textContent=content.querySelector("button:not([hidden])")?"Select a result to open it in Page view.":"No matching cards.";
          };
          find.onkeydown=e=>{
            if(e.isComposing)return;
            if(e.key==="Escape"){find.value="";find.oninput();}
            if(e.key==="Enter")content.querySelector("button:not([hidden])")?.click();
          };
        }else el(address,"span",library?"Library":view==="new"?"New Card":samples[site][1]);
      }
      function toggle(parent,buttons){
        const row=el(parent,"div",null,"sample-toggle");
        for(const [id,label,icon,pressed] of buttons)
          control(row,id,label,icon,()=>previewView(id)).setAttribute("aria-pressed",String(pressed));
      }
      toggle(toolbar,[["flows","Flows","flow",flows],["page","Page","page",!flows&&!grid&&!library],["canvas","Canvas","grid",grid]]);
      const side=el(demo,"div",null,"sample-side");
      const heading=el(side,"div",null,"sample-home");
      image(heading,"kivo");
      el(heading,"strong","Home");
      control(heading,"add","New card","plus",()=>previewView("new"));
      toggle(side,[["cards","Cards",null,!library],["library","Library",null,library]]);
      const list=el(side,"div",null,"sample-list");
      const content=el(demo,"div",null,"sample-body");
      function showArt(parent,i){
        const art=el(parent,"div",null,"art");
        art.append(artwork.page(i));
      }
      if(library){
        function showShelf([name,icon,detail,items]){
          content.replaceChildren();
          for(const b of list.children)b.setAttribute("aria-pressed",String(b.title===name));
          el(content,"strong",name);
          for(const i of items){
            const tile=control(content,"saved"+i,samples[i][1],null,()=>previewView("page",i));
            showArt(tile,i);
          }
          if(!items.length)m.library?.icon(content,icon);
          foot.textContent=detail;
        }
        for(const [i,shelf] of shelves.entries())
          control(list,"shelf"+i,shelf[0],shelf[1],()=>showShelf(shelf));
        showShelf(shelves[0]);
      }else{
        for(let i=0;i<samples.length;i++){
          if(i%3===0)el(list,"b",flowNames[i/3]);
          const open=()=>previewView("page",i);
          const item=control(list,"link"+i,samples[i][1],"page",open);
          item.classList.toggle("chosen",i===site&&view!=="new");
          if(grid || flows){
            if(flows && i%3===0)el(content,"b",flowNames[i/3]);
            const tile=control(content,"tile"+i,samples[i][1],null,open);
            showArt(tile,i);
          }
        }
        if(view==="new"){
          image(content,"kivo");
          el(content,"strong","New Card");
          const search=el(content,"div","Search or enter an address","sample-search");
          let flow=Math.floor(site/3);
          const pick=control(search,"flow",flowNames[flow],"down",()=>{
            flow=1-flow;
            pick.querySelector("span").textContent=flowNames[flow];
            pick.title="New card in "+flowNames[flow];
            pick.setAttribute("aria-label",pick.title);
            foot.textContent="This sample card would open in "+flowNames[flow]+".";
          });
          control(content,"board","Canvas","grid",()=>previewView("canvas"));
        }else if(!grid && !flows)showArt(content,site);
      }
      const hints={
        page:"Try Flows or Canvas in the toolbar, or + in the sidebar.",
        flows:"Find a card here. In Kivo, you can filter by type and change the Flows layout too.",
        cards:"The sidebar groups your cards by Flow. Choose a page to open it.",
        canvas:"Try Fit and the zoom buttons. In Kivo, Snap aligns cards to the grid and Layout offers more tools.",
        library:"Explore the sample Library or select Cards to return.",
        new:"Try changing the destination Flow beside the address field."
      };
      foot.textContent=hints[view];
      if(previous){
        const target=demo.querySelector('[data-demo="'+previous+'"]') || demo.querySelector('[data-demo="link'+site+'"]');
        target?.focus({preventScroll:true});
      }
    }
    function paint(){
      m.styleFlow(app,{accent:colors.accent});
      app.style.setProperty("--mint","var(--card-text)");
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
          if (site<0){
            image(cover,"kivo");
            el(cover,"b","New Card");
            el(cover,"div","Search or enter an address","sample-search");
          }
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
      if (previous!==done.size) status.textContent=fitted?"✓ Card fitted to the window.":
        aligned?"✓ Card aligned to the top left.":
        scale===1?"✓ Zoomed to 100%.":
        "✓ You moved the Canvas.";
      else if (done.has("zoom") && scale<1 || done.has("align") && !aligned || done.has("fit") && !fitted)
        status.textContent="";
      if(previous!==done.size)progress();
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
      toggleFlyout(false);
      mode.textContent=!live?"Return to Canvas":"Flows overview";
      more.disabled=index<3;
      more.title="Kivo menu";
      flowButton.title=mode.textContent+" · "+m.keyLabel("fly");
      practiceSwitch.title="Flows overview · "+m.keyLabel("fly");
      practiceState();
      board.classList.toggle("organize",index===4);
      viewport.classList.toggle("practice",live);
      viewport.classList.toggle("overview",index===5 && !live);
      board.style.transform="";
      demo.hidden=index>=3;
      bar.hidden=viewport.hidden=index<3;
      if(index<3){
        board.replaceChildren();
        previewView(["page","canvas","library"][index]);
        return;
      }
      demo.replaceChildren();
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
      practiceState();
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
        "5%   ·   Click Flows or press "+m.keyLabel("fly"));
      else hint(Math.round(scale*100)+"%   ·   "+altName+" + drag to pan   ·   "+altName+" + scroll to zoom");
    }
    const resize=new ResizeObserver(position);
    resize.observe(viewport);
    function zoom(factor,cx,cy,card,step=true){
      const inward=factor>1;
      if (index===3 && !panned){
        status.textContent="Try panning first. You can also choose Show me how.";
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
      position();
    }
    function zoomButton(inward,factor=inward?1.25:.8){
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
      zoom(factor,b.left+b.width/2-rect.left,b.top+b.height/2-rect.top,card);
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
      panned=false;
      practiceSwitch.classList.remove("suggest");
      practiceCanvas.classList.remove("suggest");
      const landing=n===5 && previous===4 && selected;
      if(n===5 && !landing){scale=.5;x=y=0;}
      showView(n===3 || n===5,landing || null,false,!!landing);
      if (n===0){
        const tip=el(controls,"div",null,"tour-tip");
        el(tip,"b","Try the sample workspace");
        el(tip,"span","Explore the sidebar and toolbar here. These cards stay in the tour.");
      } else if (n===1){
        colorChoices("Accent","accent",m.accentPalette);
        colorChoices("Canvas","surface",["#080e1a","#202741","#302335","#123333","#272b30"]);
        action(controls,"Apply colors",()=>{
          m.applyTourColors(colors);
          status.textContent="Colors saved. Change them anytime in Settings.";
        });
        if (m.startPage?.enabled) {
          const pick=action(controls,"New Card · "+m.startPage.label(),()=>m.startPage.choose(()=>{
            pick.textContent="New Card · "+m.startPage.label();
          }));
        }
      } else if (n===2){
        action(controls,"Choose data to import…",async()=>{
          try {
            const {MigrationUtils}=ChromeUtils.importESModule("moz-src:///browser/components/migration/MigrationUtils.sys.mjs");
            await MigrationUtils.showMigrationWizard(null,{});
            if(index===2)status.textContent="Finish or cancel in the import window, then continue here.";
          } catch { if(index===2)status.textContent="Couldn’t open import. Try Import Data in browser preferences."; }
        });
        const sync=el(controls,"div",null,"tour-tip");
        el(sync,"b","Already using Kivo?");
        el(sync,"span","Open Settings → Sync after the tour to connect your other devices.");
        next.textContent="Continue";
      } else if (n===3){
        lesson("pan","Pan the Canvas","Hold "+altName+" and drag anywhere on the cards. You can also press an arrow key.");
        lesson("zoom","Zoom in","Hold "+altName+" and scroll up over a card until you reach 100%. Then pause.");
        lesson("align","Align the card","Hold "+altName+" and scroll up again over the card. It moves to the top left.");
        lesson("fit","Fit the window","Choose Page, or pause and hold "+altName+" while scrolling up once more.");
        lesson("flows","Open Flows overview","Click Flows in the toolbar or press "+m.keyLabel("fly")+".");
        action(controls,"Show me how",demonstrate,"show-me");
        const tools=el(controls,"div",null,"tour-tools");
        action(tools,"Reset view",()=>render(3));
        el(tools,"span","Use + or − in the toolbar to zoom.");
        progress();
        position();
      } else if (n===4){
        lesson("move","Move a card","Drag a card to the other row. You can also focus a card and press Enter for its menu.");
        lesson("return","Return to Canvas","Choose Canvas in the toolbar or press + to focus the card you moved.");
        action(controls,"Move a sample card",demonstrate,"show-me");
        if (moved) foot.textContent=altName+"+scroll up over a card to return to Canvas";
        progress();
      } else if (n===5){
        for (const [key,label] of [["fly","Flows"],["search","Find a card or command"],["create","New card"]]){
          const line=action(controls,label,()=>command(key),"shortcut");
          el(line,"kbd",m.keyLabel(key));
        }
        const tip=el(controls,"div",null,"tour-tip");
        el(tip,"b","Keep related work together");
        el(tip,"span","On Canvas, drag the link handle on a card to connect it to another page, note or group.");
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
      dialog.scrollTop=0;
      if (!reduced) info.animate([{opacity:.25,transform:"translateY(8px)"},{opacity:1,transform:"none"}],{duration:250});
    }
    function welcome(){
      if (moving || index!==0 || reduced) return;
      intro.hidden=skipIntro.hidden=false;
      header.inert=body.inert=true;
      skipIntro.focus({preventScroll:true});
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









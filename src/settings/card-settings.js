// Profile-wide appearance and command bindings. No settings are stored in page content.
(() => {
  const m=window.CardFlows, {el,action}=m, prefs=Services.prefs;
  const menu=document.getElementById("card-options");
  m.activityPanel=parent=>{
    const recent=el(parent,"details",null,"sync-activity");
    const summary=el(recent,"summary","Recent activity");
    return {recent,count:el(summary,"span"),log:el(recent,"div")};
  };
  const pref="cardbrowser.settings.v1";
  const defaults={accent:"#7af2db",surface:"#080e1a",gap:10,radius:12,sidebarShadow:false};
  const commands={
    fly:["Toggle Flows","Ctrl+Alt+S"],alternate:["Toggle Flows (alternate)","F8"],
    search:["Search and commands","Ctrl+K"],fit:["Maximize or restore","Alt+Shift+Enter"],
    sidebar:["Toggle Cards sidebar","Alt+Shift+B"],previous:["Last active card","Alt+Shift+Q"],
    recent:["Recent cards","Alt+Shift+R"],pins:["Pinned cards","Alt+Shift+P"],
    fitWorkspace:["Fit canvas workspace","Alt+Shift+W"],fitSelection:["Fit canvas selection","Alt+Shift+S"],
    previousView:["Previous canvas view","Alt+Shift+V"],handTool:["Toggle canvas hand tool","Alt+Shift+H"],
    sleep:["Sleep or wake hovered card","Alt+Shift+Z"],
    left:["Previous card","Alt+Shift+Left"],right:["Next card","Alt+Shift+Right"],
    up:["Previous flow","Alt+Shift+Up"],down:["Next flow","Alt+Shift+Down"],
    create:["New card","Ctrl+T"],close:["Close hovered card","Ctrl+W"],undo:["Restore closed card","Ctrl+Shift+T"],
    diagnostics:["Performance diagnostics","Ctrl+Shift+F9"],mark:["Mark a hitch","Ctrl+Shift+F8"]
  };
  const ids=Object.keys(commands);
  // The Windows hotkey belongs to this profile, outside the synced bindings.
  const floatPref="cardbrowser.float.binding";
  commands.float=["Kivo Float","Ctrl+Alt+K"];
  const allIds=["float",...ids];
  const native={create:"key_newNavigatorTab",close:"key_close",undo:"key_restoreLastClosedTabOrWindowOrSession"};
  const hex=/^#[0-9a-f]{6}$/i;
  let theme, bindings, capture, status;
  const fields={}, keys={}, shortcuts=new Map();
  const label=id=>id==="float"?prefs.getStringPref(floatPref,commands.float[1]):bindings[id]??commands[id][1];
  const mac=Services.appinfo.OS==="Darwin";
  m.keyLabel=id=>mac?label(id).replace(/\bAlt\b/g,"⌥ Option")
    .replace(/^Ctrl\+/,native[id]&&!bindings[id]?"⌘ Command+":"⌃ Control+"):label(id);
  m.defaultShortcut=id=>!bindings[id];
  function combo(e) {
    // Option can produce a symbol or dead key instead of the letter.
    const key=mac && e.altKey && /^Key[A-Z]$/.test(e.code)?e.code.slice(3):e.key.length===1?e.key.toUpperCase():e.key.replace(/^Arrow/,"");
    return (e.ctrlKey?"Ctrl+":"")+(e.altKey?"Alt+":"")+(e.shiftKey?"Shift+":"")+key;
  }
  m.shortcut=e=>{
    if (e.metaKey || e.isComposing || e.getModifierState("AltGraph")) return;
    if (!e.ctrlKey && !e.altKey && !e.key.startsWith("F")) return;
    return shortcuts.get(combo(e));
  };
  function allowed(value) {
    return /^(Ctrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|Enter|Left|Right|Up|Down|F([1-9]|1[0-2]))$/.test(value) &&
      /^(Ctrl\+|Alt\+|F\d+$)/.test(value);
  }
  function conflict(id,value) {
    const other=allIds.find(i=>i!==id && label(i)===value);
    if (other) return "Already assigned to "+commands[other][0]+".";
    if (commands[id][1]===value) return "";
    const reserved=Object.values(commands).some(([,v])=>v===value) ||
      /^Ctrl\+(Shift\+)?[ACVXYZ0-9]$/.test(value) ||
      ["Alt+F4","Alt+Left","Alt+Right","Ctrl+Shift+W","Ctrl+Shift+Q","Ctrl+Alt+Delete"].includes(value);
    if (reserved) return "Reserved shortcut. Try another combination.";
    for (const key of document.querySelectorAll("key")) {
      const mods=(key.getAttribute("modifiers")||"").toLowerCase();
      const name=key.getAttribute("key")?.toUpperCase() ||
        key.getAttribute("keycode")?.replace(/^VK_/,"").replace("RETURN","ENTER");
      if (!name) continue;
      const shortcut=(/accel|control/.test(mods)?"Ctrl+":"")+(mods.includes("alt")?"Alt+":"")+
        (mods.includes("shift")?"Shift+":"")+name;
      if (shortcut.toUpperCase()===value.toUpperCase()) return "Firefox already uses that shortcut.";
    }
    return "";
  }
  let scope="Defaults", refreshColors, handleNavigation;
  const scopeOwner=()=>scope==="Flow"?m.current():scope==="Workspace"?m.activeSpace():theme;
  function colors(level) {
    const w=m.activeSpace(), f=m.current();
    const accent=level==="Flow" && hex.test(f?.accent)?f.accent:
      level!=="Defaults" && hex.test(w.accent)?w.accent:theme.accent;
    const surface=level!=="Defaults" && hex.test(w.surface)?w.surface:theme.surface;
    return {accent,surface};
  }
  const applied=new WeakMap();
  function paint(node,accent) {
    if (applied.get(node)===accent) return;
    applied.set(node,accent);
    const [r,g,b]=accent.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
      .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    const luminance=r*.2126+g*.7152+b*.0722;
    node.style.setProperty("--card-accent",accent);
    node.style.setProperty("--card-ink",luminance>.18?"#071221":"#fff");
    // Lift very dark accents further on the dark toolbar and sidebar.
    // Preserve the selected color for fills, borders and synced settings.
    const strength=Math.min(48,28+Math.round(luminance*100));
    node.style.setProperty("--card-text",luminance>.38?accent:"color-mix(in srgb, "+accent+" "+strength+"%, white)");
  }
  let baseAccent;
  // Rebuild the lookup when membership or the theme changes, outside pan frames.
  const tabAccents=new WeakMap();
  m.workspaceColors=w=>({
    accent:hex.test(w.accent)?w.accent:theme.accent,
    surface:hex.test(w.surface)?w.surface:theme.surface
  });
  m.styleWorkspace=(node,w)=>paint(node,m.workspaceColors(w).accent);
  m.styleDestination=(node,w,f)=>{
    const accent=hex.test(f?.accent)?f.accent:m.workspaceColors(w).accent;
    node.style.setProperty("--destination-color",accent);
    node.classList.add("destination");
    node.title=f?f.name:w.name;
  };
  m.flowAccent=flow=>hex.test(flow?.accent)?flow.accent:baseAccent;
  m.styleFlow=(node,flow)=>{
    paint(node,m.flowAccent(flow));
    node.toggleAttribute("data-own-accent",hex.test(flow?.accent));
  };
  m.accentPalette=["#7af2db","#85bcff","#b49aff","#ff96bc","#ffbb73"];
  m.commitColors=()=>{
    m.savePositions();
    m.applyColors();
    window.dispatchEvent(new CustomEvent("CardFlowsChanged"));
  };
  m.styleCard=(node,tab)=>{
    node.toggleAttribute("data-received-preview",!!tab?.kivoReceived);
    return paint(node,tabAccents.get(tab)??baseAccent);
  };
  m.applyColors=()=>{
    const {accent,surface}=colors("Flow");
    baseAccent=colors("Workspace").accent;
    for (const flow of m.flows) {
      const color=hex.test(flow.accent)?flow.accent:baseAccent;
      for (const tab of flow.tabs) tabAccents.set(tab,color);
    }
    paint(document.documentElement,accent);
    m.updateSpace?.();
    document.documentElement.style.setProperty("--card-surface",surface);
    for (const row of document.querySelectorAll("#fly .flow")) m.styleFlow(row,row.flow);
    if (menu.matches(":popover-open")) refreshColors?.();
  };
  function render() {
    shortcuts.clear();
    for (const id of ids) shortcuts.set(label(id),id);
    const root=document.documentElement.style;
    const {gap,radius}=theme;
    const previousAccent=baseAccent;
    m.applyColors();
    root.setProperty("--card-inset",gap/2+"px");
    root.setProperty("--card-radius",radius+"px");
    document.documentElement.toggleAttribute("kivo-sidebar-shadow",theme.sidebarShadow);
    if (m.gap!==gap || previousAccent!==baseAccent) {
      m.gap=gap;
      window.dispatchEvent(new CustomEvent("CardFlowsChanged"));
    }
    for (const id of ["gap","radius"]) fields[id]?.(theme[id]);
    for (const input of document.querySelectorAll(".sidebar-shadow-control")) input.checked=theme.sidebarShadow;
    for (const [id,button] of Object.entries(keys)) {
      button.textContent=m.keyLabel(id);
      button.setAttribute("aria-label",commands[id][0]+", "+m.keyLabel(id));
      button.nextSibling.disabled=label(id)===commands[id][1];
    }
    m.picker.title="Flows · "+m.keyLabel("fly")+" or "+m.keyLabel("alternate");
    for (const [id,key] of Object.entries(native)) {
      document.getElementById(key)?.toggleAttribute("disabled",!!bindings[id]);
    }
  }
  function read() {
    let data;
    try {data=JSON.parse(prefs.getStringPref(pref,"{}"));} catch {}
    theme={...defaults};
    theme.sidebarShadow=data?.sidebarShadow===true;
    for (const id of ["accent","surface"]) if (hex.test(data?.[id])) theme[id]=data[id];
    for (const id of ["gap","radius"]) {
      const n=data?.[id];
      if (Number.isInteger(n) && n>=0 && n<=32 && (id!=="gap" || n%2===0)) theme[id]=n;
    }
    bindings={};
    for (const id of ids) {
      const value=data?.bindings?.[id];
      if (typeof value==="string" && allowed(value) && !conflict(id,value)) bindings[id]=value;
    }
    render();
  }
  function save() {
    prefs.setStringPref(pref,JSON.stringify({...theme,bindings}));
  }
  function confirmation(title,label,content,steps){
    const dialog=steps?steps.page("sync-review"):el(document.documentElement,"dialog");
    return new Promise(resolve=>{
      dialog.replaceChildren();
      dialog.id="sync-review";
      dialog.setAttribute("aria-labelledby","sync-review-title");
      el(dialog,"h2",title).id="sync-review-title";
      content(dialog);
      const footer=el(dialog,"footer");
      const cancel=action(footer,"Cancel",()=>steps?steps.next(false):dialog.close());
      action(footer,label,()=>steps?steps.next(true):dialog.close("yes")).classList.add("primary");
      if(steps){resolve(steps.wait(cancel));return;}
      dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==="yes");};
      if(!dialog.open)dialog.showModal();
      cancel.focus();
    });
  }
  m.confirmSync=confirmation;
  // Keep the label separate so hovering empty row space never highlights a control.
  // Native select values can change without input events during Sync refresh
  // and after a cancelled confirmation. Keep the width hint in sync too.
  function measureSelection(field) {
    field.parentElement.dataset.value = field.selectedOptions[0]?.textContent || "";
  }

  m.setDialogSelection = (field, value) => {
    field.value = value;
    measureSelection(field);
  };

  m.dialogField=(parent,id,title,options)=>{
    const row=el(parent,"div",null,"dialog-field");
    el(row,"label",title).htmlFor=id;
    const control=el(row,"div",null,options?"dialog-select":"dialog-number");
    const field=el(control,options?"select":"input");
    field.id=id;
    if(options){
      for(const [value,name] of options)el(field,"option",name).value=value;
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");
      svg.setAttribute("aria-hidden","true");
      const path=document.createElementNS(svg.namespaceURI,"path");
      path.setAttribute("d","M6 9l6 6 6-6");
      svg.append(path);control.prepend(svg);
      const resize = () => measureSelection(field);
      field.addEventListener("input",resize);
      field.addEventListener("change",resize);
      queueMicrotask(resize);
    }else field.type="number";
    return field;
  };
  // Backup and Sync share validation, keyboard handling and cleanup. Keep
  // passwords out of settings and clear the fields even on native Escape.
  // Multi-step settings tasks own one modal, including while awaiting the server.
  // Advance with next(), never close and recreate the backdrop between steps.
  m.dialogSteps=async run=>{
    const dialog=el(document.documentElement,"dialog");
    let pending;
    const steps={
      page(id,cls=""){
        dialog.replaceChildren();
        dialog.id=id;dialog.className=cls;
        dialog.removeAttribute("aria-label");
        dialog.removeAttribute("aria-labelledby");
        dialog.removeAttribute("aria-busy");
        dialog.scrollTop=0;
        return dialog;
      },
      wait(focus){
        return new Promise(resolve=>{
          pending=resolve;
          if(!dialog.open)dialog.showModal();
          const target=focus||dialog.querySelector("button:not(:disabled)");
          target?.focus({preventScroll:true});
          // Gecko may clear focus as the previous step's click finishes.
          // Retry only on the same step and never override another choice.
          if(target?.matches("input,select,textarea"))requestAnimationFrame(()=>{
            if(pending===resolve && dialog.open && target.isConnected &&
               (!dialog.contains(document.activeElement)||document.activeElement===dialog))
              target.focus({preventScroll:true});
          });
        });
      },
      next(value){
        if(!pending)return;
        const resolve=pending;pending=null;
        dialog.setAttribute("aria-busy","true");
        for(const child of dialog.children)child.inert=true;
        resolve(value);
      }
    };
    dialog.oncancel=e=>{e.preventDefault();steps.next();};
    dialog.onclose=()=>steps.next();
    try{return await run(steps);}
    finally{if(dialog.open)dialog.close();dialog.remove();}
  };
  m.passwordDialog=async options=>{
      const {id,title,description,detail,label,confirm,minLength=1,submit,extra,steps}=options;
      if(!steps)return m.dialogSteps(flow=>m.passwordDialog({...options,steps:flow}));
      const dialog=steps.page(id+"-password");
      dialog.setAttribute("aria-labelledby",id+"-heading");
      const form=el(dialog,"form");
      form.autocomplete="off";
      el(form,"h2",title).id=id+"-heading";
      el(form,"p",description);
      if(detail)el(form,"small",detail);
      function field(text){
        const input=el(el(form,"label",text),"input");
        input.type="password";input.autocomplete="off";input.required=true;
        input.minLength=minLength;
        return input;
      }
      const first=field(label),second=confirm?field(confirm):null;
      const readExtra=extra?.(form);
      const error=el(form,"small");
      error.setAttribute("role","alert");
      form.oninput=()=>{error.textContent="";};
      const footer=el(form,"footer");
      action(footer,"Cancel",()=>steps.next());
      if(options.allowBack)action(footer,"Back",()=>steps.next({back:true}));
      el(footer,"button",submit).type="submit";
      form.onsubmit=e=>{
        e.preventDefault();
        if(second && first.value.length<minLength){
          error.textContent="Use at least "+minLength+" characters for "+label.toLowerCase()+".";
          first.focus();return;
        }
        if(second && first.value!==second.value){
          error.textContent="Entries don’t match. Try again.";
          second.select();return;
        }
        steps.next({password:first.value,...readExtra?.()});
      };
      try{return await steps.wait(first);}
      finally{form.reset();}
  };
  m.sidebarShadowControl=(parent,rowClass)=>{
    const row=el(parent,"label",null,rowClass);
    el(row,"span","Sidebar shadow");
    const input=m.checkbox(row,"sidebar-shadow-control");
    input.checked=theme.sidebarShadow;
    input.onchange=()=>{theme.sidebarShadow=input.checked;save();};
    return input;
  };
  m.tourColors=()=>({accent:theme.accent,surface:theme.surface});
  m.applyTourColors=({accent,surface})=>{
    if (!hex.test(accent) || !hex.test(surface)) return;
    Object.assign(theme,{accent,surface});
    save();
  };
  read();
  prefs.addObserver(pref,read);
  prefs.addObserver(floatPref,render);
  window.addEventListener("unload",()=>prefs.removeObserver(floatPref,render),{once:true});
  window.addEventListener("unload",()=>prefs.removeObserver(pref,read),{once:true});
  function finish(message="") {
    if (capture) {
      keys[capture].textContent=m.keyLabel(capture);
      keys[capture].removeAttribute("data-listening");
      capture=null;
    }
    if (status) status.textContent=message;
  }
  window.addEventListener("keydown",e=>{
    if (!menu.matches(":popover-open") || document.querySelector("dialog:modal")) return;
    e.stopImmediatePropagation();
    if (!capture) return handleNavigation?.(e);
    e.preventDefault();
    if (e.key==="Escape") return finish("Shortcut unchanged.");
    if (e.repeat || ["Shift","Control","Alt","Meta"].includes(e.key)) return;
    const value=capture==="float"?combo(e).replace(/ $/,"Space"):combo(e);
    const floatSpace=capture==="float" && ["Ctrl+Shift+Space","Alt+Shift+Space","Ctrl+Alt+Space"].includes(value);
    if (e.isComposing || e.metaKey || e.getModifierState("AltGraph") ||
        (!allowed(value)&&!floatSpace)) {
      status.textContent=(mac?"Use Control or Option":"Use Ctrl or Alt")+" with a letter, number, arrow or Enter, or a function key.";
      return;
    }
    if(capture==="float"&&/(^|\+)F12$/.test(value)){
      status.textContent="Windows reserves F12. Choose another key.";return;
    }
    const error=conflict(capture,value);
    if (error) {status.textContent=error;return;}
    if(capture==="float"){
      prefs.setStringPref(floatPref,value);
      return finish();
    }
    if (value===commands[capture][1]) delete bindings[capture];
    else bindings[capture]=value;
    save();
    finish("Shortcut saved.");
  },true);
  window.addEventListener("command",e=>{
    const id=Object.keys(native).find(k=>native[k]===e.sourceEvent?.target?.id);
    if (id && (capture || bindings[id])) {e.preventDefault();e.stopImmediatePropagation();}
  },true);
  m.buildSettings=()=>{
    const old=[...menu.children];
    menu.replaceChildren();
    menu.setAttribute("role","dialog");
    const header=el(menu,"header");
    el(header,"h2","Kivo settings");
    action(header,"Done",()=>menu.hidePopover());
    const nav=el(menu,"nav");
    const pages={};
    function switchTo(name) {
      finish();
      for (const [id,{button,section}] of Object.entries(pages)) {
        section.hidden=id!==name;
        button.setAttribute("aria-pressed",String(id===name));
      }
    }
    for (const name of ["General","Canvas","Sidebar","Appearance","Shortcuts",...(m.backupSettings?["Backups","Sync"]:[]),...(m.mcp?["MCP"]:[])]) {
      const button=action(nav,name,()=>switchTo(name));
      const section=el(menu,"section");
      section.id="settings-"+name.toLowerCase();
      section.setAttribute("aria-label",name);
      button.setAttribute("aria-controls",section.id);
      pages[name]={button,section};
    }
    const general=pages.General.section, look=pages.Appearance.section, keyboard=pages.Shortcuts.section;
    if (pages.Backups) m.backupSettings(pages.Backups.section);
    if (pages.Sync) m.syncSettings(pages.Sync.section);
    if (pages.MCP) m.mcp.mount(pages.MCP.section);
    nav.setAttribute("aria-label","Settings categories");
    const canvas=pages.Canvas.section,sidebar=pages.Sidebar.section;
    for (const section of [general,canvas,sidebar]) section.className="preferences";
    general.append(...old.slice(1));
    const take=id=>general.querySelector("#"+id);
    const startup=take("session-startup");
    general.prepend(startup);
    const flowPicker = m.dialogField(general, "default-card-flow", "Default flow for new cards", []);
    const target = flowPicker.closest(".dialog-field");
    target.classList.add("flow-destination");
    const hint=el(general,"small","This default applies in the current workspace. External links use it unless a routing rule matches.");
    const external=el(general,"label",null,"setting-line");
    el(external,"span","Open links from other apps in Kivo Float");
    const floatLinks=m.checkbox(external);
    floatLinks.id="external-float";
    floatLinks.onchange=()=>prefs.setBoolPref("cardbrowser.float.external",floatLinks.checked);
    startup.after(target,hint,external);
    if (m.startPage?.enabled) {
      const row=el(general,"button",null,"setting-line");
      row.id="new-tab-setting";
      el(row,"span","New Card layout");
      const value=el(row,"span");
      const update=()=>value.textContent=m.startPage.label();
      row.onclick=()=>m.startPage.choose(update);
      startup.after(row);
      general.addEventListener("focusin",update);
      update();
    }
    function refreshDestinations() {
      floatLinks.checked=prefs.getBoolPref("cardbrowser.float.external",true);
      flowPicker.replaceChildren();
      el(flowPicker,"option","Current flow").value="";
      const w=m.activeSpace();
      for(const f of w.flows) el(flowPicker,"option",w.name+" / "+f.name).value=f.id;
      m.setDialogSelection(flowPicker, m.defaultFlow()?.id || "");
      flowPicker.disabled=PrivateBrowsingUtils.isWindowPrivate(window);
    }
    flowPicker.onchange=()=>{
      if(flowPicker.disabled)return;
      if(flowPicker.value && !m.flows.some(f=>f.id===flowPicker.value))return;
      if(flowPicker.value)prefs.setStringPref(m.defaultKey,flowPicker.value);
      else prefs.clearUserPref(m.defaultKey);
    };
    const tools=document.createElement("h3");
    tools.textContent="Tools";
    take("organize-canvas").before(tools);
    el(canvas,"h3","Cards and layout");
    for (const id of ["new-card-width","grid-snap","snap-cards"])
      canvas.append(take(id).parentElement);
    canvas.append(take("organize-canvas"));
    const inputMode=m.dialogField(canvas,"canvas-scrolling","Canvas scrolling",[
      ["auto","Automatic"],["pan","Pan"],["zoom","Zoom"]
    ]);
    inputMode.value=prefs.getStringPref("cardbrowser.canvasScrolling","auto");
    inputMode.onchange=()=>prefs.setStringPref("cardbrowser.canvasScrolling",inputMode.value);
    el(canvas,"small","Automatic pans with a trackpad and zooms with a mouse wheel. Hold "+(mac?"⌥ Option":"Alt")+" over a page to move the canvas.");
    const step=m.dialogField(canvas,"canvas-wheel-step","Mouse wheel zoom speed",[
      [25,"Very slow"],[50,"Slow \u00b7 Default"],[75,"Moderate"],[100,"Brisk"],
      [125,"Fast"],[150,"Very fast"],[200,"Fastest"]
    ]);
    step.value=prefs.getIntPref("cardbrowser.wheelStep",50);
    el(canvas,"small","Controls how far the canvas zooms with each wheel click. Trackpad gestures stay the same.");
    step.onchange=()=>prefs.setIntPref("cardbrowser.wheelStep",Number(step.value));
    m.navigationSettings(sidebar,canvas);
    if (m.showTour) action(general,"Replay Kivo onboarding",()=>{
      menu.hidePopover();
      m.showTour();
    }).id="kivo-replay";
    const title=(parent,name)=>el(parent,"h3",name);
    title(look,"Toolbar · This device");
    const toolbar=el(look,"label",null,"setting-line");
    el(toolbar,"span","Use unified toolbar");
    const unified=m.checkbox(toolbar);
    unified.id="unified-toolbar";
    unified.checked=prefs.getBoolPref("cardbrowser.unifiedToolbar",true);
    unified.onchange=()=>prefs.setBoolPref("cardbrowser.unifiedToolbar",unified.checked);
    const scopes=el(look,"div",null,"color-scopes");
    const description=el(look,"div",null,"color-description");
    const resetColors=action(description,"Use defaults",()=>{
      delete scopeOwner().accent;
      if (scope==="Workspace") delete scopeOwner().surface;
      commitColors();
    });
    const caption=el(description,"span");
    function commitColors() {
      if (scope==="Defaults") return save();
      m.commitColors();
    }
    function pick(level) {
      scope=level;
      refreshColors();
    }
    for (const name of ["Defaults","Workspace","Flow"]) action(scopes,name,()=>pick(name));
    const sample=el(look,"div",null,"theme-sample");
    for (const [id,name,palette] of [
      ["accent","Accent",m.accentPalette],
      ["surface","Canvas",["#080e1a","#171d2b","#241d32","#132928","#000000"]]
    ]) {
      const row=el(look,"div",null,"setting-line");
      el(row,"span",name);
      const swatches=el(row,"div",null,"swatches");
      const set=value=>{scopeOwner()[id]=value;commitColors();};
      for (const color of palette) {
        const b=action(swatches,"",()=>set(color));
        b.style.background=color;b.title=color;
        b.setAttribute("aria-label",name+" "+color);
      }
      const input=el(row,"input");
      input.type="color";input.id="setting-"+id;
      input.setAttribute("aria-label","Custom "+name.toLowerCase());
      input.oninput=()=>set(input.value);
      const code=el(row,"input");
      code.type="text";code.maxLength=7;code.spellcheck=false;
      code.setAttribute("aria-label",name+" hex");
      code.oninput=()=>{if (hex.test(code.value)) set(code.value.toLowerCase());};
      code.onchange=()=>{code.value=colors(scope)[id];};
      fields[id]=value=>{
        row.hidden=id==="surface" && scope==="Flow";
        if (input.value!==value) input.value=value;
        code.value=value;
        for (const b of swatches.children) b.setAttribute("aria-pressed",String(b.title===value));
      };
    }
    refreshColors=()=>{
      const current=colors(scope);
      for (const b of scopes.children) b.setAttribute("aria-pressed",String(scope===b.textContent));
      caption.textContent=scope==="Defaults"?"Used unless a workspace or flow has its own colors":
        scope+" · "+scopeOwner()?.name;
      resetColors.hidden=scope==="Defaults";
      resetColors.disabled=!scopeOwner()?.accent && !scopeOwner()?.surface;
      resetColors.textContent=scope==="Flow"?"Use workspace accent":"Use defaults";
      fields.accent(current.accent);
      fields.surface(current.surface);
      paint(sample,current.accent);
      sample.style.setProperty("--card-surface",current.surface);
    };
    title(look,"Card shape · All workspaces");
    let commitGap, pendingGap=false;

    for (const [id,name] of [["gap","Gap between cards"],["radius","Corner radius"]]) {
      const row=el(look,"label",null,"setting-line");
      el(row,"span",name);
      const slider=el(row,"input");
      slider.type="range";slider.min=0;slider.max=32;slider.step=id==="gap"?2:1;
      slider.id="setting-"+id;
      if (id==="gap") {
        // Keep continuous input inside the preview. Resizing all remote
        // browsers on every slider step can block the next pointer event.
        let dragging=false, timer;
        commitGap=()=>{
          clearTimeout(timer);
          dragging=false;
          pendingGap=false;
          sample.style.removeProperty("--card-inset");
          if (theme.gap===slider.valueAsNumber) return;
          theme.gap=slider.valueAsNumber;
          m.diagnostics?.event("gap-apply");
          save();
        };
        slider.onpointerdown=()=>{dragging=true;m.diagnostics?.event("gap-drag");};
        slider.oninput=()=>{
          pendingGap=true;
          value.textContent=slider.value+" px";
          sample.style.setProperty("--card-inset",slider.valueAsNumber/2+"px");
          if (!dragging) {
            clearTimeout(timer);
            timer=setTimeout(commitGap,140);
          }
        };
        slider.onchange=()=>{if (dragging) commitGap();};
        slider.onpointerup=slider.onpointercancel=slider.onblur=commitGap;
      } else slider.oninput=()=>{theme[id]=Number(slider.value);save();};
      const value=el(row,"output");
      fields[id]=n=>{
        if (id==="gap" && pendingGap) return;
        slider.value=n;
        value.textContent=n+" px";
      };
    }
    look.append(sample);
    for (const text of ["Active card","Background card"]) el(sample,"div",text);
    title(look,"Sidebar · All workspaces");
    m.sidebarShadowControl(look,"setting-line").id="setting-sidebar-shadow";
    action(look,"Reset global defaults",()=>{scope="Defaults";theme={...defaults};save();},"reset");
    const floatBox=el(keyboard,"div",null,"float-shortcut");
    const floatStatus=el(floatBox,"p");
    floatStatus.id="float-status";
    floatStatus.setAttribute("role","status");
    el(keyboard,"p","Choose a shortcut, then press the new keys. Esc cancels.","shortcut-help");
    status=el(keyboard,"div",null,"key-status");
    status.setAttribute("role","status");
    const list=el(keyboard,"div",null,"key-list");
    for (const id of allIds) {
      const row=el(id==="float"?floatBox:list,"div",null,"setting-line");
      const [name,initial]=commands[id];
      if(id==="float"){
        floatBox.prepend(row);
        const toggle=el(row,"label");
        const floatKey=m.checkbox(toggle);
        floatKey.id="setting-float-key";
        floatKey.onchange=()=>prefs.setBoolPref("cardbrowser.float.global",floatKey.checked);
        toggle.append("Kivo Float");
      }else el(row,"span",name);
      const b=keys[id]=action(row,"",()=>{
        finish();
        capture=id;
        b.setAttribute("data-listening","");
        b.textContent="Press keys…";
        status.textContent="Listening for "+name.toLowerCase();
      },"binding");
      b.onblur=()=>{if (capture===id) finish();};
      b.dataset.binding=id;
      b.setAttribute("aria-label",name);
      b.title="Change "+name.toLowerCase();
      const reset=action(row,"↺",()=>{
        finish();
        if(id==="float")prefs.clearUserPref(floatPref);
        else {delete bindings[id];save();}
      });
      reset.title="Reset "+name+" to "+initial;
      reset.setAttribute("aria-label",reset.title);
    }
    action(keyboard,"Reset all shortcuts",()=>{finish();prefs.clearUserPref(floatPref);bindings={};save();},"reset");
    const search=m.setupSettingsSearch({menu,pages,nav,switchTo,pick,keys,commands});
    handleNavigation=search.navigate;
    menu.addEventListener("beforetoggle",e=>{
      finish();
      if (e.newState==="open") {
        scope="Defaults";
        m.refreshFloat?.();
        refreshDestinations();
        search.clear();
        switchTo("General");
        render();
        refreshColors();
      } else commitGap();
    });
    switchTo("General");
    render();
  };
})();

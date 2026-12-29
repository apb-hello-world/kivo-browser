// Flows preferences belong to the profile. A row's accent and default
// container stay with the flow when it is moved or restored.
(() => {
  const m=window.CardFlows, {el,action}=m;
  const pref="cardbrowser.fly.appearance";
  const defaults={base:"#111523",start:"#32395b",end:"#253856",gradient:true,layout:"Grid",size:"Compact",width:240};
  const layouts=["Rows","Grid","Compact"];
  const presets={Compact:200,Standard:280,Large:360};
  const sizes=[...Object.keys(presets),"Custom"];
  const widthOf=v=>presets[v.size]??v.width;
  const validWidth=n=>Number.isInteger(n)&&n>=112&&n<=560;
  const hex=/^#[0-9a-f]{6}$/i;
  function read() {
    let stored;
    try {stored=JSON.parse(Services.prefs.getStringPref(pref,"{}"));} catch {}
    const values={...defaults};
    for (const k of ["base","start","end"]) if (hex.test(stored?.[k])) values[k]=stored[k];
    if (layouts.includes(stored?.layout)) values.layout=stored.layout;
    if (validWidth(stored?.width)) values.width=stored.width;
    if (sizes.includes(stored?.size)) values.size=stored.size;
    if (typeof stored?.gradient==="boolean") values.gradient=stored.gradient;
    return values;
  }
  function apply(root,values) {
    root.dataset.layout=values.layout;
    root.dataset.size=values.size;
    root.style.setProperty("--fly-width",widthOf(values)+"px");
    root.style.backgroundColor=values.base;
    root.style.backgroundImage=values.gradient?
      "radial-gradient(ellipse at 15% 0%, "+values.start+", transparent 68%),"+
      "radial-gradient(ellipse at 95% 100%, "+values.end+", transparent 52%)":"none";
  }
  m.applyOverviewStyle=root=>apply(root,read());

  function color(box,id,title,initial,change) {
    const row=el(box,"div",null,"fly-color");
    const name=el(row,"label",title);
    const picker=el(row,"input");
    picker.type="color";
    picker.id="fly-color-"+id;
    name.htmlFor=picker.id;
    const code=el(row,"input");
    code.type="text";code.maxLength=7;code.spellcheck=false;
    code.setAttribute("aria-label",title+" hex");
    function display(value) {
      if (picker.value!==value) picker.value=value;
      code.value=value;
    }
    display(initial);
    picker.oninput=()=>{code.value=picker.value;change(picker.value);};
    code.oninput=()=>{
      if (!hex.test(code.value)) return;
      picker.value=code.value;
      change(picker.value);
    };
    code.onchange=()=>display(picker.value);
    return {picker,row,display};
  }
  m.colorField=color;
  function panel(anchor,title,dismiss="Done") {
    const box=m.popup("fly-settings",anchor,"auto",false);
    box.setAttribute("aria-label",title);
    const head=el(box,"div",null,"fly-settings-title");
    el(head,"strong",title);
    function done() {
      box.hidePopover();
      if (anchor.isConnected) anchor.focus({preventScroll:true});
    }
    action(head,dismiss,done);
    box.onkeydown=e=>{
      if (e.isComposing || e.defaultPrevented) return;
      if (e.key==="Escape") {e.preventDefault();done();return;}
      if (e.key==="Enter" && e.target.type==="checkbox") {e.preventDefault();e.target.click();return;}
      if (e.key!=="Tab" && (["number","range"].includes(e.target.type) || !e.key.startsWith("Arrow"))) return;
      if (e.key!=="Tab" && e.target.type==="text" && ["ArrowLeft","ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      const nodes=[...box.querySelectorAll("button:enabled,input:enabled")].filter(n=>n.getClientRects().length);
      const step=e.shiftKey || e.key==="ArrowUp" || e.key==="ArrowLeft"?-1:1;
      nodes[(nodes.indexOf(e.target)+step+nodes.length)%nodes.length].focus();
    };
    return box;
  }
  function position(box,anchor,focus) {
    const r=anchor.getBoundingClientRect();
    box.style.left=Math.max(8,Math.min(r.left,innerWidth-box.offsetWidth-8))+"px";
    const top=Math.max(8,Math.min(r.bottom+6,innerHeight-box.offsetHeight-8));
    box.style.top=top+"px";
    box.style.maxHeight=(innerHeight-top-8)+"px";
    focus.focus({preventScroll:true});
  }
  function bulkMove(anchor,source,whole) {
    const origin=m.owner(source);
    const options=m.spaces.filter(w=>whole?w!==origin:w.flows.some(f=>f!==source));
    if (!options.length) return;
    const box=panel(anchor,whole?"Move flow to workspace":"Move all cards to flow","Cancel");
    action(box,"Flow settings",()=>{
      box.hidePopover();box.remove();
      flowSettings(anchor,source);
    },"back-spaces");
    const summary=el(box,"div",null,"move-summary");
    el(summary,"strong",source.name);
    el(summary,"small",origin.name+" · "+m.cardCount(source));
    const flows=()=>next.flows.filter(f=>f!==source);
    let next=options[0], dest=flows()[0];
    const workspaces=m.choice(box,"Workspace","move-space",()=>options.map(w=>[w.id,w.name]),()=>next.id,id=>{
      next=options.find(w=>w.id===id);
      dest=flows()[0];
      picker?.render();
      describe();
    });
    const picker=whole?null:m.choice(box,"Flow","move-row",()=>flows().map(f=>[f.id,f.name]),()=>dest.id,id=>{
      dest=flows().find(f=>f.id===id);
      describe();
    });
    const note=el(box,"p");
    const confirm=action(box,"",()=>{
      if (m.owner(source)!==origin || m.activeSpace()!==origin) return box.hidePopover();
      box.hidePopover();
      if (whole) m.moveFlow(source,next);
      else m.moveAllCards(source,dest);
    },"primary confirm-move");
    function describe() {
      note.textContent=whole?"The row, its settings and all its cards will move together.":
        "Cards and split cards will be appended in order. "+source.name+" will stay here as an empty flow.";
      confirm.textContent=whole?"Move flow to "+next.name:"Move "+m.cardCount(source)+" to "+next.name+" / "+dest.name;
    }
    describe();
    position(box,anchor,workspaces.trigger);
  }
  function renameForm(box,flow) {
    const form=el(box,"form");
    const name=el(form,"input");
    name.setAttribute("aria-label","Flow name");
    name.maxLength=60;name.required=true;name.value=flow.name;
    name.oninput=()=>{name.setCustomValidity("");};
    el(form,"button","Rename").type="submit";
    form.onsubmit=e=>{
      e.preventDefault();
      if (!name.value.trim()) {
        name.setCustomValidity("Enter a flow name.");
        name.reportValidity();
        return;
      }
      flow.name=name.value=name.value.trim();
      m.save();
      box.hidePopover();
      m.refreshOverview();
    };
  }
  function flowSettings(anchor,flow) {
    const box=panel(anchor,flow.unassigned?"Unassigned settings":"Flow settings");
    if(flow.unassigned){
      el(box,"p","Unassigned stays at the bottom of this workspace. Move cards, notes and files here whenever they don’t need a specific flow.");
    }else renameForm(box,flow);
    action(box,"Open flow in Float",()=>{box.hidePopover();m.floatFlow(flow);},"reset-size");
    el(box,"h3","Accent color");
    const swatches=el(box,"div",null,"fly-swatches");
    const field=color(box,"accent","Custom color",m.flowAccent(flow),set);
    const reset=action(box,"Use workspace accent",()=>set(null),"reset-size");
    function refresh() {
      m.styleFlow(box,flow);
      field.display(m.flowAccent(flow));
      for (const b of swatches.children) b.setAttribute("aria-pressed",String(b.title===flow.accent));
      reset.disabled=!flow.accent;
      reset.textContent=flow.accent?"Use workspace accent":"Using workspace accent";
    }
    function set(value) {
      if (value) flow.accent=value;
      else delete flow.accent;
      m.commitColors();
      refresh();
    }
    for (const value of m.accentPalette) {
      const b=action(swatches,"",()=>set(value));
      b.title=value;b.style.background=value;
      b.setAttribute("aria-label","Accent "+value);
    }
    refresh();
    el(box,"h3","New cards");
    el(box,"h3","Layout for this flow");
    const options=el(box,"div",null,"fly-sizes");
    for (const name of ["Default",...layouts]) {
      const b=action(options,name,()=>{
        flow.layout=name==="Default"?undefined:name;
        for (const item of options.children) item.setAttribute("aria-pressed",String(item===b));
        m.save();
        m.layoutOverview();
      });
      b.setAttribute("aria-pressed",String(name===(flow.layout||"Default")));
    }
    m.chooser(box,"Default container",flow,m.owner(flow));
    el(box,"p","Cards with an explicit container keep their sign-in.");
    el(box,"h3","Organize");
    function move(whole) {
      box.hidePopover();box.remove();
      bulkMove(anchor,flow,whole);
    }
    if(!flow.unassigned){
      const relocate=action(box,"Move flow to workspace",()=>move(true),"move-flow");
      relocate.disabled=m.spaces.length<2;
      if (relocate.disabled) relocate.title="Create another workspace first";
    }
    const merge=action(box,"Move all cards to flow",()=>move(false),"move-card");
    merge.disabled=!flow.tabs.length || !m.spaces.some(w=>w.flows.some(f=>f!==flow));
    if (merge.disabled) merge.title=flow.tabs.length?"Create another flow first":"This flow is empty";
    if(!flow.unassigned) m.deleteButton(box,flow);
    position(box,anchor,field.picker);
  }
  function appearance(anchor,focus) {
    const box=panel(anchor,"Flows appearance");
    const root=document.getElementById("fly");
    let values=read();
    el(box,"h3","Default layout");
    const modes=el(box,"div",null,"fly-sizes");
    for (const name of layouts) action(modes,name,()=>{values.layout=name;save();});
    el(box,"h3","Preview size");
    const sizesRow=el(box,"div",null,"fly-sizes preview-sizes");
    for (const size of sizes) {
      const button=action(sizesRow,size,()=>{values.size=size;save();});
      if (presets[size]) button.title=presets[size]+" px wide";
    }
    const custom=el(box,"div",null,"custom-preview");
    const slider=el(custom,"input");
    slider.type="range";
    const input=el(custom,"input");
    input.type="number";
    for (const control of [slider,input]) {
      control.min=112;control.max=560;control.step=1;
      control.setAttribute("aria-label","Card width in pixels");
      control.onchange=()=>{
        if (validWidth(control.valueAsNumber)) {values.width=control.valueAsNumber;save();}
        else refresh();
      };
    }
    slider.oninput=()=>{input.value=slider.value;};
    input.onkeydown=e=>{
      if (e.key==="Enter") {e.preventDefault();input.onchange();}
    };
    el(custom,"span","px");
    const dimensions=el(box,"p");
    el(box,"h3","Background");
    const colors={};
    const add=(key,title)=>colors[key]=color(box,key,title,values[key],v=>{values[key]=v;save();});
    add("base","Base color");
    const label=el(box,"label","Gradient overlay");
    const toggle=m.checkbox(label);
    toggle.onchange=()=>{values.gradient=toggle.checked;save();};
    add("start","Upper left");
    add("end","Lower right");
    action(box,"Reset Flows appearance",()=>{values={...defaults};save();},"reset-size");
    function refresh() {
      for (const b of modes.children) b.setAttribute("aria-pressed",String(b.textContent===values.layout));
      toggle.checked=values.gradient;
      for (const b of sizesRow.children) b.setAttribute("aria-pressed",String(b.textContent===values.size));
      custom.hidden=values.size!=="Custom";
      slider.value=input.value=values.width;
      const width=widthOf(values);
      dimensions.textContent=values.layout==="Compact"?width+" px wide · Icons and titles":
        width+" × "+Math.round(width*5/8)+" px · 8∶5 card ratio";
      for (const [key,control] of Object.entries(colors)) {
        control.display(values[key]);
        control.row.hidden=key!=="base" && !values.gradient;
      }
    }
    function save() {
      const resized=root.dataset.size!==values.size || root.dataset.layout!==values.layout ||
        root.style.getPropertyValue("--fly-width")!==widthOf(values)+"px";
      Services.prefs.setStringPref(pref,JSON.stringify(values));
      apply(root,values);
      if (resized) m.layoutOverview();
      refresh();
    }
    refresh();
    position(box,anchor,focus==="layout"?modes.querySelector("[aria-pressed=true]"):focus==="background"?colors.base.picker:focus==="gradient"?toggle:
      sizesRow.querySelector("[aria-pressed=true]"));
  }
  m.flowSettings=flowSettings;
  m.overviewSettings=anchor=>appearance(anchor,"layout");
  m.flyGear=(parent,flow)=>{
    const gear=action(parent,"⚙",()=>flow?flowSettings(gear,flow):appearance(gear),flow?"flow-settings":"overview-settings");
    gear.title=flow?"Flow settings · "+flow.name:"Flows appearance";
    gear.setAttribute("aria-label",gear.title);
    gear.setAttribute("aria-haspopup","dialog");
    return gear;
  };
  m.flyCommands=()=>{
    const items=[];
    for (const [key,title] of [["layout","Flows layout"],["size","Flows card size"],["background","Flows background"],["gradient","Flows gradient"]]) {
      items.push({title,detail:"Flows settings",kind:"Setting",aliases:"overview appearance preview color fly mode",run(){
        m.openOverview();
        const anchor=document.querySelector("#fly .overview-settings");
        if (anchor) appearance(anchor,key);
      }});
    }
    for (const flow of m.flows) items.push({
      title:"Flow settings · "+flow.name,detail:m.activeSpace().name+" / Flows",
      kind:"Setting",aliases:"flow accent color container rename",run(){
        m.openOverview();
        const row=[...document.querySelectorAll("#fly .flow")].find(r=>r.flow===flow);
        if (!row) return;
        row.scrollIntoView({block:"nearest"});
        row.querySelector(".flow-settings").click();
      }
    });
    return items;
  };
})();

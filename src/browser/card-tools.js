(() => {
  const m=window.CardFlows;
  const {el,action,context,popup}=m;
  const shots=()=>ChromeUtils.importESModule("moz-src:///browser/components/screenshots/ScreenshotsUtils.sys.mjs").ScreenshotsUtils;
  m.screenshotRegion=async (browser,full)=>{
    const actor=browser.browsingContext.currentWindowGlobal.getActor("CardInput");
    const rect=await actor.sendQuery("captureBounds",{full});
    const {left,top,right,bottom,devicePixelRatio:dpr}=rect;
    if (![left,top,right,bottom,dpr].every(Number.isFinite) || right<=left || bottom<=top ||
        dpr<0.1 || dpr>32 || Math.max(right-left,bottom-top)*dpr>32767 ||
        (right-left)*(bottom-top)*dpr**2>64000000) throw new Error("Reduce the capture below 64 megapixels and 32,768 pixels per side.");
    return rect;
  };
  m.dimensionForm=(box,tab)=>{
    const size=m.cardDimensions(tab);
    const group=m.group(tab);
    el(box,"h3",group?"Split card dimensions":"Page dimensions");
    const form=el(box,"form");
    const field=(label,min,max,value)=>{
      const input=el(el(form,"label",label),"input");
      input.type="number";input.min=min;input.max=max;input.required=true;input.value=value;
      return input;
    };
    const width=field("Width (px)",group?group.pages.length*220:260,8192,size.width);
    const height=field("Height (px)",100,16384,size.height);
    el(form,"button","Apply").type="submit";
    el(box,"p",group?"Overall split card width and page height in pixels.":"Viewport in CSS pixels at 100% page zoom.");
    form.onsubmit=e=>{
      e.preventDefault();
      // Sleeping and off-screen cards may have no mounted browser panel.
      m.sizeCard(tab,width.valueAsNumber+size.dw,height.valueAsNumber+size.dh);
      box.hidePopover();
    };
    action(box,"Reset to window size",()=>{m.sizeCard(tab);box.hidePopover();},"reset-size");
  };
  m.cardOptions=(tab,anchor)=>{
    const box=popup("page-tools",anchor);
    m.dimensionForm(box,tab);
    const sleep=action(box,"Sleep this page",()=>{
      box.hidePopover();
      m.sleepPage(tab);
    },"sleep-page");
    el(sleep,"small",m.keyLabel("sleep"));
    const flow=m.find(tab);
    el(box,"h3","Page container");
    const details=el(box,"details");
    const summary=el(details,"summary");
    el(summary,"small","Active");
    el(summary,"strong",m.contextName(context(tab))).id="page-context";
    const identities=m.identities();
    const current=context(tab);
    const status=el(details,"p",identities.length?
      "Reopening starts a new session for this page. Save edits first. Page history won’t transfer.":
      "Containers are unavailable in this window.");
    status.setAttribute("role","status");
    const inherited=m.newContext(flow);
    if(identities.length&&(m.explicitContext(tab)||current!==inherited)){
      action(details,"Follow Flow · "+m.contextName(inherited),()=>{
        if(m.reopen(tab,inherited,flow,false))box.hidePopover();
      },"reopen");
    }
    if (identities.length) for (const id of [0,...identities.map(i=>i.userContextId)]) {
      if (id===current) continue;
      const b=action(details,id?"Reopen in "+m.contextName(id):"Reopen without a container",()=>{
        const next=m.reopen(tab,id);
        if (next && context(next)===id) box.hidePopover();
        else status.textContent="Couldn’t reopen this page. Choose a web page or blank card.";
      },"reopen");
      b.dataset.context=id;
      if (id===inherited) el(b,"small","Default");
    }
    details.ontoggle=()=>{if (details.open) details.scrollIntoView({block:"nearest"});};
    el(box,"h3","Screenshot");
    const buttons=el(box,"div",null,"capture-actions");
    const error=el(box,"div",null,"capture-error");
    error.setAttribute("role","status");
    for (const full of [false,true]) action(buttons,full?"Copy full page":"Copy viewport",async e=>{
      const button=e.currentTarget;
      button.disabled=true;
      const browser=tab.linkedBrowser;
      const source=browser.browsingContext.currentWindowGlobal;
      try {
        const rect=await m.screenshotRegion(browser,full);
        if (source!==browser.browsingContext.currentWindowGlobal) throw new Error("Page changed.");
        const canvas=await shots().createCanvas(rect,browser);
        const blob=await canvas.convertToBlob();
        const bytes=await blob.arrayBuffer();
        if (source!==browser.browsingContext.currentWindowGlobal) throw new Error("Page changed.");
        ChromeUtils.importESModule("resource://gre/modules/BrowserUtils.sys.mjs").BrowserUtils.copyImageToClipboard(bytes);
        button.textContent="Copied ✓";
      } catch (err) {error.textContent="Capture failed. "+err.message;}
      finally {button.disabled=false;}
    });
  };
})();

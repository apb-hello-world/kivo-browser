// Both the application menu and the native Help menu dispatch through
// utilityOverlay. Leave Firefox's topic-specific troubleshooting links intact.
(() => {
  const updates=ChromeUtils.importESModule("chrome://browser/content/KivoUpdate.sys.mjs");
  const site="https://kivo-browser.app";
  const email="beta@kivo-browser.app";
  const feedbackAllowed=()=>Services.policies.isAllowed("feedbackCommands");
  const open=url=>window.openTrustedLinkIn(url,"tab");
  const help=window.openHelpLink;
  window.openHelpLink=topic=>topic==="firefox-help"?open(site+"/help"):help(topic);
  window.openSwitchingDevicesPage=()=>open(site+"/help#sync");
  window.openFeedbackPage=()=>{if(feedbackAllowed())show("feedback");};
  window.openAboutDialog=()=>show("about");

  function show(page){
    const existing=document.getElementById("kivo-about");
    if(existing?.open){existing.focus();return;}
    existing?.remove();
    const box=document.createElement("dialog");
    box.id="kivo-about";
    box.setAttribute("aria-label","About Kivo");
    const add=(parent,tag,text,cls)=>{
      const node=document.createElement(tag);
      if(cls)node.className=cls;
      if(text)node.textContent=text;
      parent.append(node);
      return node;
    };
    const button=(parent,label,fn,cls)=>{
      const b=add(parent,"button",label,cls);
      b.onclick=fn;
      return b;
    };
    const link=(parent,label,url)=>button(parent,label,()=>{box.close();open(url);},"ka-link");
    const header=add(box,"header");
    const title=add(header,"div");
    add(title,"h1","Kivo");
    const version=add(title,"p","Reading version…","ka-version");
    const close=button(header,"×",()=>box.close(),"ka-close");
    close.setAttribute("aria-label","Close");
    const content=add(box,"div");
    const footer=add(box,"footer");
    const info=updates.versionInfo();
    info.then(v=>{version.textContent=v.label+"  ·  Build "+v.build;});
    function render(key){
      content.replaceChildren();
      footer.replaceChildren();
      box.dataset.page=key;
      if(key==="about"){
        const row=add(content,"div",null,"ka-update");
        const message=add(row,"p","Checking installation…");
        message.setAttribute("role","status");
        const check=button(row,"Check for updates",async()=>{
          check.disabled=true;
          message.textContent="Checking for updates…";
          const result=await updates.checkForUpdates();
          if(!row.isConnected)return;
          state(result);
        },"ka-action");
        check.disabled=true;
        function state(status){
          const ready=status==="ready";
          message.textContent=({
            ready:"An update is ready.",current:"Kivo is up to date.",
            local:"No new local build is queued.",error:"Couldn’t check for updates. Try again.",
            unavailable:"Update checks require an installed copy of Kivo."
          })[status];
          check.disabled=status==="unavailable";
          if(ready){
            check.textContent="Restart now";
            check.onclick=()=>{box.close();updates.restart();};
          }
        }
        info.then(v=>{
          if(!row.isConnected)return;
          if(!v.available||v.ready)state(v.ready?"ready":"unavailable");
          else {
            message.textContent=v.channel==="local"?"Local updates":v.channel[0].toUpperCase()+v.channel.slice(1)+" updates";
            check.disabled=false;
          }
        });
        const links=add(content,"nav");
        link(links,"Kivo Help",site+"/help");
        if(feedbackAllowed())button(links,"Submit feedback",()=>render("feedback"),"ka-link");
        link(links,"What’s new",site+"/updates");
        for(const [k,label] of [["privacy","Privacy"],["terms","Terms of use"],["license","Licenses"]])
          button(footer,label,()=>render(k),"ka-link");
      }else{
        const panel=add(content,"section");
        if(key==="feedback"){
          add(panel,"h2","Submit feedback");
          add(panel,"p","Tell us what happened and what you expected. Include your Kivo build number and leave out passwords and private information.");
          add(panel,"strong",email);
          const actions=add(panel,"nav");
          button(actions,"Open email draft",()=>{
            const mail=Services.io.newURI("mailto:"+email+"?subject=Kivo%20feedback");
            Cc["@mozilla.org/uriloader/external-protocol-service;1"].getService(Ci.nsIExternalProtocolService)
              .loadURI(mail,Services.scriptSecurityManager.createNullPrincipal({}));
          },"ka-action");
          const copy=button(actions,"Copy address",()=>{
            Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(email);
            copy.textContent="Address copied";
          },"ka-link");
        }else if(key==="privacy"){
          add(panel,"h2","Privacy");
          add(panel,"p","Kivo’s waitlist notice covers invitations and profile activation. For details on syncing data across devices, see the Sync guide.");
          const links=add(panel,"nav");
          link(links,"Waitlist privacy",site+"/privacy");
          link(links,"Kivo Sync",site+"/help#sync");
        }else if(key==="terms"){
          add(panel,"h2","Terms of use");
          add(panel,"p","Kivo’s browser terms haven’t been published yet. For questions about beta access, contact "+email+".");
          link(panel,"Beta access guide",site+"/help#beta");
        }else{
          add(panel,"h2","Licenses");
          add(panel,"p","Kivo uses Mozilla’s Gecko browser engine and other open source components.");
          const links=add(panel,"nav");
          link(links,"Component licenses","about:license");
          link(links,"Kivo source","https://github.com/apb-hello-world/kivo-browser");
        }
        button(footer,"Back to About Kivo",()=>render("about"),"ka-link");
      }
      if(box.open)close.focus();
    }
    box.addEventListener("close",()=>box.remove(),{once:true});
    document.documentElement.append(box);
    render(page);
    box.showModal();
  }
})();

// Runs in the measured browser window. No callback loop or frame recording
// runs while the auxiliary window is closed.
(() => {
  const model=window.CardFlows, deck=gBrowser.tabpanels;
  const directory=PathUtils.join(PathUtils.profileDir,"CardDiagnostics");
  const url="chrome://browser/content/card-diagnostics.xhtml";
  let panel=null, run=null, failed=null, saving=false;
  const round=n=>Math.round(n*100)/100;
  const now=()=>performance.now();
  const hz=()=>{
    const scale=window.devicePixelRatio/window.desktopToDeviceScale;
    const screen=Cc["@mozilla.org/gfx/screenmanager;1"].getService(Ci.nsIScreenManager)
      .screenForRect(window.screenX*scale,window.screenY*scale,window.outerWidth*scale,window.outerHeight*scale);
    return screen.refreshRate>0 ? screen.refreshRate : null;
  };
  function monitor(win) {
    const $=id=>win.document.getElementById(id);
    const show=(id,text)=>{$(id).textContent=text;};
    const plot=$("plot"), ctx=plot.getContext("2d");
    let last=now(), start=last, raf, timer, index, first=true;
    let gaps=[], updates=[], inputs=0, inputTimes=[], layouts=[], history=[], recent=[];
    const activity=()=>document.getElementById("fly")?"Flows":
      deck.parentElement.hasAttribute("panning")?"Dragging":deck.hasAttribute("data-canvas")?"Canvas":"Aligned";
    const zoom=()=>Number(deck.style.getPropertyValue("--canvas-scale"))||1;
    function frame(){
      const t=now();
      gaps.push(round(t-last));
      last=t;
      raf=requestAnimationFrame(frame);
    }
    const events=model.diagnostics={
      input(){inputs++;if (run) inputTimes.push(round(now()-start));},
      move(){updates.push(round(now()-start));},
      layout(ms){layouts.push(round(ms));},
      event(name){
        if (run) run.events.push({ms:round(now()-run.origin),name,zoom:zoom(),live:gBrowser.cardBrowsers?.length??0,
          readyFrames:model.readyFrames()});
      }
    };
    function beginFrames(){
      try {index=window.windowUtils.startFrameTimeRecording();}
      catch {index=null;}
    }
    function sample(final=false,stopping=false){
      const t=now(), duration=t-start;
      let presented=null;
      if (index!=null) {
        try {
          presented=window.windowUtils.stopFrameTimeRecording(index).map(round);
          if (!presented.length) presented=null;
          if (first && presented) {presented.shift();first=false;}
        } catch {}
      }
      if (!final) beginFrames();
      const sample={durationMs:round(duration),activity:activity(),panFrames:model.panFrameCount(),zoom:zoom(),live:gBrowser.cardBrowsers?.length??0,
        width:deck.clientWidth,height:deck.clientHeight,dpr:window.devicePixelRatio,hz:hz(),
        hidden:document.hidden,focused:document.hasFocus(),inputs,updates,layouts,callbackGaps:gaps,presented};
      if (run) run.samples.push({ms:round(start-run.origin),inputTimes,...sample});
      start=t;
      gaps=[];updates=[];layouts=[];inputs=0;inputTimes=[];
      if (final) return;
      recent.push(sample);
      if (recent.length>2) recent.shift();
      const elapsed=recent.reduce((n,s)=>n+s.durationMs,0);
      const rate=field=>Math.round(1000*recent.reduce((n,s)=>n+s[field].length,0)/elapsed);
      const intervals=recent.flatMap(s=>s.presented??[]);
      const callbacks=recent.flatMap(s=>s.callbackGaps);
      const budget=sample.hz?1000/sample.hz:null;
      const peak=Math.max(0,...sample.callbackGaps);
      history.push({t,peak});
      while(history[0].t<t-10000) history.shift();
      const max=Math.max(33.4,...history.map(p=>p.peak));
      ctx.clearRect(0,0,900,170);
      for (const p of history) {
        const h=Math.max(2,165*p.peak/max);
        ctx.fillStyle=p.peak>33.4?"#ff867e":budget && p.peak>1.5*budget?"#f4c376":"#65dcca";
        ctx.fillRect(856-(t-p.t)*.085,170-h,39,h);
      }
      if (budget) {
        ctx.fillStyle="#edf5ff88";
        ctx.fillRect(0,170-165*budget/max,900,2);
      }
      show("budget",budget?sample.hz+" Hz · "+round(budget)+" ms budget":"Refresh rate unavailable");
      show("fps",intervals.length?Math.round(1000*intervals.length/elapsed):"—");
      show("raf",rate("callbackGaps"));
      show("pan",rate("updates"));
      show("mode",sample.activity+"  ·  "+Math.round(100*sample.zoom)+"%  ·  "+sample.live+" panels ("+sample.panFrames+" held)  ·  "+sample.width+" × "+sample.height);
      show("worst","Peak "+Math.max(...history.map(p=>p.peak))+" ms");
      show("counts",(budget?callbacks.filter(x=>x>budget*1.5).length+" gaps above 1.5× budget  ·  ":"")+
        callbacks.filter(x=>x>33.4).length+" above 33 ms  ·  "+rate("layouts")+" layouts/s");
      if (run) {
        const seconds=Math.floor((t-run.origin)/1000);
        show("state","● Recording  "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0"));
        if (!stopping && seconds>=600) stop(false,true);
      }
    }
    function controls(){
      $("record").disabled=saving;
      $("record").toggleAttribute("recording",!!run);
      $("state").toggleAttribute("recording",!!run);
      $("mark").disabled=!run;
      show("record",saving?"Saving…":run?"Stop & save":failed?"Retry save":"Record");
      show("state",run?"● Recording":"Live");
    }
    async function save(data){
      saving=true;
      if (!win.closed) controls();
      try {
        await IOUtils.makeDirectory(directory,{ignoreExisting:true});
        const file="canvas-"+data.started.replace(/[:.]/g,"-")+".json";
        await IOUtils.writeJSON(PathUtils.join(directory,file),data);
        failed=null;
        if (!win.closed) show("notice","Saved "+file);
      } catch(error) {
        failed=data;
        if (!win.closed) show("notice","Save failed. "+error.message);
        console.error("Canvas diagnostic save failed",error);
      } finally {
        saving=false;
        if (panel===win && !win.closed) controls();
      }
    }
    function stop(closing=false,sampled=false){
      if (!run) return;
      events.event("stop");
      if (!sampled) sample(closing,true);
      const data=run;
      run=null;
      data.durationMs=round(now()-data.origin);
      delete data.origin;
      save(data);
    }
    $("record").onclick=()=>{
      if (run) return stop();
      if (failed) return save(failed);
      sample();
      last=start;
      run={version:1,started:new Date().toISOString(),origin:start,events:[],samples:[]};
      events.event("start");
      controls();
      show("notice","Recording locally. Press "+model.keyLabel("mark")+" to mark a hitch.");
      window.focus();
    };
    events.mark=()=>{
      if (!run) return;
      events.event("marker");
      show("notice","Hitch marked at "+round((now()-run.origin)/1000)+" s");
    };
    $("mark").onclick=events.mark;
    $("folder").onclick=async()=>{
      try {
        await IOUtils.makeDirectory(directory,{ignoreExisting:true});
        const folder=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
        folder.initWithPath(directory);
        folder.launch();
      } catch {show("notice",directory);}
    };
    controls();
    beginFrames();
    raf=requestAnimationFrame(frame);
    timer=setInterval(sample,500);
    win.addEventListener("unload",()=>{
      clearInterval(timer);
      cancelAnimationFrame(raf);
      if (run) stop(true);
      else sample(true);
      delete model.diagnostics;
      panel=null;
    },{once:true});
  }
  model.openDiagnostics=()=>{
    if (panel && !panel.closed) return panel.focus();
    const win=panel=window.openDialog(url,"_blank","chrome,dialog=no,resizable,centerscreen,width=530,height=560");
    win.addEventListener("load",()=>monitor(win),{once:true});
  };
  // Temporary playback diagnostic. Only the fixed categories below and
  // bounded primitive values can cross into the local report.
  function spotifyRequest(channel){
    const uri=channel.URI;
    if(!uri.schemeIs("https") || channel.requestMethod==="OPTIONS")return null;
    const host=uri.asciiHost;
    if(/(^|\.)spotify\.com$/.test(host)){
      const path=uri.QueryInterface(Ci.nsIURL).filePath;
      if(/certificate/i.test(path))return "certificate";
      if(/widevine|license/i.test(path))return "license";
      if(/storage-resolve|audio\/files/i.test(path))return "audio";
      if(/playback|player\/|connect-state/i.test(path))return "player";
      return "service";
    }
    if(/^audio[\w-]*\.(scdn\.co|spotifycdn\.com)$/.test(host) ||
       host==="audio-ak-spotify-com.akamaized.net")return "audio";
    return null;
  }
  const mediaTypes=new Set(["play","playing","waiting","waitingforkey","encrypted",
    "stalled","pause","ended","error","abort","emptied","timeupdate"]);
  function captureSpotify(browser,report,update,finish){
    const started=now(),tab=gBrowser.getTabForBrowser(browser);
    const topics=["http-on-stop-request","http-on-failed-opening-request"];
    const active=()=>browser.browsingContext?.currentWindowGlobal;
    const onSpotify=()=>active()?.documentPrincipal?.originNoSuffix==="https://open.spotify.com";
    let stopped=false,actor;
    function record(event){
      if(stopped)return;
      const entry={ms:Math.round(now()-started),...event};
      report.events.push(entry);
      update(entry);
      if(report.events.length>=500)finish();
    }
    function observe(subject,topic){
      try{
        const channel=subject.QueryInterface(Ci.nsIHttpChannel);
        if(!onSpotify() || channel.loadInfo.browsingContext?.top!==browser.browsingContext ||
           channel.loadInfo.loadingPrincipal?.originNoSuffix!=="https://open.spotify.com")return;
        const kind=spotifyRequest(channel);
        if(!kind)return;
        let http=0;
        try{http=channel.responseStatus;}catch{} // No response on transport failure.
        const status=channel.status;
        const outcome=topic==="http-on-failed-opening-request"?"failed":
          status===Cr.NS_BINDING_ABORTED?"canceled":!Components.isSuccessCode(status)?"network":
          http>=400?"rejected":"complete";
        if(kind!=="service" || http>=400)record({kind,http,outcome});
      }catch{} // Channels can lose their context while a page is closing.
    }
    const capture=model.spotifyCapture={
      attach(source,global){
        if(source!==browser || active()!==global)return;
        if(!onSpotify()){finish();return;}
        try{
          actor=global.getActor("CardInput");
          actor.sendAsyncMessage("spotifyWatch",true);
          record({kind:"page"});
        }catch{finish();}
      },
      media(source,global,data){
        if(source!==browser || global!==active() || !onSpotify())return;
        if(["available","cdm-created","api-disabled","cdm-disabled","cdm-not-installed","cdm-not-supported"].includes(data.eme)){
          record({kind:"eme",type:data.eme});
          return;
        }
        if(!mediaTypes.has(data.type))return;
        const valid=n=>Number.isInteger(n)&&n>=0&&n<=4;
        if(!valid(data.ready)||!valid(data.code))return;
        record({kind:"media",type:data.type,ready:data.ready,code:data.code,protected:data.protected===true});
      }
    };
    function sound(e){
      if(e.target===tab && onSpotify() && e.detail.changed.includes("soundplaying"))
        record({kind:"sound",playing:tab.hasAttribute("soundplaying")});
    }
    function closed(e){if(e.target===tab)finish();}
    for(const topic of topics)Services.obs.addObserver(observe,topic);
    gBrowser.tabContainer.addEventListener("TabAttrModified",sound);
    gBrowser.tabContainer.addEventListener("TabClose",closed);
    return {
      start(){capture.attach(browser,active());},
      stop(){
        stopped=true;
        delete model.spotifyCapture;
        report.durationMs=Math.round(now()-started);
        for(const topic of topics)Services.obs.removeObserver(observe,topic);
        gBrowser.tabContainer.removeEventListener("TabAttrModified",sound);
        gBrowser.tabContainer.removeEventListener("TabClose",closed);
        try{actor?.sendAsyncMessage("spotifyWatch",false);}catch{}
      }
    };
  }
  let musicWindow;
  model.openSpotifyDiagnostics=()=>{
    if(musicWindow&&!musicWindow.closed)return musicWindow.focus();
    const win=musicWindow=window.openDialog(url,"_blank","chrome,dialog=no,resizable,centerscreen,width=530,height=570");
    win.addEventListener("load",()=>spotifyPanel(win),{once:true});
  };
  function spotifyPanel(win){
    const $=id=>win.document.getElementById("music-"+id);
    const show=(id,value)=>{$(id).textContent=value;};
    win.document.title="Kivo · Spotify diagnostics";
    win.document.getElementById("performance-panel").hidden=true;
    win.document.getElementById("spotify-panel").hidden=false;
    const {PrivateBrowsingUtils}=ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
    let report,capture,timer;
    function update(e){
      const increment=id=>show(id,Number($(id).textContent)+1);
      if(e.kind==="license")increment("licenses");
      if(["failed","network","rejected"].includes(e.outcome))increment("http");
      if(e.type==="error")increment("errors");
      const label=e.type??(e.kind==="sound"?(e.playing?"audio started":"audio stopped"):e.kind);
      const line=(e.ms/1000).toFixed(1)+"s  "+label+(e.outcome?" "+(e.http||"")+" "+e.outcome:"");
      const log=$("events");
      log.textContent=log.textContent.split("\n").slice(-24).concat(line).join("\n").trim();
      log.scrollTop=log.scrollHeight;
    }
    function stop(){
      if(!capture)return;
      clearInterval(timer);
      capture.stop();
      capture=null;
      show("state","Stopped");
      show("record","Save report");
      show("info","Recording stopped. Save the report or discard it.");
    }
    function reset(){
      stop();
      report=null;
      $("discard").disabled=true;
      show("state","Ready");
      show("record","Start recording");
      show("info","Select the Spotify card in Kivo, then start recording.");
    }
    $("discard").onclick=()=>{
      reset();
      for(const id of ["licenses","http","errors"])show(id,0);
      show("events","Recording discarded.");
    };
    $("folder").onclick=()=>{
      const folder=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      folder.initWithPath(directory);
      folder.launch();
    };
    $("record").onclick=async()=>{
      if(report){
        stop();
        $("record").disabled=$("discard").disabled=true;
        try{
          const file="spotify-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";
          await IOUtils.makeDirectory(directory,{ignoreExisting:true});
          await IOUtils.writeJSON(PathUtils.join(directory,file),report,{noOverwrite:true});
          if(win.closed)return;
          reset();
          $("folder").disabled=false;
          show("notice","Saved locally in CardDiagnostics · "+file);
        }catch{
          if(win.closed)return;
          show("notice","Could not save this report. You can retry.");
          $("discard").disabled=false;
        }finally{if(!win.closed)$("record").disabled=false;}
        return;
      }
      const browser=gBrowser.selectedBrowser;
      if(PrivateBrowsingUtils.isWindowPrivate(window) ||
         browser.contentPrincipal?.originNoSuffix!=="https://open.spotify.com"){
        show("info","Select open.spotify.com in a regular Kivo window, then try again.");
        return;
      }
      for(const id of ["licenses","http","errors"])show(id,0);
      show("events","");
      show("state","Recording · 120s");
      show("record","Stop & save");
      show("info","Play a track in the selected card. Wait for the issue, then return here.");
      show("notice","Recording this Spotify card only. No audio, URLs, track names, or credentials.");
      $("discard").disabled=false;
      $("folder").disabled=true;
      report={version:1,platform:Services.appinfo.OS,build:Services.appinfo.appBuildID,events:[]};
      capture=captureSpotify(browser,report,update,stop);
      const end=now()+120000;
      timer=setInterval(()=>{
        const remaining=Math.ceil((end-now())/1000);
        if(remaining<=0)stop();
        else show("state","Recording · "+remaining+"s");
      },1000);
      capture.start();
    };
    win.addEventListener("unload",()=>{stop();musicWindow=null;},{once:true});
  }
  window.addEventListener("unload",()=>musicWindow?.close(),{once:true});
  window.addEventListener("keydown",e=>{
    const binding=model.shortcut(e);
    if (binding!=="diagnostics" && !(run && binding==="mark")) return;
    e.preventDefault();e.stopPropagation();
    if (!e.repeat) {
      if (binding==="diagnostics") model.openDiagnostics();
      else model.diagnostics.mark();
    }
  },true);
  window.addEventListener("unload",()=>panel?.close(),{once:true});
  // Opt in for one launch without writing a preference to the saved profile.
  if (Services.env.get("CARDBROWSER_DIAGNOSTICS")==="1") {
    Services.env.set("CARDBROWSER_DIAGNOSTICS","");
    setTimeout(model.openDiagnostics,700);
  }
})();

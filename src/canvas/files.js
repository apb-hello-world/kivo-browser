// File cards share the canvas item geometry and link index, never the file bytes.
(() => {
  const m=window.CardFlows,{el,action,canvasItems:items}=m;
  const {currentInputBrowser}=ChromeUtils.importESModule("chrome://browser/content/CardInputParent.sys.mjs");
  const root=PathUtils.join(PathUtils.profileDir,"kivo-files");
  const deck=gBrowser.tabpanels, limit=128*1024*1024;
  const types=new Map(Object.entries({
    jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",
    avif:"image/avif",bmp:"image/bmp",svg:"image/svg+xml",pdf:"application/pdf",mp4:"video/mp4",webm:"video/webm",
    ogv:"video/ogg",mp3:"audio/mpeg",ogg:"audio/ogg",wav:"audio/wav",m4a:"audio/mp4",flac:"audio/flac"
  }));
  const ext=a=>a.name.split(".").at(-1).toLowerCase();
  const mime=a=>types.get(ext(a))||"application/octet-stream";
  const kind=a=>mime(a)==="application/pdf"?"pdf":mime(a).split("/")[0];
  function validateHash(hash){
    if(typeof hash!=="string" || !/^[0-9a-f]{64}$/.test(hash)) throw Error("Invalid file identifier");
  }
  function path(hash,preview=false){
    validateHash(hash);
    return PathUtils.join(root,hash+(preview?".thumb.png":".bin"));
  }
  const size=bytes=>bytes<1024?bytes+" B":bytes<1048576?Math.ceil(bytes/1024)+" KB":(bytes/1048576).toFixed(1)+" MB";
  function unique(state){
    const assets=new Map();
    for(const {asset} of state.notes){
      if(!asset)continue;
      validateAsset(asset);
      if(assets.has(asset.hash) && assets.get(asset.hash).size!==asset.size)
        throw Error("Conflicting attachment sizes");
      assets.set(asset.hash,asset);
    }
    return [...assets.values()];
  }
  const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
  async function store(bytes,expected){
    if(bytes.length>limit) throw Error("Files can be up to 128 MB each.");
    const hash=await digest(bytes);
    if(expected && expected!==hash) throw Error("File verification failed");
    await IOUtils.makeDirectory(root,{ignoreExisting:true});
    // Keep real PDF bytes in one copy with the suffix Firefox's viewer needs.
    const dest=path(hash)+(new TextDecoder().decode(bytes.subarray(0,5))==="%PDF-"?".pdf":"");
    await m.database.storeAttachment(hash,async()=>{
      if(!await IOUtils.exists(dest) || await IOUtils.computeHexDigest(dest,"sha256")!==hash){
        await IOUtils.write(dest,bytes,{tmpPath:dest+"."+crypto.randomUUID(),flush:true});
        thumbnails.delete(hash);
      }
    });
    return hash;
  }
  function validateAsset(a){
    if(!Number.isSafeInteger(a.size) || a.size<0 || a.size>limit) throw Error("Invalid file size.");
    validateHash(a.hash);
  }
  async function verifyBytes(a,bytes){
    if(bytes.length!==a.size || await digest(bytes)!==a.hash) throw Error("File missing or damaged.");
  }
  async function read(a){
    validateAsset(a);
    const p=path(a.hash);
    // One extra byte detects an oversized copy without buffering the entire file.
    const bytes=await IOUtils.read(await IOUtils.exists(p)?p:p+".pdf",{maxBytes:a.size+1});
    await verifyBytes(a,bytes);
    return bytes;
  }
  // Periodic Cloud checks can validate a local copy without loading the
  // whole attachment into a JS buffer. Missing or damaged files need repair.
  async function verifiedLocal(a){
    const p=path(a.hash);
    try{
      const file=await IOUtils.exists(p)?p:p+".pdf";
      return (await IOUtils.stat(file)).size===a.size &&
        await IOUtils.computeHexDigest(file,"sha256")===a.hash;
    }catch{return false;}
  }
  async function usage(){
    if(!await IOUtils.exists(root)) return "No files stored";
    let count=0,total=0;
    for(const p of await IOUtils.getChildren(root)){
      if(p.endsWith(".bin") || p.endsWith(".bin.pdf")) count++;
      total+=(await IOUtils.stat(p)).size;
    }
    return count+" unique file"+(count===1?"":"s")+" · "+size(total)+" including previews";
  }
  function report(error){
    console.error("Kivo files",error);
    Services.prompt.alert(window,"Kivo files",error.message||"Could not access this file.");
  }
  const safe=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(report);
  function localURI(p){
    const f=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    f.initWithPath(p);
    return Services.io.newFileURI(f).spec;
  }
  // Object URLs only go into image/media elements and are released on removal.
  const live=new Map();
  function releaseSource(node){
    node.pause?.();
    node.removeAttribute("src");
    node.load?.();
  }
  const cleanup=new MutationObserver(records=>{
    if(!records.some(r=>r.removedNodes.length))return;
    for(const [node,url] of live) if(!node.isConnected){
      URL.revokeObjectURL(url);live.delete(node);
      releaseSource(node);
    }
    if(!live.size) cleanup.disconnect();
  });
  async function media(node,a){
    const file=await File.createFromFileName(path(a.hash));
    if(!node.isConnected) return;
    const url=URL.createObjectURL(file.slice(0,file.size,mime(a)));
    if(!live.size) cleanup.observe(document.documentElement,{subtree:true,childList:true});
    live.set(node,url);node.src=url;
  }
  const thumbnails=new Map();
  // A restored workspace can request every missing poster in the same frame.
  // Only fresh image/video decodes need slots. PDF already has its own queue.
  const waitingForDecoder=[];
  let freeDecoders=3;
  function rasterBitmap(a,blob){
    // Keep SVGs in Gecko's image mode. Fall back to that path for raster
    // formats the bitmap decoder cannot open on this platform.
    if(kind(a)!=="image" || ext(a)==="svg")return null;
    return createImageBitmap(blob).catch(()=>null);
  }
  async function thumbnail(a,decoded){
    const dest=path(a.hash,true);
    if(await IOUtils.exists(dest)) return localURI(dest);
    const type=kind(a);
    if(!["image","video","pdf"].includes(type)) return null;
    const needsDecoder=type!=="pdf" && !decoded;
    if(needsDecoder){
      if(freeDecoders)freeDecoders--;
      else await new Promise(resolve=>waitingForDecoder.push(resolve));
    }
    let source=decoded,url,dispose;
    try {
      if(type==="pdf"){
        const frame=await pdfFrame(a);
        dispose=()=>frame.remove();
        source=await frame.browsingContext.currentWindowGlobal.drawSnapshot(new DOMRect(0,40,640,800),1,"white");
      } else if(!source) {
        const file=await File.createFromFileName(path(a.hash));
        const blob=file.slice(0,file.size,mime(a));
        source=await rasterBitmap(a,blob);
        if(!source){
          source=document.createElement(type==="image"?"img":"video");
          url=URL.createObjectURL(blob);
          await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>reject(Error("Preview timeout")),8000);
            source[type==="image"?"onload":"onloadeddata"]=()=>{clearTimeout(timer);resolve();};
            source.onerror=()=>{clearTimeout(timer);reject(Error("Unsupported preview"));};
            source.muted=true;source.src=url;
          });
        }
      }
      const w=source.naturalWidth||source.videoWidth||source.width,h=source.naturalHeight||source.videoHeight||source.height;
      if(!w||!h) return null;
      const scale=Math.min(1,768/Math.max(w,h)),canvas=el(document.createDocumentFragment(),"canvas");
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      canvas.getContext("2d").drawImage(source,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      await IOUtils.write(dest,new Uint8Array(await blob.arrayBuffer()),{tmpPath:dest+"."+crypto.randomUUID()});
      return localURI(dest);
    } finally {
      if(needsDecoder){
        const resume=waitingForDecoder.shift();
        if(resume)resume();
        else freeDecoders++;
      }
      if(url){
        releaseSource(source);
        URL.revokeObjectURL(url);
      }
      if(!decoded)source?.close?.();
      dispose?.();
    }
  }
  let pdfQueue=Promise.resolve();
  function preview(a,decoded=null){
    if(!thumbnails.has(a.hash)){
      const job=(kind(a)==="pdf"?pdfQueue.then(()=>thumbnail(a)):thumbnail(a,decoded)).catch(()=>null);
      if(kind(a)==="pdf") pdfQueue=job;
      thumbnails.set(a.hash,job);
      job.then(v=>{if(!v && thumbnails.get(a.hash)===job) thumbnails.delete(a.hash);});
    }
    return thumbnails.get(a.hash);
  }
  async function imageRatio(asset,bytes){
    const blob=new Blob([bytes],{type:mime(asset)});
    const bitmap=await rasterBitmap(asset,blob);
    if(bitmap){
      // Pass the sizing decode to the poster job. The importer owns this
      // bitmap even when the job finds a cached preview or fails.
      const ratio=bitmap.width/bitmap.height;
      preview(asset,bitmap).then(()=>bitmap.close());
      return ratio;
    }
    return withImage(blob,img=>img.naturalWidth/img.naturalHeight).catch(()=>null);
  }
  // Keep vector files in Gecko's non-interactive image decoder.
  async function withImage(blob,consume){
    const img=new Image();
    const url=URL.createObjectURL(blob);
    try{
      img.src=url;
      await img.decode();
      if(!img.naturalWidth || !img.naturalHeight)throw Error("Image dimensions unavailable.");
      return await consume(img);
    }finally{
      URL.revokeObjectURL(url);
      releaseSource(img);
    }
  }
  // Keep PDF parsing in Firefox's content viewer, outside browser chrome.
  async function pdfFrame(a,parent=null){
    const pdf=path(a.hash)+".pdf";
    if(!await IOUtils.exists(pdf)) throw Error("PDF preview unavailable. Save a copy to open the original.");
    if(parent && !parent.isConnected) return;
    const frame=(parent?.ownerDocument||document).createXULElement("browser");
    frame.setAttribute("type","content");frame.setAttribute("remote","true");
    frame.setAttribute("remoteType","file");frame.setAttribute("disablehistory","true");
    frame.style.cssText=parent?"width:76vw;height:76vh":"position:fixed;left:-10000px;top:0;width:640px;height:840px;pointer-events:none";
    (parent||document.documentElement).append(frame);
    try{
      const uri=Services.io.newURI(localURI(pdf)+"#page=1&zoom=page-fit");
      frame.loadURI(uri,{triggeringPrincipal:Services.scriptSecurityManager.createContentPrincipal(uri,{})});
      if(!parent) await new Promise(resolve=>setTimeout(resolve,1500));
      return frame;
    } catch(e){frame.remove();throw e;}
  }
  function vector(box,d){
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    const line=document.createElementNS(svg.namespaceURI,"path");
    line.setAttribute("d",d);
    svg.append(line);box.append(svg);
  }
  function icon(parent,a){
    const box=el(parent,"span",null,"file-symbol");
    vector(box,"M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h4");
    el(box,"small",ext(a).slice(0,6).toUpperCase());
    el(box,"span",size(a.size),"file-size");
    return box;
  }
  function picture(parent,a,fullResolution=false){
    const symbol=icon(parent,a);
    if(kind(a)==="application" || kind(a)==="audio") return;
    const img=el(parent,"img");img.alt=a.name;img.draggable=false;img.hidden=true;
    img.onload=()=>{img.hidden=false;symbol.remove();};
    const failed=()=>{img.previewFailed=true;};
    img.onerror=failed;
    // Let Gecko paint the original vector at canvas resolution in image mode.
    // Never insert SVG markup into the browser UI. Keep the icon on decode failure.
    if(fullResolution && mime(a)==="image/svg+xml"){
      media(img,a).catch(failed);
      return;
    }
    preview(a).then(src=>{
      if(!src)failed();
      else if(img.isConnected)img.src=src;
    });
  }
  function embed(button,n){
    button.classList.add("file-embed");
    picture(button,n.asset);
  }
  function link(n,target){
    const page=!!target.localName;
    const type=page?"card":"note",id=page?m.identity(target):target.id;
    if(n===target || items.links(n).has(type+":"+id)) return;
    n.body+=items.reference(type,id,page?target.label:m.noteTitle(target))+"\n";
    items.save();
  }
  function attach(n){
    const box=document.createElement("dialog");
    box.className="file-dialog file-links";document.documentElement.append(box);
    box.onclose=()=>box.remove();
    const head=el(box,"header");
    el(head,"strong","Connections");action(head,"Done",()=>box.close());
    const list=el(box,"section");
    for(const target of [...items.local().filter(x=>!x.archived && x!==n),...items.cards().filter(t=>m.owner(m.find(t))===m.activeSpace())]){
      const page=!!target.localName,id=page?m.identity(target):target.id;
      const key=(page?"card:":"note:")+id;
      const row=el(list,"div"),name=page?target.label:m.noteTitle(target);
      const label=action(row,name,()=>{box.close();page?m.jumpCard(target):m.jumpNote(target);});
      label.title=name;
      const toggle=action(row,"",()=>{
        if(items.links(n).has(key)){
          n.body=n.body.split("\n").filter(line=>!line.endsWith("(kivo:"+key+")")).join("\n");
          items.save();
        } else link(n,target);
        render();
      });
      const render=()=>toggle.textContent=items.links(n).has(key)?"Unlink":"Link";
      render();
    }
    box.showModal();
  }

  function picker(save,images){
    const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext,save?"Save a copy":images?"Add images":"Add files",
      save?Ci.nsIFilePicker.modeSave:Ci.nsIFilePicker.modeOpenMultiple);
    if(save) fp.defaultString=save.name.replace(/[\\/:*?"<>|\x00-\x1f]/g,"_");
    fp.appendFilters(images?Ci.nsIFilePicker.filterImages:Ci.nsIFilePicker.filterAll);
    return fp;
  }
  const show=fp=>new Promise(resolve=>fp.open(code=>resolve(code!==Ci.nsIFilePicker.returnCancel)));
  const saveCopy=safe(async n=>{
    const fp=picker(n.asset);
    if(!await show(fp))return;
    const path=fp.file.path;
    await IOUtils.write(path,await read(n.asset),{tmpPath:path+"."+crypto.randomUUID()});
    m.library.notifySavedCopy(path);
  });
  // BrowserUtils expects PNG bytes. Render the verified original, never the
  // canvas thumbnail or a screenshot containing the card frame.
  async function clipboardPNG(asset){
    const blob=new Blob([await read(asset)],{type:mime(asset)});
    return withImage(blob,async img=>{
      const {naturalWidth:w,naturalHeight:h}=img;
      if(w*h>32*1024*1024 || Math.max(w,h)>16384)
        throw Error("This image is too large to copy. Use Save a copy instead.");
      const canvas=document.createElement("canvas");
      canvas.width=w;canvas.height=h;
      canvas.getContext("2d").drawImage(img,0,0,w,h);
      const png=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      if(!png)throw Error("Could not copy this image. Try Save a copy instead.");
      return png.arrayBuffer();
    });
  }
  const copyImage=safe(async n=>{
    const bytes=await clipboardPNG(n.asset);
    const {BrowserUtils}=ChromeUtils.importESModule("resource://gre/modules/BrowserUtils.sys.mjs");
    BrowserUtils.copyImageToClipboard(bytes);
  });
  const canCopyImage=n=>!!n?.asset && kind(n.asset)==="image";
  const playable=a=>kind(a)==="video" || ext(a)==="gif";
  function pauseCanvas(){
    for(const node of document.querySelectorAll("#canvas-notes :is(audio,video,img.file-player)")){
      node.oncanplay=null;
      if(node.pause) node.pause();
      else {
        node.dataset.paused="";
        node.pauseAnimation?.();
      }
    }
  }
  const clock=seconds=>Math.floor(seconds/60)+":"+String(Math.floor(seconds%60)).padStart(2,"0");
  async function player(body,a,start){
    const gif=ext(a)==="gif";
    const node=el(body,gif?"img":"video",null,"file-player");
    const bar=el(body,"div",null,"playback");
    bar.setAttribute("role","group");
    bar.setAttribute("aria-label",gif?"GIF playback":"Video playback");
    for(const event of ["pointerdown","click","dblclick"]) bar.addEventListener(event,e=>e.stopPropagation());
    const play=action(bar,"Play",()=>{});
    const failed=()=>{
      if(body.isConnected) bar.textContent="Playback unavailable. Try Save a copy.";
    };
    node.onerror=failed;
    if(gif){
      play.disabled=true;
      node.onload=()=>{
        const image=node.getRequest(Ci.nsIImageLoadingContent.CURRENT_REQUEST)?.image;
        if(!image?.animated){bar.remove();return;}
        const setPlaying=on=>{
          image.animationMode=on?Ci.imgIContainer.kNormalAnimMode:Ci.imgIContainer.kDontAnimMode;
          play.textContent=on?"Pause":"Play";
        };
        play.disabled=false;
        play.onclick=()=>setPlaying(image.animationMode===Ci.imgIContainer.kDontAnimMode);
        action(bar,"Restart",()=>{setPlaying(true);image.resetAnimation();});
        node.pauseAnimation=()=>setPlaying(false);
        setPlaying(!node.hasAttribute("data-paused"));
      };
    } else {
      const toggle=()=>node.paused?node.play().catch(()=>{if(node.error)failed();}):node.pause();
      play.onclick=toggle;
      node.onclick=toggle;
      node.onplay=()=>{play.textContent="Pause";};
      node.onpause=node.onended=()=>{play.textContent="Play";};
      const slider=(label,value,update)=>{
        const s=el(bar,"input");
        s.type="range";s.min=0;s.max=1;s.step=.01;s.value=value;
        s.title=label;s.setAttribute("aria-label",label);
        s.oninput=()=>update(s.valueAsNumber);
        return s;
      };
      const seek=slider("Seek",0,v=>node.currentTime=v);
      seek.disabled=true;
      const time=el(bar,"output","0:00");
      const refresh=()=>{
        if(!Number.isFinite(node.duration)) return;
        seek.disabled=false;seek.max=node.duration;seek.value=node.currentTime;
        time.textContent=clock(node.currentTime)+" / "+clock(node.duration);
        seek.setAttribute("aria-valuetext",time.textContent);
      };
      node.ontimeupdate=node.ondurationchange=refresh;
      const sound=action(bar,"Mute",()=>{
        if(!node.volume){node.volume=1;node.muted=false;}else node.muted=!node.muted;
      });
      const volume=slider("Volume",1,v=>{node.volume=v;node.muted=false;});
      node.onvolumechange=()=>{
        sound.textContent=node.muted || !node.volume?"Unmute":"Mute";
        volume.value=node.muted?0:node.volume;
      };
      const loop=action(bar,"Loop",()=>{
        node.loop=!node.loop;
        loop.setAttribute("aria-pressed",String(node.loop));
      });
      loop.setAttribute("aria-pressed","false");
      if(start) node.oncanplay=()=>{node.oncanplay=null;if(node.paused) toggle();};
    }
    await media(node,a);
  }
  const open=safe(async (n,start=false)=>{
    const a=n.asset,type=kind(a);
    for(const video of document.querySelectorAll(".canvas-file video")) video.pause();
    const dialog=el(document.documentElement,"dialog",null,"file-dialog");
    items.styleItem(dialog,n);
    dialog.onclose=()=>dialog.remove();
    const head=el(dialog,"header");
    el(head,"strong",n.title);el(head,"small",size(a.size));
    action(head,"Save a copy…",()=>saveCopy(n));
    action(head,"Close",()=>dialog.close());
    const body=el(dialog,"section");
    const back=items.pointing("note:"+n.id);
    if(back.length){
      const footer=el(dialog,"footer");
      el(footer,"strong","Backlinks");
      for(const other of back) action(footer,m.noteTitle(other),()=>{dialog.close();m.jumpNote(other);});
    }
    dialog.showModal();
    if(playable(a)) await player(body,a,start);
    else if(type==="pdf") await pdfFrame(a,body);
    else if(type==="application"){
      icon(body,a);
      el(body,"p","Save a copy to open this file in another app.");
    } else {
      const node=el(body,type==="image"?"img":type);
      if(type!=="image") node.controls=true;
      node.onerror=()=>{if(node.isConnected) el(body,"p","Preview unavailable. Save a copy to open it.");};
      await media(node,a);
    }
  });
  function toggleFrame(n){
    n.frameless=!n.frameless;
    n.h=n.asset.ratio?Math.round(n.w/n.asset.ratio)+(n.frameless?0:44):n.h+(n.frameless?-44:44);
    items.save();
  }
  const frameLabel=n=>n.frameless?"Show frame":"Hide frame";
  function fileInfo(n) {
    const a=n.asset, type=kind(a);
    const dialog=el(document.documentElement,"dialog",null,"file-dialog file-info");
    items.styleItem(dialog,n);
    dialog.onclose=()=>dialog.remove();
    const head=el(dialog,"header");
    el(head,"strong","File info");
    action(head,"Close",()=>dialog.close());
    const fields=el(dialog,"dl");
    function field(key,value){
      el(fields,"dt",key);
      return el(fields,"dd",value);
    }
    field("Name",a.name);
    field("Type",mime(a));
    field("Size",size(a.size)+" ("+a.size.toLocaleString()+" bytes)");
    field("Flow",items.itemFlow(n)?.name||"Unassigned");
    const check=field("Local copy","Checking…");
    verifiedLocal(a).then(ok=>{check.textContent=ok?"Verified":"Missing or damaged";});
    if(type==="video"||type==="audio"||type==="image"){
      const probe=el(dialog,type==="image"?"img":type);
      probe.hidden=true;
      probe.preload="metadata";
      probe[type==="image"?"onload":"onloadedmetadata"]=()=>{
        if(type!=="audio") field("Dimensions",(probe.videoWidth||probe.naturalWidth)+" × "+(probe.videoHeight||probe.naturalHeight));
        if(Number.isFinite(probe.duration))field("Duration",clock(probe.duration));
      };
      probe.onerror=()=>field("Preview","Unavailable");
      media(probe,a).catch(()=>field("Preview","Unavailable"));
    }
    field("SHA-256",a.hash);
    dialog.showModal();
  }
  function commands(n){
    const actions=[["Open preview",()=>open(n)],["File info",()=>fileInfo(n)],["Open in new Float window",()=>m.floatItem(n)],["Focus on canvas",()=>m.jumpNote(n)],
      ...(canCopyImage(n)?[["Copy image",()=>copyImage(n)]]:[]),
      ["Save a copy…",()=>saveCopy(n)],["Connections…",()=>attach(n)],["Move to flow…",()=>items.chooseFlow(n)]];
    if(["image","video"].includes(kind(n.asset))) actions.push([frameLabel(n),()=>toggleFrame(n)]);
    actions.push(["Move to Trash",()=>items.trash(n)]);
    return actions;
  }
  function menu(n,anchor){
    const box=m.popup("kivo-file-menu",anchor,"auto",{end:true});
    items.styleItem(box,n);
    box.setAttribute("aria-label","File actions");
    el(box,"strong",n.title).title=n.title;
    for(const [name,run] of commands(n)) action(box,name,()=>{
      box.hidePopover();
      if(!items.all().includes(n))return;
      if(name==="Move to flow…"||name==="Connections…")m.switchSpace(items.space(n));
      run();
    });
  }
  function tile(node,n){
    node.classList.add("canvas-file");
    const a=n.asset,type=kind(a);
    node.dataset.kind=type;
    const bar=el(node,"header");
    const label=el(bar,"strong",n.title);
    el(bar,"small",size(a.size),"file-size");
    const {hash,name,size:bytes}=a;
    node.refreshFile=()=>{
      if(n.asset?.hash!==hash || n.asset.name!==name || n.asset.size!==bytes)return false;
      // Retry an unavailable attachment after a repair or a later Sync.
      if(body.querySelector("img")?.previewFailed || body.loadFailed)return false;
      if(label.textContent!==n.title){
        label.textContent=n.title;
        node.title=m.noteTitle(n);
      }
      if(node.hasAttribute("data-plain")!==!!n.frameless)node.updateFrame?.();
      return true;
    };
    if(type==="video"||type==="image"){
      const frame=action(bar,"",()=>toggleFrame(n),"file-frame-toggle");
      node.updateFrame=()=>{
        node.toggleAttribute("data-plain",!!n.frameless);
        frame.title=frameLabel(n);frame.setAttribute("aria-label",frame.title);
        frame.replaceChildren();
        vector(frame,"M3 9V4H8 M16 4H21V9 M21 15V20H16 M8 20H3V15"+(n.frameless?"":" M3 3L21 21"));
      };
      node.updateFrame();
    }
    const more=action(bar,"•••",()=>menu(n,more));more.title="File actions";
    const body=el(node,"div",null,"file-content");
    picture(body,a,true);
    if(type==="video" || type==="image"){
      // Older video cards have only the generic file dimensions. Use the
      // decoded thumbnail once and retain the user's chosen width.
      body.querySelector("img").addEventListener("load",({target})=>{
        if(!node.isConnected || !target.naturalHeight || m.movingNote) return;
        const ratio=n.asset?.ratio || target.naturalWidth/target.naturalHeight;
        const height=Math.round(n.w/ratio)+(n.frameless?0:44);
        if(n.asset?.hash===hash && (!n.asset.ratio || height!==n.h)){
          n.asset.ratio=ratio;n.h=height;items.save();
        }
      },{once:true});
    }
    if(playable(a)){
      const label=type==="video"?"Play video":"Play GIF";
      const button=action(body,"",safe(async()=>{
        body.replaceChildren();
        node.dataset.playing="";
        node.toggleAttribute("data-gif",ext(a)==="gif");
        m.redrawBoard();
        await player(body,a,true);
      }),"file-play");
      vector(button,"M7 4L21 12L7 20Z");
      button.title=label;button.setAttribute("aria-label",label);
    }
    if(type==="audio"){
      const audio=el(body,"audio");audio.controls=true;audio.preload="none";
      media(audio,a).catch(error=>{body.loadFailed=true;console.error(error);});
    }
    if(type==="application" || type==="audio") el(body,"small",size(a.size));
    node.ondblclick=e=>{if(!e.target.closest("button,audio,.note-grip,.playback,.file-player")) open(n);};
  }
  const position=e=>{
    const v=m.camera(),r=deck.getBoundingClientRect();
    return {x:v.x+((e?.clientX??(r.x+r.width/2))-r.x)/v.zoom,y:v.y+((e?.clientY??(r.y+r.height/2))-r.y)/v.zoom};
  };
  async function add(files,point=null,source=null,destination=null){
    if(!m.storageReady || m.storageError) throw Error("Workspace storage is unavailable.");
    const space=m.activeSpace(),flow=m.current();
    const added=[],errors=[],ratios=new Map();
    for(const file of files){
      try{
        if(file.size>limit) throw Error("Maximum file size is 128 MB.");
        const bytes=new Uint8Array(await file.arrayBuffer());
        const asset={name:file.name,size:bytes.length,hash:await store(bytes)};
        let w=384,h=264;
        if(kind(asset)==="image"){
          if(!ratios.has(asset.hash))ratios.set(asset.hash,await imageRatio(asset,bytes));
          const ratio=ratios.get(asset.hash);
          if(ratio){
            asset.ratio=ratio;
            w=Math.max(160,Math.min(512,Math.round(448*asset.ratio)));
            h=Math.round(w/asset.ratio)+44;
          }
        }
        const body=source?items.reference("card",m.identity(source),source.label)+"\n":"";
        added.push({id:crypto.randomUUID(),title:asset.name,body,asset,space:space.id,flow:destination?.unassigned?null:destination?.id??null,w,h});
      }catch(e){errors.push(file.name+" — "+e.message);}
    }
    if(!m.spaces.includes(space)) throw Error("The destination workspace was closed.");
    if(destination && !space.flows.includes(destination)) throw Error("The destination flow was closed.");
    if(added.length){
      const origin=point||position(),width=Math.max(...added.map(n=>n.w))+32;
      const cols=Math.ceil(Math.sqrt(added.length)),boxes=[...m.board(),...m.noteBoxes()];
      let y=Math.round(origin.y-(point?0:added[0].h/2)),bottom=y;
      for(const [i,n] of added.entries()){
        if(i && i%cols===0) y=bottom+32;
      n.x=Math.round(origin.x-(point?0:added[0].w/2)+(i%cols)*width);n.y=y;
        let hit;
        while((hit=boxes.find(b=>b.x<n.x+n.w && b.x+b.w>n.x && b.y<n.y+n.h && b.y+b.h>n.y))) n.y=hit.y+hit.h+32;
        bottom=Math.max(bottom,n.y+n.h);
        boxes.push(n);items.all().push(n);
      }
      items.save();
      if(m.activeSpace()===space){
        if(added.length>1){
          if(!m.find(gBrowser.selectedTab) && flow.tabs.length) gBrowser.selectedTab=flow.tabs[0];
          m.fitItems(added);
        } else if(!point || m.camera().zoom===1 || nudge(added[0],origin)) m.jumpNote(added[0]);
      }
    }
    if(errors.length) throw Error(errors.join("\n"));
    return added;
  }
  function nudge(n,p){return (n.y-p.y)*m.camera().zoom>deck.clientHeight/2;}
  const pick=safe(async(images=false,point=null,source=null,destination=null)=>{
    const fp=picker(null,images);
    if(!await show(fp)) return;
    const files=[];
    for(const f of fp.files) files.push(await File.createFromFileName(f.QueryInterface(Ci.nsIFile).path));
    await add(files,point,source,destination);
  });
  let query="";
  function sidebar(parent,owners=[m.activeSpace()]){
    const top=el(parent,"div",null,"files-tools");
    const filter=el(top,"input");filter.type="search";filter.placeholder="Search files";filter.value=query;
    action(top,"+ Add",()=>{if(owners.length===1)m.switchSpace(owners[0]);pick();});
    const list=el(parent,"div",null,"file-list");
    function render(){
      list.replaceChildren();
      const all=items.all().filter(n=>owners.includes(items.space(n)) && !n.archived && n.asset && n.title.toLowerCase().includes(query.toLowerCase()));
      for(const owner of owners)for(const f of owner.flows){
        const files=all.filter(n=>items.itemFlow(n)===f);
        if(!files.length) continue;
        const group=items.groupHeading(list,f,files.length,owners.length>1?owner:null);
        for(const n of files){
          const row=el(group,"div",null,"file-row");row.libraryItem=n;
          const jump=action(row,"",()=>m.jumpNote(n));
          const thumb=el(jump,"span",null,"file-thumb");picture(thumb,n.asset);
          const text=el(jump,"span");el(text,"strong",n.title).title=n.title;
          const count=items.links(n).size+items.pointing("note:"+n.id).length;
          el(text,"small",size(n.asset.size)+(count?" · "+count+" linked":""));
          const more=action(row,"•••",()=>menu(n,more));more.title="File actions";
        }
      }
      if(!all.length) el(list,"p",query?"No matching files":"Drop files onto the canvas or use Add. Kivo keeps a copy in this profile.","note-empty");
    }
    filter.oninput=()=>{query=filter.value;render();};
    render();
  }

  const importImage=safe(async(actor,targetIdentifier,tab,point=null)=>{
    const source=actor?.manager;
    const space=m.activeSpace();
    const current=()=>tab && !tab.closing && tab.linkedBrowser &&
      currentInputBrowser(source)===tab.linkedBrowser && gBrowser.getTabForBrowser(tab.linkedBrowser)===tab &&
      space===m.activeSpace();
    if (!current()) return;
    const bytes=await actor.sendQuery("Kivo:Image",{targetIdentifier});
    if (!current()) return;
    if(!bytes) throw Error("This image could not be copied.");
    await add([new File([bytes],"Web image "+Date.now()+".png")],point,tab);
  });
  let dragged=null;
  function imageDrag(browser,manager,targetIdentifier){
    if(targetIdentifier) dragged={browser,manager,targetIdentifier};
    else if(dragged?.manager===manager) dragged=null;
  }
  // Only offer a local page for a native, browser-readable file.
  // Never interpret a dragged URL, HTML string or managed blob as a path.
  function canBrowse(file){
    return !!file.mozFullPath && (types.has(ext(file))||["htm","html","txt","xhtml"].includes(ext(file)));
  }
  function openLocalPages(files,point,flow){
    const urls=files.map(file=>{
      if(!canBrowse(file))throw Error("The original file is unavailable.");
      const native=Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      native.initWithPath(file.mozFullPath);
      if(!native.isFile()||native.leafName!==file.name)throw Error("The original file is unavailable.");
      return Services.io.newFileURI(native).spec;
    });
    const before=m.board(),occupied=before.concat(m.noteBoxes(),m.cardGroups.frames);
    m.freezeLayout(before);
    const opened=[];
    m.keepView(()=>{
      for(const url of urls){
        const tab=gBrowser.addTab(url,{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal(),
          userContextId:m.newContext(flow),eventDetail:{kivoFlow:flow.id},inBackground:true});
        if(m.find(tab)!==flow)m.insert(tab,flow);
        opened.push(tab);
      }
    });
    const boxes=m.board().filter(b=>opened.includes(b.t));
    for(const b of boxes){
      b.x=Math.round(point.x);b.y=Math.round(point.y);
      let hit;
      while((hit=occupied.find(o=>b.x<o.x+o.w&&b.x+b.w>o.x&&b.y<o.y+o.h&&b.y+b.h>o.y)))b.y=hit.y+hit.h+32;
      m.placeResizedCard(b);occupied.push(b);
    }
    m.save();m.redrawBoard();
    if(boxes.length>1)m.fitItems(boxes);
  }
  async function dropped(files,point){
    if(!files.length)return;
    const browse=files.every(canBrowse);
    const text=files.length===1&&["txt","md","markdown"].includes(ext(files[0]))&&files[0].size<=1024*1024;
    if(!browse&&!text)return add(files,point);
    const space=m.activeSpace(),flow=m.current();
    const dialog=el(document.documentElement,"dialog",null,"file-choice");
    dialog.setAttribute("aria-label","Add to canvas");
    el(dialog,"strong",files.length===1?files[0].name:files.length+" files");
    el(dialog,"p","How would you like to add "+(files.length===1?"this file":"these files")+"?");
    function option(id,title,description){
      const button=action(dialog,title,()=>dialog.close(id));
      button.dataset.kind=id;el(button,"small",description);
    }
    option("file",files.length===1?"Save as file card":"Save as file cards","Keep a copy in Kivo, available with Sync.");
    if(browse)option("web",files.length===1?"Open as web card":"Open as web cards","Open the original on this device. Only open files you trust.");
    if(text)option("note","Import as note","Edit a copy of the text in Kivo.");
    action(dialog,"Cancel",()=>dialog.close(),"cancel");
    const result=await new Promise(resolve=>{
      dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue);};
      dialog.showModal();
    });
    if(!result||space!==m.activeSpace()||!m.flows.includes(flow))return;
    if(result==="web")return openLocalPages(files,point,flow);
    if(result==="note"){
      const body=await files[0].text();
      if(space===m.activeSpace()&&m.flows.includes(flow))m.newNote(point,null,flow,{copy:{
        title:files[0].name.replace(/\.[^.]+$/,""),body,space:space.id,flow:flow.unassigned?null:flow.id}});
      return;
    }
    return add(files,point,null,flow);
  }
  function drop(e){
    if(!e.isTrusted || !e.dataTransfer ||
       !deck.parentElement.contains(e.target) || e.target.closest("browser,input,textarea,#fly,dialog")) return;
    const source=e.dataTransfer.sourceTopWindowContext?.browsingContext?.top?.embedderElement;
    const image=dragged && source===dragged.browser ? dragged : null;
    if(!image && !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();e.stopImmediatePropagation();e.dataTransfer.dropEffect="copy";
    if(e.type!=="drop") return;
    dragged=null;
    if(image){
      const tab=gBrowser.getTabForBrowser(image.browser);
      if(tab && currentInputBrowser(image.manager)===image.browser)
        importImage(image.manager.getActor("ContextMenu"),image.targetIdentifier,tab,position(e));
    } else safe(dropped)(Array.from(e.dataTransfer.files),position(e));
  }
  for(const event of ["dragover","drop"]) window.addEventListener(event,drop,true);
  window.addEventListener("keydown",e=>{
    const primary=Services.appinfo.OS==="Darwin"?e.metaKey&&!e.ctrlKey:e.ctrlKey&&!e.metaKey;
    if(!e.isTrusted || !primary || e.altKey || e.shiftKey || e.code!=="KeyV" ||
      e.defaultPrevented || e.isComposing || e.repeat || m.library?.expanded ||
      document.querySelector("dialog[open],#fly,:popover-open,input:focus,textarea:focus") ||
      document.activeElement?.isContentEditable || !deck.matches("[data-cards]:not([data-page-view])") ||
      !deck.parentElement.matches(":hover") || deck.querySelector("browser:hover")) return;
    const trans=Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
    trans.init(null);trans.addDataFlavor("image/png");
    const result={};
    try{
      Services.clipboard.getData(trans,Ci.nsIClipboard.kGlobalClipboard,window.browsingContext.currentWindowContext);
      trans.getTransferData("image/png",result);
    }catch{return;}
    if(!result.value) return;
    e.preventDefault();e.stopImmediatePropagation();
    safe(async()=>{
      const stream=Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
      stream.setInputStream(result.value.QueryInterface(Ci.nsIInputStream));
      const length=stream.available();
      if(length>limit) throw Error("Image exceeds 128 MB.");
      const bytes=new ArrayBuffer(length);stream.readArrayBuffer(length,bytes);
      await add([new File([bytes],"Clipboard "+new Date().toISOString().slice(0,19).replaceAll(":","-")+".png")]);
    })();
  },true);
  const entry=document.createXULElement("menuitem");
  entry.setAttribute("label","Save image to canvas");
  window.addEventListener("popupshowing",e=>{
    if(e.target.id!=="contentAreaContextMenu") return;
    if(!entry.isConnected) document.getElementById("context-saveimage")?.after(entry);
    const ctx=window.gContextMenu;
    entry.hidden=!ctx?.onImage || !ctx.onCompletedImage;
    if(entry.hidden){entry.oncommand=null;return;}
    const tab=gBrowser.getTabForBrowser(ctx.browser),actor=ctx.actor,targetIdentifier=ctx.targetIdentifier;
    entry.oncommand=()=>importImage(actor,targetIdentifier,tab);
  });
  m.files={kind,mime,size,pdfFrame,saveCopy,dropped,picture,pauseCanvas,imageDrag,add,link,pick,open,commands,tile,sidebar,embed,read,validateAsset,verifyBytes,verifiedLocal,store,usage,unique,preview,limit,canCopyImage,copyImage};
})();

// Native input can go directly to a remote frame without a chrome DOM event.
export class CardInputChild extends JSWindowActorChild {
  // Observe native events only during a user-requested diagnostic. Never
  // inspect the encrypted event payload, page scripts, or media source.
  watchSpotify(enabled){
    this.stopSpotify?.();
    if(!enabled || this.browsingContext!==this.browsingContext.top ||
       this.document.nodePrincipal.originNoSuffix!=="https://open.spotify.com")return;
    const win=this.contentWindow;
    const controller=new win.AbortController();
    const options={capture:true,signal:controller.signal,mozSystemGroup:true};
    let lastProgress=-Infinity;
    const report=e=>{
      const player=e.target;
      if(!e.isTrusted || !(player instanceof win.HTMLMediaElement))return;
      if(e.type==="timeupdate"){
        if(e.timeStamp-lastProgress<2000)return;
        lastProgress=e.timeStamp;
      }
      this.sendAsyncMessage("spotifyMedia",{
        type:e.type,ready:player.readyState,code:player.error?.code??0,
        protected:!!player.mediaKeys
      });
    };
    for(const type of ["play","playing","waiting","waitingforkey","encrypted","stalled",
                       "pause","ended","error","abort","emptied","timeupdate"]){
      win.addEventListener(type,report,options);
    }
    const keys=(subject,topic,data)=>{
      if(subject!==win)return;
      const {status}=JSON.parse(data);
      if(["available","cdm-created","api-disabled","cdm-disabled","cdm-not-installed","cdm-not-supported"].includes(status))
        this.sendAsyncMessage("spotifyMedia",{eme:status});
    };
    Services.obs.addObserver(keys,"mediakeys-request");
    this.stopSpotify=()=>{
      Services.obs.removeObserver(keys,"mediakeys-request");
      controller.abort();
      this.stopSpotify=null;
    };
    win.addEventListener("pagehide",this.stopSpotify,options);
  }
  didDestroy(){this.stopSpotify?.();}
  receiveMessage({name,data}) {
    if(name==="spotifyWatch"){this.watchSpotify(data===true);return;}
    if(name==="KivoPage"){
      const {pageQuery}=ChromeUtils.importESModule("chrome://browser/content/KivoPage.sys.mjs");
      return pageQuery(this,data);
    }
    if (name==="peekMode") {this.peek=data;return;}
    if (name!=="captureBounds") return undefined;
    const w=this.contentWindow;
    const left=data.full?w.scrollMinX:w.scrollX;
    const top=data.full?w.scrollMinY:w.scrollY;
    const right=(data.full?w.scrollMaxX:left)+w.innerWidth;
    const bottom=(data.full?w.scrollMaxY:top)+w.innerHeight;
    return {left,top,right,bottom,devicePixelRatio:w.devicePixelRatio};
  }
  handleEvent(e) {
    if (e.type==="dragstart" || e.type==="dragend") {
      if (!e.isTrusted) return;
      let targetIdentifier=null;
      if (e.type==="dragstart" && !e.defaultPrevented) {
        const img=e.composedTarget?.closest?.("img") ||
          this.document.elementFromPoint(e.clientX,e.clientY)?.closest("img");
        if (img?.naturalWidth) {
          const {ContentDOMReference}=ChromeUtils.importESModule("resource://gre/modules/ContentDOMReference.sys.mjs");
          targetIdentifier=ContentDOMReference.get(img);
        }
      }
      this.sendAsyncMessage("imageDrag",{targetIdentifier});
      return;
    }
    if (e.type==="click") {
      if (!this.peek || this.browsingContext!==this.browsingContext.top || !e.isTrusted || e.defaultPrevented || !e.cancelable || e.button ||
          e.ctrlKey || e.metaKey || e.altKey || this.document.fullscreenElement ||
          (!e.shiftKey && !this.peek.external) || (e.shiftKey && !this.peek.shift)) return;
      const a=e.composedTarget?.closest?.("a[href]");
      if (!a || a.localName!=="a" || typeof a.href!=="string" ||
          a.hasAttribute("download") || a.hasAttribute("ping") || a.isContentEditable ||
          !["","_self","_blank"].includes((a.target||"").toLowerCase()) ||
          this.document.sandboxFlagsAsString!=null ||
          !/^https?:/i.test(this.document.documentURI) || !/^https?:/i.test(a.href)) return;
      const dest=Services.io.newURI(a.href);
      if (!e.shiftKey && !this.document.nodePrincipal.isThirdPartyURI(dest)) return;
      const actor=this.manager.getActor("ClickHandler");
      actor.kivoClick=e;
      try { actor.handleClickEvent(e); }
      finally { delete actor.kivoClick; }
      return;
    }
    if (e.type==="pageshow" && this.browsingContext===this.browsingContext.top) this.sendAsyncMessage("peekReady",{});
    if (e.type==="scrollend") {
      if (e.isTrusted) this.sendAsyncMessage("scrolled",{});
      return;
    }
    if (e.type==="pageshow" || e.type==="pointerover") {
      if (!this.listening) {
        this.contentWindow.addEventListener("wheel",this,{capture:true,passive:false});
        this.listening=true;
      }
      return;
    }
    if (!e.isTrusted || e.metaKey || this.document.fullscreenElement) return;
    if(e.type==="wheel" && !e.altKey && !e.shiftKey && e.deltaMode===0){
      if(!this.lastPageWheel || e.timeStamp-this.lastPageWheel>75){
        this.lastPageWheel=e.timeStamp;
        this.sendAsyncMessage("pageWheel",{});
      }
      return;
    }
    const middle=e.type==="pointerdown" && e.button===1 && !e.shiftKey;
    if(!middle && e.altKey===e.shiftKey)return;
    if(e.ctrlKey && !(e.altKey && (Services.appinfo.OS==="Darwin" || (e.type==="wheel" && e.deltaMode===0))))return;
    if (e.type==="wheel") {
      const {deltaMode,deltaX,deltaY,screenX,screenY,altKey,shiftKey}=e;
      if (!(deltaX || deltaY)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.sendAsyncMessage("wheel",{ctrlKey:e.ctrlKey,deltaMode,deltaX,deltaY,screenX,screenY,altKey,shiftKey});
      return;
    }
    if ((!middle && (!e.altKey || e.button)) || !e.isPrimary || e.pointerType!=="mouse") return;
    const win=this.contentWindow;
    this.stop?.();
    const controller=new win.AbortController();
    const listen=(type,fn)=>win.addEventListener(type,fn,{capture:true,signal:controller.signal});
    const {pointerId,screenX,screenY}=e;
    let moved=false, ended=false;
    const block=event=>{event.preventDefault(); event.stopImmediatePropagation();};
    // Alt starts native link/text selection on mouse down, before the first
    // pointermove. Cancel that default without cancelling pointerdown or click.
    listen("mousedown",event=>{
      if (middle || event.button===0 && !event.target.closest?.("input,textarea,select,button,[contenteditable]"))
        event.preventDefault();
    });
    listen("selectstart",block);
    listen("dragstart",block);
    listen("mousemove",event=>{if (moved && !ended) block(event);});
    this.sendAsyncMessage("press",{});
    const finish=()=>{
      if (ended) return;
      ended=true;
      this.sendAsyncMessage("release",{});
      // The compatibility click follows pointerup in the same event turn.
      if (moved) win.setTimeout(()=>controller.abort(),0);
      else controller.abort();
    };
    this.stop=()=>{finish();controller.abort();};
    listen("pointermove",event=>{
      if (ended || event.pointerId!==pointerId) return;
      if (!(event.buttons&(middle?4:1))) return finish();
      const dx=event.screenX-screenX, dy=event.screenY-screenY;
      if (!moved) {
        if (Math.max(Math.abs(dx),Math.abs(dy))<3) return;
        this.document.documentElement.setPointerCapture(pointerId);
      }
      block(event);
      this.sendAsyncMessage("pan",{dx,dy,start:!moved});
      moved=true;
    });
    listen("auxclick",event=>{if(middle && moved) block(event);});
    listen("click",event=>{if(moved && event.pointerId===pointerId) block(event);});
    for (const type of ["pointercancel","pointerup","lostpointercapture"]) {
      listen(type,event=>{
        if (event.pointerId===pointerId &&
            (type!=="lostpointercapture" || event.target===this.document.documentElement)) finish();
      });
    }
    listen("pagehide",finish);
    listen("blur",event=>{if(event.target===win) finish();});
  }
}

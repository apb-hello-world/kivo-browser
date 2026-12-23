// Registered once per Firefox process for browser content frames.
let registered=false;
export function registerCardInput() {
  if (registered) return;
  ChromeUtils.registerWindowActor("CardInput", {
    parent:{esModuleURI:"chrome://browser/content/CardInputParent.sys.mjs"},
    child:{
      esModuleURI:"chrome://browser/content/CardInputChild.sys.mjs",
      events:{dragstart:{capture:true,mozSystemGroup:true},dragend:{capture:true,mozSystemGroup:true},
        click:{mozSystemGroup:true,capture:true},pageshow:{capture:true},pointerover:{capture:true},scrollend:{capture:true},wheel:{capture:true,passive:false},pointerdown:{capture:true}}
    },
    safeForUntrustedWebProcess:true,
    allFrames:true, messageManagerGroups:["browsers"]
  });
  registered=true;
}

// isActiveInTab also checks the frame's ancestors and the back/forward cache.
// A browser element can outlive several documents or move between windows.
export function currentInputBrowser(global) {
  if (!global?.isActiveInTab) return null;
  const top=global.browsingContext.top;
  const browser=top.embedderElement;
  return browser?.isConnected && browser.browsingContext===top ? browser : null;
}

export class CardInputParent extends JSWindowActorParent {
  didDestroy() {
    const model=this.inputOwner?.deref();
    model?.cancelPageInput?.(this.manager);
    model?.files?.imageDrag(null,this.manager,null);
  }

  receiveMessage({name,data}) {
    const browser=currentInputBrowser(this.manager);
    const model=browser?.ownerDocument?.defaultView?.CardFlows;
    if (!model || !data || typeof data!=="object") return;
    if(name==="spotifyMedia"){
      if(this.browsingContext===this.browsingContext.top)
        model.spotifyCapture?.media(browser,this.manager,data);
      return;
    }
    if (name==="imageDrag") {
      const target=data.targetIdentifier;
      if (target!==null && (target?.browsingContextId!==this.browsingContext.id ||
          !Number.isFinite(target.id))) return;
      if (target) this.inputOwner=new WeakRef(model);
      model.files?.imageDrag(browser,this.manager,target);
      return;
    }
    if (name==="peekReady" && this.browsingContext===this.browsingContext.top) {
      model.spotifyCapture?.attach(browser,this.manager);
      model.syncPeek?.(browser,true);
      return;
    }
    if (!model.pageInput) return;
    const coordinate=x=>Number.isFinite(x) && Math.abs(x)<1e6;
    if (name==="press" || name==="release" || name==="scrolled" || name==="pageWheel") {
      if (name==="press") this.inputOwner=new WeakRef(model);
      model.pageInput(browser,name,{},this.manager);
    } else if (name==="pan") {
      const {dx,dy,start}=data;
      if (coordinate(dx) && coordinate(dy) && typeof start==="boolean")
        model.pageInput(browser,name,{dx,dy,start},this.manager);
    } else if (name==="wheel") {
      const {screenX,screenY,deltaX,deltaY,deltaMode,altKey,shiftKey}=data;
      if (![screenX,screenY,deltaX,deltaY].every(coordinate) ||
          ![0,1,2].includes(deltaMode) || typeof altKey!=="boolean" ||
          typeof shiftKey!=="boolean" || altKey===shiftKey) return;
      model.pageInput(browser,name,{screenX,screenY,deltaX,deltaY,deltaMode,altKey,shiftKey,ctrlKey:data.ctrlKey===true});
    }
  }
}

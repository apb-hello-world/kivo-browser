// Registered once per Firefox process, only by the prototype UI.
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

export class CardInputParent extends JSWindowActorParent {
  receiveMessage({name,data}) {
    const browser=this.browsingContext.top.embedderElement;
    const model=browser?.ownerDocument?.defaultView?.CardFlows;
    if (!model || !data) return;
    if (name==="imageDrag") {
      model.files?.imageDrag(browser,this.manager,data.targetIdentifier);
      return;
    }
    if (name==="peekReady" && this.browsingContext===this.browsingContext.top) {
      model.syncPeek?.(browser,true);
      return;
    }
    const coordinate=x=>Number.isFinite(x) && Math.abs(x)<1e6;
    if (name==="press" || name==="release" || name==="scrolled" || name==="pageWheel") {
      model.pageInput(browser,name,{});
    } else if (name==="pan") {
      const {dx,dy,start}=data;
      if (coordinate(dx) && coordinate(dy) && typeof start==="boolean")
        model.pageInput(browser,name,{dx,dy,start});
    } else if (name==="wheel") {
      const {screenX,screenY,deltaX,deltaY,deltaMode,altKey,shiftKey}=data;
      if (![screenX,screenY,deltaX,deltaY].every(coordinate) ||
          ![0,1,2].includes(deltaMode) || typeof altKey!=="boolean" ||
          typeof shiftKey!=="boolean" || altKey===shiftKey) return;
      model.pageInput(browser,name,{screenX,screenY,deltaX,deltaY,deltaMode,altKey,shiftKey,ctrlKey:data.ctrlKey===true});
    }
  }
}

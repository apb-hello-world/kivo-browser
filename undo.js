// Window-local actions only. Each inverse must check its own preconditions.
// No global Ctrl+Z binding: editors and web pages own their undo stacks.
(()=>{
  const m=window.CardFlows,{el,action}=m;
  const stack=el(gBrowser.tabpanels.parentElement,"div",null,"kivo-undos");
  stack.setAttribute("aria-label","Recent actions");
  stack.setAttribute("role","region");

  // Shared with sidebar notifications. A new batch item restarts the clock
  // without replacing the buttons under the pointer or moving keyboard focus.
  m.noticeTimer=(row,duration,expire)=>{
    let remaining,start,timeout,bar;
    function pause(){
      if(!timeout)return;
      clearTimeout(timeout);timeout=null;
      remaining=Math.max(0,remaining-(performance.now()-start));
      bar.style.animationPlayState="paused";
    }
    function resume(){
      if(timeout||!bar||row.matches(":hover,:focus-within"))return;
      start=performance.now();
      bar.style.animationPlayState="running";
      timeout=setTimeout(expire,remaining);
    }
    function stop(){
      pause();bar?.remove();bar=null;
    }
    function restart(){
      stop();
      remaining=duration;
      bar=el(row,"i",null,"kivo-countdown");
      bar.style.animationDuration=duration+"ms";
      bar.style.animationPlayState="paused";
      resume();
    }
    row.addEventListener("mouseenter",pause);
    row.addEventListener("mouseleave",resume);
    row.addEventListener("focusin",pause);
    row.addEventListener("focusout",()=>queueMicrotask(resume));
    restart();
    return {restart,stop};
  };
  const batches=new Map();
  function create(key){
    const row=el(stack,"div",null,"kivo-undo");
    const message=el(row,"span");
    message.setAttribute("role","status");
    const batch={row,message,items:[]};
    const detach=()=>{batch.timer.stop();batches.delete(key);};
    const dismiss=()=>{detach();row.remove();};
    const undo=action(row,"Undo",async()=>{
      if(undo.disabled)return;
      detach();
      undo.disabled=close.disabled=true;
      message.textContent="Restoring…";
      const skipped=[];
      for(const item of batch.items.reverse()){
        try{
          if(!await item.restore())skipped.push(item.name+" — changed or unavailable");
        }catch{
          skipped.push(item.name+" — restore failed");
        }
      }
      if(!skipped.length){row.remove();return;}
      const restored=batch.items.length-skipped.length;
      message.textContent=restored+" restored · "+skipped.length+" skipped";
      undo.remove();
      close.disabled=false;
      const review=action(row,"Review",()=>{
        const box=el(document.documentElement,"dialog",null,"kivo-undo-review");
        el(box,"h2","Items skipped during Undo");
        const list=el(box,"ul");
        for(const name of skipped)el(list,"li",name);
        action(box,"Done",()=>box.close());
        box.onclose=()=>box.remove();
        box.showModal();
      });
      row.insertBefore(review,close);
    },"kivo-undo-action");
    const close=action(row,"×",()=>{
      if(batches.get(key)===batch)dismiss();else row.remove();
    },"kivo-undo-dismiss");
    close.setAttribute("aria-label","Dismiss");
    batch.timer=m.noticeTimer(row,8000,dismiss);
    batches.set(key,batch);
    return batch;
  }
  m.offerUndo=(key,describe,items)=>{
    if(!items.length||window.closed)return;
    const current=batches.get(key);
    const batch=current||create(key);
    batch.items.push(...items);
    batch.message.textContent=describe(batch.items.length);
    if(batch.row!==stack.lastElementChild&&!batch.row.matches(":focus-within,:hover"))stack.append(batch.row);
    if(current)batch.timer.restart();
    stack.scrollTop=stack.scrollHeight;
  };
})();

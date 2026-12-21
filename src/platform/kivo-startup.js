// The workspace can render before its pages finish loading. Never wait for
// network activity, a sleeping tab or a background window to become visible.
(() => {
  const cover=document.getElementById("kivo-startup");
  if (!cover) return;
  cover.setAttribute("active","true");
  let frame, finished=false;
  const timeout=setTimeout(()=>finish(false),8000);
  function finish(fade) {
    if (finished) return;
    finished=true;
    clearTimeout(timeout);
    cancelAnimationFrame(frame);
    if (!fade || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cover.remove();
      return;
    }
    cover.style.pointerEvents="none";
    const remove=()=>cover.remove();
    cover.animate([{opacity:1},{opacity:0}],{duration:140,easing:"ease-out"}).finished.then(remove,remove);
  }
  function check() {
    const m=window.CardFlows;
    if (m?.storageError) return finish(false);
    if (m?.ready && (!m.startStorage || m.storageReady) &&
        (document.getElementById("fly") || document.querySelector("#tabbrowser-tabpanels[data-cards]"))) {
      // Let the restored deck and sidebar finish their scheduled layout.
      frame=requestAnimationFrame(()=>finish(true));
    } else {
      frame=requestAnimationFrame(check);
    }
  }
  frame=requestAnimationFrame(check);
})();

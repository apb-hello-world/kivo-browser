// Keep card dismissal separate from Firefox's window and multi-tab commands.
(() => {
  const m=window.CardFlows;
  const pref="cardbrowser.confirmClose";
  const dialog=m.el(document.documentElement,"dialog");
  dialog.id="close-card";
  dialog.setAttribute("aria-labelledby","close-question");
  dialog.setAttribute("aria-describedby","close-target close-context");
  m.el(dialog,"h2","Are you sure you want to close this card?").id="close-question";
  const title=m.el(dialog,"strong");
  title.id="close-target";
  const context=m.el(dialog,"p");
  context.id="close-context";
  const label=m.el(dialog,"label");
  const skip=m.el(label,"input");
  skip.type="checkbox";
  label.append("Do not show this again");
  const actions=m.el(dialog,"footer");
  let target=null;
  const cancel=m.action(actions,"Cancel",dismiss);
  cancel.autofocus=true;
  const confirm=m.action(actions,"Close card",()=>{
    const tab=target;
    const remember=skip.checked;
    dismiss();
    if (valid(tab)) remove(tab,remember);
  });
  confirm.id="close-card-confirm";
  function valid(tab) {
    return tab?.isConnected && !tab.closing && m.find(tab);
  }
  function dismiss() {
    target=null;
    if (dialog.open) dialog.close();
  }
  dialog.addEventListener("cancel",()=>{target=null;});
  gBrowser.tabContainer.addEventListener("TabClose",e=>{
    if (e.target===target) dismiss();
  });
  function remove(tab,remember=false) {
    // Firefox still asks pages about unsaved work. Only remember the opt-out
    // if the requested tab actually closed.
    // Return from a focused child without moving a user's overview or a
    // zoomed-out canvas when they close something under the pointer.
    const parent=tab===gBrowser.selectedTab && !document.getElementById("fly") &&
      m.camera().zoom===1 && !m.group(tab) && m.graph().parent.get(tab);
    m.keepView(()=>gBrowser.removeTab(tab,{animate:false,closeWindowWithLastTab:false}),parent || null);
    if (tab.isConnected && !tab.closing) return;
    if (remember) Services.prefs.setBoolPref(pref,false);
  }
  m.requestClose=tab=>{
    if (!valid(tab) || dialog.open) return;
    const pinned=m.isPinned(tab);
    if (!pinned && !Services.prefs.getBoolPref(pref,true)) return remove(tab);
    const group=m.group(tab);
    dialog.querySelector("h2").textContent=group?"Close this page in the split?":
      pinned?"Close this pinned card?":"Are you sure you want to close this card?";
    label.hidden=pinned;
    target=tab;
    const uri=tab.linkedBrowser.currentURI;
    title.textContent=tab.label||"New card";
    let detail=m.find(tab).name;
    if (group) {
      const others=group.pages.length-1;
      detail=others===1 ? "The other page will stay open" : "The other "+others+" pages will stay together";
      if (pinned) detail+=" and pinned";
      detail+=".";
    }
    context.textContent=[detail,
      ["http","https"].includes(uri.scheme)?uri.displayHostPort:null].filter(Boolean).join(" · ");
    confirm.textContent=group?"Close page":"Close card";
    skip.checked=false;
    dialog.showModal();
    cancel.focus();
  };
  m.pageCloseButton=(row,tab,popover=null)=>{
    const close=m.action(row,"",()=>{
      if (popover?.matches(":popover-open")) popover.hidePopover();
      m.requestClose(tab);
    },"page-close");
    close.title=(m.group(tab)?"Close page":"Close card")+" · "+(tab.label||"New card");
    close.setAttribute("aria-label",close.title);
    return close;
  };
  function hovered() {
    if (!m.ready || dialog.open || !m.canCloseHovered() || m.dragging() ||
        document.querySelector(".card-popup:popover-open,#card-options:popover-open,#urlbar-container:focus-within")) return;
    m.requestClose(m.hoveredCard());
  }
  window.addEventListener("keydown",e=>{
    const binding=m.shortcut(e);
    if (binding==="close") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !e.isComposing) hovered();
    } else if (!dialog.open && (binding==="create" || binding==="undo")) {
      // Keep Firefox's default command route for its own reserved keys.
      if (binding==="create" && m.keyLabel("create")==="Ctrl+T" ||
          binding==="undo" && m.keyLabel("undo")==="Ctrl+Shift+T") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && m.ready) {
        if (binding==="create") m.newCard(m.current());
        else undo(false);
      }
    } else if (dialog.open) {
      // Let the dialog handle Tab, Enter, Space and Escape without invoking
      // the canvas or overview keyboard handlers underneath it.
      e.stopImmediatePropagation();
    }
  },true);
  function undo(onlyTab) {
    const {SessionWindowUI}=ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionWindowUI.sys.mjs");
    m.keepView(()=>onlyTab?
      SessionWindowUI.undoCloseTab(window):SessionWindowUI.restoreLastClosedTabOrWindowOrSession(window));
  }
  // Firefox reserves key_close and can dispatch the XUL command directly.
  window.addEventListener("command",e=>{
    if (m.ready && ["History:UndoCloseTab","History:RestoreLastClosedTabOrWindowOrSession"].includes(e.target.id)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (dialog.open) return;
      undo(e.target.id==="History:UndoCloseTab");
      return;
    }
    if (e.target.id!=="cmd_close") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.sourceEvent?.target?.id==="key_close") hovered();
    else if (m.ready) m.requestClose(gBrowser.selectedTab);
  },true);
})();

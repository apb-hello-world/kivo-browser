// One index drives the local search and Ctrl+K. A result focuses its
// actual control so opening a result never toggles a preference.
(() => {
  const m=window.CardFlows;
  m.setupSettingsSearch=({menu,pages,nav,switchTo,pick,keys,commands})=>{
    const input=m.el(menu,"input");
    input.type="search";
    input.id="settings-search";
    input.placeholder="Search settings";
    input.autocomplete="off";
    input.setAttribute("aria-label","Search settings");
    const hint=m.el(menu,"div",null,"match-hint");
    hint.setAttribute("role","status");
    const matches=m.el(menu,"div",null,"match-controls");
    matches.append(hint);
    const prev=m.action(matches,"↑",()=>select(index-1),"match-prev");
    const next=m.action(matches,"↓",()=>select(index+1),"match-next");
    for (const [b,title] of [[prev,"Previous result"],[next,"Next result"]]) {
      b.title=title;
      b.setAttribute("aria-label",title);
    }
    matches.hidden=true;
    nav.before(input,matches);
    const entries=[];
    const q=s=>menu.querySelector(s);
    function register(title,tab,target,aliases="",scope) {
      const row=target.closest(".setting-line,.dialog-field,label,#sleep-delay")||target;
      entries.push({title,tab,target,row,aliases,scope});
    }
    if(pages.MCP)register("MCP connections","MCP",q("#mcp-create"),"agent permissions codex tools");
    const delay=q("#sleep-delay");
    register("Sleep inactive cards after","General",delay,"timer minutes automatic idle memory timeout");
    register("Website sleep exceptions","General",q("#sleep-exceptions summary"),"never sleep site domain host keep awake");
    for (const tab of ["General","Canvas","Sidebar",...(pages.Backups?["Backups","Sync"]:[])]) {
      const section=pages[tab].section;
      if(tab==="Sync"){
        const box=section.querySelector(".sync-box");
        box.tabIndex=-1;
        register("Account and security",tab,box,"kivo cloud devices sign in password recovery codes authenticator two-factor authentication 2fa server administration sessions security activity snapshot");
        register("Encrypted folder sync",tab,box,"remember this device automatic unlock passphrase pause resume disconnect forget profiles activity");
      }
      for (const label of section.querySelectorAll("label")) {
        register(label.querySelector("select")?label.firstChild.textContent:label.textContent,tab,label.control||label.querySelector("input,select"),({
          "default-card-flow":"workspace routing external links new tab destination",
          "external-float":"external links windows browser",
          "keep-pinned-awake":"sleep inactive pins automatic memory",
          "gray-sleeping-icons":"sleep inactive pinned tabs gray grey colour color favicons",
          "confirm-close-cards":"warning prompt confirmation delete",
          "snap-cards":"snap align panning",
          "zoom-to-flows":"minimum zoom scroll wheel navigation"
        })[(label.control||label.querySelector("input,select"))?.id]||"");
      }
      for (const line of section.querySelectorAll(".nav-choice")) {
        register(line.getAttribute("aria-label"),tab,line,"navigation "+line.textContent.replace(/\s+/g," "));
      }
      for (const b of section.querySelectorAll(":scope > button")) register(b.textContent,tab,b,"");
    }
    for (const level of ["Defaults","Workspace","Flow"]) {
      const prefix=level==="Defaults"?"":level+" ";
      register(prefix+"Accent color","Appearance",q("#setting-accent"),"theme colour highlight border",level);
      if (level!=="Flow") register(prefix+"Canvas background","Appearance",q("#setting-surface"),"color colour theme surface",level);
    }
    register("Gap between cards","Appearance",q("#setting-gap"),"spacing padding gutter");
    register("Corner radius","Appearance",q("#setting-radius"),"rounded edges rounding");
    register("Sidebar shadow","Appearance",q("#setting-sidebar-shadow"),"drop shadow edge shading");
    register("Reset global defaults","Appearance",q("#settings-appearance .reset"),"restore appearance");
    for (const [id,key] of Object.entries(keys)) register(commands[id][0],"Shortcuts",key,
      "rebind keybinding hotkey "+id+(id==="float"?" global shortcut floating search window":""));
    register("Reset all shortcuts","Shortcuts",q("#settings-shortcuts .reset"),"restore bindings");
    let results=[],index=0,highlight;
    function clear() {
      matches.hidden=true;
      results=[];
      input.value="";
      hint.textContent="";
      highlight?.classList.remove("setting-match");
      highlight=null;
    }
    function control(item) {
      return item.target===delay || item.target.matches(".nav-choice")?item.target.querySelector('[aria-pressed="true"]'):item.target;
    }
    function reveal(item,focus) {
      switchTo(item.tab);
      if (item.scope) pick(item.scope);
      highlight?.classList.remove("setting-match");
      highlight=item.row;
      highlight.classList.add("setting-match");
      const target=control(item);
      const group=target.closest("details.sync-group");
      if(group)group.open=true;
      if (focus) target.focus({preventScroll:true});
      if (item.tab==="Shortcuts") {
        const list=q(".key-list");
        list.scrollTop+=highlight.getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight/2+20;
      }
      if (target.getClientRects().length) target.scrollIntoView({block:"nearest"});
    }
    function select(i) {
      index=(i+results.length)%results.length;
      const item=results[index];
      hint.textContent=(index+1)+" / "+results.length+"   ·   "+item.tab+"   ·   "+item.title;
      reveal(item,false);
    }
    function terms(item) {
      return [item.title,item.tab,item.aliases,item.target.dataset.binding?m.keyLabel(item.target.dataset.binding):""].join(" ").toLowerCase();
    }
    input.oninput=()=>{
      const query=input.value.trim().toLowerCase();
      if (!query) return clear();
      const words=query.split(/\s+/);
      results=entries.filter(item=>words.every(w=>terms(item).includes(w)));
      matches.hidden=false;
      prev.hidden=next.hidden=results.length<2;
      if (results.length) select(0);
      else {
        highlight?.classList.remove("setting-match");
        hint.textContent="No matching settings";
      }
    };
    nav.addEventListener("click",clear);
    // The palette already has direct commands for Firefox and diagnostics.
    m.settingCommands=()=>entries.filter(item=>!["Firefox settings","Performance diagnostics","Auto-organize canvas"].includes(item.title)).map(item=>({
      title:item.title,detail:"Kivo settings  /  "+item.tab,kind:"Setting",
      aliases:terms(item)+" preferences",
      run:()=>{
        document.getElementById("card-settings").click();
        reveal(item,true);
      }
    }));
    function visibleControls() {
      const controls = menu.querySelectorAll("button:enabled,input:enabled,select:enabled,textarea:enabled,summary");
      return Array.from(controls).filter(node => node.getClientRects().length);
    }

    function navigate(e) {
      if (e.isComposing) return;
      const target=document.activeElement, key=e.key;
      const step=key==="ArrowUp"||key==="ArrowLeft"||e.shiftKey?-1:1;
      if (key==="Escape") {
        e.preventDefault();
        if (input.value) {clear();input.focus();}
        else {menu.hidePopover();document.getElementById("card-settings").focus();}
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key.toLowerCase()==="f") {
        e.preventDefault();input.focus();input.select();return;
      }
      if (target===input && results.length) {
        if (key==="ArrowDown" || key==="ArrowUp") {e.preventDefault();return select(index+step);}
        if (key==="Enter") {e.preventDefault();return reveal(results[index],true);}
      }
      if (key==="Tab") {
        e.preventDefault();
        const nodes = visibleControls();
        const i=nodes.indexOf(target);
        const next = i < 0 ? (e.shiftKey ? nodes.length - 1 : 0) : (i + step + nodes.length) % nodes.length;
        nodes[next]?.focus();
        return;
      }
      if (key==="Enter" && target.type==="checkbox") {e.preventDefault();target.click();return;}
      // Native controls own their arrows, including number stepping, text
      // selection and changing the option in a closed select.
      if (!key.startsWith("Arrow") || target.matches("select,textarea,input:not([type=checkbox])")) return;
      e.preventDefault();
      const horizontal=key==="ArrowLeft" || key==="ArrowRight";
      const group=target.closest("nav,.color-scopes,.swatches,#sleep-delay");
      if (group && (horizontal || group.matches("nav") && window.getComputedStyle(group).flexDirection==="column")) {
        const children=[...group.children];
        const next=children[(children.indexOf(target)+step+children.length)%children.length];
        next.focus();
        if (!group.matches(".swatches")) next.click();
      } else {
        const nodes = visibleControls();
        const row=n=>n.closest(".setting-line,nav,.color-scopes,#sleep-delay")||n;
        const i=nodes.indexOf(target);
        for (let j=1;j<nodes.length;j++) {
          const next=nodes[(i+step*j+nodes.length)%nodes.length];
          if (horizontal || row(next)!==row(target)) {next.focus();break;}
        }
      }
    }
    return {navigate,clear};
  };
})();

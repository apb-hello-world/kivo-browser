// Each browser window owns its review dialogs. The coordinator supplies
// current status and validates decisions before applying them.
window.CardFlows.createSyncReview = ({
  checkpoint, copyVersion, confirmation, size, time,
  busy, notice, writerName, applyDraft, applyChange
}) => {
  const m = window.CardFlows;
  const { el, action } = m;

  function compareDialog(title,versions,joining=false){
    const dialog=el(document.documentElement,"dialog",null,"sync-compare");
    dialog.id="sync-review";
    dialog.setAttribute("aria-labelledby","sync-review-title");
    el(dialog,"h2",title).id="sync-review-title";
    const explanation=el(dialog,"p");
    const columns=el(dialog,"div",null,"versions");
    for(const [label,name,details,body] of versions){
      const column=el(columns,"section");
      el(column,"span",label);
      el(column,"strong",name);
      if(details) el(column,"div",details);
      if(body){
        const text=el(column,"pre",body);
        text.tabIndex=0;
      }
    }
    const options=el(dialog,"div",null,"decisions");
    const hint=el(dialog,"p",null,"decision-hint");
    hint.setAttribute("aria-live","polite");
    const footer=el(dialog,"footer");
    const cancel=action(footer,"Cancel",()=>dialog.close());
    let choice;
    const apply=action(footer,joining?"Continue":"Apply to all profiles",async()=>{
      if (!choice || (!joining && busy())) return;
      apply.disabled=cancel.disabled=true;
      dialog.oncancel=e=>e.preventDefault();
      for(const control of dialog.querySelectorAll(".decisions button, input, textarea")) control.disabled=true;
      const success=await choice();
      if(success!==false){dialog.close();return;}
      dialog.oncancel=null;
      cancel.disabled=false;
      cancel.textContent="Close";
      for(const field of dialog.querySelectorAll("input, textarea")){
        field.disabled=false;
        field.readOnly=true;
      }
      hint.textContent=(notice() || "Review the latest versions before trying again.")+
        (dialog.querySelector(".merge-fields:not([hidden])")?" Copy your draft before closing.":"");
      hint.scrollIntoView({block:"nearest"});
    },"primary");
    apply.disabled=true;
    dialog.onclose=()=>dialog.remove();
    function option(label,description,fn,select){
      const button=action(options,label,()=>{
        for(const b of options.children) b.setAttribute("aria-pressed",String(b===button));
        hint.textContent=description;
        choice=fn;
        apply.disabled=false;
        select?.();
      });
      button.setAttribute("aria-pressed","false");
    }
    return {dialog,explanation,hint,option,show(){
      dialog.showModal();
      cancel.focus({preventScroll:true});
    }};
  }

  function showNoteChanges(view,a,b){
    const columns=view.dialog.querySelectorAll(".versions section");
    const summary=[];
    for(const [field,selector] of [["title","strong"],["body","pre"]]){
      const nodes=Array.from(columns,col=>col.querySelector(selector));
      if(m.highlightNoteChanges(nodes,a[field]||"",b[field]||""))
        summary.push(field==="title"?"title":"text");
    }
    const details=[];
    for(const [label,keys] of [["position",["x","y"]],["size",["w","h"]],["flow",["flow"]],
      ["workspace",["space"]],["icon",["icon"]],["Trash status",["archived"]]]){
      if(keys.some(k=>a[k]!==b[k]))details.push(label);
    }
    view.explanation.textContent=(summary.length?
      "Highlights show differences in the "+summary.join(" and ")+".":"The title and text are identical.")+
      (details.length?" Different card details include "+details.join(", ")+".":"")+" Both copies are saved.";
    const marks=[...view.dialog.querySelectorAll("pre mark")];
    if(!marks.length)return;
    const button=action(view.dialog,"Show first change",()=>{
      const target=marks[index];
      target.scrollIntoView({block:"center"});
      for(const mark of marks)mark.classList.toggle("focused",mark===target);
      button.textContent="Next highlight · "+(index+1)+" of "+marks.length;
      index=(index+1)%marks.length;
    },"note-next");
    let index=0;
    view.explanation.after(button);
  }

  function reviewDraft(pair){
    const a=pair.a.data,b=copyVersion(pair.b);
    const map=new Map(checkpoint().rows);
    const version=(label,n)=>{
      const where=[map.get("space/"+n.space)?.data?.name,map.get("flow/"+n.flow)?.data?.item?.name,
        n.archived?"In Trash":"",n.asset?size(n.asset.size):"", "Position "+n.x+", "+n.y].filter(Boolean);
      const profile = writerName((n === a ? pair.a : pair.b).writer);
      return [[label,profile].filter(Boolean).join(" · "),n.title||"Untitled",where.join(" · "),
        n.asset?n.asset.name:n.body||"(Empty note)"];
    };
    const view=compareDialog(a.asset?"Review file conflict":"Review note conflict",
      [version("Version A",a),version("Version B",b)]);
    view.explanation.textContent="Both copies are saved. Choose what to sync across your profiles.";
    if(!a.asset&&!b.asset)showNoteChanges(view,a,b);
    const editor=el(view.dialog,"div",null,"merge-fields");
    view.hint.before(editor);
    editor.hidden=true;
    let title,body;
    function add(label,description,mode){
      view.option(label,description,()=>{
        return applyDraft({ pair, mode, title: title?.value, body: body?.value });
      },()=>{
        editor.hidden=mode!=="merge";
        if(!editor.hidden) body.focus();
      });
    }
    add("Keep A","Version B will move to Trash.","original");
    add("Keep B","Version B takes A’s place, keeping its links. The previous content of A moves to Trash.","copy");
    add("Keep both","Keep two independent items and clear this conflict.","both");
    if(!a.asset && !b.asset){
      title=el(el(editor,"label","Merged title"),"input");
      title.value=a.title||b.title;
      body=el(el(editor,"label","Merged note"),"textarea");
      body.value=a.body===b.body?a.body:[a.body,b.body].filter(Boolean).join("\n\n");
      add("Merge","Edit the combined text above. Kivo saves a snapshot, replaces A with your merge and moves B to Trash.","merge");
    }
    view.show();
  }

  function reviewChange(current,complete){
    const live=current.key.startsWith("live/");
    const left=live?current.a:current.a.data,right=current.b?.data;
    const page=live || current.key.startsWith("page/");
    const describe=(label,value)=>{
      if(!value) return [label,page?"Closed":"Deleted"];
      const item=value.item||value;
      const parent=checkpoint()?.rows.find(([k])=>k==="flow/"+value.parent)?.[1].data?.item?.name;
      const details=[parent,item.pin?"Pinned":"",item.accent,item.layout,
        item.xy?"Position "+item.xy.x+", "+item.xy.y:"",
        item.width||item.height?(item.width||"Auto")+" × "+(item.height||"Auto"):""].filter(Boolean);
      if(current.key.startsWith("place/")){
        details.push(item.tags,item.note,item.later?"Read later":"",item.read?"Read":"Unread");
      }
      return [label,item.title||item.name||"Untitled",details.filter(Boolean).join(" · "),item.url||item.body];
    };
    const view=compareDialog(live?"Protect an open card":"Review changes",
      [describe("This profile",left),describe("Other profile",right)],!!complete);
    let answer;
    if(complete)view.dialog.addEventListener("close",()=>complete(answer),{once:true});
    view.explanation.textContent=current.message+(complete?" Confirm your choices in the final merge review.":"");
    function add(label,hint,value){
      view.option(label,hint,()=>{
        if(complete)answer=value;
        else applyChange(current, value);
      });
    }
    add("Keep this version","Use this profile’s version everywhere.",true);
    add(right?"Use other version":page?"Accept closure":"Accept deletion",
      "Apply the other profile’s change here.",false);
    if(page && left && right) add("Keep both","Add the other page as a separate unpinned card.","both");
    if(current.key.startsWith("place/")&&left?.url&&right?.url)
      add("Keep both","Keep both bookmarks and their notes as separate entries.","both");
    view.show();
  }

  async function reviewMerge(before,after,peers,include){
    let start="latest";
    const approved=await confirmation("Review Kivo Sync","Merge and sync",dialog=>{
      const ids=new Set(before.map(w=>w.id));
      const added=after.filter(w=>!ids.has(w.id));
      el(dialog,"p",added.length?"New workspaces will appear in the workspace switcher. Your current view stays open.":"Share these workspaces with devices connected to this vault.");
      const list=el(dialog,"div");
      list.className="sync-list";
      for(const w of after){
        const row=el(list,"div");
        el(row,"strong",w.name);
        el(row,"span",ids.has(w.id)?"This profile":"From vault");
        el(row,"div",w.pages+(w.pages===1?" page":" pages")+" · "+w.items+" notes and files");
      }
      if(new Set(after.map(w=>w.name)).size<after.length)
        el(dialog,"p","Workspaces with the same name stay separate. You can rename them in the workspace switcher.");
      if(peers.length){
        const options=el(dialog,"details",null,"sync-start-options");
        const current=el(options,"summary","Open each card at its latest page");
        const field=el(options,"fieldset",null,"starting-pages");
        el(field,"legend","Starting pages");
        function option(value,name,detail){
          const label=el(field,"label");
          const radio=el(label,"input");
          radio.type="radio";radio.name="start";radio.value=value;radio.checked=start===value;
          radio.onchange=()=>{if(radio.checked){start=value;current.textContent="Starting pages · "+name;}};
          const text=el(label,"div");
          el(text,"strong",name);el(text,"div",detail);
        }
        option("latest","Most recent per card","Use the latest visit across all profiles.");
        for(const peer of peers)
          option(peer.device,peer.name,[peer.platform,"Synced "+time(peer.time)].filter(Boolean).join(" · "));
        option("home","Saved home pages","Start each new card at its home address.");
        el(options,"p","One-time choice for imported cards. Missing destinations use the latest visit, then home. Your open pages stay here.");
      }
      if(include && m.syncOptions.canIncludeAll()){
        const choices=m.syncOptions.defaults();
        for(const [name,title] of [["books","Bookmarks, Read Later, Saved flows and Routing"],["history","Browsing history"],["other","Kivo settings and extensions"]]){
          const label=el(dialog,"label",null,"remember-device");
          const box=m.checkbox(label);
          label.append(title);
          box.checked=choices[name];
          if(name==="history")box.disabled=!m.syncOptions.canHistory();
          box.onchange=()=>{choices[name]=box.checked;};
        }
        include(choices);
        el(dialog,"small","Library changes and deletions sync by container. Workspaces using the same container share its Library. Sign-ins stay local.");
      }
      if(m.syncOptions.enabled()[0]) el(dialog,"p","Kivo settings are shared. Existing shared preferences take priority on this device.");
      el(dialog,"p","Attachments, Trash and Card History are included. Edits and closures sync both ways.");
    });
    return approved && start;
  }

  function reviewWorkspaceRemoval(space,pages,notes) {
    return new Promise(resolve=>{
      const dialog=el(document.documentElement,"dialog");
      dialog.id="sync-review";
      dialog.classList.add("workspace-removal");
      dialog.setAttribute("aria-labelledby","sync-review-title");
      el(dialog,"h2","Workspace deleted on another device").id="sync-review-title";
      el(dialog,"p","“"+space.name+"” · "+pages+(pages===1?" page":" pages")+" · "+notes+(notes===1?" note":" notes"));
      el(dialog,"p","Keep a local copy to continue working here without syncing it. Removing it closes its pages and can lose unsaved work.");
      const footer=el(dialog,"footer");
      action(footer,"Remove from this device",()=>dialog.close("remove"));
      const keep=action(footer,"Keep local copy",()=>dialog.close("keep"),"primary");
      dialog.onclose=()=>{
        dialog.remove();
        // Escape never authorizes closing the workspace.
        resolve(dialog.returnValue!=="remove");
      };
      dialog.showModal();
      keep.focus();
    });
  }

  return { reviewDraft, reviewChange, reviewMerge, reviewWorkspaceRemoval };
};

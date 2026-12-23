// KIVO1 | random 16-byte salt | random 12-byte nonce | AES-GCM ciphertext + tag.
// The version fixes the KDF parameters. Never persist the export password.
(() => {
  const m=window.CardFlows, db=m.database, {el,action}=m;
  const {captureLibrary,recoverLibrary}=ChromeUtils.importESModule("chrome://browser/content/LibrarySync.sys.mjs");
  const encoder=new TextEncoder(), magic=encoder.encode("KIVO1");
  const overhead=49; // KIVO1 header and authentication tag.
  const workspaceLimit=128*1024*1024;
  class WorkspaceTooLarge extends Error {}
  function checkLength(length){
    if(length<overhead)throw Error("Incomplete workspace backup");
    if(length>workspaceLimit+overhead)throw new WorkspaceTooLarge("Workspace data exceeds 128 MiB.");
  }
  async function crypt(input,password,encrypt) {
    if(!password) throw Error("Enter a backup password.");
    const header=encrypt?crypto.getRandomValues(new Uint8Array(33)):input.slice(0,33);
    if(encrypt) header.set(magic);
    if(header.length!==33 || magic.some((v,i)=>header[i]!==v)) throw Error("Unknown backup format.");
    const op=encrypt?"encrypt":"decrypt";
    const material=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);
    const key=await crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:600000,
      salt:header.slice(5,21)},material,{name:"AES-GCM",length:256},false,[op]);
    const result=await crypto.subtle[op]({name:"AES-GCM",iv:header.slice(21),additionalData:header},
      key,encrypt?input:input.slice(33));
    if(!encrypt) return new Uint8Array(result);
    const bytes=new Uint8Array(result.byteLength+33);
    bytes.set(header);
    bytes.set(new Uint8Array(result),33);
    return bytes;
  }
  async function exportFile(path,password) {
    await db.flush();
    const state=JSON.parse(db.data),files=m.files.unique(state);
    state.library=await captureLibrary();
    const data=encoder.encode(JSON.stringify(state));
    checkLength(data.length+overhead);
    const bytes=await crypt(data,password,true);
    const tmpPath=path+"."+crypto.randomUUID()+".tmp";
    // The authenticated workspace lists each unique payload's length and digest.
    // Write independently encrypted records so memory scales with one file.
    const header=new Uint8Array(9);
    header.set(encoder.encode("KIVOF"));
    new DataView(header.buffer).setUint32(5,bytes.length);
    try {
      if(files.length)await IOUtils.write(tmpPath,header,{mode:"create"});
      await IOUtils.write(tmpPath,bytes,{mode:files.length?"append":"create",flush:!files.length});
      for(const a of files)
        await IOUtils.write(tmpPath,await crypt(await m.files.read(a),password,true),{mode:"append",flush:true});
      await IOUtils.move(tmpPath,path);
    } finally {await IOUtils.remove(tmpPath,{ignoreAbsent:true});}
  }
  async function readFile(path,password,confirmFiles=null) {
    const decode=bytes=>new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    const size=(await IOUtils.stat(path)).size;
    async function record(offset,length){
      const bytes=await IOUtils.read(path,{offset,maxBytes:length});
      if(bytes.length!==length)throw Error("Incomplete file backup");
      return crypt(bytes,password,false);
    }
    const header=await IOUtils.read(path,{maxBytes:9});
    const format=decode(header.slice(0,5));
    if(header.length!==9 || !["KIVO1","KIVOF"].includes(format))throw Error("Unknown backup format.");
    const hasFiles=format==="KIVOF";
    const start=hasFiles?9:0;
    const length=hasFiles?new DataView(header.buffer,header.byteOffset,9).getUint32(5):size;
    checkLength(length);
    if(length>size-start)throw Error("Incomplete workspace backup");
    const data=decode(await record(start,length));
    const state=db.validateWorkspace(data),files=m.files.unique(state);
    // Check the entire layout before prompting or importing any payload.
    const expected=files.reduce((total,a)=>total+a.size+overhead,start+length);
    if(expected!==size || (files.length>0)!==hasFiles)throw Error("Incomplete file backup");
    if(!files.length)return data;
    if(confirmFiles && !confirmFiles(state))return null;
    // A damaged later record must not leave earlier plaintext in the profile.
    // Re-read one record at a time to avoid staging plaintext or holding the
    // whole archive in memory. store() rechecks the digest on the write pass.
    async function processFiles(save){
      let offset=start+length;
      for(const a of files){
        const bytes=await record(offset,a.size+overhead);
        if(save)await m.files.store(bytes,a.hash);
        else await m.files.verifyBytes(a,bytes);
        offset+=a.size+overhead;
      }
      if(offset!==(await IOUtils.stat(path)).size)throw Error("Incomplete file backup");
    }
    if(files.length>1)await processFiles(false);
    await processFiles(true);
    return data;
  }
  async function exportData(parent){
    await db.flush();
    const data=JSON.parse(db.data);
    data.library=await captureLibrary();
    const folder=PathUtils.join(parent,"Kivo-export-"+crypto.randomUUID());
    await IOUtils.makeDirectory(folder,{ignoreExisting:false,permissions:0o700});
    try{
      const paths={};
      for(const asset of m.files.unique(data)){
        const name=asset.hash+".bin";
        await IOUtils.write(PathUtils.join(folder,name),await m.files.read(asset),{mode:"create",flush:true});
        paths[asset.hash]=name;
      }
      await IOUtils.writeUTF8(PathUtils.join(folder,"kivo.json"),
        JSON.stringify({...data,exportedAt:new Date().toISOString(),attachmentFiles:paths},null,2),
        {mode:"create",flush:true});
      return folder;
    }catch(error){
      await IOUtils.remove(folder,{recursive:true,ignoreAbsent:true});
      throw error;
    }
  }
  m.backup={exportFile,readFile,exportData};
  async function askPassword(save){
    const result=await m.passwordDialog({
      id:"backup",title:save?"Encrypt your backup":"Unlock your backup",
      description:save?"You’ll need this password to restore the backup. Kivo can’t recover a forgotten password.":"Enter the password you chose when you exported this backup.",
      label:"Backup password",confirm:save?"Confirm password":null,
      submit:save?"Choose save location…":"Unlock backup"
    });
    return result?.password;
  }
  async function choose(save) {
    let password=save?await askPassword(true):null;
    if(save && !password) return;
    const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext,save?"Export Kivo backup":"Restore Kivo backup",
      save?Ci.nsIFilePicker.modeSave:Ci.nsIFilePicker.modeOpen);
    fp.appendFilter("Kivo backups","*.kivo");
    fp.defaultExtension="kivo";
    if(save) fp.defaultString="Kivo-"+new Date().toISOString().slice(0,10)+".kivo";
    const code=await new Promise(resolve=>fp.open(resolve));
    if(code===Ci.nsIFilePicker.returnCancel) return;
    if(save) {
      await exportFile(fp.file.path,password);
      return "Encrypted backup saved.";
    }
    password=await askPassword(false);
    if(!password) return;
    let data;
    let confirmed=false;
    try {
      data=await readFile(fp.file.path,password,state=>{
        confirmed=confirmRestore(state);
        return confirmed;
      });
    }
    catch(error){
      if(error instanceof WorkspaceTooLarge)throw error;
      return "Could not unlock this backup. Check the password and file.";
    }
    if(data) return restore(data,confirmed);
  }
  function confirmRestore(state) {
    return Services.prompt.confirm(window,"Recover workspaces",
      "Add "+state.spaces.length+" separate local workspaces and "+m.files.unique(state).length+" files? Existing workspaces will stay intact.");
  }
  async function restore(data,confirmed=false) {
    const state=JSON.parse(data);
    if(!confirmed && !confirmRestore(state)) return;
    await db.recover(data);
    if(state.library?.length && await m.confirmSync("Recover Library?","Add recovered copies",box=>{
      el(box,"p","Add bookmarks in a separate Recovered Library folder and copy collections and saved flows? Existing items stay intact. Active bookmark sync can share these copies.");
    }))await recoverLibrary(state.library);
    if(state.settings && Object.keys(state.settings).length &&
        Services.prompt.confirm(window,"Kivo settings","Also apply this backup’s appearance, shortcuts and browsing preferences to this profile?")) {
      m.importPreferences(state.settings);
    }
    return "Recovered copies are available in the workspace switcher.";
  }
  m.backupSettings=section=>{
    section.className="preferences";
    const status=el(section,"small");
    status.setAttribute("role","status");
    function button(label,run) {
      return action(section,label,async()=>{
        if(!m.storageReady || m.storageError) {status.textContent="Workspace storage unavailable. Restart Kivo before continuing.";return;}
        const buttons=section.querySelectorAll("button");
        buttons.forEach(b=>b.disabled=true);
        status.textContent="Working…";
        try {status.textContent=await run()||"";await list();}
        catch(error) {
          status.textContent=error instanceof WorkspaceTooLarge
            ?"The workspace and Library exceed the 128 MiB backup limit. Attachments are counted separately."
            :"Backup operation failed. Check available space and try again.";
        }
        finally {buttons.forEach(b=>b.disabled=false);}
      });
    }
    status.style.overflowWrap="anywhere";
    m.vaultBackups.settings(section,button);
    el(section,"h3","Local snapshots");
    el(section,"small","Includes workspaces and Library bookmarks, collections and saved flows. Automatic snapshots rotate hourly when changes are made. A merge can also create a snapshot.");
    const count = m.dialogField(section, "snapshot-count", "Snapshots to keep (1\u2013100)");
    count.min = 1;
    count.max = 100;
    count.value=Services.prefs.getIntPref("cardbrowser.snapshotCount",10);
    count.onchange=()=>{
      count.value=Math.max(1,Math.min(100,Math.floor(Number(count.value)||10)));
      Services.prefs.setIntPref("cardbrowser.snapshotCount",Number(count.value));
    };
    button("Create snapshot now",async()=>{await db.snapshot();return "Snapshot saved.";});
    const select = m.dialogField(section, "snapshot-restore", "Snapshot to restore", []);
    async function list() {
      if(!m.storageReady) return;
      usage.textContent=await m.files.usage();
      select.replaceChildren();
      for(const file of await db.snapshots()) {
        const time=Number(PathUtils.filename(file).slice(9,-5));
        el(select,"option",new Date(time).toLocaleString()).value=file;
      }
      m.setDialogSelection(select, select.value);
    }
    button("Restore selected snapshot",async()=>select.value?restore(await IOUtils.readUTF8(select.value)):"No snapshots yet.");
    el(section,"h3","Canvas files");
    const usage=el(section,"small");
    el(section,"h3","Trash");
    const days = m.dialogField(section, "trash-days", "Keep notes and files in Trash",
      [7, 30, 90, 0].map(d => [d, d ? d + " days" : "Never delete automatically"]));
    const key="cardbrowser.trashDays";
    m.setDialogSelection(days, Services.prefs.getIntPref(key, 30));
    days.onchange=()=>{
      const old=Services.prefs.getIntPref(key,30),next=Number(days.value);
      if(next && (!old || next<old) && !Services.prompt.confirm(window,"Shorten Trash retention?",
        "This can permanently delete older items across all workspaces now. Continue?")){
        m.setDialogSelection(days, old);
        return;
      }
      Services.prefs.setIntPref(key,next);
    };
    el(section,"small","Linked items are protected. Snapshots and portable backups may retain copies after deletion.");
    el(section,"h3","Portable backups");
    el(section,"small","Protect your .kivo file with a password. Restoring creates separate local workspaces. Firefox logins and sessions are excluded.");
    button("Export encrypted backup…",()=>choose(true));
    button("Import backup…",()=>choose(false));
    el(section,"h3","Export my data");
    el(section,"small","Save this profile’s workspaces, pages, notes, Library, preferences and attachments as readable JSON and files. Includes local items and Trash. Excludes browser logins and sync credentials.");
    button("Export readable data…",async()=>{
      if(!await m.confirmSync("Export unencrypted data?","Choose folder…",box=>{
        el(box,"p","Anyone with these files can read your private content, including links, notes and attachments. Choose a private location.");
      }))return;
      const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
      fp.init(window.browsingContext,"Choose a private export location",Ci.nsIFilePicker.modeGetFolder);
      if(await new Promise(done=>fp.open(done))!==Ci.nsIFilePicker.returnCancel)
        return "Export saved to "+await exportData(fp.file.path);
    });
    document.getElementById("card-options").addEventListener("toggle",()=>{
      if(m.storageError || db.error) status.textContent="Workspace storage error. Check disk space and restart Kivo.";
      list().catch(console.error);
    });
  };
})();

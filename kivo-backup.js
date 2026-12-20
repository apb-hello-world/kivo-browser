// KIVO1 | random 16-byte salt | random 12-byte nonce | AES-GCM ciphertext + tag.
// The version fixes the KDF parameters. Never persist the export password.
(() => {
  const m=window.CardFlows, db=m.database, {el,action}=m;
  const {captureLibrary,recoverLibrary}=ChromeUtils.importESModule("chrome://browser/content/LibrarySync.sys.mjs");
  const encoder=new TextEncoder(), magic=encoder.encode("KIVO1");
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
    const data=JSON.stringify(state);
    const bytes=await crypt(encoder.encode(data),password,true);
    const tmpPath=path+"."+crypto.randomUUID()+".tmp";
    if(!files.length) return IOUtils.write(path,bytes,{tmpPath,flush:true});
    // The authenticated workspace lists each unique payload's length and digest.
    // Write independently encrypted records so memory scales with one file.
    const header=new Uint8Array(9);
    header.set(encoder.encode("KIVOF"));
    new DataView(header.buffer).setUint32(5,bytes.length);
    try {
      await IOUtils.write(tmpPath,header);
      await IOUtils.write(tmpPath,bytes,{mode:"append"});
      for(const a of files)
        await IOUtils.write(tmpPath,await crypt(await m.files.read(a),password,true),{mode:"append",flush:true});
      await IOUtils.move(tmpPath,path);
    } finally {await IOUtils.remove(tmpPath,{ignoreAbsent:true});}
  }
  async function readFile(path,password,confirmFiles=null) {
    const decode=bytes=>new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    const header=await IOUtils.read(path,{maxBytes:9});
    if(decode(header.slice(0,5))!=="KIVOF") return decode(await crypt(await IOUtils.read(path),password,false));
    const length=new DataView(header.buffer,header.byteOffset).getUint32(5);
    const data=decode(await crypt(await IOUtils.read(path,{offset:9,maxBytes:length}),password,false));
    if(confirmFiles && !confirmFiles(JSON.parse(data))) return null;
    let offset=9+length;
    for(const a of m.files.unique(JSON.parse(data))){
      if(!Number.isSafeInteger(a.size)||a.size<0||a.size>m.files.limit||!/^[a-f0-9]{64}$/.test(a.hash))
        throw Error("Invalid attachment");
      const encrypted=await IOUtils.read(path,{offset,maxBytes:a.size+49});
      await m.files.store(await crypt(encrypted,password,false),a.hash);
      offset+=a.size+49;
    }
    if(offset!==(await IOUtils.stat(path)).size) throw Error("Incomplete file backup");
    return data;
  }
  m.backup={exportFile,readFile};
  function askPassword(save){
    return new Promise(resolve=>{
      const dialog=el(document.documentElement,"dialog");
      dialog.id="backup-password";
      dialog.setAttribute("aria-labelledby","backup-heading");
      const form=el(dialog,"form");
      form.autocomplete="off";
      el(form,"h2",save?"Encrypt your backup":"Unlock your backup").id="backup-heading";
      el(form,"p",save?"You’ll need this password to restore the backup. Kivo can’t recover a forgotten password.":"Enter the password you chose when you exported this backup.");
      function field(label){
        const input=el(el(form,"label",label),"input");
        input.type="password";
        input.autocomplete="off";
        input.required=true;
        return input;
      }
      const password=field("Backup password");
      const repeat=save?field("Confirm password"):null;
      const error=el(form,"small");
      error.setAttribute("role","alert");
      form.oninput=()=>{error.textContent="";};
      const footer=el(form,"footer");
      action(footer,"Cancel",()=>dialog.close());
      el(footer,"button",save?"Choose save location…":"Unlock backup").type="submit";
      let result=null;
      form.onsubmit=e=>{
        e.preventDefault();
        if(repeat && password.value!==repeat.value){
          error.textContent="Passwords don’t match. Try again.";
          repeat.select();
          return;
        }
        result=password.value;
        dialog.close();
      };
      dialog.onclose=()=>{
        form.reset();
        dialog.remove();
        resolve(result);
      };
      dialog.showModal();
      password.focus();
    });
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
    catch {return "Could not unlock this backup. Check the password and file.";}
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
        catch(error) {console.error(error);status.textContent="Backup operation failed. Check available space and try again.";}
        finally {buttons.forEach(b=>b.disabled=false);}
      });
    }
    el(section,"h3","Local snapshots");
    el(section,"small","Includes workspaces and Library bookmarks, collections and saved flows. Automatic snapshots rotate hourly when changes are made. A merge can also create a snapshot.");
    const label=el(section,"label","Snapshots to keep (1–100)");
    const count=el(label,"input");
    count.type="number";count.min="1";count.max="100";
    count.id="snapshot-count";
    count.value=Services.prefs.getIntPref("cardbrowser.snapshotCount",10);
    count.onchange=()=>{
      count.value=Math.max(1,Math.min(100,Math.floor(Number(count.value)||10)));
      Services.prefs.setIntPref("cardbrowser.snapshotCount",Number(count.value));
    };
    button("Create snapshot now",async()=>{await db.snapshot();return "Snapshot saved.";});
    const select=el(section,"select");
    select.setAttribute("aria-label","Snapshot to restore");
    select.style.cssText="padding:6px;margin:4px 0;border-radius:6px";
    async function list() {
      if(!m.storageReady) return;
      usage.textContent=await m.files.usage();
      select.replaceChildren();
      for(const file of await db.snapshots()) {
        const time=Number(PathUtils.filename(file).slice(9,-5));
        el(select,"option",new Date(time).toLocaleString()).value=file;
      }
    }
    button("Restore selected snapshot",async()=>select.value?restore(await IOUtils.readUTF8(select.value)):"No snapshots yet.");
    el(section,"h3","Canvas files");
    const usage=el(section,"small");
    el(section,"h3","Trash");
    const trash=el(section,"label","Keep notes and files in Trash");
    const days=el(trash,"select");
    days.id="trash-days";
    for(const d of [7,30,90,0]) el(days,"option",d?d+" days":"Never delete automatically").value=d;
    const key="cardbrowser.trashDays";
    days.value=Services.prefs.getIntPref(key,30);
    days.onchange=()=>{
      const old=Services.prefs.getIntPref(key,30),next=Number(days.value);
      if(next && (!old || next<old) && !Services.prompt.confirm(window,"Shorten Trash retention?",
        "This can permanently delete older items across all workspaces now. Continue?")){
        days.value=old;return;
      }
      Services.prefs.setIntPref(key,next);
    };
    el(section,"small","Linked items are protected. Snapshots and portable backups may retain copies after deletion.");
    el(section,"h3","Portable backups");
    el(section,"small","Protect your .kivo file with a password. Restoring creates separate local workspaces. Firefox logins and sessions are excluded.");
    button("Export encrypted backup…",()=>choose(true));
    button("Import backup…",()=>choose(false));
    document.getElementById("card-options").addEventListener("toggle",()=>{
      if(m.storageError || db.error) status.textContent="Workspace storage error. Check disk space and restart Kivo.";
      list().catch(console.error);
    });
  };
})();

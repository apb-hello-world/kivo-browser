// KVB1: length-prefixed vault header, unchanged encrypted objects, then an
// authenticated index and its length. Only publish after reading the copy back.
(()=>{
  const m=window.CardFlows,{el,action}=m;
  const join=(...parts)=>PathUtils.join(...parts);
  const encoder=new TextEncoder(),decoder=new TextDecoder("utf-8",{fatal:true});
  const magic=encoder.encode("KVB1");
  function number(n){
    const bytes=new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0,n);
    return bytes;
  }
  const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
    n=>n.toString(16).padStart(2,"0")).join("");
  const validName=n=>/^[a-f0-9-]{36}\.(asset|replica)$/.test(n);
  const check=ok=>{if(!ok)throw Error("Invalid sync backup");};
  const label="vault-backup/v1";
  m.installVaultBackups=({inventory,verifyFolder,read,file,crypt,headerLimit,metaLimit,
      unlockKey,getSession,job,pass,chooseFolder,checkpoint})=>{
    const limit=n=>n.endsWith(".asset")?m.files.limit+28:metaLimit;
    async function verify(path,credentials,destination){
      const size=(await IOUtils.stat(path)).size;
      async function part(offset,length){
        check(Number.isSafeInteger(length)&&length>0&&offset>=0&&offset+length<=size);
        const bytes=await IOUtils.read(path,{offset,maxBytes:length});
        check(bytes.length===length);
        return bytes;
      }
      async function lengthAt(offset){
        const b=await part(offset,4);
        return new DataView(b.buffer,b.byteOffset,4).getUint32(0);
      }
      const prefix=await part(0,4);
      check(magic.every((v,i)=>prefix[i]===v));
      const length=await lengthAt(4),tail=await lengthAt(size-4);
      check(length>=51&&length<=headerLimit&&tail<=metaLimit&&length+tail+12<size);
      const header=await part(8,length);
      const key=typeof credentials==="string"?await unlockKey(header,credentials):credentials;
      const end=size-tail-4;
      const index=JSON.parse(decoder.decode(await crypt(key,label,await part(end,tail),false)));
      check(index.header===await hash(header)&&Array.isArray(index.items)&&/^[a-f0-9-]{36}$/.test(index.vault));
      const names=new Set();
      let offset=8+length;
      check(index.generation===""||/^[a-f0-9]{32}$/.test(index.generation));
      const store=destination&&index.generation?join(destination,"generation-"+index.generation):destination;
      if(destination&&index.generation)await IOUtils.makeDirectory(store,{ignoreExisting:false});
      for(const [name,n,digest] of index.items){
        check(validName(name)&&!names.has(name)&&n<=limit(name)&&offset+n<=end);
        const bytes=await part(offset,n);
        check(await hash(bytes)===digest);
        await crypt(key,index.vault+"/"+name,bytes,false);
        if(destination)await IOUtils.write(join(store,name),bytes,{mode:"create",flush:true});
        names.add(name);
        offset+=n;
      }
      check(offset===end&&[...names].some(n=>n.endsWith(".replica")));
      if(destination)await IOUtils.write(join(destination,"kivo-sync-31.vault"),header,{mode:"create",flush:true});
      return index.items.length;
    }
    async function create(s,folder){
      await verifyFolder(s);
      const before=await inventory(s.store);
      check([...s.verified.keys(),...s.required].every(n=>before.entries.has(n)));
      const index={vault:s.vault,header:await hash(s.header),items:[],
        generation:s.store===s.folder?"":s.store.slice(-32)};
      const name="Kivo-"+crypto.randomUUID()+".kivovault";
      const path=join(folder,name),tmp=path+".part";
      const append=bytes=>IOUtils.write(tmp,bytes,{mode:"append"});
      // Gecko can create missing parents on macOS, including a disconnected mount.
      check((await IOUtils.stat(folder)).type==="directory");
      await IOUtils.write(tmp,magic,{mode:"create"});
      try{
        await append(number(s.header.length));
        await append(s.header);
        for(const n of before.entries){
          if(!validName(n))continue;
          const bytes=await read(file(s.store,n),limit(n));
          index.items.push([n,bytes.length,await hash(bytes)]);
          await append(bytes);
        }
        const tail=await crypt(s.key,label,encoder.encode(JSON.stringify(index)),true);
        await append(tail);
        await IOUtils.write(tmp,number(tail.length),{mode:"append",flush:true});
        await verifyFolder(s);
        const after=await inventory(s.store);
        check(JSON.stringify([before.names,before.tags])===JSON.stringify([after.names,after.tags]));
        await verify(tmp,s.key);
        await IOUtils.move(tmp,path,{noOverwrite:true});
        return name;
      }finally{await IOUtils.remove(tmp,{ignoreAbsent:true});}
    }
    async function restore(path,password,parent){
      const dir=join(parent,"Kivo-restored-"+crypto.randomUUID());
      await IOUtils.makeDirectory(dir,{ignoreExisting:false});
      try{
        await verify(path,password,dir);
        return dir;
      }catch(error){
        await IOUtils.remove(dir,{recursive:true,ignoreAbsent:true});
        throw error;
      }
    }
    const prefs=Services.prefs;
    const setting=vault=>"kivo.localSync.backups."+vault;
    function config(vault){
      try{
        const c=JSON.parse(prefs.getStringPref(setting(vault),"null"));
        if(c&&Array.isArray(c.copies)&&Number.isInteger(c.keep)&&c.keep>=1&&c.keep<=30)return c;
      }catch{}
      return {keep:7,copies:[]};
    }
    const save=(vault,c)=>prefs.setStringPref(setting(vault),JSON.stringify(c));
    let refresh=()=>{};
    async function daily(s,force=false){
      const c=config(s.vault),now=Date.now(),generation=Array.from(s.header.slice(7,23)).join('-');
      if(!c.folder||!c.enabled||!s.started)return;
      if(!force&&((now-c.last<86400000&&c.generation===generation)||now-c.failed<3600000))return;
      try{
        const name=await create(s,c.folder);
        if(JSON.stringify(c)!==JSON.stringify(config(s.vault)))return;
        c.last=Date.now();c.failed=0;c.generation=generation;
        c.copies.unshift(name);
        save(s.vault,c);
        // Only remove names recorded by this profile for this vault and directory.
        while(c.copies.length>c.keep){
          const old=c.copies.at(-1);
          check(/^Kivo-[a-f0-9-]{36}\.kivovault$/.test(old));
          await IOUtils.remove(join(c.folder,old),{ignoreAbsent:true});
          c.copies.pop();
        }
      }catch{c.failed=Date.now();}
      save(s.vault,c);refresh();
    }
    function settings(section,button){
      el(section,"h3","Sync vault backups");
      el(section,"small","Save a full encrypted copy once a day while Kivo is syncing. Choose a separate drive or folder. Keep the recovery key for each backup separately.");
      const status=el(section,"small");
      status.style.overflowWrap="anywhere";
      status.setAttribute("role","status");
      const count = m.dialogField(section, "vault-count", "Daily copies to keep (1\u201330)");
      count.min = 1;
      count.max = 30;
      const row = count.closest(".dialog-field");
      const setup=button("Set up daily backups…",async()=>{
        const s=getSession();
        if(!s)return "Unlock sync and finish reviewing changes first.";
        const folder=await chooseFolder(false,"Choose where to save encrypted sync backups");
        if(!folder)return;
        if(s.folder===folder||s.store===folder)return "Choose a different folder from your live vault.";
        const c=config(s.vault),before=JSON.stringify(c);
        if(c.folder!==folder){c.copies=[];c.last=0;c.failed=0;}
        c.folder=folder;c.enabled=true;
        if(!await m.confirmSync("Enable daily backups?","Enable and back up",d=>{
          el(d,"strong",folder);
          el(d,"p","Keep the latest "+c.keep+" full copies on this device. Older managed copies are removed only after a new copy verifies. Changing folders leaves previous copies in place.");
        }))return;
        if(s!==getSession()||before!==JSON.stringify(config(s.vault)))return "Sync changed. Try again.";
        save(s.vault,c);refresh();
        return now();
      });
      async function now(){
        const s=getSession();
        if(!s)return "Unlock sync and finish reviewing changes first.";
        const ok=await job(async()=>{await pass(s);await daily(s,true);});
        if(!ok)return "Check Sync and retry when it’s ready.";
        return config(s.vault).failed?"Check backup storage and available space.":"Encrypted vault backup verified.";
      }
      const manual=button("Back up sync vault now",now);
      const stop=button("Stop daily backups",()=>{
        const v=checkpoint()?.vault;
        if(v){const c=config(v);c.enabled=false;save(v,c);refresh();}
        return "Daily backups stopped. Existing copies are unchanged.";
      });
      count.onchange=()=>{
        const v=checkpoint()?.vault;
        if(!v)return;
        const c=config(v),keep=Math.max(1,Math.min(30,Math.floor(Number(count.value)||7)));
        if(keep>=c.keep||Services.prompt.confirm(window,"Keep fewer backups?",
          "After the next successful backup, only the newest "+keep+" managed copies will remain.")){
          c.keep=keep;save(v,c);
        }
        count.value=c.keep;
      };
      refresh=()=>{
        const v=checkpoint()?.vault,c=config(v);
        setup.hidden = row.hidden = !v;
        manual.hidden=stop.hidden=!v||!c.enabled;
        setup.textContent=c.enabled?"Change backup folder…":"Set up daily backups…";
        if(document.activeElement!==count)count.value=c.keep;
        status.textContent=!v?"Connect to sync to enable backups.":!c.enabled?"Daily backups off":
          (c.failed?"Backup or cleanup needs attention. Check the folder and available space. ":"")+
          (c.last?"Last verified "+new Date(c.last).toLocaleString():"Waiting for first backup")+" · "+c.folder;
      };
      document.getElementById("card-options").addEventListener("toggle",refresh);
      refresh();
      button("Restore vault to a new folder…",async()=>{
        const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
        fp.init(window.browsingContext,"Choose a sync backup",Ci.nsIFilePicker.modeOpen);
        fp.appendFilter("Kivo sync backup","*.kivovault");
        if(await new Promise(done=>fp.open(done))===Ci.nsIFilePicker.returnCancel)return;
        const r=await m.passwordDialog({id:"backup",title:"Restore sync backup",
          description:"Choose a location for a separate recovered folder. Your active sync connection stays unchanged.",
          label:"Passphrase or recovery key from that backup",submit:"Choose location…"});
        if(!r)return;
        const parent=await chooseFolder(false,"Choose where to create the recovered folder");
        if(!parent)return;
        try{
          const dir=await restore(fp.file.path,r.password,parent);
          return "Verified and restored to "+dir+". Use Shared folder in a fresh profile to open it.";
        }catch{return "Could not restore. Check the backup file, original key and available space.";}
      });
    }
    return {settings,daily,restore,refresh:()=>refresh(),
      status(v){
        const c=config(v);
        return !c.enabled?"Off":c.failed?"Check backup storage":c.last?"Verified · "+new Date(c.last).toLocaleString():"Waiting for first backup";
      },
      failed:v=>!!v&&config(v).enabled&&!!config(v).failed};
  };
})();

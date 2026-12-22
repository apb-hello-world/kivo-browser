// Account-scoped Cloud controls. The vault key never enters the invitation.
(()=>{
  const m=window.CardFlows,{el,action}=m;
  const nameOK=s=>typeof s==="string"&&/^[a-z0-9-]{1,48}$/.test(s);
  const events=new Map(Object.entries({
    login:"Signed in",logout:"Signed out",revoke:"Access revoked",join:"Device connected",
    edit:"Password changed",rename:"Username changed",reset:"Password reset",rotate:"Vault key rotated",
    others:"Other devices signed out",enable:"Password recovery enabled",code:"Recovery code used",
    enroll:"Two-factor authentication enabled",disable:"Two-factor authentication disabled",
    regenerate:"Recovery codes replaced",promote:"Administrator access granted",demote:"Administrator access removed",
    quota:"Storage limit changed",suspend:"Account suspended",resume:"Account reactivated"
  }));
  m.securityEvents=data=>Array.isArray(data.events)?data.events.slice(0,50).filter(e=>
    e&&events.has(e.kind)&&Number.isSafeInteger(e.id)&&e.id>0&&Number.isSafeInteger(e.time)&&
    (e.device===""||nameOK(e.device))).map(e=>({...e,title:events.get(e.kind)})):[];
  const when=t=>new Date(t*1000).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
  m.cloudWarning=data=>data.protocol==null?"Update Kivo Cloud to 48.9 for security activity and session details.":
    data.protocol!==1?"This server uses a different sync protocol. Check for updates on both devices and server.":"";
  const serverTitle=data=>typeof data.serverName==="string"&&data.serverName.length<=48?
    data.serverName.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,""):"";
  const remedies=new Map([
    ["space","Free space on the server disk before upgrading."],
    ["disabled","Enable server backups before upgrading."],
    ["offline","Check the backup worker and its storage mount."],
    ["busy","Wait for the current backup to finish, then refresh."],
    ["failed","Check backup storage and retry the failed backup."],
    ["fresh","Create a verified backup within 15 minutes of upgrading."]
  ]);
  // Construct a new report from typed fields only. Never serialize the admin response.
  m.cloudDiagnostics=data=>{
    const h=data.health||{},plan=data.backups,stats=data.maintenance;
    const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
    return {
      version:typeof data.version==="string"&&/^\d{1,4}\.\d{1,4}(?:\.\d{1,4})?$/.test(data.version)?data.version:null,
      protocol:count(h.protocol),accounts:data.members.length,devices:count(stats.deviceCount),
      databaseBytes:count(stats.databaseBytes),freeBytes:count(h.free),totalBytes:count(h.total),
      backups:plan?{hours:count(plan.hours),keep:count(plan.keep),copies:count(plan.copies),
        verified:count(plan.verified),failed:!!plan.failed}:null,
      issues:Array.isArray(stats.issues)?stats.issues.map(i=>remedies.has(i)?i:"unknown"):["unknown"]
    };
  };
  async function saveDiagnostics(report){
    const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext,"Save server diagnostics",Ci.nsIFilePicker.modeSave);
    fp.defaultString="Kivo Cloud diagnostics.json";
    fp.appendFilter("JSON file","*.json");
    if(await new Promise(done=>fp.open(done))===Ci.nsIFilePicker.returnCancel)return "";
    if(!fp.file.leafName.toLowerCase().endsWith(".json"))return "Choose a new .json file.";
    try{
      await IOUtils.write(fp.file.path,new TextEncoder().encode(JSON.stringify(report,null,2)+"\n"),{mode:"create",flush:true});
      return "Diagnostics saved.";
    }catch{return "Choose a new filename in a writable folder.";}
  }
  function status(parent,label,value,warn=false){
    const row=el(parent,"div",null,"cloud-status");
    el(row,"span",label);el(row,"strong",value);
    if(warn)row.classList.add("warning");
  }
  m.cloudDevices=({url,cloudToken,confirmation,fail,validToken,size,accounts,claimOwner,session,infoOnly,adminOnly,accessDenied,securityOnly,activityOnly})=>{
    async function api(method="GET",device="",revision=""){
      const token=await cloudToken(url);
      if(!token)fail("Connect with a device invitation to manage Cloud access.");
      const headers={"X-Kivo-Storage":"1",Authorization:"Bearer "+token};
      headers["X-Kivo-Platform"]=({Darwin:"macOS",WINNT:"Windows",Linux:"Linux"})[Services.appinfo.OS]||"Other";
      if(revision)headers["If-Match"]='"'+revision+'"';
      const path=new URL(url).origin+"/v1/devices"+(device?"/"+device:"");
      let r;
      try{
        r=await fetch(path,{method,headers,credentials:"omit",redirect:"error",cache:"no-store",
          referrerPolicy:"no-referrer",signal:AbortSignal.timeout(15000)});
      }catch{fail("Could not reach Kivo Cloud. Check your connection.");}
      if(r.status===401&&accessDenied)accessDenied(url);
      if(!r.ok)fail(({
        401:"Renew this device’s access to Kivo Cloud.",
        403:"Only a device manager can make that change.",
        404:"Device management is unavailable. Check your server version or refresh the device list.",
        409:"That device name is already in use. Choose another name.",
        412:"Device access changed. Check the updated list before trying again.",
        429:"Device limit reached. Cancel unused invitations first."
      })[r.status]||"Could not update Cloud devices.");
      return r.status===204?null:r.json();
    }
    async function invite(steps){
      let input;
      if(!await confirmation("Add a device","Create invitation",dialog=>{
        el(dialog,"p","Only invite a device you own. It will have access to encrypted storage for this account. You’ll approve vault access separately.");
        input=el(el(dialog,"label","Device name"),"input");
        input.placeholder="Travel laptop";
        input.maxLength=48;
        input.autocomplete="off";
        const hint=el(dialog,"p","Use letters, numbers, spaces or hyphens.");
        input.oninput=()=>{
          const name=input.value.trim().toLowerCase().replace(/\s+/g,"-");
          dialog.querySelector(".primary").disabled=!nameOK(name);
          hint.textContent=nameOK(name)?"Device ID · "+name:"Use letters A–Z, numbers, spaces or hyphens.";
        };
        queueMicrotask(()=>{input.oninput();input.focus();});
      },steps))return;
      const name=input.value.trim().toLowerCase().replace(/\s+/g,"-");
      if(!nameOK(name))return;
      const {invitation,expires}=await api("POST",name);
      return showInvitation(steps,name,invitation,expires,false);
    }
    async function showInvitation(steps,name,invitation,expires,family){
      if(!validToken(invitation)||!Number.isSafeInteger(expires))fail("Invalid invitation response.");
      const code=family?new URL(url).origin+"/invite#token="+invitation:"KIVO48 "+url+"#"+invitation;
      const dialog=steps.page("sync-review","cloud-invite");
      dialog.id="sync-review";
      dialog.setAttribute("aria-label",family?"Account invitation":"Device invitation");
      el(dialog,"h2",family?"Invite someone":"Connect "+name);
      el(dialog,"p",family?"Share this private link with one person. They’ll create a separate account and encrypted vault in Kivo.":"On the other device, open Settings → Sync → Enter invitation. Paste this code, then compare the pairing codes on both devices.");
      const qr=el(dialog,"img");
      qr.alt="Private one-time invitation";qr.hidden=true;
      const field=el(dialog,"input");
      field.readOnly=true;field.value=code;field.setAttribute("aria-label","One-time invitation");
      field.onclick=()=>field.select();
      const status=el(dialog,"p");
      const footer=el(dialog,"footer");
      const copy=action(footer,"Copy invitation",()=>{
        Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(code);
        copy.textContent="Copied";
      });
      action(footer,"Done",()=>steps.next(),"primary");
      function tick(){
        const remain=Math.max(0,expires-Math.floor(Date.now()/1000));
        status.textContent=remain?"Keep private · Expires in "+(remain>=3600?Math.ceil(remain/3600)+" hours":Math.floor(remain/60)+":"+String(remain%60).padStart(2,"0")):"Invitation expired";
        if(!remain){copy.disabled=true;field.value="";qr.hidden=true;}
      }
      tick();
      const timer=setInterval(tick,1000);
      const done=steps.wait(copy);
      let worker;
      try{
        const {QRCodeWorker}=ChromeUtils.importESModule("moz-src:///browser/components/qrcode/QRCodeWorker.sys.mjs");
        worker=new QRCodeWorker();
        qr.src=await worker.generateFullQRCode(code,false);
        if(dialog.open&&!copy.disabled)qr.hidden=false;
      }catch{}finally{await worker?.terminate();}
      try{await done;}finally{clearInterval(timer);field.value="";qr.removeAttribute("src");}
    }
    async function manage(steps){
      for(;;){
        const data=await api();
        if(!nameOK(data.account)||!nameOK(data.current)||!Array.isArray(data.devices)||
           !Number.isSafeInteger(data.used)||!Number.isSafeInteger(data.quota))fail("Invalid Cloud account response.");
        const dlg=steps.page("sync-review","cloud-access");
        dlg.id="sync-review";
        const title=activityOnly?"Security activity":securityOnly?"Account and security":"Cloud devices";
        dlg.setAttribute("aria-label",title);
        el(dlg,"h2",title);
        el(dlg,"p",[data.username||data.account,serverTitle(data),new URL(url).host].filter(Boolean).join(" · "));
        if(m.cloudWarning(data))el(dlg,"p",m.cloudWarning(data));
        if(activityOnly){
          const history=m.securityEvents(data);
          if(!history.length)el(dlg,"p","No security events recorded yet.");
          else el(dlg,"small","Up to 50 recent events · Times shown in your time zone");
          const list=el(dlg,"div",null,"cloud-list security-history");
          for(const entry of history){
            const row=el(list,"div"),info=el(row,"div");
            el(info,"strong",entry.title);
            el(info,"small",[entry.device,when(entry.time)].filter(Boolean).join(" · "));
          }
          action(el(dlg,"footer"),"Done",()=>steps.next());
          await steps.wait();
          return;
        }
        el(dlg,"strong",size(data.used)+" of "+size(data.quota)+" used");
        const meter=el(dlg,"progress");
        meter.max=data.quota;meter.value=data.used;meter.setAttribute("aria-label","Storage used");
        let selected;
        if(securityOnly){
          if(!data.signedIn||!data.username)fail('Sign in to manage account security.');
        }else if(data.manager){
          el(dlg,"h3","Sessions and device access");
          const list=el(dlg,"div",null,"cloud-list");
          for(const device of data.devices){
            if(!nameOK(device.name)||!/^[a-f0-9]{64}$/.test(device.revision))continue;
            const row=el(list,"div"),info=el(row,"div");
            el(info,"strong",device.name);
            const os=["Windows","macOS","Linux","Android","iOS"].includes(device.platform)?device.platform:"";
            el(info,"div",device.expires?"Invitation pending":[device.name===data.current?"This device":"",
              os,device.session?"Signed in":"",device.manager?"Manager":"Connected"].filter(Boolean).join(" · "));
            if(device.lastSeen&&!device.expires)el(info,"small","Last active "+new Date(device.lastSeen*1000).toLocaleString());
            if(!device.manager||device.removable)action(row,device.expires?"Cancel invite":device.session?"Sign out":"Revoke",()=>{
              selected=device;steps.next("remove");
            });
          }
          el(dlg,"p","Signed-in profiles can also revoke other signed-in devices. Revoking a device leaves its downloaded data in place.");
        }else el(dlg,"p","This device can sync. Use a device manager on this account to invite or remove devices.");
        const footer=el(dlg,"footer");
        if(securityOnly){
          el(dlg,"h3","Recovery readiness");
          status(dlg,"Password recovery",data.recovery?"Enabled":"Off",!data.recovery);
          if(data.factor){
            status(dlg,"Two-factor authentication",data.factor.enabled?"On":"Off");
            if(data.factor.enabled)status(dlg,"Single-use recovery codes",data.factor.remaining+" left",data.factor.remaining<=2);
          }
          const tools=el(dlg,"div",null,"sync-controls");
          for(const [mode,label] of [["enable","Enable password recovery"],["edit","Change password"],
            ["rename","Change username"],["others","Sign out other devices"]]){
            if(mode!=="enable"||!data.recovery)action(tools,label,()=>steps.next(mode));
          }
          el(dlg,"small",data.recovery?"Your Sync recovery key can reset your account password.":"Enable password recovery before you forget your password.");
          if(data.factor){
            el(dlg,"h3","Two-factor authentication");
            el(dlg,"p",data.factor.enabled?"Sign in with your password and a code on new devices.":
              "Use an authenticator app for an extra check when you sign in.");
            const controls=el(dlg,"div",null,"sync-controls");
            if(data.factor.enabled){
              action(controls,"Replace recovery codes",()=>steps.next("regenerate"));
              action(controls,"Turn off two-factor authentication",()=>steps.next("disable"));
            }else action(controls,"Set up two-factor authentication",()=>steps.next("enroll"));
          }
          dlg.append(footer);
        }
        if(!securityOnly&&data.claim)action(footer,"Set up server owner",()=>steps.next("claim"));
        if(!securityOnly&&data.admin)action(footer,"Invite someone",()=>steps.next("family"));
        action(footer,"Done",()=>steps.next());
        if(!securityOnly&&data.manager&&!data.factor?.enabled)action(footer,"Add device",()=>steps.next("add"),"primary");
        const result=await steps.wait();
        if(["enable","edit","rename","others"].includes(result))return accounts.manage(session,data.username,result,steps);
        if(["enroll","regenerate","disable"].includes(result))return accounts.factorSettings(url,data.username,result,steps);
        if(result==="claim")return claimOwner(steps);
        if(result==="family"){
          if(!await confirmation("Invite someone","Create link",d=>{
            el(d,"p","Give one person a private 8 GiB account on "+new URL(url).host+". The link expires in 24 hours. Anyone with the link can claim it once.");
          },steps))return;
          const {invitation,expires}=await accounts.request(new URL(url).origin,"invite",{},await cloudToken(url),steps);
          return showInvitation(steps,"",invitation,expires,true);
        }
        if(result==="add")return invite(steps);
        if(result!=="remove")return;
        const verb=selected.expires?"Cancel invitation":selected.session?"Sign out":"Revoke";
        if(await confirmation(selected.expires?"Cancel invitation?":selected.session?"Sign out this device?":"Revoke device access?",verb,d=>{
          el(d,"strong",selected.name);
          el(d,"p",selected.expires?"This invitation will no longer work.":"This device will lose server access to all vaults on this account. Previously downloaded data stays on it. Rotate the vault key separately if the device was lost.");
        },steps))await api("DELETE",selected.name,selected.revision);
      }
    }
    const updateLabels=new Map([
      ["available","Verified patch available"],["backup","Creating and verifying a pre-upgrade backup…"],
      ["installing","Installing the patch and checking server health…"],["installed","Update installed and verified."],
      ["rolled-back","The update failed its health check. The previous version is running again."],
      ["failed","Update stopped before installation. Check storage and the host updater."]
    ]);
    async function watchUpdate(steps,origin,release){
      const d=steps.page("sync-review","cloud-access cloud-maintenance");
      el(d,"h2","Updating Kivo Cloud");
      el(d,"p",new URL(url).host);
      const progress=el(d,"p","Waiting for a verified backup…");
      progress.setAttribute("role","status");
      const hint=el(d,"small","You can close this window. The server will continue independently.","dialog-hint");
      const done=action(el(d,"footer"),"Close",()=>steps.next());
      let closed=false,timer;
      const deadline=Date.now()+300000;
      async function poll(){
        if(closed)return;
        try{
          const info=await accounts.request(origin,"admin",{action:"overview"},await cloudToken(url));
          if(closed)return;
          const job=info.update;
          if(job?.release!==release){
            progress.textContent="Release changed. Reopen Server maintenance.";return;
          }
          progress.textContent=job.phase==="backup"&&job.backupVerified
            ?"Backup verified. Waiting for the updater to start installation…"
            :updateLabels.get(job.phase)||"Checking update status…";
          if(!["backup","installing"].includes(job.phase)){
            hint.textContent="Current version · "+info.version;
            done.textContent="Done";return;
          }
        }catch{
          if(closed)return;
          progress.textContent="Reconnecting to the server…";
        }
        if(Date.now()>deadline){
          hint.textContent="Reopen Server maintenance to check progress and worker availability.";return;
        }
        if(!closed)timer=setTimeout(poll,4000);
      }
      const pending=steps.wait(done);
      poll();
      try{await pending;}finally{closed=true;clearTimeout(timer);}
    }
    async function dashboard(steps){
      const origin=new URL(url).origin;
      let message="";
      for(;;){
        const data=await accounts.request(origin,"admin",{action:"overview"},await cloudToken(url));
        const dlg=steps.page("sync-review","cloud-access cloud-admin");
        dlg.id="sync-review";dlg.setAttribute("aria-label","Server administration");
        el(dlg,"h2",serverTitle(data)||"Server administration");
        el(dlg,"small",new URL(url).host+" · Kivo Cloud "+data.version);
        const summary=el(dlg,"div",null,"admin-summary");
        for(const [label,value] of [["Server","Online"],["Accounts",data.members.length],["Storage used",size(data.used)]]){
          const cell=el(summary,"div");el(cell,"small",label);el(cell,"strong",value);
        }
        const h=data.health;
        if(m.cloudWarning(h||{}))el(dlg,"p",m.cloudWarning(h||{}));
        if(h){
          const low=h.free<Math.max(1073741824,h.total*.1);
          status(dlg,"Server disk",size(h.free)+" free of "+size(h.total)+(low?" · Low space":""),low);
          if(!data.backups){
          const stale=!h.backup||Date.now()/1000-h.backup>7*86400;
          status(dlg,"Local database snapshot",h.failed?"Last attempt failed":h.backup?
            (stale?"Over a week old · ":"Verified · ")+when(h.backup):"No verified copy",h.failed||stale);
          el(dlg,"small","Server snapshots exclude the authenticator encryption key. Back it up separately.");
          }
        }
        if(message)el(dlg,"p",message).setAttribute("role","status");
        message="";
        let chosen;
        const choose=(row,label,mode,target,description,item)=>action(row,label,()=>{
          chosen={mode,target,description,label,item};steps.next("action");
        });
        if(data.maintenance){
          const bar=el(dlg,"div",null,"sync-controls");
          choose(bar,"Server maintenance","maintenance");
        }
        const plan=data.backups;
        if(plan){
          const age=Date.now()/1000;
          const offline=!plan.heartbeat||age-plan.heartbeat>120;
          const late=plan.hours&&age-(plan.verified||0)>plan.hours*3600+300;
          const state=offline?"Worker unavailable":plan.started?"Creating and verifying…":plan.requested?"Queued":
            plan.failed?"Last backup failed":!plan.verified?"No verified backup":late?"Overdue":"Verified";
          el(dlg,"h3","Encrypted server backups");
          status(dlg,"Status",state,offline||!!plan.failed||!!late);
          if(plan.verified)status(dlg,"Last verified",when(plan.verified)+" · "+size(plan.size));
          status(dlg,({0:"Manual only",6:"Every 6 hours",12:"Every 12 hours",24:"Daily",168:"Weekly"})[plan.hours],
            plan.copies+" saved · Keep "+plan.keep);
          const tools=el(dlg,"div",null,"sync-controls");
          if(data.owner){
            choose(tools,"Back up now","backup-now").disabled=!!(offline||plan.started||plan.requested||age-plan.verified<60);
            choose(tools,"Schedule","backup-policy");
          }
          choose(tools,"Recovery guide","restore-guide");
        }
        el(dlg,"h3","Accounts");
        const list=el(dlg,"div",null,"cloud-list");
        for(const member of data.members){
          const row=el(list,"div"),info=el(row,"div");
          el(info,"strong",member.name+(member.self?" (you)":""));
          const role=member.owner?"Owner":member.admin?"Administrator":member.linked?"Member":"Device account";
          el(info,"div",(member.suspended?"Suspended · ":"")+role+" · "+size(member.used)+" of "+size(member.quota));
          if(data.owner||!member.admin||member.self)choose(row,"Manage","manage",member.id,"",member);
        }
        el(dlg,"h3","Pending invitations");
        if(!data.invites.length)el(dlg,"small","No pending account invitations.");
        else{
          const pending=el(dlg,"div",null,"cloud-list");
          for(const invite of data.invites){
            const row=el(pending,"div"),info=el(row,"div");
            el(info,"strong","Invite "+invite.id.slice(0,8)+" · "+size(invite.quota));
            el(info,"div","Expires "+new Date(invite.expires*1000).toLocaleString());
            choose(row,"Revoke invitation","cancel",invite.id,"The link for invite "+invite.id.slice(0,8)+" will stop working.");
          }
        }
        const footer=el(dlg,"footer");
        action(footer,"Refresh",()=>steps.next("refresh"));
        action(footer,"Done",()=>steps.next());
        choose(footer,"Invite someone","invite").classList.add("primary");
        const result=await steps.wait();
        if(result==="refresh")continue;
        if(!chosen)return;
        if(chosen.mode==="maintenance"){
          const panel=steps.page("sync-review","cloud-access cloud-maintenance");
          el(panel,"h2","Server maintenance");
          el(panel,"p",[serverTitle(data),new URL(url).host].filter(Boolean).join(" · "));
          const report=m.cloudDiagnostics(data);
          status(panel,"Kivo Cloud",report.version||"Unknown");
          status(panel,"Sync protocol",report.protocol===1?"Compatible":"Check compatibility",report.protocol!==1);
          status(panel,"Database",size(report.databaseBytes));
          status(panel,"Authorized devices",report.devices);
          status(panel,"Server disk",size(report.freeBytes)+" free");
          const job=data.update;
          const offered=job&&/^\d+\.\d+\.\d+$/.test(job.target)&&/^[a-f0-9]{64}$/.test(job.release);
          if(offered){
            el(panel,"h3","Kivo Cloud "+job.target);
            el(panel,"p",updateLabels.get(job.phase)||"Unknown update status");
            el(panel,"small",String(job.notes||"").slice(0,320),"dialog-hint");
            if(!job.online)el(panel,"p","Updater offline. Check the host scheduler.");
          }else{
            el(panel,"p","No local release offered. The server operator must stage a verified patch first.");
          }
          el(panel,"h3","Before upgrading");
          const warnings=report.issues.map(i=>i==="fresh"&&offered?
            "The updater will create a fresh backup before installation.":remedies.get(i)||"Recheck server status.");
          if(report.protocol!==1)warnings.push("Check the server and browser versions.");
          if(!warnings.length)el(panel,"p","Disk space and backup checks passed. Recheck before installing an update.");
          else for(const warning of warnings)el(panel,"p",warning);
          el(panel,"small","Diagnostics include versions, counts, storage and backup status. Names, addresses and vault contents are excluded.","dialog-hint");
          const message=el(panel,"div");
          message.setAttribute("role","status");
          const footer=el(panel,"footer");
          action(footer,"Back",()=>steps.next("back"));
          const save=action(footer,"Save diagnostics…",async()=>{
            save.disabled=true;
            try{message.textContent=await saveDiagnostics(report);}
            finally{save.disabled=false;}
          });
          if(offered&&["backup","installing"].includes(job.phase)){
            action(footer,"View progress",()=>steps.next("watch"));
          }else if(offered&&data.owner&&job.online&&report.protocol===1&&plan&&
             ["available","rolled-back","failed"].includes(job.phase)){
            const install=action(footer,"Review update",()=>steps.next("install"));
            install.classList.add("primary");
            install.disabled=report.issues.some(issue=>!["fresh","failed"].includes(issue));
          }else if(data.owner&&plan&&report.issues.includes("fresh")&&!report.issues.includes("offline"))
            action(footer,"Back up now",()=>steps.next("backup-now")).classList.add("primary");
          const selected=await steps.wait();
          if(!selected)return;
          if(selected==="back")continue;
          if(selected==="watch")return watchUpdate(steps,origin,job.release);
          if(selected==="install"){
            if(!await confirmation("Update Kivo Cloud?","Continue",d=>{
              el(d,"strong",new URL(url).host);
              el(d,"p","Upgrade "+data.version+" to "+job.target+". Sync will pause briefly while the server restarts.");
              el(d,"p","A fresh backup must verify first. If the patch fails its health check, the previous version will restart.");
            },steps))continue;
            if(await accounts.administer(url,{action:"install-update",target:job.release},
                "Approve server update","Install Kivo Cloud "+job.target+" on "+new URL(url).host+".",steps))
              return watchUpdate(steps,origin,job.release);
            continue;
          }
          chosen.mode=selected;
        }
        if(chosen.mode==="backup-now"){
          await accounts.request(origin,"admin",{action:"backup-now"},await cloudToken(url),steps);
          message="Backup queued. Refresh in a moment to check verification.";continue;
        }
        if(chosen.mode==="restore-guide"){
          const guide=steps.page("sync-review","cloud-access");
          el(guide,"h2","Recover a Cloud server");
          el(guide,"p","1. Save the server backup key from /data/cloud48.db.backup-key in a password manager. Keep it separate from the .kcb backups. Your personal vault recovery key cannot replace it.");
          el(guide,"p","2. On the replacement host, verify a backup with the server key. Follow the recovery commands in the Kivo Cloud installation guide to restore into a new directory.");
          el(guide,"p","3. Test sign-in and check vault contents before switching servers. Sign in again on each device, regenerate two-factor recovery codes and turn scheduled backups back on.");
          action(el(guide,"footer"),"Back",()=>steps.next(true));
          if(!await steps.wait())return;
          continue;
        }
        if(chosen.mode==="backup-policy"){
          let interval,keep;
          if(!await confirmation("Server backup schedule","Continue",d=>{
            interval=m.dialogField(d,"server-backup-interval","Back up",[
              [6,"Every 6 hours"],[12,"Every 12 hours"],[24,"Daily"],[168,"Weekly"],[0,"Manual only"]
            ]);
            interval.value=plan.hours;
            keep=m.dialogField(d,"server-backup-copies","Copies to keep (1–90)");
            keep.min=1;keep.max=90;keep.required=true;keep.value=plan.keep;
            el(d,"small","Older copies are removed after the next verified backup. Configure the destination on the server.","dialog-hint");
          },steps))continue;
          if(!keep.checkValidity()){message="Choose 1 to 90 copies.";continue;}
          const policy={action:chosen.mode,hours:Number(interval.value),keep:Number(keep.value)};
          if(await accounts.administer(url,policy,"Confirm backup schedule",
            interval.selectedOptions[0].textContent+" · Keep "+policy.keep+" copies.",steps))message="Backup schedule saved.";
          continue;
        }
        if(chosen.mode==="manage"){
          const a=chosen.item;
          const panel=steps.page("sync-review","cloud-access");
          panel.id="sync-review";panel.setAttribute("aria-label","Manage account");
          el(panel,"h2","Manage "+a.name);
          el(panel,"p",size(a.used)+" of "+size(a.quota)+" used");
          const tools=el(panel,"div",null,"sync-controls");
          chosen=null;
          choose(tools,"Change storage limit","quota",a.id,"",a);
          if(!a.self&&!a.owner){
            if(data.owner&&a.linked&&!a.suspended)choose(tools,a.admin?"Remove administrator":"Make administrator",
              a.admin?"demote":"promote",a.id,a.admin?"Remove server administration from "+a.name+".":
              a.name+" will be able to invite people, change quotas and suspend members. Their vault remains separate.");
            choose(tools,a.suspended?"Reactivate account":"Suspend account",a.suspended?"resume":"suspend",a.id,
              a.suspended?"Allow "+a.name+" to sign in again.":a.name+" will be signed out everywhere. Their encrypted files will stay on the server.");
          }
          action(el(panel,"footer"),"Back",()=>steps.next());
          await steps.wait();
          if(!chosen)continue;
        }
        const {mode,target,label,item}=chosen;
        const details={action:mode,target};
        if(mode==="invite"||mode==="quota"){
          let input;
          if(!await confirmation(label,mode==="invite"?"Create link":"Continue",d=>{
            el(d,"p",item?item.name+" currently uses "+size(item.used)+".":"One private account. Share the link privately within 24 hours.");
            input=m.dialogField(d,"server-storage-limit","Storage limit (MiB)");
            input.min=Math.max(1,Math.ceil((item?.used||0)/1048576));input.max=1048576;
            input.value=item?Math.ceil(item.quota/1048576):8192;input.required=true;
          },steps))continue;
          if(!input.checkValidity()){message="Choose a whole number from "+input.min+" to 1048576 MiB.";continue;}
          details.quota=Number(input.value);
          if(mode==="invite"){
            const {invitation,expires}=await accounts.request(origin,"invite",{quota:details.quota},await cloudToken(url),steps);
            return showInvitation(steps,"",invitation,expires,true);
          }
          chosen.description="Set "+item.name+" to "+details.quota+" MiB.";
        }
        if(await accounts.administer(url,details,label,chosen.description,steps))message="Server settings updated.";
      }
    }
    return infoOnly?api():m.dialogSteps(adminOnly?dashboard:manage);
  };
})();

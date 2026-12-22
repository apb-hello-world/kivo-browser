// Run the pinned OPAQUE implementation off the UI thread.
(()=>{
  const m=window.CardFlows;
  m.opaque=(method,params)=>new Promise((resolve,reject)=>{
    const worker=new ChromeWorker("chrome://browser/content/opaque-worker.js");
    const timer=setTimeout(()=>finish(null),30000);
    function finish(result){
      clearTimeout(timer);worker.terminate();
      if(result)resolve(result);
      else reject(Object.assign(Error("Login failed"),{notice:"Could not authenticate. Check your username, password and server."}));
    }
    worker.onerror=e=>{e.preventDefault();finish(null);};
    worker.onmessage=e=>finish(e.data);
    worker.postMessage({method,params});
  });
  const enc=new TextEncoder();
  const invitePattern=/^(https:\/\/[^/?#\s]+)\/invite#token=([A-Za-z0-9_-]{43})$/;
  m.accountLink=text=>{
    const parts=invitePattern.exec(text);
    if(!parts)return null;
    const u=URL.parse(text);
    return u&&u.origin===parts[1]?parts:null;
  };
  m.cloudAccounts=({cloudToken,fail,crypt,hex,accessBytes,validEndpoint,saveToken,recoveryBytes,confirmation})=>{
    async function request(origin,path,data,token,steps){
      if(!steps&&["finish","commit","invite"].includes(path))
        return m.dialogSteps(flow=>request(origin,path,data,token,flow));
      const headers={"Content-Type":"application/json","X-Kivo-Storage":"1"};
      if(token)headers.Authorization="Bearer "+token;
      let r;
      try{
        r=await fetch(origin+"/auth/v1/"+path,{method:"POST",headers,body:JSON.stringify(data),
          credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(20000)});
      }catch{fail("Cannot reach Kivo Cloud. Check the server address and your connection.");}
      if((r.status===428||r.status===422)&&steps){
        const enrollment=path==="activate";
        const code=await m.passwordDialog({id:"sync",steps,title:enrollment?"Verify your authenticator":"Two-factor authentication",
          description:r.status===422?"That code is invalid or was already used. Try the next code.":
            enrollment?"Enter the six digits shown in your authenticator app.":"Enter the current six-digit code. If you lost your authenticator, use one of your one-time recovery codes.",
          detail:origin,label:enrollment?"Authenticator code":"Authenticator or recovery code",minLength:6,submit:"Verify",
          extra(form){
            const input=form.querySelector("input");
            input.autocomplete="one-time-code";input.maxLength=32;
            if(enrollment)input.inputMode="numeric";
          }});
        if(!code)throw Object.assign(Error("Verification canceled"),{notice:"Verification canceled. No changes made."});
        return request(origin,path,{...data,factor:code.password.trim()},token,steps);
      }
      if(r.status===410)fail("Authenticator setup expired. Start again in Account and security.");
      if(r.status===429)fail("Too many attempts. Wait five minutes and try again.");
      if(!r.ok&&path==="admin")fail(({
        400:"Choose a storage limit at least as large as current usage.",
        401:"Confirm your administrator password and try again.",
        403:"You do not have permission to manage this account.",
        409:data.action==="backup-now"?"A backup is already queued or recently completed. Refresh and try again later.":"Reactivate the account before changing its role.",
        412:"Server details changed. Reopen server administration.",
        429:"Wait a minute before trying another change."
      })[r.status]||"Cannot manage this server. Check the connection and server version.");
      if(!r.ok)fail(({
        400:"Check the account details and try again.",
        401:data.ownerSetup?"Invalid or expired owner code. Check the setup file or restart the new container for a fresh code.":path==="register"||path==="signup"?"Invitation expired or already used. Ask for another invitation.":"Could not sign in. Check your username and password.",
        403:path==="invite"?"Sign in with the server owner account first.":"Sign in again before changing account security.",
        404:"This server does not support account sign-in yet.",
        409:path==="finish"?"Use the account linked to this profile.":"That username is taken or the account is already linked.",
        412:"Your vault changed. Sign in again before changing account security.",
        507:"Cloud storage limit reached. Check your account quota.",
        429:"Too many requests or devices. Wait a minute and check Cloud devices."
      })[r.status]||"Cloud account service unavailable. Try again.");
      return r.status===204?null:r.json();
    }
    async function wrapKey(exportKey){
      const material=await crypto.subtle.importKey("raw",enc.encode(exportKey),"HKDF",false,["deriveKey"]);
      return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:new Uint8Array(32),
        info:enc.encode("Kivo Cloud account vault wrapping v1")},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    }
    async function firstRun(steps){
      let address="",error="";
      for(;;){
        const d=steps.page("sync-review","cloud-install");
        d.setAttribute("aria-label","Set up Kivo Cloud");
        m.el(d,"h2","Set up Kivo Cloud");
        m.el(d,"p","Connect to a new server you administer. If you already have an account, choose Sign in instead.");
        const input=m.el(m.el(d,"label","Server address"),"input");
        input.type="url";input.autocomplete="off";input.placeholder="https://cloud.example.com";input.value=address;
        m.el(d,"small","Use the HTTPS address of your reverse proxy. Include a custom port if required.");
        const status=m.el(d,"p",error);
        status.setAttribute("role","status");
        const footer=m.el(d,"footer");
        m.action(footer,"Cancel",()=>steps.next());
        const check=m.action(footer,"Check connection",()=>steps.next(true),"primary");
        input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();check.click();}};
        if(!await steps.wait(input))return;
        address=input.value.trim();
        const u=URL.parse(address);
        if(!u||u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.pathname!=="/"){
          error="Enter an HTTPS address with no path, username or password.";continue;
        }
        status.textContent="Checking the server…";
        let info;
        try{
          const r=await fetch(u.origin+"/v1/setup",{credentials:"omit",cache:"no-store",redirect:"error",
            headers:{"X-Kivo-Storage":"1"},referrerPolicy:"no-referrer",signal:AbortSignal.timeout(10000)});
          if(!r.ok){error="Server returned "+r.status+". Check the proxy destination and install Kivo Cloud 49 or later.";continue;}
          info=await r.json();
        }catch{
          error="Could not verify Kivo Cloud. Check your network, HTTPS certificate and reverse proxy.";continue;
        }
        if(info?.service!=="Kivo Cloud"||info.protocol!==1||!/^\d+\.\d+$/.test(info.version)){
          error="This address did not return a compatible Kivo Cloud server.";continue;
        }
        if(info.setup==="configured"){
          if(!await confirmation("Server already configured","Sign in",box=>m.el(box,"p",u.origin+" already has an account. Sign in with your existing username and password."),steps))return;
          return authenticate({server:u.origin,steps});
        }
        if(info.setup!=="ready"){
          error="Owner setup is inactive. Restart the new container with first-run setup enabled for a fresh code.";continue;
        }
        const code=steps.page("sync-review","cloud-install");
        code.setAttribute("aria-label","Verify server access");
        m.el(code,"h2","Verify server access");
        m.el(code,"p","Connected to Kivo Cloud "+info.version+" · "+u.origin);
        m.el(code,"small","Open cloud48.db.setup in the server’s data volume. The code expires 30 minutes after startup. Only continue if you control this server.");
        const secret=m.el(m.el(code,"label","Owner setup code"),"input");
        secret.type="password";secret.autocomplete="off";secret.spellcheck=false;
        const buttons=m.el(code,"footer");
        m.action(buttons,"Back",()=>steps.next("back"));
        const next=m.action(buttons,"Continue",()=>steps.next("owner"),"primary");
        next.disabled=true;
        secret.oninput=()=>{next.disabled=!/^[A-Za-z0-9_-]{43}$/.test(secret.value.trim());};
        secret.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();next.click();}};
        const choice=await steps.wait(secret),invitation=secret.value.trim();
        secret.value="";
        if(!choice)return;
        if(choice==="back"){error="";continue;}
        return authenticate({server:u.origin,invitation,ownerSetup:true,steps});
      }
    }
    async function form(mode,origin,steps){
      const reset=mode==="reset",signup=!reset&&mode!=="login";
      let server,user,first;
      const result=await m.passwordDialog({id:"sync",steps,title:mode==="owner"?"Create server owner":reset?"Forgot account password?":mode==="link"?"Set up server owner":signup?"Create your Kivo account":"Sign in to Kivo Cloud",
        description:mode==="owner"?"Choose at least 12 characters. This password will also unlock your new encrypted vault. Save the recovery key after setup.":reset?"Use the recovery key you saved when you set up Sync or last changed your vault key. Resetting your password signs out all devices. Your vault passphrase stays the same.":mode==="link"?"Keep this vault and its recovery key. Choose a new account password. Only link a server you operate.":
          signup?"Check the server address. Choose at least 12 characters for the password that will also unlock your new vault.":"Enter your self-hosted server address and account details.",
        detail:origin,label:reset?"Recovery key":"Account password",confirm:signup?"Confirm password":null,minLength:signup?12:1,
        submit:mode==="owner"?"Create server owner":reset?"Continue":mode==="link"?"Link account":signup?"Create account":"Sign in",
        extra(form){
          first=form.querySelector("label");
          function field(label,placeholder){
            const row=m.el(form,"label",label),input=m.el(row,"input");
            form.insertBefore(row,first);input.required=true;input.placeholder=placeholder;
            input.autocomplete="off";input.spellcheck=false;
            return input;
          }
          if(!origin){
            server=field("Server","https://cloud.example.com");server.type="url";
            server.value=Services.prefs.getStringPref("kivo.localSync.lastOrigin","");
          }
          user=field("Username","e.g. alex");user.maxLength=48;user.minLength=3;
          user.pattern="[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,47}";
          user.title="3–48 letters, numbers, dots, hyphens or underscores. Start with a letter or number.";
          if(reset)return ()=>({username:user.value.trim().toLowerCase(),address:origin||server.value.trim()});
          const label=m.el(form,"label",null,"remember-device"),box=m.checkbox(label);
          label.append("Remember this device");box.checked=true;
          queueMicrotask(()=>(server||user).focus());
          return ()=>({username:user.value.trim().toLowerCase(),address:origin||server.value.trim(),save:box.checked});
        }});
      if(!result)return;
      if(!/^[a-z0-9][a-z0-9._-]{2,47}$/.test(result.username))fail("Choose a username of 3–48 characters.");
      const u=URL.parse(result.address);
      if(!u||u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.pathname!=="/")
        fail("Use an HTTPS server address without a path, such as https://cloud.example.com.");
      return {...result,origin:u.origin};
    }
    async function authenticate({link,invitation,server,resume,steps,firstServer,ownerSetup}={}){
      if(!steps)return m.dialogSteps(flow=>authenticate({link,invitation,server,resume,steps:flow,firstServer,ownerSetup}));
      if(firstServer)return firstRun(steps);
      const existing=link?new URL(link.folder):resume?new URL(resume):null;
      const mode=ownerSetup?"owner":link?"link":invitation?"signup":"login";
      const fields=await form(mode,existing?.origin||server,steps);
      if(!fields)return;
      const {origin,username,password,save}=fields;
      const label="account/"+username;
      if(mode!=="login"){
        const token=link?await cloudToken(link.folder):invitation;
        const bytes=link?await accessBytes(link,steps):null;
        if(link&&!bytes)return;
        try{
          const start=await m.opaque("startRegistration",{password});
          const {registrationResponse}=await request(origin,"signup",{username,ownerSetup,request:start.registrationRequest},token);
          const result=await m.opaque("finishRegistration",{password,registrationResponse,clientRegistrationState:start.clientRegistrationState});
          const wrapped=link?hex(await crypt(await wrapKey(result.exportKey),label,bytes,true)):"";
          await request(origin,"register",{username,ownerSetup,record:result.registrationRecord,wrapped,
            vault:existing?.pathname.slice(4)||"home"},token);
          if(link)return {linked:true,username};
        }finally{bytes?.fill(0);}
      }
      const start=await m.opaque("startLogin",{password});
      const {challenge,loginResponse}=await request(origin,"login",{username,request:start.startLoginRequest});
      const result=await m.opaque("finishLogin",{password,loginResponse,clientLoginState:start.clientLoginState});
      const device=({Darwin:"macbook",WINNT:"windows",Linux:"linux"})[Services.appinfo.OS]||"kivo";
      const previous=resume?await cloudToken(resume):null;
      if(resume&&!previous)fail("Reconnect storage before signing in.");
      const auth=await request(origin,"finish",{username,challenge,proof:result.finishLoginRequest,
        device,renew:true,vault:existing?.pathname.slice(4)},previous,steps);
      const url=origin+"/v1/"+auth.vault;
      let raw;
      try{
        if(!validEndpoint(url))fail("Invalid account vault.");
        if(auth.wrapped){
          if(!/^[a-f0-9]{120}$/.test(auth.wrapped))fail("Invalid account key.");
          raw=await crypt(await wrapKey(result.exportKey),label,Uint8Array.from(auth.wrapped.match(/../g),v=>parseInt(v,16)),false);
        }
        if(resume){
          if(!auth.resumed||url!==resume)fail("This profile uses a different vault.");
        }
        if(!resume||auth.token)await saveToken(url,auth.token);
        Services.prefs.setStringPref("kivo.localSync.lastOrigin",origin);
        return {url,raw,save,password,username,signup:mode==="signup"};
      }catch(error){
        raw?.fill(0);
        if(auth.token)await request(origin,"logout",{},auth.token).catch(()=>{});
        throw error;
      }
    }
    async function passwordPrompt(title,description,label,detail,confirm=false,steps){
      const r=await m.passwordDialog({id:"sync",steps,title,description,label,detail,minLength:12,
        confirm:confirm?"Confirm new password":null,submit:confirm?"Save password":"Continue"});
      return r?.password;
    }
    async function change({origin,username,target=username,mode,password,next=password,raw,token,rotation,steps}){
      const base={username,target,mode};
      const login=await m.opaque("startLogin",{password});
      const start={...base,request:login.startLoginRequest};
      const secrets=raw?{password:next,recovery:hex(raw)}:{},states={};
      for(const [field,value] of Object.entries(secrets)){
        states[field]=await m.opaque("startRegistration",{password:value});
        start[field]=states[field].registrationRequest;
      }
      const result=await request(origin,"change",start,token);
      const proof=await m.opaque("finishLogin",{password,clientLoginState:login.clientLoginState,
        loginResponse:result.loginResponse});
      const commit={...base,challenge:result.challenge,proof:proof.finishLoginRequest,...rotation};
      for(const [field,value] of Object.entries(secrets)){
        const registration=await m.opaque("finishRegistration",{password:value,
          clientRegistrationState:states[field].clientRegistrationState,registrationResponse:result[field]});
        commit[field]=registration.registrationRecord;
        if(field==="password")commit.wrapped=hex(await crypt(await wrapKey(registration.exportKey),"account/"+target,raw,true));
      }
      return request(origin,"commit",commit,token,steps);
    }
    async function reset(folder,steps){
      const fields=await form("reset",folder?new URL(folder).origin:null,steps);
      if(!fields)return;
      const {origin,username}=fields,raw=recoveryBytes(fields.password);
      try{
        const next=await passwordPrompt("Reset account password","Sign in again on each device after this change.",
          "New account password",username+" · "+origin,true,steps);
        if(!next)return;
        try{await change({origin,username,mode:"reset",password:hex(raw),next,raw,steps});}
        catch(e){
          if(e.message==="Login failed")fail("Check the server, username and recovery key. Password recovery must already be enabled.");
          throw e;
        }
        return true;
      }finally{raw.fill(0);}
    }
    async function manage(s,username,mode,steps){
      const origin=new URL(s.folder).origin,detail=username+" · "+origin;
      let target=username;
      const labels={enable:"Enable password recovery",others:"Sign out other devices",rename:"Change username",
        edit:"Change account password",rotate:"Update account access"};
      const password=await passwordPrompt(labels[mode],mode==="enable"?
        "Use the recovery key you saved for Kivo Sync to reset a forgotten password. Anyone with a copy can reset your password. If you shared it, rotate your vault key first.":
        "Other devices will be signed out and device invitations canceled. Downloaded copies stay on those devices.",
        "Current account password",detail,false,steps);
      if(!password)return;
      const token=await cloudToken(s.folder);
      const prior='"'+hex(new Uint8Array(await crypto.subtle.digest("SHA-256",s.header)))+'"';
      if(mode==="rotate")return (raw,header)=>change({origin,username,mode,password,raw,token,rotation:{header,prior}});
      let next=password;
      if(mode==="edit"){
        next=await passwordPrompt("New account password","Your vault passphrase and recovery settings stay the same.",
          "New account password",detail,true,steps);
        if(!next)return;
        if(next===password)fail("Choose a different account password.");
      }
      if(mode==="rename"){
        let input;
        if(!await confirmation("Change username","Save",d=>{
          input=m.el(m.el(d,"label","New username"),"input");input.value=username;input.maxLength=48;
        },steps))return;
        target=input.value.trim().toLowerCase();
        if(target===username)return;
        if(!/^[a-z0-9][a-z0-9._-]{2,47}$/.test(target))fail("Use 3–48 letters, numbers, dots, hyphens or underscores. Start with a letter or number.");
        mode="edit";
      }
      const raw=mode==="others"?null:await accessBytes(s,steps);
      if(mode!=="others"&&!raw)return;
      try{
        await change({origin,username,target,mode,password,next,raw,token,rotation:{prior},steps});
        await confirmation("Account updated","Done",d=>m.el(d,"p",mode==="others"?"Other devices signed out.":
          mode==="enable"?"You can now reset your account password with your existing Sync recovery key. To save another copy, go to Settings → Sync → Recovery key.":target+" · Your vault passphrase is unchanged."),steps);
      }finally{raw?.fill(0);}
    }
    async function administer(url,details,title,description,steps){
      const origin=new URL(url).origin;
      const password=await passwordPrompt(title,description,"Administrator password",origin,false,steps);
      if(!password)return;
      const token=await cloudToken(url);
      const start=await m.opaque("startLogin",{password});
      const {challenge,loginResponse}=await request(origin,"admin",{...details,request:start.startLoginRequest},token);
      const proof=await m.opaque("finishLogin",{password,clientLoginState:start.clientLoginState,loginResponse});
      await request(origin,"admin",{...details,challenge,proof:proof.finishLoginRequest},token,steps);
      return true;
    }
    async function factorSettings(url,username,mode,steps){
      const origin=new URL(url).origin;
      const [title,description]={
        enroll:["Set up two-factor authentication","Add a code from an authenticator app when you sign in. After setup, other devices will be signed out and pending device invitations canceled."],
        regenerate:["Replace recovery codes","All previous codes will stop working. Save the new set before closing this window."],
        disable:["Turn off two-factor authentication","Your authenticator and remaining recovery codes will stop working. You will only need your account password to sign in."]
      }[mode];
      const password=await passwordPrompt(title,description,"Account password",username+" · "+origin,false,steps);
      if(!password)return;
      const token=await cloudToken(url);
      let result=await change({origin,username,mode,password,token,steps});
      if(mode==="disable"){
        await confirmation("Two-factor authentication is off","Done",d=>m.el(d,"p","You can set it up again in Account and security."),steps);
        return;
      }
      if(mode==="enroll"){
        if(!/^[A-Z2-7]{32}$/.test(result?.secret))fail("Invalid setup key.");
        const d=steps.page("sync-review","factor-setup");
        d.setAttribute("aria-label","Connect an authenticator");
        m.el(d,"h2","Connect an authenticator");
        m.el(d,"p","Scan this QR code with your authenticator app or enter the setup key manually. Keep both private.");
        const qr=m.el(d,"img");qr.hidden=true;qr.alt="Authenticator setup QR code";
        const field=m.el(m.el(d,"label","Setup key"),"input");
        field.readOnly=true;field.value=result.secret;field.onclick=()=>field.select();
        const footer=m.el(d,"footer");
        const cancel=m.action(footer,"Cancel",()=>steps.next());
        m.action(footer,"Continue",()=>steps.next(true),"primary");
        const choice=steps.wait(cancel);
        const issuer="Kivo ("+new URL(origin).host+")";
        const uri="otpauth://totp/"+encodeURIComponent(issuer)+":"+encodeURIComponent(username)+
          "?secret="+result.secret+"&issuer="+encodeURIComponent(issuer)+"&digits=6&period=30";
        let worker;
        try{
          const {QRCodeWorker}=ChromeUtils.importESModule("moz-src:///browser/components/qrcode/QRCodeWorker.sys.mjs");
          worker=new QRCodeWorker();
          qr.src=await worker.generateFullQRCode(uri,false);qr.hidden=false;
        }catch{ /* The manual key remains available offline. */ }
        finally{await worker?.terminate();}
        const ok=await choice;
        field.value="";qr.removeAttribute("src");
        if(!ok)return;
        result=await request(origin,"activate",{},token,steps);
      }
      if(!Array.isArray(result?.codes)||result.codes.length!==10||
          result.codes.some(code=>!/^[A-F0-9]{4}(-[A-F0-9]{4}){4}$/.test(code)))fail("Could not display recovery codes. Generate a new set.");
      const d=steps.page("sync-review","factor-codes");
      d.setAttribute("aria-label","Save your recovery codes");
      m.el(d,"h2","Save your recovery codes");
      m.el(d,"p","Two-factor authentication is on. Each code replaces your authenticator once. You still need your password or Sync recovery key.");
      const list=m.el(d,"pre",result.codes.join("\n"));
      m.el(d,"p","Save these codes somewhere private. You won’t see them again.");
      const footer=m.el(d,"footer");
      const copy=m.action(footer,"Copy codes",()=>{
        Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(list.textContent);
        copy.textContent="Copied";
      });
      m.action(footer,"Done",()=>steps.next(),"primary");
      await steps.wait(copy);
      list.textContent="";
    }
    return {authenticate,request,reset,manage,administer,factorSettings};
  };
})();

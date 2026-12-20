// Local policy, independent of the synced workspace and client-supplied arguments.
(()=>{
  const m=window.CardFlows,{web,check}=m.mcpTools;
  const globalKey="cardbrowser.mcp.blocked.v1";
  const modes={ask:"Ask for new websites",approved:"Approved websites only",all:"All websites except blocked"};
  const mode=g=>Object.hasOwn(modes,g.mode)?g.mode:"approved";
  const host=u=>u.hostname.toLowerCase().replace(/\.+$/,"");
  const canonical=u=>u.protocol+"//"+host(u)+(u.port?":"+u.port:"");
  function parse(input){
    const rules=new Set();
    for(const token of input.split(/\s+/).filter(Boolean)){
      const wildcard=token.startsWith("*."),bare=!token.includes("://");
      const part=wildcard?token.slice(2):token;
      check(part&&!/[*@\\?#]/.test(part)&&(!wildcard||bare));
      const u=web(bare?"https://"+part:part);
      check(u.pathname==="/"&&host(u)&&(!bare||part.replace(/^\[.*\]/,"").indexOf(":")<0));
      if(wildcard)check(Services.eTLD.getPublicSuffixFromHost(host(u))!==host(u)&&!/^[\d.]+$/.test(host(u)));
      rules.add(bare?(wildcard?"*.":"")+host(u):canonical(u));
    }
    check(rules.size<=250);
    return [...rules];
  }
  function matches(rule,u){
    if(rule.startsWith("*."))return host(u).endsWith(rule.slice(1));
    return rule===host(u)||rule===canonical(u);
  }
  function globalRules(){
    const rules=JSON.parse(Services.prefs.getStringPref(globalKey,"[]"));
    check(Array.isArray(rules));
    return rules;
  }
  function blocked(g,u){
    return [...globalRules(),...(g.blocked||[])].some(r=>matches(r,u));
  }
  function hidden(g,t){
    const s=t.linkedBrowser?.currentURI?.spec;
    return /^https?:/i.test(s)&&blocked(g,new URL(s));
  }
  function publicIP(ip){
    if(ip.includes(":")){
      // Global unicast only. Do not implicitly grant mapped or transition addresses.
      return /^[23][0-9a-f]{3}:/i.test(ip)&&!/^2002:|^2001:(0*:|0*db8:)/i.test(ip);
    }
    if(!/^\d+\.\d+\.\d+\.\d+$/.test(ip))return false;
    const [a,b,c]=ip.split(".").map(Number);
    return a>0&&a<224&&a!==10&&a!==127&&!(a===100&&b>=64&&b<128)&&
      !(a===169&&b===254)&&!(a===172&&b>=16&&b<32)&&!(a===192&&[0,168].includes(b))&&
      !(a===198&&(b===18||b===19||b===51&&c===100))&&!(a===203&&b===0&&c===113);
  }
  async function publicSite(u){
    const h=host(u);
    if(h.startsWith("["))return publicIP(h.slice(1,-1));
    if(!h.includes(".")||/(\.|^)(localhost|internal|lan|local|home|test|invalid|onion|arpa)$/.test(h))return false;
    if(/^[\d.]+$/.test(h))return publicIP(h);
    return new Promise(resolve=>{
      const timeout=setTimeout(()=>resolve(false),3000);
      try{
        Services.dns.asyncResolve(h,Ci.nsIDNSService.RESOLVE_TYPE_DEFAULT,0,null,{
          onLookupComplete(request,result,status){
            clearTimeout(timeout);
            try{
              if(!Components.isSuccessCode(status))return resolve(false);
              const r=result.QueryInterface(Ci.nsIDNSAddrRecord);
              if(!r.hasMore())return resolve(false);
              while(r.hasMore())if(!publicIP(r.getNextAddrAsString()))return resolve(false);
              resolve(true);
            }catch{resolve(false);}
          }
        },null,{});
      }catch{clearTimeout(timeout);resolve(false);}
    });
  }
  async function decision(g,u,session){
    check(!blocked(g,u),"Website blocked by Kivo.");
    if(session.has(u.origin)||(g.sites||[]).some(r=>!r.startsWith("*.")&&matches(r,u)))return "allow";
    const wild=g.sites?.some(r=>r.startsWith("*.")&&matches(r,u));
    if((mode(g)==="all"||wild)&&await publicSite(u))return "allow";
    check(mode(g)!=="approved","Website needs explicit approval in Kivo settings.");
    return "ask";
  }
  m.mcpSites={modes,mode,parse,blocked,hidden,decision,globalRules,globalKey};
})();

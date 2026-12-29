// Profile-wide adapter between Places, Library metadata and encrypted sync rows.
// Read Places in one query. Only Places APIs may write bookmarks.
import { PlacesUtils } from "resource://gre/modules/PlacesUtils.sys.mjs";
import { libraryReady,saveLibrary,flushLibrary,libraryFor,containerHistory,applyContainerVisits } from "chrome://browser/content/LibraryStore.sys.mjs";
import { same,canonical,mergeRows } from "chrome://browser/content/SyncMerge.sys.mjs";
import { covers,standard } from "chrome://browser/content/ContainerSync.sys.mjs";

const B=PlacesUtils.bookmarks, roots=new Set(B.userContentRoots);
// Recheck on any Places or metadata edit, without scanning the entire tree
// at every idle folder poll. A manual sync always reads fresh data.
export let revision=0;
const changed=()=>{
  revision++;
  Services.obs.notifyObservers(null,"kivo-library-snapshot-needed");
};
PlacesUtils.observers.addListener(["bookmark-added","bookmark-removed","bookmark-moved",
  "bookmark-url-changed","bookmark-title-changed"],changed);
Services.obs.addObserver(changed,"kivo-library-changed");
export const newGuid=()=>PlacesUtils.history.makeGuid();
export const unfiled=B.unfiledGuid;

// Named bookmarks and all history use portable container IDs. The Places
// bookmark tree continues to use its original format and folder metadata.
const historyChanged=()=>{
  historyRevision++;
  Services.obs.notifyObservers(null,"kivo-library-snapshot-needed");
};
export let historyRevision=0;
PlacesUtils.observers.addListener(["page-visited","page-removed","history-cleared"],historyChanged);
Services.obs.addObserver(historyChanged,"kivo-container-history-changed");

async function visits(context){
  if(context)return containerHistory(context,"",-1);
  const db=await PlacesUtils.promiseDBConnection();
  const result=await db.executeCached(`SELECT url,coalesce(title,url),last_visit_date FROM moz_places
    WHERE hidden=0 AND last_visit_date IS NOT NULL AND (url LIKE :https OR url LIKE :http)`,
    {https:"https://%",http:"http://%"});
  return result.map(row=>({url:row.getResultByIndex(0),title:row.getResultByIndex(1),stamp:row.getResultByIndex(2)}));
}

async function capture(prefix,context,digest){
  const result=new Map();
  if(prefix.startsWith("b/")){
    const shelf=libraryFor(await libraryReady,context);
    for(const {guid,url,title} of shelf.books){
      if(!web(url))continue;
      const meta=shelf.meta[guid]||{};
      result.set(prefix+guid,{url,title:title||"",groups:meta.groups||[],tags:meta.tags||"",
        note:meta.note||"",later:!!meta.later,read:!!meta.read});
    }
  }else{
    const history=await visits(context);
    for(let i=0;i<history.length;i+=128){
      await Promise.all(history.slice(i,i+128).map(async({url,title,stamp})=>{
        if(web(url))result.set(prefix+await digest(url),{url,title,stamp:Math.floor(stamp/1000)});
      }));
    }
  }
  return result;
}

async function verify(prefix,key,row,digest){
  const token=key.slice(prefix.length);
  const history=prefix.startsWith("h/");
  requireValid(history?/^[0-9a-f]{64}$/.test(token):uuid.test(token));
  const clock=Object.entries(row?.clock||{});
  requireValid(clock.length&&clock.every(([id,n])=>uuid.test(id)&&Number.isSafeInteger(n)&&n>0));
  const v=row.data;
  if(v===null)return;
  requireValid(v&&web(v.url)&&text(v.title));
  if(history){
    requireValid(Number.isSafeInteger(v.stamp)&&v.stamp>0&&v.stamp<=Number.MAX_SAFE_INTEGER/1000&&
      await digest(v.url)===token);
  }else{
    requireValid(text(v.note)&&text(v.tags)&&typeof v.later==="boolean"&&typeof v.read==="boolean"&&
      Array.isArray(v.groups)&&v.groups.every(text));
  }
}

// A clear beats concurrent stale copies. A subsequent visit covers the
// tombstone. Keep all maximal candidates until the last peer has been read.
function resolve(live){
  const clock={};
  for(const row of live)for(const [id,n] of Object.entries(row.clock))clock[id]=Math.max(clock[id]||0,n);
  const rank=r=>r.data===null?Infinity:r.data.stamp||0;
  const winner=live.reduce((a,b)=>rank(a)>rank(b)||rank(a)===rank(b)&&canonical(a.data)>=canonical(b.data)?a:b);
  return {clock,data:winner.data};
}

export async function planScoped(contexts,previous,replicas,device,localChanges,hash){
  const saved=new Map(previous),published=[],actions=[];
  // Only trust a URL/key association after verification. Use the local
  // checkpoint to avoid rehashing every visit for each device on every poll.
  const hashes=new Map();
  for(const [key,row] of saved){
    if(key.startsWith("h/")&&row.data)hashes.set(row.data.url,key.split("/")[2]);
  }
  function digest(url){
    if(!hashes.has(url))hashes.set(url,hash(url));
    return hashes.get(url);
  }
  for(const [prefix,context] of contexts){
    const base=Array.from(saved).filter(([k])=>k.startsWith(prefix));
    const local=await capture(prefix,context,digest);
    const entries=new Map();
    function add(k,row){
      const live=entries.get(k)||[];
      if(live.some(v=>covers(v,row)))return;
      entries.set(k,[...live.filter(v=>!covers(row,v)),row]);
    }
    for(const [k,r] of localChanges(base,local,device))add(k,r);
    for(const replica of replicas){
      if(!replica.scopedLibrary)continue;
      requireValid(Array.isArray(replica.scopedLibrary));
      for(const [k,row] of replica.scopedLibrary){
        if(!k.startsWith(prefix))continue;
        await verify(prefix,k,row,digest);
        add(k,row);
      }
    }
    const changes=[];
    for(const [k,live] of entries){
      const row=resolve(live);
      saved.set(k,row);
      published.push([k,row]);
      const before=local.get(k)||null;
      if(!same(before,row.data))changes.push({id:k.slice(prefix.length),before,after:row.data});
    }
    if(changes.length)actions.push({prefix,context,changes});
  }
  const sort=([a],[b])=>a.localeCompare(b);
  return {saved:[...saved].sort(sort),published:published.sort(sort),async apply(allowed){
    for(const {prefix,context,changes} of actions){
      const current=await capture(prefix,context,digest);
      if(!allowed()||changes.some(({id,before})=>!same(current.get(prefix+id)||null,before)))
        throw Error("Library changed during sync");
      if(prefix.startsWith("b/")){
        const shelf=libraryFor(await libraryReady,context);
        for(const {id,after} of changes){
          const i=shelf.books.findIndex(b=>b.guid===id);
          if(!after){
            if(i>=0)shelf.books.splice(i,1);
            delete shelf.meta[id];
          }else{
            const {url,title,groups,tags,note,later,read}=after;
            if(i>=0)Object.assign(shelf.books[i],{url,title});
            else shelf.books.unshift({guid:id,title,url,stamp:Date.now()*1000});
            shelf.meta[id]={...shelf.meta[id],groups,tags,note,later,read};
            for(const name of groups)if(!shelf.collections.includes(name))shelf.collections.push(name);
          }
        }
        saveLibrary();
        await flushLibrary();
      }else if(context){
        await applyContainerVisits(context,changes,allowed);
      }else{
        const remove=changes.filter(c=>!c.after).map(c=>new URL(c.before.url));
        if(remove.length)await PlacesUtils.history.remove(remove);
        for(const {after} of changes){
          if(!allowed())throw Error("Sync interrupted");
          if(after)await PlacesUtils.history.insert({url:new URL(after.url),title:after.title,
            visits:[{date:new Date(Math.min(Date.now(),after.stamp))}]});
        }
      }
    }
  }};
}
const guid=/^[a-zA-Z0-9_-]{12}$/, uuid=/^[a-f0-9-]{36}$/;
const id=()=>Services.uuid.generateUUID().toString().slice(1,-1);
const text=x=>typeof x==="string";
function web(url){
  try{
    const u=new URL(url);
    return text(url) && ["http:","https:"].includes(u.protocol) && !u.username && !u.password;
  }catch{return false;}
}
function requireValid(ok){
  if(!ok)throw Object.assign(Error("Invalid Library data"),{notice:"Library data could not be verified. No merge was made."});
}
function validate(key,v){
  const [kind,k,...rest]=key.split("/");
  requireValid(!rest.length && (kind==="place"?guid.test(k)&&!roots.has(k)&&k!==B.rootGuid&&k!==B.tagsGuid:
    ["collection","saved"].includes(kind)&&uuid.test(k)));
  if(v===null)return;
  if(kind==="place"){
    requireValid(text(v.title)&&text(v.parent)&&guid.test(v.parent)&&v.parent!==k);
    if(v.folder===true){requireValid(!v.url);return;}
    requireValid(web(v.url)&&text(v.note)&&text(v.tags)&&typeof v.read==="boolean"&&typeof v.later==="boolean"&&
      Array.isArray(v.groups)&&v.groups.every(x=>text(x)&&uuid.test(x)));
  }else{
    requireValid(text(v.name)&&v.name.trim());
    if(kind==="saved")requireValid(Array.isArray(v.pages)&&v.pages.every(p=>web(p.url)&&text(p.title)&&typeof p.pin==="boolean"));
  }
}
export function validateLibrary(rows){
  requireValid(Array.isArray(rows));
  const keys=new Set();
  for(const [k,r] of rows){
    requireValid(!keys.has(k)&&r.clock&&Object.keys(r.clock).length>0);
    keys.add(k);
    validate(k,r.data);
  }
}
function savedEntries(state){
  return state.saved.filter(s=>!s.localOnly).map(({id,name,pages})=>["saved/"+id,{name,pages}]);
}
export async function captureSaved(){
  return JSON.parse(JSON.stringify(savedEntries(await libraryReady)));
}
export async function applySaved(before,after,allowed){
  const state=await libraryReady;
  requireValid(allowed()&&same(savedEntries(state),before));
  state.saved=[...state.saved.filter(s=>s.localOnly),
    ...after.map(([key,{name,pages}])=>({id:key.slice(6),name,pages}))];
  saveLibrary();
  await flushLibrary();
}

// External-link rules are profile records. Keep Firefox container numbers on
// this machine, and never publish a destination in a local-only workspace.
export async function routeSource(scope){
  const state=await libraryReady;
  const before=JSON.stringify(state.rules);
  const rules=JSON.parse(before);
  const shared=r=>!r.localOnly&&!scope.local.has(r.workspace)&&!scope.local.has(r.flow);
  const selected=rules.filter(shared);
  const loose=new Map();
  for(const [key,v] of scope.records)if(key.startsWith("flow/")&&v.item.unassigned)loose.set(v.parent,v.item.id);
  return {state,before,rules,shared,selected,loose,contexts:new Set(selected.filter(r=>r.context>0).map(r=>r.context))};
}
function validateRoutes(entries){
  requireValid(Array.isArray(entries));
  const keys=new Set();
  for(const [key,row] of entries){
    requireValid(typeof key==="string"&&key.startsWith("route/")&&uuid.test(key.slice(6))&&!keys.has(key));
    keys.add(key);
    const clock=Object.entries(row.clock||{});
    requireValid(clock.length&&clock.every(([id,n])=>uuid.test(id)&&Number.isSafeInteger(n)&&n>0));
    const v=row.data;
    if(v===null)continue;
    requireValid(v&&text(v.pattern)&&/^(\*\.)?[\w-]+(\.[\w-]+)*$/.test(v.pattern)&&
      (v.aliases===undefined||Array.isArray(v.aliases)&&v.aliases.length<=32&&
        new Set(v.aliases).size===v.aliases.length&&v.aliases.every(x=>typeof x==="string"&&x!==v.pattern&&
          x.length<=255&&/^(\*\.)?[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(x)))&&
      text(v.workspace)&&v.workspace.length&&text(v.flow)&&v.flow.length&&typeof v.enabled==="boolean"&&
      (v.container==="inherit"||text(v.container)&&uuid.test(v.container))&&Number.isSafeInteger(v.order)&&v.order>=0);
  }
}
export function planRoutes(source,prior,replicas,mapping,device,localChanges){
  const {state,before,rules,shared,selected}=source;
  const local=new Map();
  const untouched=new Set(rules.filter(r=>!shared(r)).map(r=>"route/"+r.id));
  // An unrelated removal must not rewrite every following rule. Only a
  // deliberate reorder needs to publish new priority numbers for peers.
  const old=new Map(prior||[]);
  let last=-1;
  const positions=selected.map(r=>{
    const order=old.get("route/"+r.id)?.data?.order??last+1;
    last=order;
    return order;
  });
  const reordered=positions.some((n,i)=>i&&n<positions[i-1]);
  for(const r of selected){
    const container=r.context===-1?"inherit":r.context===0?standard:r.pendingContainer??mapping.byLocal?.get(r.context);
    requireValid(!!container);
    local.set("route/"+r.id,{pattern:r.pattern,...(r.aliases?.length?{aliases:r.aliases}:{}),workspace:r.workspace,flow:source.loose.get(r.workspace)===r.flow?"@unassigned":r.flow,container,enabled:r.enabled,order:reordered?local.size:positions[local.size]});
  }
  const rows=localChanges((prior||[]).filter(([k])=>!untouched.has(k)),local,device);
  const rank=v=>[v.pattern,v.workspace,v.flow,v.container,Number(v.enabled),v.order,...(v.aliases||[])].join("\n");
  for(const peer of replicas){
    if(!peer.routing)continue;
    validateRoutes(peer.routing);
    mergeRows(rows,peer.routing.filter(([k])=>!untouched.has(k)),new Set(),(_,a,b,clock)=>({
      clock,data:a.data===null||b.data===null?null:rank(a.data)<rank(b.data)?a.data:b.data
    }));
  }
  const entries=[...rows].sort(([a],[b])=>a.localeCompare(b));
  validateRoutes(entries);
  return {entries, async apply(allowed){
    const queue=liveEntries(entries).sort(([,a],[,b])=>a.order-b.order).map(([key,v])=>{
      const context=v.container==="inherit"?-1:v.container===standard?0:mapping.byID?.get(v.container)??-2;
      return {id:key.slice(6),workspace:v.workspace,flow:v.flow==="@unassigned"?source.loose.get(v.workspace)??v.flow:v.flow,pattern:v.pattern,...(v.aliases?.length?{aliases:v.aliases}:{}),enabled:v.enabled,context,
        ...(context===-2?{pendingContainer:v.container}:{})};
    });
    const result=rules.flatMap(r=>shared(r)?queue.splice(0,1):[r]).concat(queue);
    requireValid(allowed()&&JSON.stringify(state.rules)===before);
    if(same(result,rules))return;
    state.rules=result;
    saveLibrary();
    await flushLibrary();
  }};
}

export async function captureLibrary(){
  const state=await libraryReady,db=await PlacesUtils.promiseDBConnection();
  const rows=await db.executeCached(`WITH RECURSIVE tree(id,guid,parent,type,title,fk) AS (
    SELECT id,guid,NULL,type,title,fk FROM moz_bookmarks WHERE guid IN (:toolbar,:menu,:unfiled,:mobile)
    UNION ALL SELECT b.id,b.guid,t.guid,b.type,b.title,b.fk FROM moz_bookmarks b JOIN tree t ON b.parent=t.id
  ) SELECT t.guid,t.parent,t.type,coalesce(t.title,''),p.url FROM tree t
    LEFT JOIN moz_places p ON p.id=t.fk WHERE t.parent IS NOT NULL ORDER BY t.id`,
    {toolbar:B.toolbarGuid,menu:B.menuGuid,unfiled:B.unfiledGuid,mobile:B.mobileGuid});
  const groups=new Map(state.collectionIds);
  const result=state.collectionIds.map(([name,k])=>["collection/"+k,{name}]);
  result.push(...savedEntries(state));
  for(const row of rows){
    const [k,parent,type,title,url]=[0,1,2,3,4].map(i=>row.getResultByIndex(i));
    if(type===B.TYPE_FOLDER)result.push(["place/"+k,{parent,title,folder:true}]);
    if(type!==B.TYPE_BOOKMARK||!web(url))continue;
    const meta=state.meta[k]||{};
    result.push(["place/"+k,{parent,title,url,groups:(meta.groups||[]).map(n=>groups.get(n)).filter(Boolean).sort(),
      tags:meta.tags||"",note:meta.note||"",later:!!meta.later,read:!!meta.read}]);
  }
  return JSON.parse(JSON.stringify(result));
}

// Aliases are local to this vault. Never replace the GUID of a user's Places
// bookmark just because another profile saved the same address.
export function translate(entries,aliases){
  const map=new Map(aliases);
  const key=k=>map.get(k)||k;
  const ref=(kind,k)=>key(kind+"/"+k).split("/")[1];
  return entries.map(([k,v])=>{
    if(!k.startsWith("place/"))return [key(k),v];
    const item={...v,parent:ref("place",v.parent)};
    if(v.groups)item.groups=v.groups.map(g=>ref("collection",g)).sort();
    return [key(k),item];
  });
}
export function liveEntries(rows){
  return [...rows].filter(([,r])=>r.data!==null).map(([k,r])=>[k,r.data]);
}
function depthOrder(entries){
  const depths=new Map([...roots].map(x=>[x,0]));
  const places=entries.filter(([k])=>k.startsWith("place/")).map(([k,v])=>[k.slice(6),v]);
  const lookup=new Map(places);
  function depth(k,chain=0){
    if(depths.has(k))return depths.get(k);
    const v=lookup.get(k);
    requireValid(v&&chain<256&&(roots.has(v.parent)||lookup.get(v.parent)?.folder===true));
    const n=1+depth(v.parent,chain+1);
    depths.set(k,n);
    return n;
  }
  for(const [k] of places)depth(k);
  return places.sort(([a],[b])=>depths.get(a)-depths.get(b));
}
export function matches(local,remote){
  const aliases=[],duplicates=[],taken=new Set(),known=new Map(remote),localIds=new Set(local.map(([k])=>k));
  function pair(k,other){
    if(k!==other)aliases.push([k,other]);
    taken.add(other);
  }
  for(const [key,v] of local){
    if(!key.startsWith("collection/"))continue;
    if(known.has(key))continue;
    const match=remote.find(([k,r])=>k.startsWith("collection/")&&!localIds.has(k)&&r.name===v.name&&!taken.has(k));
    if(match)pair(key,match[0]);
  }
  const targets=new Map(),byParent=new Map();
  const signature=(v,parent)=>JSON.stringify([parent,v.folder?"folder":"page",v.folder?v.title:v.url]);
  for(const [k,v] of remote){
    if(!k.startsWith("place/")||localIds.has(k))continue;
    const sig=signature(v,v.parent);
    if(!targets.has(sig))targets.set(sig,[]);
    targets.get(sig).push(k);
  }
  for(const [k,v] of depthOrder(local)){
    const key="place/"+k;
    if(known.has(key))continue;
    const other=targets.get(signature(v,byParent.get(v.parent)||v.parent))?.shift();
    if(!other)continue;
    if(v.folder){pair(key,other);byParent.set(k,other.slice(6));}
    else duplicates.push({key,other,title:v.title||v.url,url:v.url,remote:known.get(other)});
  }
  return {aliases,duplicates};
}

export async function applyLibrary(before,after,stillAllowed){
  requireValid(new Map(after).size===after.length);
  for(const [k,v] of after)validate(k,v);
  const next=depthOrder(after),old=depthOrder(before);
  const previous=new Map(old),desired=new Map(next);
  const state=await libraryReady;
  const check=()=>{
    if(!stillAllowed())throw Object.assign(Error("Provider changed"),{notice:"Library changed during sync. Retry to review the latest data."});
  };
  const initial=JSON.stringify([state.meta,state.collectionIds,state.saved]);
  const guard=async(k,v)=>{
    const item=await B.fetch(k);
    check();
    requireValid(v?item&&item.parentGuid===v.parent&&(item.title||"")===v.title&&
      (v.folder?item.type===B.TYPE_FOLDER:item.url?.href===v.url):!item);
  };
  // Preflight all affected GUIDs, including collisions with unsupported local URLs.
  const changes=next.filter(([k,v])=>{
    const p=previous.get(k);
    return !p||p.parent!==v.parent||p.title!==v.title||p.url!==v.url;
  });
  const removed=old.reverse().filter(([k])=>!desired.has(k));
  for(const [k,v] of changes){
    if(previous.has(k))requireValid(!!previous.get(k).folder===!!v.folder);
    await guard(k,previous.get(k));
  }
  for(const [k] of removed)await guard(k,previous.get(k));
  for(const [k,v] of changes){
    const p=previous.get(k);
    await guard(k,p);
    const item={guid:k,title:v.title};
    if(!v.folder)item.url=v.url;
    if(!p)await B.insert({...item,parentGuid:v.parent,type:v.folder?B.TYPE_FOLDER:B.TYPE_BOOKMARK});
    else{
      if(p.parent!==v.parent)Object.assign(item,{parentGuid:v.parent,index:B.DEFAULT_INDEX});
      await B.update(item);
    }
  }
  for(const [k,v] of removed){
    await guard(k,v);
    await B.remove(k,{preventRemovalOfNonEmptyFolders:true});
  }
  check();
  requireValid(initial===JSON.stringify([state.meta,state.collectionIds,state.saved]));
  const names=new Map(),used=new Set(),saved=[];
  for(const [key,v] of after){
    const [kind,k]=key.split("/");
    if(kind==="collection"){
      let name=v.name;
      for(let i=2;used.has(name);i++)name=v.name+" ("+i+")";
      names.set(k,name);used.add(name);
    }
    if(kind==="saved")saved.push({id:k,name:v.name,pages:v.pages});
  }
  for(const [k] of removed)delete state.meta[k];
  for(const [k,v] of next)if(!v.folder){
    const {tags,note,read,later}=v;
    const groups=v.groups.map(g=>names.get(g)).filter(Boolean);
    if(groups.length||tags||note||read||later)state.meta[k]={groups,tags,note,read,later};
    else delete state.meta[k];
  }
  state.collections=[...used];
  state.collectionIds=[...names].map(([k,n])=>[n,k]);
  state.saved=[...state.saved.filter(s=>s.localOnly),...saved];
  saveLibrary();
  await flushLibrary();
}

// Recovery is additive. Put recovered bookmarks in a distinct folder, never
// roll back a live Places tree or reuse identifiers of deleted synced records.
export async function recoverLibrary(entries){
  const before=await captureLibrary(),aliases=[];
  const folder=PlacesUtils.history.makeGuid();
  for(const [key,v] of entries){
    validate(key,v);
    const kind=key.split("/")[0];
    aliases.push([key,kind+"/"+(kind==="place"?PlacesUtils.history.makeGuid():id())]);
  }
  const copies=translate(entries,aliases).map(([k,v])=>[k,k.startsWith("place/")?
    {...v,parent:roots.has(v.parent)?folder:v.parent}:{...v,name:v.name+" (recovered)"}]);
  await applyLibrary(before,[...before,["place/"+folder,{parent:B.unfiledGuid,title:"Recovered Library",folder:true}],...copies],()=>true);
}

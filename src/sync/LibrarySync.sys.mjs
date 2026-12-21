// Profile-wide adapter between Places, Library metadata and encrypted sync rows.
// Read Places in one query. Only Places APIs may write bookmarks.
import { PlacesUtils } from "resource://gre/modules/PlacesUtils.sys.mjs";
import { libraryReady,saveLibrary,flushLibrary } from "chrome://browser/content/LibraryStore.sys.mjs";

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
  for(const {id:k,name,pages} of state.saved)result.push(["saved/"+k,{name,pages}]);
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
  state.saved=saved;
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

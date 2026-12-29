// Places and its existing metadata belong to No container. Named containers
// never insert their URLs into the profile-wide bookmark or history indexes.
import { JSONFile } from "resource://gre/modules/JSONFile.sys.mjs";
import { Sqlite } from "resource://gre/modules/Sqlite.sys.mjs";
import { PrivateBrowsingUtils } from "resource://gre/modules/PrivateBrowsingUtils.sys.mjs";
const file=new JSONFile({path:PathUtils.join(PathUtils.profileDir,"kivo-library.json")});
const id=()=>Services.uuid.generateUUID().toString().slice(1,-1);
function identify(state){
  const known=new Map(state.collectionIds);
  state.collectionIds=state.collections.map(name=>[name,known.get(name)||id()]);
  for(const flow of state.saved||[]) flow.id??=id();
  for(const rule of state.rules||[]) rule.id??=id();
}
export const libraryReady=file.load().then(()=>{
  const state=file.data;
  state.collections??=[];
  state.meta??={};
  state.saved??=[];
  state.rules??=[];
  if(!state.collectionIds || state.saved.some(s=>!s.id) || state.rules.some(r=>!r.id)){
    identify(state);
    file.saveSoon();
  }
  return state;
});
export function saveLibrary(){
  identify(file.data);
  for(const data of Object.values(file.data.containerLibraries||{}))identify(data);
  file.saveSoon();
  Services.obs.notifyObservers(null,"kivo-library-changed");
}

// Only bookmark fields are partitioned here. In particular, routing rules
// and saved Flows are still owned by the profile and its existing sync adapter.
export function libraryFor(profile,context){
  if(context===0)return profile;
  if(!Number.isSafeInteger(context)||context<1)throw Error("Missing container");
  const shelves=profile.containerLibraries??={};
  return shelves[context]??={collections:[],collectionIds:[],meta:{},books:[]};
}

export function namedBookmarks(data){
  return {
    async fetch(key){
      const index=data.books.findIndex(b=>typeof key==="string"?b.guid===key:b.url===key.url);
      const item=data.books[index];
      return item&&{...item,index,url:new URL(item.url),dateAdded:new Date(item.stamp/1000)};
    },
    async insert({url,title,guid=id(),dateAdded=new Date(),index=0}){
      if(data.books.some(b=>b.guid===guid))throw Error("Bookmark already exists");
      const book={guid,title,url,stamp:dateAdded.getTime()*1000};
      data.books.splice(index,0,book);
      return book;
    },
    async update({guid,title,url}){
      const book=data.books.find(b=>b.guid===guid);
      if(!book)throw Error("This bookmark no longer exists.");
      return Object.assign(book,{title,url});
    },
    async remove(items){
      const ids=new Set(items.map(b=>b.guid));
      data.books=data.books.filter(b=>!ids.has(b.guid));
    }
  };
}

// History is unbounded and updated on navigation. Keep it out of the JSON
// checkpoint and index by identity and URL, including the title and timestamp.
let opening;
async function openHistory(){
  const db=await Sqlite.openConnection({path:"kivo-container-history.sqlite"});
  Sqlite.shutdown.addBlocker("Kivo container visits",()=>db.close());
  await db.execute(`CREATE TABLE IF NOT EXISTS visits (
    context INTEGER NOT NULL CHECK(context>0),url TEXT NOT NULL,title TEXT,
    stamp INTEGER NOT NULL,PRIMARY KEY(context,url))`);
  await db.execute("CREATE INDEX IF NOT EXISTS recent ON visits(context,stamp DESC)");
  return db;
}
const historyDB=()=>opening??=openHistory();
const changed=()=>Services.obs.notifyObservers(null,"kivo-container-history-changed");
export async function recordVisit(browser,uri,titleOnly=false){
  if(browser.kivoReceived)return;
  const context=Number(browser.getAttribute("usercontextid"));
  if(!context || !uri || !["https","http"].includes(uri.scheme) || uri.userPass ||
     PrivateBrowsingUtils.isBrowserPrivate(browser) ||
     !Services.prefs.getBoolPref("places.history.enabled",true))return;
  const url=uri.spec,stamp=Date.now()*1000;
  const title=titleOnly?browser.contentTitle:null;
  if(titleOnly&&!title)return;
  const db=await historyDB();
  if(titleOnly){
    await db.executeCached("UPDATE visits SET title=:title WHERE context=:context AND url=:url",
      {context,url,title});
  }else{
    await db.executeCached(`INSERT INTO visits(context,url,stamp) VALUES(:context,:url,:stamp)
      ON CONFLICT(context,url) DO UPDATE SET stamp=excluded.stamp`,{context,url,stamp});
  }
  changed();
}
export async function containerHistory(context,q="",limit=500){
  const db=await historyDB();
  return (await db.executeCached(`SELECT url,coalesce(title,url),stamp FROM visits
    WHERE context=:context AND (:q='' OR instr(lower(url),lower(:q)) OR instr(lower(title),lower(:q)))
    ORDER BY stamp DESC LIMIT :limit`,{context,q,limit})).map(row=>({
      guid:row.getResultByIndex(0),url:row.getResultByIndex(0),
      title:row.getResultByIndex(1),stamp:row.getResultByIndex(2)
    }));
}
// The sync checkpoint uses milliseconds. Preserve local microseconds on an
// equal visit and never clear a newer visit that arrived during a sync.
export async function applyContainerVisits(context,changes,allowed){
  if(!Number.isSafeInteger(context)||context<1)throw Error("Missing container");
  const db=await historyDB();
  await db.executeTransaction(async()=>{
    for(const {before,after} of changes){
      if(!allowed())throw Error("Sync interrupted");
      if(after){
        await db.executeCached(`INSERT INTO visits(context,url,title,stamp)
          VALUES(:context,:url,:title,:stamp) ON CONFLICT(context,url) DO UPDATE
          SET title=excluded.title,stamp=max(visits.stamp,excluded.stamp)
          WHERE visits.stamp/1000<=excluded.stamp/1000`,
          {context,url:after.url,title:after.title,stamp:after.stamp*1000});
      }else{
        await db.executeCached("DELETE FROM visits WHERE context=:context AND url=:url AND stamp/1000<=:stamp",
          {context,url:before.url,stamp:before.stamp});
      }
    }
  });
  changed();
}
export async function removeVisits(context,urls=null){
  const db=await historyDB();
  if(urls)await db.executeCached("DELETE FROM visits WHERE context=:context AND url IN (SELECT value FROM json_each(:urls))",
    {context,urls:JSON.stringify(urls)});
  else await db.executeCached("DELETE FROM visits WHERE context=:context",{context});
  changed();
}
export async function sanitizeContainerHistory(range){
  if(!opening&&!await IOUtils.exists(PathUtils.join(PathUtils.profileDir,"kivo-container-history.sqlite")))return;
  const db=await historyDB();
  if(range)await db.executeCached("DELETE FROM visits WHERE stamp BETWEEN :start AND :end",
    {start:range[0],end:range[1]});
  else await db.execute("DELETE FROM visits");
  changed();
}
export async function searchContainer(context,query,limit=20,{books=true,history=true}={}){
  const data=libraryFor(await libraryReady,context);
  const results=new Map(),q=query.toLowerCase();
  if(books)for(const b of data.books){
    if((b.title+" "+b.url).toLowerCase().includes(q))results.set(b.url,{...b,bookmarked:true});
    if(results.size>=limit)break;
  }
  if(history&&results.size<limit)for(const x of await containerHistory(context,q,limit)){
    if(!results.has(x.url))results.set(x.url,x);
    if(results.size>=limit)break;
  }
  return [...results.values()];
}
export async function flushLibrary(){
  // A sync checkpoint must not get ahead of the deferred JSONFile write.
  await file._save();
}

// Local delivery state is independent of Places and the optional Library provider.
// A folder disconnect must never forward a queued link to a different vault.
const mail=new JSONFile({path:PathUtils.join(PathUtils.profileDir,"kivo-handoff.json")});
let loading;
const pendingMail=new WeakSet();
export function mailboxDirty(box){return pendingMail.has(box);}
export async function mailbox(vault,device){
  await (loading??=mail.load());
  return mail.data[vault+"/"+device]??={outgoing:[],received:[],seen:[],hidden:[],revision:0};
}
export async function saveMailbox(box){
  const revision=++box.revision;
  pendingMail.add(box);
  mail.saveSoon();
  await mail._save();
  if(box.revision===revision)pendingMail.delete(box);
  Services.obs.notifyObservers(null,"kivo-handoff-changed");
}

// One owner per profile. Only plain Kivo data crosses the window boundary.
import { Sqlite } from "resource://gre/modules/Sqlite.sys.mjs";
import { boundedHistory, combinedHistory } from "chrome://browser/content/NoteHistory.sys.mjs";
import { captureLibrary } from "chrome://browser/content/LibrarySync.sys.mjs";
import { setTimeout, clearTimeout } from "resource://gre/modules/Timer.sys.mjs";

const directory = PathUtils.join(PathUtils.profileDir, "kivo-backups");
const path = PathUtils.join(PathUtils.profileDir, "kivo.sqlite");
const copy = value => JSON.parse(JSON.stringify(value));
const uuid = () => Services.uuid.generateUUID().toString().slice(1,-1);
const listeners = new Set();
let db, opening, current, dirty, timer, failure, pending = Promise.resolve();
// The store owns the parsed snapshot. Windows only receive its immutable
// string, also used for SQLite writes and Sync's concurrent edit checks.
let currentData;
function setWorkspace(raw) {
  if (typeof raw !== "string") throw Error("Invalid workspace data");
  current = check(JSON.parse(raw));
  currentData = raw;
}
let syncState=null,writtenSync=null;
let libraryTimer;
Services.obs.addObserver(()=>{
  if(!current||!listeners.size||libraryTimer)return;
  libraryTimer=setTimeout(()=>{
    libraryTimer=null;
    if(listeners.size)queue(()=>snapshot(currentData)).catch(()=>console.warn("Library snapshot deferred"));
  },1000);
},"kivo-library-snapshot-needed");
const limits = () => Math.max(1, Math.min(100, Services.prefs.getIntPref("cardbrowser.snapshotCount", 10)));

function check(state) {
  if (state?.version !== 1 || !state.spaces?.length ||
      !Array.isArray(state.notes) || !Array.isArray(state.history) || !Array.isArray(state.bends))
    throw Error("Invalid Kivo backup");
  const ids = new Set();
  function unique(item) {
    if (!/^[a-zA-Z0-9_{}-]{1,100}$/.test(item.id || "") || ids.has(item.id))
      throw Error("Missing or repeated identifier");
    ids.add(item.id);
  }
  for (const w of state.spaces) {
    unique(w);
    if (!w.flows?.length || typeof w.name !== "string") throw Error("Invalid workspace");
    for (const f of w.flows) {
      unique(f);
      if (!Array.isArray(f.pages) || typeof f.name !== "string") throw Error("Invalid flow");
      for (const t of f.pages) {
        unique(t);
        if (typeof t.url !== "string" || typeof t.title !== "string") throw Error("Invalid page fields "+typeof t.url+" "+typeof t.title);
      }
    }
  }
  for (const n of state.notes) {
    unique(n);
    if (typeof n.body !== "string" || typeof n.title !== "string") throw Error("Invalid note");
    if (n.asset && (!/^[a-f0-9]{64}$/.test(n.asset.hash) || typeof n.asset.name!=="string" ||
        !Number.isSafeInteger(n.asset.size) || n.asset.size<0 || !Number.isFinite(n.w) || !Number.isFinite(n.h)))
      throw Error("Invalid attachment");
  }
  return state;
}

function merge(base, incoming, recovery) {
  const data = copy(check(incoming));
  const names = new Set(base.spaces.map(w=>w.name));
  const ids = new Map();
  // Distinct legacy windows already have matching live tab IDs. Preserve them
  // through migration. Only a recovery creates a new copy of every object.
  const occupied = new Set(base.notes.map(n=>n.id));
  for (const w of base.spaces) {
    occupied.add(w.id);
    for (const f of w.flows) {
      occupied.add(f.id);
      for (const p of f.pages) occupied.add(p.id);
    }
  }
  const remember = id => { if (id && (recovery || occupied.has(id)) && !ids.has(id)) ids.set(id,uuid()); };
  for (const w of data.spaces) {
    const stem = w.name + (recovery ? " — Recovered" : "");
    w.name = stem;
    for (let i=2; names.has(w.name); i++) w.name = stem+" ("+i+")";
    names.add(w.name);
    if (recovery) w.localOnly = true;
    remember(w.id);
    for (const f of w.flows) {
      remember(f.id);
      for (const p of f.pages) { remember(p.id); remember(p.group?.[0]); }
    }
  }
  for (const n of data.notes) remember(n.id);
  for (const e of data.history) {
    remember(e.syncId);
    remember(e.token);
    for (const token of e.tokens || []) remember(token);
    for(const side of [e.before,e.after]) {
      for (const w of side?.spaces||[]) remember(w.id);
      for (const f of side?.rows||[]) {remember(f.id);remember(f.space);}
    }
    for (const p of e.closed||[]) {
      remember(p.layout.id);remember(p.layout.space);remember(p.layout.flow);remember(p.layout.group?.id);
    }
  }
  // Re-key copies including internal Markdown links, route keys and undo records.
  function rewrite(value,key) {
    if (Array.isArray(value)) return value.map(v=>rewrite(v));
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,rewrite(v,k)]));
    if (typeof value !== "string") return value;
    if (key==="body") return value.replace(/(kivo:(?:card|note):)([\w-]+)/g,(_,prefix,id)=>prefix+(ids.get(id)||id));
    if (["title","name","url","detail"].includes(key)) return value;
    return ids.get(value) || value;
  }
  const part = rewrite(data);
  if(recovery) for(const n of part.notes) if(n.archived) n.removedAt=Date.now();
  if(recovery) for(const e of part.history) e.localOnly=true;
  for(const n of part.notes) if(!part.spaces.some(w=>w.id===n.space)) n.space=part.spaces[0].id;
  part.bends = part.bends.map(([key,v])=>[key.split("/").map(id=>ids.get(id)||id).sort().join("/"),v]);
  const result = copy(base);
  for (const k of ["spaces","notes","history","bends"]) result[k].push(...part[k]);
  return check(result);
}

async function snapshots() {
  return (await IOUtils.getChildren(directory)).filter(p=>/^snapshot-\d+\.json$/.test(PathUtils.filename(p))).sort().reverse();
}
// Reclaim only explicitly discarded attachments. Snapshots share the originals.
const discarded=new Set();
async function reclaim(files){
  const rows=await db.execute("SELECT hash FROM discarded_files");
  const hashes=new Set(rows.map(r=>r.getResultByIndex(0)).filter(h=>/^[a-f0-9]{64}$/.test(h)));
  if(!hashes.size) return;
  const protect=state=>{for(const n of state.notes) if(n.asset) hashes.delete(n.asset.hash);};
  protect(current);
  for(const file of files){
    if(!hashes.size) return;
    protect(JSON.parse(await IOUtils.readUTF8(file)));
  }
  for(const hash of hashes){
    if(current.notes.some(n=>n.asset?.hash===hash)) continue;
    for(const suffix of [".bin",".bin.pdf",".thumb.png"])
      await IOUtils.remove(PathUtils.join(PathUtils.profileDir,"kivo-files",hash+suffix),{ignoreAbsent:true});
    await db.execute("DELETE FROM discarded_files WHERE hash=:hash",{hash});
  }
}
async function snapshot(data, force=false,removed=[]) {
  const files = await snapshots();
  const last = files.length ? Number(PathUtils.filename(files[0]).slice(9,-5)) : 0;
  if (force || Date.now()-last >= 3600000) {
    const file = PathUtils.join(directory,"snapshot-"+Math.max(last+1,Date.now())+".json");
    const snapshot=JSON.parse(data);
    // A temporarily unavailable Places database must not prevent workspace
    // startup. Explicit snapshots, including merge safeguards, must succeed.
    try{snapshot.library=await captureLibrary();}
    catch(error){
      if(force)throw error;
      console.warn("Library unavailable for automatic snapshot");
    }
    await IOUtils.writeJSON(file,snapshot,{tmpPath:file+".tmp",flush:true});
    files.unshift(file);
  }
  for (const old of files.slice(limits())) await IOUtils.remove(old);
  if(force || files.length>limits() || removed.length || !listeners.size){
    for(const hash of removed){
      if(!discarded.has(hash)) continue;
      await db.execute("INSERT OR IGNORE INTO discarded_files VALUES(:hash)",{hash});
      discarded.delete(hash);
    }
    try {await reclaim(files.slice(0,limits()));} catch(error){console.warn("Kivo file cleanup deferred",error);}
  }
}
function queue(task) {
  const job = pending.then(task);
  pending = job.catch(error=>{ console.error("Kivo storage",error); });
  return job;
}
function schedule() {
  dirty = true;
  if (!timer) timer=setTimeout(()=>flush().catch(console.error),250);
}
async function flush() {
  clearTimeout(timer);
  timer=null;
  if (dirty) {
    const data=currentData;
    const checkpoint=syncState;
    const removed=[...discarded];
    dirty=false;
    await queue(async()=>{
      try {
        const write=()=>db.execute("UPDATE workspace SET data=:data WHERE id=1",{data});
        if(checkpoint!==writtenSync){
          await db.executeTransaction(async()=>{
            await write();
            await db.execute("INSERT OR REPLACE INTO folder_sync VALUES(1,:checkpoint)",{checkpoint});
          });
          writtenSync=checkpoint;
        }else await write();
        await snapshot(data,false,removed);
        failure=null;
      } catch(error) {dirty=true;failure=error;throw error;}
    });
  }
  await pending;
  if (failure) throw failure;
}

async function open(initial) {
  await IOUtils.makeDirectory(directory);
  db=await Sqlite.openConnection({path});
  Sqlite.shutdown.addBlocker("Kivo workspace writes",async()=>{
    try {await flush();} finally {await db.close();}
  });
  await db.execute("CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY, data TEXT NOT NULL)");
  await db.execute("CREATE TABLE IF NOT EXISTS discarded_files(hash TEXT PRIMARY KEY)");
  await db.execute("CREATE TABLE IF NOT EXISTS folder_sync(id INTEGER PRIMARY KEY, checkpoint TEXT NOT NULL)");
  writtenSync=syncState=(await db.execute("SELECT checkpoint FROM folder_sync WHERE id=1"))[0]?.getResultByIndex(0)??null;
  const read=async id=>(await db.execute("SELECT data FROM workspace WHERE id=:id",{id}))[0]?.getResultByIndex(0);
  let data=await read(1);
  if (!data) {
    // Gather every restored regular window before committing a single migration.
    const sources=Array.from(Services.wm.getEnumerator("navigator:browser"),w=>w.CardFlows?.legacyState).filter(Boolean);
    const states=sources.length?sources:[initial];
    let staged=copy(check(states[0]));
    for (const other of states.slice(1)) staged=merge(staged,other,false);
    data=JSON.stringify(staged);
    const backup=PathUtils.join(directory,"migration-"+Date.now()+".json");
    await IOUtils.writeUTF8(backup,data,{tmpPath:backup+".tmp",flush:true});
    await db.execute("INSERT OR REPLACE INTO workspace VALUES(0,:data)",{data});
    await db.close();
    db=await Sqlite.openConnection({path});
    if (await read(0)!==data || await IOUtils.readUTF8(backup)!==data) throw Error("Migration verification failed");
    check(JSON.parse(data));
    await db.execute("UPDATE workspace SET id=1 WHERE id=0");
  }
  setWorkspace(data);
  await snapshot(data);
}
function publish(source,raw,remote=false) {
  const previous=current;
  setWorkspace(raw);
  if(!remote) Services.obs.notifyObservers(null,"kivo-workspace-edited");
  if(previous.notes.length>current.notes.length){
    const used=new Set(current.notes.map(n=>n.asset?.hash));
    for(const n of previous.notes) if(n.archived && n.asset && !used.has(n.asset.hash))
      discarded.add(n.asset.hash);
  }
  for (const listener of listeners) {
    if (listener!==source) {
      try {listener(currentData,false,remote);} catch(error) {console.error(error);}
    }
  }
}
// Keep revisions outside workspace snapshots and the live note conflict clock.
let historyGeneration=0;
const revisionsDir=PathUtils.join(PathUtils.profileDir,"kivo-note-history");
function revisionsFile(id){
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw Error("Invalid note ID");
  return PathUtils.join(revisionsDir,id+".json");
}
async function readRevisions(path){
  if(!await IOUtils.exists(path))return [];
  const rows=await IOUtils.readJSON(path);
  if(!Array.isArray(rows)||!rows.every(r=>typeof r?.title==="string" &&
    typeof r.body==="string" && Number.isFinite(r.time)))throw Error("Invalid note history");
  return rows;
}
async function writeHistory(file,rows){
  await IOUtils.makeDirectory(revisionsDir,{permissions:0o700});
  await IOUtils.writeJSON(file,rows,{tmpPath:file+".tmp",flush:true});
  historyGeneration++;
}
function sharedNotes(){
  const spaces=new Set(current.spaces.filter(w=>!w.localOnly).map(w=>w.id));
  return new Set(current.notes.filter(n=>!n.asset&&spaces.has(n.space)&&/^[a-zA-Z0-9_-]{1,128}$/.test(n.id)).map(n=>n.id));
}
export const KivoStore = {
  get historyGeneration(){return historyGeneration;},
  syncHistories(incoming){
    return queue(async()=>{
      const merged=new Map();
      // Most notes have no revisions. List the directory once on the same
      // queue as history writes, and only open files for eligible notes.
      const eligible=sharedNotes();
      const files=await IOUtils.getChildren(revisionsDir,{ignoreAbsent:true});
      const names=new Set(files.map(path=>PathUtils.filename(path)));
      for(const id of eligible){
        if(!names.has(id+".json"))continue;
        const local=await readRevisions(revisionsFile(id));
        const rows=combinedHistory(local,incoming.get(id)||[]);
        if(rows.length)merged.set(id,rows);
      }
      // New notes may only exist remotely until applySync.
      for(const [id,remote] of incoming)if(!merged.has(id))merged.set(id,combinedHistory([],remote));
      return merged;
    });
  },
  importHistories(incoming){
    return queue(async()=>{
      const eligible=sharedNotes();
      for(const [id,remote] of incoming){
        if(!eligible.has(id))continue;
        const file=revisionsFile(id),local=await readRevisions(file);
        const rows=combinedHistory(local,remote);
        if(JSON.stringify(local)!==JSON.stringify(rows))await writeHistory(file,rows);
      }
    });
  },
  noteVersions(id){return queue(()=>readRevisions(revisionsFile(id)));},
  rememberNote(id,title,body){
    const time=Date.now();
    return queue(async()=>{
      const file=revisionsFile(id);
      const rows=await readRevisions(file);
      if(rows[0]?.body===body && rows[0].title===title)return;
      rows.unshift({title,body,time});
      await writeHistory(file,boundedHistory(rows));
    });
  },
  forgetPurgedNotes(ids){
    return queue(async()=>{
      // A restore or local-only copy may have appeared during the sync commit.
      // Protect it on case-insensitive profile volumes as well.
      const live=new Set(current.notes.map(n=>n.id.toLowerCase()));
      for(const id of ids){
        if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id)||live.has(id.toLowerCase()))continue;
        await IOUtils.remove(revisionsFile(id),{ignoreAbsent:true});
        historyGeneration++;
      }
    });
  },
  forgetNote(id){
    return queue(async()=>{await IOUtils.remove(revisionsFile(id),{ignoreAbsent:true});historyGeneration++;});
  },
  get syncState(){return syncState;},
  validateWorkspace(raw){return check(JSON.parse(raw));},
  async applySync(expected,raw,checkpoint){
    if(currentData!==expected) throw Error("Workspace changed during sync");
    if(raw!==expected) publish(null,raw,true);
    syncState=checkpoint;
    schedule();
    await flush();
  },
  storeAttachment(hash,write) {
    return queue(async()=>{
      await write();
      discarded.delete(hash);
      await db.execute("DELETE FROM discarded_files WHERE hash=:hash",{hash});
    });
  },
  async connect(state,receive) {
    opening ??= open(state);
    await opening;
    listeners.add(receive);
    return currentData;
  },
  disconnect(receive) {listeners.delete(receive);},
  get data() {return currentData;},
  get error() {return failure;},
  update(receive,state) {
    if (!listeners.has(receive)) return;
    publish(receive,state);
    schedule();
  },
  flush, snapshots,
  async snapshot() {
    await flush();
    await queue(()=>snapshot(currentData,true));
  },
  async recover(data) {
    await flush();
    const next=merge(current,JSON.parse(data),true);
    const before=current, beforeData=currentData;
    await queue(async()=>{
      await snapshot(beforeData,true);
      if (current!==before) throw Error("Workspace changed during recovery");
      await db.executeTransaction(async()=>{
        await db.execute("UPDATE workspace SET data=:data WHERE id=1",{data:JSON.stringify(next)});
        if (current!==before) throw Error("Workspace changed during recovery");
      });
      publish(null,JSON.stringify(current===before?next:merge(current,JSON.parse(data),true)));
      schedule();
    });
  }
};

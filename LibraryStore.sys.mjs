// One writer per profile, shared across normal browser windows. Places owns
// bookmarks. Keep only Kivo-specific fields here, keyed by bookmark GUID.
import { JSONFile } from "resource://gre/modules/JSONFile.sys.mjs";
const file=new JSONFile({path:PathUtils.join(PathUtils.profileDir,"kivo-library.json")});
const id=()=>Services.uuid.generateUUID().toString().slice(1,-1);
function identify(state){
  const known=new Map(state.collectionIds);
  state.collectionIds=state.collections.map(name=>[name,known.get(name)||id()]);
  for(const flow of state.saved) flow.id??=id();
}
export const libraryReady=file.load().then(()=>{
  const state=file.data;
  state.collections??=[];
  state.meta??={};
  state.saved??=[];
  state.rules??=[];
  if(!state.collectionIds || state.saved.some(s=>!s.id)){
    identify(state);
    file.saveSoon();
  }
  return state;
});
export function saveLibrary(){
  identify(file.data);
  file.saveSoon();
  Services.obs.notifyObservers(null,"kivo-library-changed");
}
export async function flushLibrary(){
  // A sync checkpoint must not get ahead of the deferred JSONFile write.
  await file._save();
}

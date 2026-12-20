// One writer per profile, shared across normal browser windows. Places owns
// bookmarks. Keep only Kivo-specific fields here, keyed by bookmark GUID.
import { JSONFile } from "resource://gre/modules/JSONFile.sys.mjs";
const file=new JSONFile({path:PathUtils.join(PathUtils.profileDir,"kivo-library.json")});
export const libraryReady=file.load().then(()=>{
  const state=file.data;
  state.collections??=[];
  state.meta??={};
  state.saved??=[];
  state.rules??=[];
  return state;
});
export function saveLibrary(){
  file.saveSoon();
  Services.obs.notifyObservers(null,"kivo-library-changed");
}

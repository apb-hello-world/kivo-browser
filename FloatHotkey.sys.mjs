// One registration per browser process. Private windows never receive an
// out-of-app request. The most recently active regular window owns Float.
const key="cardbrowser.float.global";
const windows=new Set();
let child,owner,generation=0,status="Starting shortcut…";
function report(text){
  status=text;
  for(const win of windows)win.CardFlows.refreshFloat();
}
async function configure(){
  const token=++generation;
  const old=child;
  child=null;
  if(old)await old.kill(0).catch(()=>{});
  if(token!==generation||!windows.size)return;
  if(!Services.prefs.getBoolPref(key,true))return report("Shortcut off. Use the Float toolbar button.");
  const exe=Services.dirsvc.get("XREExeF",Ci.nsIFile);
  if(exe.leafName!=="Kivo.exe"||exe.parent.leafName!=="runtime"||
     (Cc["@mozilla.org/gfx/info;1"].getService(Ci.nsIGfxInfo).isHeadless&&!Services.prefs.getBoolPref("cardbrowser.float.test",false)))
    return report("Use the Float toolbar button in this build.");
  try{
    const {Subprocess}=ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
    // Gecko needs three valid standard handles even if the launcher has no console.
    const proc=await Subprocess.call({stderr:"pipe",command:PathUtils.join(exe.parent.parent.path,"Kivo.exe"),
      arguments:["--float-shortcut",String(Services.appinfo.processID)]});
    if(token!==generation){await proc.kill(0);return;}
    child=proc;
    while(token===generation){
      const data=await proc.stdout.read(1);
      if(token!==generation)return;
      const event=String.fromCharCode(new Uint8Array(data)[0]);
      if(event==="R")report("Available system-wide while Kivo is running.");
      else if(event==="B")return report("Shortcut in use. Use the toolbar or switch this off and on to retry.");
      else if(event==="F")owner?.CardFlows.toggleFloat();
      else break;
    }
  }catch(e){if(token===generation)console.error("Kivo Float shortcut",e);}
  if(token===generation)report("Shortcut unavailable. Use the Float toolbar button.");
}
export function registerFloat(win){
  const activate=()=>{owner=win;};
  windows.add(win);
  win.addEventListener("activate",activate);
  if(!owner||win.document.hasFocus())activate();
  if(windows.size===1){
    Services.prefs.addObserver(key,configure);
    configure();
  }
  win.addEventListener("unload",()=>{
    windows.delete(win);
    if(owner===win)owner=[...windows].pop();
    if(!windows.size){
      Services.prefs.removeObserver(key,configure);
      configure();
    }
  },{once:true});
  return ()=>status;
}

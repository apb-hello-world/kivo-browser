#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <propkey.h>
#include <propvarutil.h>
#include <wrl/client.h>
#include <string>
using Microsoft::WRL::ComPtr;
using std::wstring;
#include "update.h"

// Quote each argument separately, including trailing backslashes.
static wstring quote(const wstring& s) {
  wstring out=L"\"";
  unsigned slashes=0;
  for (wchar_t ch:s) {
    if(ch==L'\\') { ++slashes; continue; }
    out.append(ch==L'"'?slashes*2+1:slashes,L'\\');
    slashes=0;
    out+=ch;
  }
  return out.append(slashes*2,L'\\')+L"\"";
}

static HRESULT stamp(const wchar_t* shortcut, const wchar_t* self) {
  ComPtr<IShellLinkW> link;
  ComPtr<IPersistFile> file;
  ComPtr<IPropertyStore> props;
  HRESULT hr=CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&link));
  if(FAILED(hr)||FAILED(hr=link.As(&file))||FAILED(hr=link.As(&props))) return hr;
  if(FAILED(hr=file->Load(shortcut,STGM_READWRITE))) return hr;
  wchar_t target[MAX_PATH]={};
  if(FAILED(link->GetPath(target,MAX_PATH,nullptr,SLGP_RAWPATH))||_wcsicmp(target,self)) return E_INVALIDARG;
  PROPVARIANT id{};
  if(FAILED(hr=InitPropVariantFromString(L"Kivo.Browser",&id))) return hr;
  hr=props->SetValue(PKEY_AppUserModel_ID,id);
  PropVariantClear(&id);
  if(FAILED(hr)||FAILED(hr=props->Commit())) return hr;
  return file->Save(shortcut,TRUE);
}

// The browser owns this helper via Subprocess. Only the registered chord
// reaches us. No keyboard hook, background service or startup registration.
static int floatShortcut(const wchar_t* pid,UINT mods,UINT vk) {
  if((mods & ~(MOD_CONTROL|MOD_ALT|MOD_SHIFT)) ||
     (!(mods & (MOD_CONTROL|MOD_ALT)) && !(vk>=VK_F1 && vk<VK_F12)) ||
     !((vk>='A' && vk<='Z') || (vk>='0' && vk<='9') ||
       (vk>=VK_F1 && vk<VK_F12) || (vk>=VK_LEFT && vk<=VK_DOWN) ||
       vk==VK_RETURN || vk==VK_SPACE)) return 1;
  HANDLE pipe=GetStdHandle(STD_OUTPUT_HANDLE);
  if(GetFileType(pipe)!=FILE_TYPE_PIPE) return 1000+GetLastError();
  DWORD owner=wcstoul(pid,nullptr,10);
  HANDLE browser=OpenProcess(SYNCHRONIZE,FALSE,owner);
  if(!browser) return 2000+GetLastError();
  DWORD written;
  if(!RegisterHotKey(nullptr,1,mods|MOD_NOREPEAT,vk)){
    WriteFile(pipe,"B",1,&written,nullptr);
    CloseHandle(browser);
    return 1;
  }
  bool running=!!WriteFile(pipe,"R",1,&written,nullptr);
  while(running && MsgWaitForMultipleObjects(1,&browser,FALSE,INFINITE,QS_ALLINPUT)==WAIT_OBJECT_0+1){
    MSG msg;
    while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
      if(msg.message==WM_HOTKEY && msg.wParam==1){
        AllowSetForegroundWindow(owner);
        running=!!WriteFile(pipe,"F",1,&written,nullptr);
      }
    }
  }
  UnregisterHotKey(nullptr,1);
  CloseHandle(browser);
  return 0;
}

int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int) {
  wchar_t self[MAX_PATH];
  DWORD len=GetModuleFileNameW(nullptr,self,MAX_PATH);
  if(!len||len>=MAX_PATH) return 1;
  const wstring dir=wstring(self).substr(0,wstring(self).find_last_of(L'\\'))+L"\\runtime";
  const wstring exe=dir+L"\\Kivo.exe";
  const wstring ini=dir+L"\\browser\\application.ini";
  int argc;
  auto argv=CommandLineToArgvW(GetCommandLineW(),&argc);
  if(!argv) return 1;
  if(argc>=2 && !wcscmp(argv[1],L"--float-shortcut")) {
    if(argc!=5) return 1;
    return floatShortcut(argv[2],wcstoul(argv[3],nullptr,10),wcstoul(argv[4],nullptr,10));
  }
  if(argc==3 && !wcscmp(argv[1],L"--stamp-shortcut")) {
    if(FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED))) return 1;
    HRESULT hr=stamp(argv[2],self);
    CoUninitialize();
    return FAILED(hr)?1:0;
  }
  if(argc==2 && !wcscmp(argv[1],L"--default-settings"))
    return (INT_PTR)ShellExecuteW(nullptr,L"open",L"ms-settings:defaultapps?registeredAppUser=Kivo",nullptr,nullptr,SW_SHOWNORMAL)>32?0:1;
  wstring command=quote(exe);
  const bool restarting=argc==4 && !wcscmp(argv[1],L"--restart-update");
  if(restarting){
    updates::Handle parent(OpenProcess(SYNCHRONIZE,FALSE,wcstoul(argv[2],nullptr,10)));
    if(parent.h && WaitForSingleObject(parent.h,120000)!=WAIT_OBJECT_0)return 1;
    command+=L" -profile "+quote(argv[3]);
  } else if(argc>1 && !wcscmp(argv[1],L"--open")) {
    if(argc!=3) return 2;
    wstring target=argv[2];
    if(target.find_first_of(L"\"\n\r")!=wstring::npos) return 2;
    if(_wcsnicmp(argv[2],L"https://",8) && _wcsnicmp(argv[2],L"http://",7)) {
      auto ext=PathFindExtensionW(argv[2]);
      if(PathIsRelativeW(argv[2])||(_wcsicmp(ext,L".html")&&_wcsicmp(ext,L".htm"))) return 2;
      wchar_t url[32768];
      DWORD size=ARRAYSIZE(url);
      if(UrlCreateFromPathW(argv[2],url,&size,0)!=S_OK) return 2;
      target=url;
    }
    command+=L" -osint -url "+quote(target);
  } else {
    for(int i=1;i<argc;i++) command+=L" "+quote(argv[i]);
  }
  LocalFree(argv);
  const auto root=wstring(self).substr(0,wstring(self).find_last_of(L'\\')+1);
  // A restart can inherit runtime as its working directory, blocking the swap.
  SetCurrentDirectoryW(root.c_str());
  SetEnvironmentVariableW(L"KIVO_UPDATE_DEFERRED",nullptr);
  updates::apply(root,exe,restarting);
  for(auto name:{L"XUL_APP_FILE",L"XRE_PROFILE_PATH",L"XRE_PROFILE_LOCAL_PATH",L"MOZ_APP_REMOTINGNAME"})
    SetEnvironmentVariableW(name,nullptr);
  if(!SetEnvironmentVariableW(L"XUL_APP_FILE",ini.c_str())) return 1;
  // On upgrade, Gecko reads the previous installation's per-executable
  // skeleton flag before it can read our new default preferences.
  const auto key=L"Software\\Mozilla\\Firefox\\PreXULSkeletonUISettings";
  const auto flag=exe+L"|Enabled";
  DWORD enabled=0, type=0, size=sizeof(enabled);
  if(SHGetValueW(HKEY_CURRENT_USER,key,flag.c_str(),&type,&enabled,&size)==ERROR_SUCCESS &&
     type==REG_DWORD && enabled) {
    enabled=0;
    SHSetValueW(HKEY_CURRENT_USER,key,flag.c_str(),REG_DWORD,&enabled,sizeof(enabled));
  }
  STARTUPINFOW startup{sizeof(startup)};
  PROCESS_INFORMATION process{};
  if(!CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,FALSE,0,nullptr,dir.c_str(),&startup,&process)) {
    MessageBoxW(nullptr,L"Kivo could not start. Please reinstall Kivo.",L"Kivo",MB_ICONERROR);
    return 1;
  }
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return 0;
}

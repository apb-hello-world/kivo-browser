"""Exercise the Windows launcher's real apply path with a delayed runtime exit."""
import shutil
import subprocess
import tempfile
from pathlib import Path

repo = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(dir=repo/"dist") as tmp:
    root = Path(tmp)
    install = root/"Programs/Kivo"
    runtime = install/"runtime"
    queue = root/"Kivo/Updates/user-local"
    runtime.mkdir(parents=True)
    queue.mkdir(parents=True)
    # Redirect only the test binary's known folders. The fixture installer
    # is a copy of the test itself and can only copy a config in this sandbox.
    (root/"fixture.cpp").write_text(r'''
#define UNICODE
#include <windows.h>
#include <shlobj.h>
#include <string>
using std::wstring;
namespace updates {
static HRESULT SHGetFolderPathW(HWND,int id,HANDLE,DWORD,LPWSTR out){
  return (id==CSIDL_LOCAL_APPDATA || id==CSIDL_PROGRAM_FILES) && GetCurrentDirectoryW(MAX_PATH,out)?S_OK:E_FAIL;
}
}
#include "update.h"
int wmain(int argc,wchar_t** argv){
  if(argc!=2)return 1;
  if(!wcscmp(argv[1],L"/UPDATE"))return CopyFileW(L"next.conf",L"update.conf",FALSE)?0:2;
  if(!wcscmp(argv[1],L"hold")){Sleep(1500);return 0;}
  wchar_t path[MAX_PATH];
  GetCurrentDirectoryW(MAX_PATH,path);
  auto root=wstring(path)+L"\\Programs\\Kivo\\";
  if(!wcscmp(argv[1],L"settings")){
    if(wcscmp(updates::defaultAppsUri(root),L"ms-settings:defaultapps?registeredAppUser=Kivo"))return 3;
    if(wcscmp(updates::defaultAppsUri(wstring(path)+L"\\Kivo\\"),L"ms-settings:defaultapps?registeredAppMachine=Kivo"))return 4;
    if(wcscmp(updates::defaultAppsUri(wstring(path)+L"\\Portable\\"),L"ms-settings:defaultapps"))return 5;
    return 0;
  }
  updates::apply(root,root+L"runtime\\Kivo.exe",!wcscmp(argv[1],L"restart"));
}
''')
    vswhere = Path(r"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe")
    vs = subprocess.check_output([vswhere,"-latest","-products","*","-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64","-property","installationPath"],text=True).strip()
    (root/"compile.cmd").write_text(f'@call "{vs}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul || exit /b 1\n'
        f'cl /nologo /std:c++17 /EHsc /I"{repo / "packaging"}" fixture.cpp shell32.lib\n')
    def run(*args):
        subprocess.run(args,cwd=root,check=True,timeout=45)
    run(root/"compile.cmd")
    exe = root/"fixture.exe"
    run(exe,"settings")
    print("PASS Default Apps URI for user, machine and portable launchers")
    shutil.copyfile(exe,runtime/"Kivo.exe")
    sign = ["pwsh","-NoProfile","-File",repo/"packaging/update.ps1","-Stage",install]
    run(*sign)
    run(*sign,"-Installer",exe)
    config = install/"update.conf"
    shutil.copyfile(config,install/"next.conf")
    old = config.read_text().split("|")
    old[3] = "20000101000000"
    config.write_text("|".join(old))
    marker = queue/"pending"
    exe.with_suffix(".exe.manifest").rename(marker)
    asset = queue/(marker.read_text().split("|")[5]+".exe")
    shutil.copyfile(exe,asset)
    with subprocess.Popen([runtime/"Kivo.exe","hold"],cwd=root) as child:
        run(exe,"normal")
        assert child.poll() is None and marker.exists() and config.read_text()=="|".join(old)
        run(exe,"restart")
        assert child.poll()==0 and not marker.exists() and not asset.exists()
        assert config.read_bytes()==(install/"next.conf").read_bytes()
    print("PASS normal launch deferred, restart waited, applied once and cleared queue")

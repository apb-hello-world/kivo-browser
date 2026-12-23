#pragma once
#include <bcrypt.h>
#include <tlhelp32.h>
#include <fstream>
#include <vector>
#include <algorithm>
#pragma comment(lib,"bcrypt.lib")

namespace updates {
using std::string;
using bytes=std::vector<BYTE>;
struct Handle {
  HANDLE h;
  explicit Handle(HANDLE v):h(v){}
  ~Handle(){if(h && h!=INVALID_HANDLE_VALUE) CloseHandle(h);}
  Handle(const Handle&)=delete;
};
static bool readLine(const wstring& path,string& line){
  std::ifstream in(path,std::ios::binary);
  char buf[513];
  in.read(buf,sizeof(buf));
  if(!in.eof()||!in.gcount())return false;
  line.assign(buf,size_t(in.gcount()));
  return true;
}
static bool digits(const string& s){
  return !s.empty() && s.find_first_not_of("0123456789")==string::npos;
}
static bytes decode(const string& s,size_t count){
  if(s.size()!=count*2 || s.find_first_not_of("0123456789ABCDEF")!=string::npos)return {};
  bytes result(count);
  for(size_t i=0;i<count;i++)result[i]=BYTE(strtoul(s.substr(2*i,2).c_str(),nullptr,16));
  return result;
}
static std::vector<string> fields(const string& s){
  std::vector<string> result;
  size_t pos=0;
  for(;;){
    auto end=s.find('|',pos);
    result.push_back(s.substr(pos,end-pos));
    if(end==string::npos)return result;
    pos=end+1;
  }
}
static bool authentic(bytes key,bytes sig,string data){
  if(key.empty()||sig.empty())return false;
  BYTE hash[32];
  if(!BCRYPT_SUCCESS(BCryptHash(BCRYPT_SHA256_ALG_HANDLE,nullptr,0,(PUCHAR)data.data(),ULONG(data.size()),hash,32)))return false;
  BCRYPT_KEY_HANDLE pub=nullptr;
  if(!BCRYPT_SUCCESS(BCryptImportKeyPair(BCRYPT_ECDSA_P256_ALG_HANDLE,nullptr,BCRYPT_ECCPUBLIC_BLOB,&pub,key.data(),ULONG(key.size()),0)))return false;
  auto result=BCryptVerifySignature(pub,nullptr,hash,32,sig.data(),ULONG(sig.size()),0);
  BCryptDestroyKey(pub);
  return BCRYPT_SUCCESS(result);
}
static bool matches(HANDLE file,const string& size,const bytes& expected){
  LARGE_INTEGER length;
  if(expected.empty()||!GetFileSizeEx(file,&length)||std::to_string(length.QuadPart)!=size)return false;
  BCRYPT_HASH_HANDLE h=nullptr;
  if(!BCRYPT_SUCCESS(BCryptCreateHash(BCRYPT_SHA256_ALG_HANDLE,&h,nullptr,0,nullptr,0,0)))return false;
  bytes buffer(1024*1024),digest(32);
  DWORD n=0;
  bool ok=false;
  while(ReadFile(file,buffer.data(),DWORD(buffer.size()),&n,nullptr)){
    if(!n){ok=BCRYPT_SUCCESS(BCryptFinishHash(h,digest.data(),32,0)) && digest==expected;break;}
    if(!BCRYPT_SUCCESS(BCryptHashData(h,buffer.data(),n,0)))break;
  }
  BCryptDestroyHash(h);
  return ok;
}
static bool idle(const wstring& exe){
  Handle snapshot(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
  PROCESSENTRY32W entry{sizeof(entry)};
  if(!Process32FirstW(snapshot.h,&entry))return false;
  do{
    if(_wcsicmp(entry.szExeFile,L"Kivo.exe")||entry.th32ProcessID==GetCurrentProcessId())continue;
    Handle process(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,entry.th32ProcessID));
    wchar_t path[MAX_PATH];DWORD count=MAX_PATH;
    if(process.h && QueryFullProcessImageNameW(process.h,0,path,&count) && !_wcsicmp(path,exe.c_str()))return false;
  }while(Process32NextW(snapshot.h,&entry));
  Handle f(CreateFileW(exe.c_str(),GENERIC_READ,0,nullptr,OPEN_EXISTING,0,nullptr));
  return f.h!=INVALID_HANDLE_VALUE;
}
static bool installedAt(const wstring& root,bool machine){
  wchar_t location[MAX_PATH];
  if(FAILED(SHGetFolderPathW(nullptr,machine?CSIDL_PROGRAM_FILES:CSIDL_LOCAL_APPDATA,nullptr,0,location)))return false;
  const auto install=wstring(location)+(machine?L"\\Kivo\\":L"\\Programs\\Kivo\\");
  return !_wcsicmp(root.c_str(),install.c_str());
}
static const wchar_t* defaultAppsUri(const wstring& root){
  if(installedAt(root,true))return L"ms-settings:defaultapps?registeredAppMachine=Kivo";
  if(installedAt(root,false))return L"ms-settings:defaultapps?registeredAppUser=Kivo";
  return L"ms-settings:defaultapps";
}
static void apply(const wstring& root,const wstring& exe,bool restarting,void (*prepare)(const wstring&)=nullptr){
  string config;
  if(!readLine(root+L"update.conf",config))return;
  auto c=fields(config);
  if(c.size()!=5||c[0]!="KIVO1"||!digits(c[3])||c[3].size()!=14)return;
  if((c[1]!="machine"&&c[1]!="user") ||
     (c[2]!="github"&&c[2]!="preview"&&c[2]!="beta"&&c[2]!="local"))return;
  wchar_t location[MAX_PATH];
  bool machine=c[1]=="machine";
  if(!installedAt(root,machine))return; // Never update from a test or portable copy.
  if(FAILED(SHGetFolderPathW(nullptr,CSIDL_LOCAL_APPDATA,nullptr,0,location)))return;
  auto folder=wstring(location)+L"\\Kivo\\Updates\\"+(machine?L"machine-":L"user-")+
    wstring(c[2].begin(),c[2].end())+L"\\";
  auto pending=folder+L"pending";
  if(GetFileAttributesW(pending.c_str())==INVALID_FILE_ATTRIBUTES)return;
  Handle gate(CreateMutexW(nullptr,FALSE,L"Local\\Kivo.InstallUpdate.v1"));
  if(!gate.h)return;
  auto result=WaitForSingleObject(gate.h,INFINITE);
  if(result!=WAIT_OBJECT_0 && result!=WAIT_ABANDONED)return;
  struct Unlock { HANDLE h; ~Unlock(){ReleaseMutex(h);} } unlock{gate.h};
  string manifest;
  if(!readLine(pending,manifest))return;
  auto m=fields(manifest);
  if(m.size()!=7||!std::equal(c.begin(),c.begin()+3,m.begin())||m[3].size()!=14||
     !digits(m[3])||m[3]<=c[3]||!authentic(decode(c[4],72),decode(m[6],64),manifest.substr(0,manifest.rfind('|'))))return;
  auto digest=decode(m[5],32);
  if(digest.empty())return;
  // The parent can exit before content processes and file handles drain.
  // Ordinary links to a running browser must still be forwarded immediately.
  const auto deadline=GetTickCount64()+(restarting?15000:0);
  while(!idle(exe)){
    if(GetTickCount64()>=deadline){
      if(restarting)SetEnvironmentVariableW(L"KIVO_UPDATE_DEFERRED",L"busy");
      return;
    }
    Sleep(150);
  }
  SetEnvironmentVariableW(L"KIVO_UPDATE_DEFERRED",L"setup");
  auto path=folder+wstring(m[5].begin(),m[5].end())+L".exe";
  {
    Handle file(CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_SEQUENTIAL_SCAN,nullptr));
    if(file.h==INVALID_HANDLE_VALUE || !matches(file.h,m[4],digest))return;
    wchar_t resolved[32768];
    auto len=GetFinalPathNameByHandleW(file.h,resolved,ARRAYSIZE(resolved),0);
    if(!len||len>=ARRAYSIZE(resolved)||_wcsicmp(resolved,(L"\\\\?\\"+path).c_str()))return;
    SHELLEXECUTEINFOW launch{sizeof(launch)};
    launch.fMask=SEE_MASK_NOCLOSEPROCESS|SEE_MASK_NOASYNC;
    launch.lpVerb=machine?L"runas":L"open";
    launch.lpFile=path.c_str();
    launch.lpParameters=L"/UPDATE";
    launch.lpDirectory=root.c_str();
    launch.nShow=SW_SHOWNORMAL;
    if(!ShellExecuteExW(&launch)){
      if(GetLastError()==ERROR_CANCELLED)SetEnvironmentVariableW(L"KIVO_UPDATE_DEFERRED",L"cancel");
      return;
    }
    Handle setup(launch.hProcess);
    DWORD code=1;
    if(WaitForSingleObject(setup.h,INFINITE)!=WAIT_OBJECT_0||!GetExitCodeProcess(setup.h,&code)||code)return;
  }
  string installed,latest;
  c[3]=m[3];
  if(readLine(root+L"update.conf",installed)&&fields(installed)==c){
    SetEnvironmentVariableW(L"KIVO_UPDATE_DEFERRED",nullptr);
    if(readLine(pending,latest)&&latest==manifest)DeleteFileW(pending.c_str());
    DeleteFileW(path.c_str());
    if(prepare)prepare(exe);
  }
}
}

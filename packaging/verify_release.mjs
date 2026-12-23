// Use the installed client's verification rules for upload and public downloads.
import {createHash,webcrypto} from "node:crypto";
import {createReadStream,readFileSync,realpathSync,statSync} from "node:fs";
import {basename} from "node:path";
import {fileURLToPath} from "node:url";
import {verifyManifest} from "../src/platform/KivoUpdate.sys.mjs";

const key=readFileSync(new URL("./update-public.txt",import.meta.url),"ascii").trim();
const scopes=new Map([
  ["KivoSetup-Signed.exe","user"],
  ["KivoSetup-AllUsers-Signed.exe","machine"],
  ["Kivo-macos-arm64.zip","macos-arm64"]
]);
const repo="apb-hello-world/kivo-browser";

async function verifyPair(name,channel,manifest,size,hash,publicKey){
  const scope=scopes.get(name);
  if(!scope||!["beta","preview","github"].includes(channel)||manifest.length>512)
    throw Error("Unexpected release asset or channel");
  const info=await verifyManifest(webcrypto,"KIVO1|"+scope+"|"+channel+"|00000000000000|"+publicKey,manifest);
  if(!info||info.size!==size||info.hash.toLowerCase()!==hash)
    throw Error("Signed manifest mismatch for "+name);
  return {build:info.version,size,sha256:hash};
}

export async function verifyPackages(channel,files,publicKey=key){
  const pairs=files.filter(f=>scopes.has(basename(f)));
  if(!pairs.length||pairs.length*2!==files.length||new Set(files.map(f=>basename(f))).size!==files.length)
    throw Error("Expected unique release pairs");
  for(const path of pairs){
    const manifest=path+".manifest";
    if(!files.includes(manifest)||statSync(manifest).size>512)throw Error("Missing or oversized manifest");
    const hash=createHash("sha256");
    for await(const bytes of createReadStream(path))hash.update(bytes);
    await verifyPair(basename(path),channel,readFileSync(manifest,"utf8"),statSync(path).size,hash.digest("hex"),publicKey);
  }
}

async function read(url,limit){
  const res=await fetch(url,{credentials:"omit",signal:AbortSignal.timeout(20000)});
  if(!res.ok||!res.body||new URL(res.url).protocol!=="https:")throw Error("Release request failed "+res.status);
  const chunks=[];
  for await(const bytes of res.body){
    limit-=bytes.length;
    if(limit<0)throw Error("Oversized release response");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

// Only public, immutable prereleases can supply links for invitation recipients.
export async function catalog(tag,get=read,publicKey=key){
  if(!/^beta-\d+(?:\.\d+){0,3}$/.test(tag))throw Error("Expected a numeric beta tag");
  const release=JSON.parse(await get("https://api.github.com/repos/"+repo+"/releases/tags/"+tag,1024*1024));
  if(release.tag_name!==tag||release.draft!==false||release.prerelease!==true||release.immutable!==true)
    throw Error("Expected a published immutable beta");
  const assets=new Map(release.assets.map(a=>[a.name,a]));
  const result={};
  for(const [name,scope] of scopes){
    const file=assets.get(name),meta=assets.get(name+".manifest");
    if(!file&&!meta)continue;
    if(file?.state!=="uploaded"||meta?.state!=="uploaded"||meta.size>512)
      throw Error("Incomplete package pair");
    const raw=await get("https://github.com/"+repo+"/releases/download/"+tag+"/"+name+".manifest",512);
    if(raw.length!==meta.size||meta.digest!=="sha256:"+createHash("sha256").update(raw).digest("hex"))
      throw Error("GitHub manifest digest mismatch");
    const hash=/^sha256:([0-9a-f]{64})$/.exec(file.digest)?.[1];
    result[scope]={tag,...await verifyPair(name,"beta",raw.toString("utf8"),file.size,hash,publicKey)};
  }
  if(!Object.keys(result).length||Object.keys(result).length*2!==release.assets.length)
    throw Error("Review unexpected or missing assets");
  return result;
}

if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
  const [mode,...files]=process.argv.slice(2);
  if(mode==="--catalog")console.log(JSON.stringify(await catalog(files[0])));
  else await verifyPackages(mode==="stable"?"github":mode,files);
}

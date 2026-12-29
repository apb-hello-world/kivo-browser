import assert from "node:assert/strict";
import {compatibleMacUpdate,releaseFeed} from "../src/platform/KivoUpdate.sys.mjs";
const win="KivoSetup-Signed.exe",mac="Kivo-macos-arm64.zip";
function release(tag_name,name,extra={}){
  return {tag_name,prerelease:!tag_name.startsWith("stable-"),draft:false,immutable:true,
    assets:[name,name+".manifest"].map(name=>({name,state:"uploaded"})),...extra};
}
const rows=[release("beta-9",win,{immutable:false}),release("beta-8",win,{draft:true}),
  release("beta-7",win,{prerelease:false}),release("beta-test",win),release("beta-2",win),
  release("beta-1",mac),release("preview-6",win,{draft:true}),release("preview-5",win,{assets:[]}),
  release("preview-4",mac),release("stable-3",win),release("preview-2",win),
  release("stable-1",mac)];
const get=async()=>Response.json(rows);
for(const [channel,asset,tag] of [["preview",win,"preview-2"],["preview",mac,"preview-4"],
  ["beta",win,"beta-2"],["beta",mac,"beta-1"],
  ["github",win,"stable-3"],["github",mac,"stable-1"]]){
  assert.equal(await releaseFeed(channel,asset,get),"https://github.com/apb-hello-world/kivo-browser/releases/download/"+tag+"/");
}
assert.equal(await releaseFeed("preview","KivoSetup-AllUsers-Signed.exe",get),null);
assert.equal(await releaseFeed("local",win,get),null);
assert.equal(await releaseFeed("github",mac,async()=>new Response(null,{status:404})),null);
assert.ok((await releaseFeed("preview",win,async url=>Response.json(url.endsWith("page=1")?
  Array(100).fill(rows[2]):rows))).endsWith("/preview-2/"));
console.log("PASS channels, scopes, drafts, platform independence, missing feeds and pagination");

const oldBuild="20260101000000",newBuild="20260101000001";
const macCurrent="KIVO1|macos-arm64|beta|"+oldBuild+"|"+"A".repeat(144);
const macNext=macCurrent.replace(oldBuild,newBuild);
assert.ok(compatibleMacUpdate(oldBuild,macCurrent,newBuild,macNext));
assert.ok(compatibleMacUpdate(oldBuild,null,newBuild,null));
for(const rejected of [null,macCurrent,macNext.replace("beta","preview"),
  macNext.replace("arm64","x64"),macNext.slice(0,-1)+"B"]){
  assert.equal(compatibleMacUpdate(oldBuild,macCurrent,newBuild,rejected),false);
}
assert.equal(compatibleMacUpdate(newBuild,macNext,oldBuild,macCurrent),false);
assert.equal(compatibleMacUpdate(oldBuild,macNext,newBuild,macNext),false);
console.log("PASS Mac queue build, channel, target and verification key matching");

import {readFileSync} from 'node:fs';
import {recordRelease,installedRelease} from '../src/platform/KivoUpdate.sys.mjs';
const notes=JSON.parse(readFileSync(new URL('../docs/updates.json',import.meta.url)));
assert.equal(notes[0].tag,installedRelease);

// Windows exposes the same build in the launcher, setup and installed apps list.
const resource=readFileSync(new URL('../packaging/kivo.rc',import.meta.url),'utf8');
const setup=readFileSync(new URL('../packaging/setup.nsi',import.meta.url),'utf8');
const numeric=resource.match(/^FILEVERSION (\d+,\d+,\d+,\d+)\s*$/m)?.[1];
assert.ok(numeric);
const dotted=numeric.replaceAll(',', '.');
assert.equal(resource.match(/^PRODUCTVERSION ([\d,]+)/m)?.[1],numeric);
assert.equal(resource.match(/VALUE "FileVersion", "([^"]+)"/)?.[1],dotted);
assert.equal(setup.match(/^VIProductVersion "([^"]+)"/m)?.[1],dotted);
assert.equal(setup.match(/^VIAddVersionKey "FileVersion" "([^"]+)"/m)?.[1],dotted);
assert.equal(setup.match(/"DisplayVersion" "([^"]+)"/)?.[1],dotted);
if(installedRelease.startsWith('beta-')){
  const product=resource.match(/VALUE "ProductVersion", "([^"]+)"/)?.[1];
  assert.ok(product?.endsWith(' '+installedRelease.replace('beta-', 'Beta ')));
}
console.log('PASS Windows launcher, setup, installed apps and beta label');
for(const {changes} of notes){
  assert.ok(Object.keys(changes).length);
  for(const [category,items] of Object.entries(changes)){
    assert.ok(["New features","Improvements","Bug fixes","Security fixes","Performance"].includes(category));
    assert.ok(Array.isArray(items) && items.length && items.every(x=>typeof x==="string" && x.trim()));
  }
}
assert.equal(new Set(notes.map(n=>n.tag)).size,notes.length);
let marker='',established=false;
const prefs={getStringPref:()=>marker,setStringPref:(_,value)=>marker=value,getBoolPref:()=>established};
assert.equal(recordRelease(prefs,'20260101000000'),false);
established=true;
assert.equal(recordRelease(prefs,'20260101000000'),false);
assert.equal(recordRelease(prefs,'20260101000001'),false);
assert.equal(recordRelease(prefs,'20260101000002','preview-99'),true);
assert.equal(recordRelease(prefs,'20260101000002','preview-99'),false);
assert.equal(recordRelease(prefs,'20260101000001'),false);
assert.equal(recordRelease(prefs,'invalid'),false);
marker=oldBuild+"|"+notes[1].tag;
assert.equal(recordRelease(prefs,newBuild),true);
assert.equal(marker,newBuild+"|"+installedRelease);
assert.equal(recordRelease(prefs,"20260101000002"),false);
console.log('PASS installed release, fresh profile, repeat, rebuild, upgrade and rollback');

// Synthetic packages and an ephemeral key exercise the same signatures as the client.
import {createHash,webcrypto} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {catalog,verifyPackages} from '../packaging/verify_release.mjs';
const {subtle}=webcrypto;
const pair=await subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const hex=b=>Buffer.from(b).toString('hex').toUpperCase();
const key="4543533120000000"+hex(await subtle.exportKey('raw',pair.publicKey)).slice(2);
const digest=data=>createHash("sha256").update(data).digest("hex");
const folder=mkdtempSync(join(tmpdir(),"kivo-release-"));
try{
  const files=[],assets=[],data=new Map();
  for(const [name,scope] of [[win,'user'],[mac,'macos-arm64'],['KivoSetup-AllUsers-Signed.exe','machine']]){
    const bytes=Buffer.from("local fixture "+scope);
    const signed=['KIVO1',scope,'beta','20261223000001',bytes.length,digest(bytes).toUpperCase()].join('|');
    const sig=await subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,Buffer.from(signed));
    data.set(name,bytes);
    data.set(name+'.manifest',Buffer.from(signed+'|'+hex(sig)));
  }
  for(const [name,bytes] of data){
    files.push(join(folder,name));
    writeFileSync(files.at(-1),bytes);
    assets.push({name,state:'uploaded',size:bytes.length,digest:'sha256:'+digest(bytes)});
  }
  await verifyPackages("beta",files,key);
  await assert.rejects(verifyPackages("preview",files,key));
  await assert.rejects(verifyPackages("beta",files.slice(1),key));
  const publication=release("beta-1",win,{assets});
  const fetchAsset=async url=>url.startsWith("https://api.github.com/")?
    Buffer.from(JSON.stringify(publication)):data.get(url.split('/').at(-1));
  const checked=()=>catalog("beta-1",fetchAsset,key);
  assert.equal((await checked()).user.sha256,digest(data.get(win)));
  assert.equal(Object.keys(await checked()).length,3);
  await assert.rejects(catalog("beta-1",fetchAsset)); // fixture isn't a real release
  publication.immutable=false;
  await assert.rejects(checked());
  publication.immutable=true;
  assets[0].digest='sha256:'+'0'.repeat(64);
  await assert.rejects(checked());
  writeFileSync(files[0],Buffer.from("other fixture"));
  await assert.rejects(verifyPackages("beta",files,key));
}finally{rmSync(folder,{recursive:true,force:true});}
console.log('PASS signed package pairs and immutable beta catalog for all three targets');

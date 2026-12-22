import assert from "node:assert/strict";
import {releaseFeed} from "../src/platform/KivoUpdate.sys.mjs";
const win="KivoSetup-Signed.exe",mac="Kivo-macos-arm64.zip";
function release(tag_name,name,extra={}){
  return {tag_name,prerelease:tag_name.startsWith("preview-"),draft:false,
    assets:[name,name+".manifest"].map(name=>({name,state:"uploaded"})),...extra};
}
const rows=[release("preview-6",win,{draft:true}),release("preview-5",win,{assets:[]}),
  release("preview-4",mac),release("stable-3",win),release("preview-2",win),
  release("stable-1",mac)];
const get=async()=>Response.json(rows);
for(const [channel,asset,tag] of [["preview",win,"preview-2"],["preview",mac,"preview-4"],
  ["github",win,"stable-3"],["github",mac,"stable-1"]]){
  assert.equal(await releaseFeed(channel,asset,get),"https://github.com/apb-hello-world/kivo-browser/releases/download/"+tag+"/");
}
assert.equal(await releaseFeed("preview","KivoSetup-AllUsers-Signed.exe",get),null);
assert.equal(await releaseFeed("github",mac,async()=>new Response(null,{status:404})),null);
assert.ok((await releaseFeed("preview",win,async url=>Response.json(url.endsWith("page=1")?
  Array(100).fill(rows[2]):rows))).endsWith("/preview-2/"));
console.log("PASS channels, scopes, drafts, platform independence, missing feeds and pagination");

import {readFileSync} from 'node:fs';
import {recordRelease,installedRelease} from '../src/platform/KivoUpdate.sys.mjs';
const notes=JSON.parse(readFileSync(new URL('../docs/updates.json',import.meta.url)));
assert.equal(notes[0].tag,installedRelease);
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
console.log('PASS installed release, fresh profile, repeat, rebuild, upgrade and rollback');

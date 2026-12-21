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

// Sweep publication and arrival orders through the actual pure merge code.
// Integration coverage in sync_stress_test.py uses the encrypted folder.
const fs=require("node:fs"),assert=require("node:assert/strict");
const source=fs.readFileSync(require("node:path").join(__dirname,"../src/sync/kivo-sync.js"),"utf8");
function part(from,to){
  const start=source.indexOf(from),end=source.indexOf(to,start);
  assert(start>=0 && end>start);
  return source.slice(start,end);
}
const merge=new Function("uuid","fail",part("const json=","const marker=")+
  part("const covers=","const edit=")+part("function merge(","function duplicatePage(")+"return merge")(
  /^[a-f0-9-]{36}$/,message=>{throw Error(message)});
function permutations(items){
  if(!items.length)return [[]];
  return items.flatMap(x=>permutations(items.filter(y=>y!==x)).map(rest=>[x,...rest]));
}
let failures=0,count=0;
for(const n of [3,4]){
  const writers=Array.from({length:n},(_,i)=>String(i+1).repeat(36));
  const orders=permutations(writers);
  const key="note/"+"a".repeat(36);
  const combine=(a,b)=>merge(a,b,null,new Set());
  for(const seed of writers){
    const draft=writer=>new Map([[key,{writer,clock:{[seed]:1,[writer]:writer===seed?2:1},
      data:{id:key.slice(5),x:0,y:0,title:"Note",body:writer[0]}}]]);
    for(const arrival of orders)for(const publish of orders){
      const replicas=new Map(writers.map(w=>[w,draft(w)]));
      const visible=new Map();
      for(const w of publish){
        for(const peer of arrival)if(visible.has(peer))combine(replicas.get(w),visible.get(peer));
        visible.set(w,replicas.get(w));
      }
      for(const w of publish)for(const peer of arrival)combine(replicas.get(w),visible.get(peer));
      const result=new Set();
      let bad=false;
      for(const map of replicas.values()){
        const entries=[...map].map(([k,r])=>[k,r.data.body]).sort();
        if(entries.map(e=>e[1]).sort().join("")!==writers.map(w=>w[0]).join(""))bad=true;
        result.add(JSON.stringify(entries));
      }
      if(bad||result.size!==1)failures++;
      count++;
    }
  }
}
console.log({count,failures});
assert.equal(failures,0);

// Run with Node and a local Chromium browser. BROWSER can override the path.
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {execFileSync} = require("node:child_process");
const browser = process.env.BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sizes = [16,20,24,32,40,48,64,96,128,256,512,1024];
const svg = fs.readFileSync(path.join(__dirname,"kivo.svg"),"base64");
const scratch = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"kivo-icon-"));
try {
  const file=path.join(scratch,"render.html");
  fs.writeFileSync(file,`<!doctype html><body><script>
    const img = new Image();
    img.onload = () => {
      const out = [];
      for (const size of [${sizes}]) {
        const canvas=document.createElement("canvas");
        canvas.width=canvas.height=size;
        const ctx=canvas.getContext("2d");
        ctx.drawImage(img,0,0,size,size);
        if (ctx.getImageData(Math.floor(size*123/336),Math.floor(size*164/336),1,1).data[3] ||
            ctx.getImageData(Math.floor(size*.17),Math.floor(size*.5),1,1).data[3]!==255)
          throw Error("Invalid star or stem");
        out.push(canvas.toDataURL().split(",")[1]);
      }
      document.body.textContent=JSON.stringify(out);
    };
    img.src="data:image/svg+xml;base64,${svg}";
  </script>`);
  const html=execFileSync(browser,["--headless","--no-first-run","--disable-background-networking",
    "--user-data-dir="+path.join(scratch,"profile"),"--virtual-time-budget=1500","--dump-dom",
    pathToFileURL(file).href],{encoding:"utf8",maxBuffer:8*1024*1024,windowsHide:true,timeout:30000});
  const images=JSON.parse(html.match(/<body>(\[.*?\])<\/body>/)[1]).map(x=>Buffer.from(x,"base64"));
  const count=sizes.indexOf(256)+1;
  const dir=Buffer.alloc(6+16*count);
  dir.writeUInt16LE(1,2);
  dir.writeUInt16LE(count,4);
  let offset=dir.length;
  sizes.forEach((n,i)=>{
    const png=images[i];
    if (png.readUInt32BE(16)!==n || png.readUInt32BE(20)!==n) throw Error("Invalid image size");
    if (n===256 || n===1024) fs.writeFileSync(path.join(__dirname,"kivo-"+n+".png"),png);
    if (i>=count) return;
    const p=6+16*i;
    dir[p]=dir[p+1]=n%256;
    dir.writeUInt16LE(1,p+4);
    dir.writeUInt16LE(32,p+6);
    dir.writeUInt32LE(png.length,p+8);
    dir.writeUInt32LE(offset,p+12);
    offset+=png.length;
  });
  fs.writeFileSync(path.join(__dirname,"kivo.ico"),Buffer.concat([dir,...images.slice(0,count)]));
  console.log("Validated icon sizes",sizes.slice(0,count).join(", "));
} finally {
  fs.rmSync(scratch,{recursive:true,force:true,maxRetries:3});
}

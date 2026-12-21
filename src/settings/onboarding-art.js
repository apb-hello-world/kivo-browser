// Loaded only by First Flight. Keep the practice textures scoped to one tour.
window.CardFlows.createTourArt = function(){
const logoPath="M2 36 Q2 3 37 3 H88 Q125 3 125 39 V90 L198 17 Q213 3 234 3 H304 C331 3 341 29 323 51 L231 164 L325 280 C344 303 334 333 305 333 H231 Q211 333 197 318 L125 245 V297 Q125 333 89 333 H37 Q2 333 2 298 Z M123 108 C126 141 145 161 179 164 C145 167 126 187 123 220 C120 187 101 167 67 164 C101 161 120 141 123 108 Z";
const K=new Path2D(logoPath);
const mint="#79f5cb", ink="#0b1121", white="#f5f9ff";
const tau=Math.PI*2, mix=(a,b,t)=>a+(b-a)*t, clamp=x=>Math.max(0,Math.min(1,x));
function ease(t,a,b){const v=clamp((t-a)/(b-a));return v*v*v*(10+v*(6*v-15))}
let g;
function layer(alpha,draw){
 if(alpha<=0)return;g.save();g.globalAlpha*=Math.min(alpha,1);draw();g.restore()
}
function box(x,y,w,h,r,fill,stroke,lw=1){
 g.beginPath();g.roundRect(x,y,w,h,r);
 if(fill){g.fillStyle=fill;g.fill()}
 if(stroke){g.strokeStyle=stroke;g.lineWidth=lw;g.stroke()}
}
function disc(x,y,r,fill){g.fillStyle=fill;g.beginPath();g.arc(x,y,r,0,tau);g.fill()}
function type(str,x,y,size,color=white,align="left",weight=600,face='"Segoe UI",system-ui'){
 g.font=weight+" "+size+"px "+face;g.fillStyle=color;g.textAlign=align;g.textBaseline="middle";g.fillText(str,x,y)
}
function mark(x,y,w){
 g.save();g.translate(x-w/2,y-w/2);g.scale(w/336,w/336);
 const grad=g.createLinearGradient(65,3,262,333);
 for(const [offset,c] of [[0,"#a1fcda"],[.38,"#75f9ca"],[.65,"#4df1c0"],[1,"#00c39c"]])grad.addColorStop(offset,c);
 g.fillStyle=grad;g.fill(K,"evenodd");g.restore()
}
function bg(w,h){
 const a=g.createRadialGradient(w*.49,h*.46,0,w*.5,h*.5,w*.6);
 a.addColorStop(0,"#192942");a.addColorStop(.68,"#0c1425");a.addColorStop(1,"#090f1c");
 g.fillStyle=a;g.fillRect(0,0,w,h)
}
// A small, offline set of illustrated sites. The first six are reused in the lessons.
const sites=[
 ["Field notes","The Pacific coast","Oregon • 6 min read"],
 ["Type library","Fraunces","Serif · 12 styles"],
 ["Design journal","The shape of sound","Issue 18   /   Design"],
 ["Solar calendar","Sunlight today","Reykjavík, Iceland"],
 ["Plant index","Monstera deliciosa","Indoor plant guide"],
 ["World clock","Stockholm","Central European Time"],
 ["Weekend guide","Walking the Dolomites","Italy • 8 min read"],
 ["Font archive","Space Grotesk","Sans serif · 5 styles"],
 ["Record shop","Late night radio","Staff picks   /   Jazz"],
 ["Trail report","Summit weather","Mount Hood, Oregon"],
 ["Kitchen garden","Sweet basil","Edible plants"],
 ["Project board","Sprint overview","12 tasks this week"],
 ["Outdoor atlas","Across the Cascades","Washington • 12 min read"],
 ["Print workshop","Source Serif","Editorial · 6 styles"],
 ["Film festival","After hours","Screenings   /   Friday"],
 ["Energy monitor","Solar generation","Roof panels • Live"],
 ["Herbarium","Wild fern","Pacific Northwest"],
 ["City bikes","Station activity","Portland, Oregon"],
 ["Walking routes","Hidden coves","Portugal • 7 min read"],
 ["Letterpress","Archivo","Grotesque · 9 styles"],
 ["Music weekly","Analog dreams","Interviews   /   Music"],
 ["Surf forecast","Swell forecast","North Shore, Hawaii"],
 ["Garden journal","Olive trees","Care and pruning"],
 ["Transit tracker","Next departures","Central Station"],
 ["Base camp","High desert trails","Utah • 10 min read"],
 ["Type foundry","Literata","Book faces · 7 styles"],
 ["Exhibition guide","Colour in motion","Modern art   /   Room 4"],
 ["Weather desk","Wind speed","Wellington, NZ"],
 ["Seed exchange","Lemon balm","Perennial herbs"],
 ["Activity log","Weekly distance","Cycling   /   Outdoors"],
 ["Island guide","A weekend on Skye","Scotland • 9 min read"],
 ["Studio fonts","Inter","Interface · 9 styles"]
];
const pages=new Map();
function surface(w,h){
 const c=document.createElementNS("http://www.w3.org/1999/xhtml","canvas");
 c.width=w;c.height=h;
 return c
}
function page(i){
 if(pages.has(i))return pages.get(i);
 const canvas=surface(800,500),prev=g;
 g=canvas.getContext("2d");
 const [name,title,sub]=sites[i],kind=i%6,edition=Math.floor(i/6);
 const dark=kind===3||kind===5||kind===2&&edition%2===1;
 const paper=dark?["#101729","#221932","#103234","#1d2436","#22212b"][edition]:["#fbfaf5","#fff7ec","#f6f4ff","#131727","#f5f8ed"][kind];
 canvas.style.backgroundColor=paper;
 box(0,0,800,500,0,paper);
 const fg=dark?"#f6faff":"#192434",muted=dark?"#abbcd2":"#546473";
 const accent=["#22776c","#993b2c","#6946c2","#ffc76d","#176144","#6cded1"][kind];
 const nav=["Destinations       Guides       About","Browse       Collections       News","Latest       Archive       About","Overview       History       Data","Explore       Library       Journal","Home       Activity       Settings"][kind];
 const label=(s,x,y,size=19,c=fg,weight=500)=>type(s,x,y,size,c,"left",weight);
 const rule=y=>box(0,y,800,1,0,fg+"30");
 const pill=(s,x,y,w)=>{box(x,y,w,44,22,accent);type(s,x+w/2,y+22,18,dark?ink:white,"center",600)};
 disc(45,38,13,accent);label(name,68,38,25,fg,700);
 type(nav,760,38,18,fg,"right",500);rule(76);
 if(kind===0){
   const [sky,far,near]=[["#81c9d4","#54888e","#124e57"],["#f3b179","#bd6555","#5b3046"],["#9cace5","#636696","#283b61"]][edition%3];
   const grad=g.createLinearGradient(0,77,0,389);
   grad.addColorStop(0,sky);grad.addColorStop(1,"#ffedc1");box(0,77,800,312,0,grad);
   disc(603-32*edition,174,53,"#fff1bb");
   for(let j=0;j<3;j++){
     g.beginPath();g.moveTo(0,389);
     for(let x=0;x<=800;x+=16)g.lineTo(x,239+j*47+34*Math.sin(x/97+edition+j)+20*Math.cos(x/43+j));
     g.lineTo(800,389);g.fillStyle=[far,near,"#132d38"][j];g.fill()
   }
   type(title,42,343,49,white,"left",700,"Georgia");
   label(sub,42,441,21,muted);pill("Read story  →",566,420,190)
 }else if(kind===1){
   label(title,38,143,42,fg,700);label(sub,40,192,20,muted);pill("Get font",606,130,148);
   rule(236);label("Specimen         Glyphs         Pairings",40,271,20,accent,600);
   type(edition%2?"Studio 012":"A beautiful day",35,367,edition%2?109:94,fg,"left",edition%2?700:"italic",edition%2?"Arial":"Georgia");
   box(40,461,710,4,2,"#c7b6a8");disc(366,463,11,accent)
 }else if(kind===2){
   label(sub.toUpperCase(),40,148,17,muted,700);
   const words=title.split(" ");
   type(words.slice(0,-1).join(" "),38,225,46,fg,"left",700);
   type(words.at(-1),38,278,50,fg,"left",700);
   pill(edition===1?"Play album":"Explore  →",40,357,165);
   layer(1,()=>{
     box(405,109,362,354,14,["#40369a","#3e1936","#185066"][edition%3]);g.clip();
     for(let j=0;j<12;j++){
       g.beginPath();g.ellipse(657,348,46+j*31,32+j*17,-.81+edition*.45,0,Math.PI*2);
       g.lineWidth=10;g.strokeStyle=edition%2?"#ff9c90":"#c3bfff";g.stroke()
     }
     disc(657,348,25,"#ffe99c")
   })
 }else if(kind===3){
   label(title,38,137,38,fg,700);label(sub,39,181,20,muted);
   label(["16 h 28 m","8 °C","4.2 kW","1.8 m","14 km/h"][edition],38,258,49,accent,600);
   for(let j=0;j<32;j++){
     const v=23+Math.sin(Math.PI*j/32)*(edition?70+38*Math.sin(j*.8):112);
     box(42+j*22.5,437-v,15,v,5,j<18?accent:"#435470")
   }
   label("06:00",40,466,17,muted);label("12:00",383,466,17,muted);label("18:00",697,466,17,muted)
 }else if(kind===4){
   box(30,105,321,364,14,edition%2?"#f1d7a7":"#cce0b0");
   for(let j=0;j<7;j++){
     g.beginPath();g.ellipse(193+Math.sin(j*2)*71,162+j*37,88,32,j%2?.5:-.56,0,Math.PI*2);
     g.fillStyle=["#578d49","#1b6343","#324e32"][j%3];g.fill()
   }
   label(sub,386,157,18,muted);
   type(title,384,218,39,fg,"left","italic","Georgia");
   label("Light",387,293);label(["Indirect sun","Full sun","Shade","Full sun","Partial sun"][edition],555,293,19,accent);
   label("Family",387,346);label(["Araceae","Mint","Fern","Olive","Mint"][edition],555,346,19,accent);
   pill("Save to garden",386,395,196)
 }else{
   label(title,38,136,38,fg,700);label(sub,39,183,20,muted);
   const data=[
     [["Local time","12:48"],["London","11:48"],["Tokyo","20:48"]],
     [["In progress","04"],["In review","02"],["Completed","06"]],
     [["Bikes available","24"],["Open docks","08"],["Trips today","52"]],
     [["City centre","3 min"],["Airport","8 min"],["West End","12 min"]],
     [["Monday","24 km"],["Wednesday","18 km"],["Friday","32 km"]]
   ][edition];
   data.forEach(([k,v],j)=>{
     box(38,220+86*j,724,74,12,"#1d3049");
     disc(72,257+86*j,9,[accent,"#b9a4fc","#ffc885"][j]);
     label(k,101,257+86*j,24);type(v,730,257+86*j,29,accent,"right")
   })
 }
 g=prev;pages.set(i,canvas);
 return canvas
} 
function letters(){
 g.translate(404,310);
 mark(0,0,174);
 g.translate(105,-87);
 disc(24,24,24,mint);
 box(1,60,46,113,12,mint);
 g.fillStyle=mint;
 g.fill(new Path2D("M70 60H95Q102 60 105 69L128 129L150 69Q153 60 161 60H186Q200 60 194 74L157 161Q152 173 140 173H115Q103 173 98 161L61 74Q55 60 70 60Z"));
 g.beginPath();g.arc(263,117,60,0,tau);g.arc(263,117,23,0,tau);
 g.fill("evenodd")
}
let gloss;
function polished(light,fill=null){
 gloss??=surface(1280,600);
 const target=g;
 g=gloss.getContext("2d");
 g.setTransform(2,0,0,2,-560,-320);
 g.clearRect(280,160,640,300);
 g.save();letters();g.restore();
 const x=mix(135,1080,light);
 const beam=g.createLinearGradient(x-100,310,x+100,375);
 beam.addColorStop(0,"#fff0");beam.addColorStop(.52,"#ffffffbd");beam.addColorStop(1,"#fff0");
 g.globalCompositeOperation="source-atop";g.fillStyle=fill||beam;g.fillRect(280,160,640,300);
 g.globalCompositeOperation="source-over";g=target;
 g.drawImage(gloss,280,160,640,300)
}
function wordLight(t,delay,span){
 const phase=clamp((t-delay)/span);
 const light=.115+.77*phase;
 polished(light)
}
function cutout(mask){
 // Nonzero clipping keeps overlapping cards solid and leaves uncovered gaps clear.
 layer(1,()=>{
   g.clip(mask,"nonzero");
   polished(0,ink)
 })
}
// Keep contrasting page layouts next to each other on a four-column canvas.
const order=[3,0,2,5,8,4,1,9,6,13,14,11,16,17,12,7,
             20,24,21,10,15,19,22,23,18,26,25,27,29,28,30,31];
function spiral(t,w,h){
 const cols=Math.min(8,Math.max(2,2*Math.round(w/h*1.31)));
 const dx=w/cols,dy=h/4,gap=Math.min(dx,dy)*.064;
 const mask=new Path2D();
 // The mint layer stays behind the pages. Reveal it from the middle on departure.
 if(t>1.88)layer(1,()=>{
   const r=350*ease(t,1.88,2.72);
   g.beginPath();g.arc(600,310,r,0,tau);g.clip();
   wordLight(t,3.05,1.10)
 });
 if(t>=3.05)return;
 for(let i=0;i<cols*4;i++){
   const x=((i%cols)+.5)*2/cols-1,y=(Math.floor(i/cols)+.5)/2-1;
   const radius=Math.hypot(x,y);
   const lag=.2*(radius-.25);
   // Negative on arrival and positive on departure, so angular velocity never reverses.
   const phase=clamp((t-1.87+lag)/1.18)-clamp((1.25+lag-t)/1.25);
   const u=phase*phase*(2-Math.abs(phase));
   const theta=Math.atan2(y,x)+Math.sign(phase)*u*(4.1-.72*radius);
   const orbit=radius*(1+.8*u)+1.54*u*u;
   const cx=600+w*.5*orbit*Math.cos(theta),cy=310+h*.5*orbit*Math.sin(theta);
   const scale=1-.26*u;
   const cw=(dx-gap)*scale,ch=(dy-gap)*scale,round=ch*.06;
   if(Math.abs(cx-600)>(w+cw)/2||Math.abs(cy-310)>(h+ch)/2)continue;
   const left=cx-cw/2,top=cy-ch/2;
   drawPage(order[i],left,top,cw,ch,round);
   mask.roundRect(left,top,cw,ch,round)
 }
 cutout(mask)
}

function drawPage(i,x,y,w,h,r){
 const img=page(i),bar=h*.132;
 const scale=Math.min(w/img.width,(h-bar)/img.height);
 layer(1,()=>{
   box(x,y,w,h,r,"#1b273c");g.clip();
   const sw=img.width*scale,sh=img.height*scale;
   box(x,y,w,h-bar,0,img.style.backgroundColor);
   g.drawImage(img,x+(w-sw)/2,y+(h-bar-sh)/2,sw,sh);
   type(sites[i][0],x+w*.055,y+h-bar/2,bar*.48,white,"left",500)
 });
 box(x,y,w,h,r,null,"#ffffff22")
}
return {
 page,
 draw(canvas,t){
   const width=canvas.clientWidth,height=canvas.clientHeight;
   if(!width||!height)return;
   const d=Math.min(devicePixelRatio,2);
   if(canvas.width!==Math.round(width*d))canvas.width=Math.round(width*d);
   if(canvas.height!==Math.round(height*d))canvas.height=Math.round(height*d);
   g=canvas.getContext("2d",{alpha:false});
   g.setTransform(d,0,0,d,0,0);bg(width,height);
   const u=Math.min(width/1200,height/620);
   g.translate(width/2-600*u,height/2-310*u);g.scale(u,u);
   spiral(t,width/u,height/u)
 },
 release(){
   // Only six practice sites are needed once the opening finishes.
   for(const key of pages.keys())if(key>=6)pages.delete(key);
   gloss=null;g=null
 }
};
};

// Die acht Gebäude gruppieren sich auf dem Stadtplan an vier Orten.
// Stadtteile nach der kleinräumigen Gliederung der Stadt Düsseldorf.
const sites=[
  ['Stockum','gDtd','gDtx'],['Flingern Süd','v3BH'],
  ['Vennhausen','f4w3','f4w2','f4vL','f4w4'],['Wersten','tWGY']
];
export function district(p){
  return sites.find(([, ...ids])=>ids.includes(p.oid?.slice(-4)))?.[0]||'';
}
export function bunkerGroups(rows){
  const groups=new Map();
  for(const a of rows){
    const p=a.f.properties;
    if(!p.nummer)continue;
    const name=district(p);
    if(!groups.has(name))groups.set(name,{name,items:[],box:a.box.slice()});
    const group=groups.get(name);
    group.items.push(a);
    for(let i=0;i<4;i++)group.box[i]=(i<2?Math.min:Math.max)(group.box[i],a.box[i]);
  }
  return [...groups.values()].sort((a,b)=>b.box[3]-a.box[3]);
}

// Fit the historical footprints, leaving room for the controls on narrow screens.
export function bunkerFrame(w,h){
  const marginTop=Math.min(h*.26,w<730?140:90),bottom=Math.min(h*.23,102);
  const scale=Math.min(Math.max(1,w-78)/6500,(h-marginTop-bottom)/9300);
  return [346460,5677660+(marginTop-bottom)/2/scale,Math.min(w,h)/scale];
}
const colours={city:'#f6f4ea',built:'#e4e3d9',industry:'#d8dad7',green:'#c6dfc6',
  rail:'#b1bdb7',water:'#92cadb',roads:'#fffef9',main:'#fffdf3'};
const labels=[
  ['DÜSSELDORF',344700,5677120,15],['Oberkassel',342650,5677810],
  ['Bilk',344420,5674460],['Hafen',342230,5675910],['Unterbilk',343900,5675750],
  ['Derendorf',344790,5680270],['Flughafen',343720,5683750],
  ['Rath',347600,5681770],['Gerresheim',350720,5678500],
  ['Düsseltal',346920,5678890],['Eller',348780,5674350],
  ['Oberbilk',346450,5675430],['Holthausen',348750,5671530],
  ['Heerdt',340400,5678410],['Lörick',341300,5679620],['Hamm',341830,5674600],
  ['Unterrath',345360,5682050],['Grafenberg',348900,5679780],
  ['Ludenberg',350780,5680200],['Flehe',344200,5672930],['Unterbach',352660,5674680],
  ['Hassels',351070,5672260],['Itter',346790,5671090],['Lohausen',342450,5683850]
];
let plan,pending;
export async function loadPlan(){
  if(!pending)pending=fetch(new URL('duesseldorf.json',import.meta.url)).then(async r=>{
    if(!r.ok)throw Error('Stadtplan 2020 nicht verfügbar.');
    const data=await r.json();
    plan=Object.keys(colours).map(k=>[k,new Path2D(data[k])]);
  }).catch(e=>{pending=null;throw e});
  await pending;
}
const conflict=([a,b,c,d],rects)=>rects.some(([x,y,w,h])=>a<x+w+6&&a+c>x-6&&b<y+h+5&&b+d>y-5);
export function drawPlan(ctx,project,scale,w,h,reserved){
  if(!plan)return;
  ctx.save();
  ctx.fillStyle='#e7eee9';ctx.fillRect(0,0,w,h);
  ctx.save();
  ctx.translate(...project([0,0]));ctx.scale(scale,-scale);
  for(const [key,path] of plan){
    ctx.fillStyle=colours[key];ctx.fill(path,'evenodd');
    if(key==='main'){
      ctx.lineWidth=.55/scale;ctx.strokeStyle='#c8b99288';ctx.stroke(path);
    }
  }
  ctx.strokeStyle='#7d9a8d';ctx.lineWidth=1/scale;ctx.setLineDash([4/scale,4/scale]);ctx.stroke(plan[0][1]);
  ctx.restore();
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  const used=[[8,8,265,w<730?110:60],[w-70,5,70,185],...reserved];
  for(const [name,e,n,size] of labels){
    const [u,v]=project([e,n]);
    ctx.font=size?'750 '+size+'px system-ui':'550 12px system-ui';
    const width=ctx.measureText(name).width,rect=[u-width/2,v-10,width,20];
    if(rect[0]<8||rect[0]+width>w-8||v<18||v>h-60||conflict(rect,used))continue;
    ctx.strokeStyle='#fffffbd9';ctx.lineWidth=3.5;ctx.strokeText(name,u,v);
    ctx.fillStyle=size?'#334d49':'#566d66';ctx.fillText(name,u,v);
    used.push(rect);
  }
  ctx.restore();
}

// Show a labelled target per site at city scale and an individual number
// next to each original footprint in the closer view.
export function archivePins(ctx,rows,project,scale,w,h){
  const pins=[];
  ctx.save();ctx.font='650 13px system-ui';
  for(const group of bunkerGroups(rows)){
    const [a,b,c,d]=group.box;
    const [x,y]=project([(a+c)/2,(b+d)/2]);
    if(scale<1.6){
      const label=group.name,width=Math.ceil(ctx.measureText(label).width)+45;
      const left=Math.round(Math.max(5,Math.min(w-width-5,x+(x>w-width-26?-width-16:16))));
      const top=Math.max(6,Math.min(h-58,y-17));
      pins.push({rect:[left,top,width,34],x,y,label,text:String(group.items.length),group});
    }else{
      for(const row of group.items){
        const [l,s,r,n]=row.box;
        const [u,v]=project([(l+r)/2,(s+n)/2]);
        const off=Math.min(35,(n-s)*scale/2+12);
        const left=Math.max(1,Math.min(w-25,u-12)),top=Math.max(1,Math.min(h-25,v+(v>y?off:-off)-12));
        pins.push({rect:[left,top,24,24],x:u,y:v,text:String(row.f.properties.nummer),id:row.f.id});
      }
    }
  }
  ctx.restore();
  return pins;
}
export function paintPins(ctx,pins,id){
  ctx.save();ctx.textBaseline='middle';
  for(const {rect:[u,v,w,h],x,y,label,text,group,id:pinId} of pins){
    const picked=pinId===id||group?.items.some(a=>a.f.id===id);
    const color=picked?'#813412':'#b8471e';
    ctx.strokeStyle='#fff';ctx.lineWidth=4;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u+w/2,v+h/2);ctx.stroke();
    ctx.strokeStyle=color;ctx.lineWidth=1.6;ctx.stroke();
    if(label){
      ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
      ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
      ctx.shadowColor='#18281e50';ctx.shadowBlur=6;ctx.shadowOffsetY=2;
      ctx.fillStyle='#fffefb';ctx.beginPath();ctx.roundRect(u,v,w,h,17);ctx.fill();
      ctx.shadowColor='transparent';
      ctx.font='650 13px system-ui';ctx.textAlign='left';ctx.fillStyle='#1b332f';
      ctx.fillText(label,u+34,v+h/2);
    }
    const cx=u+h/2,cy=v+h/2;
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(cx,cy,12,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='white';ctx.lineWidth=1.5;ctx.stroke();
    ctx.font='700 13px system-ui';ctx.textAlign='center';ctx.fillStyle='white';
    ctx.fillText(text,cx,cy);
  }
  ctx.restore();
}

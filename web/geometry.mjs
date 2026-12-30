// Planar measurements in EPSG:25832. Translate before computing shoelace sums.
export const distance=([x,y],[u,v])=>Math.hypot(u-x,v-y);
export function parts({type,coordinates:c}){
  if(type==='Polygon')return [c];
  if(type==='MultiPolygon')return c;
  if(type==='LineString')return [[c]];
  if(type==='MultiLineString')return c.map(line=>[line]);
  return (type==='Point'?[c]:c).map(p=>[[p]]);
}
function area(ring){
  const [x,y]=ring[0];
  let total=0;
  for(let i=1;i<ring.length;i++){
    const [a,b]=ring[i-1],[u,v]=ring[i];
    total+=(a-x)*(v-y)-(b-y)*(u-x);
  }
  return Math.abs(total)/2;
}
export function measures(geometry){
  let length=0,size=0,count=0,w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
  for(const polygon of parts(geometry))polygon.forEach((ring,j)=>{
    if(geometry.type.includes('Polygon'))size+=(j?-1:1)*area(ring);
    count+=ring.length-(ring.length>1&&!distance(ring[0],ring.at(-1))?1:0);
    ring.forEach(([x,y],i)=>{
      if(i)length+=distance([x,y],ring[i-1]);
      w=Math.min(w,x);s=Math.min(s,y);e=Math.max(e,x);n=Math.max(n,y);
    });
  });
  return {length,size,count,box:[w,s,e,n]};
}
export function intersects([a,b,c,d],[w,s,e,n]){
  return a<=e&&b<=n&&c>=w&&d>=s;
}
export function frame(x,y,scale,w,h){
  const a=w/scale/2,b=h/scale/2;
  return {box:[x-a,y-b,x+a,y+b],
    project:([e,n])=>[w/2+(e-x)*scale,h/2+(y-n)*scale],
    invert:([u,v])=>[x+(u-w/2)/scale,y-(v-h/2)/scale]};
}

// Only the polygon layer of Webkarte Vektor Bayern. Coordinates are clipped
// before projection so the same tile buffer cannot be picked or counted twice.
// https://github.com/mapbox/vector-tile-spec/tree/master/2.1
import {fromTile} from './projection.mjs';

const utf8=new TextDecoder('utf-8',{fatal:true});
function invalid(){throw Error('Ungültige Vektorkachel der Bayerischen Vermessungsverwaltung.');}

// Protobuf wire types used by MVT. Keep nested messages as views, and never
// allocate a buffer or loop over coordinates based only on an advertised size.
class Reader{
  constructor(bytes){
    if(!(bytes instanceof Uint8Array))invalid();
    this.bytes=bytes;
    this.pos=0;
  }
  get more(){return this.pos<this.bytes.length}
  uint(){
    let value=0;
    for(let i=0;i<10&&this.more;i++){
      const b=this.bytes[this.pos++];
      value+=(b&127)*2**(7*i);
      if(b<128)return value;
    }
    invalid();
  }
  take(n){
    const start=this.pos;
    if(n>this.bytes.length-start)invalid();
    this.pos+=n;
    return this.bytes.subarray(start,this.pos);
  }
  *fields(){
    while(this.more){
      const tag=this.uint(),type=tag&7;
      if(tag<8||tag>0xffffffff)invalid();
      let value;
      if(type===0)value=this.uint();
      else if(type===2)value=this.take(this.uint());
      else if(type===1||type===5){
        const b=this.take(type===1?8:4), view=new DataView(b.buffer,b.byteOffset,b.byteLength);
        value=type===1?view.getFloat64(0,true):view.getFloat32(0,true);
      }else invalid();
      yield [tag>>>3,value];
    }
  }
  delta(){
    const value=this.uint();
    if(value>0xffffffff)invalid();
    return (value>>>1)^-(value&1);
  }
}

function attribute(bytes){
  for(const [field,value] of new Reader(bytes).fields()){
    if(field===1)return utf8.decode(value);
    if(field===6)return value%2?-(value+1)/2:value/2;
    if(field>=2&&field<=5)return value;
  }
}

function area(ring){
  let sum=0,prev=ring.at(-1);
  for(const p of ring){
    sum+=prev[0]*p[1]-p[0]*prev[1];
    prev=p;
  }
  return sum/2;
}

// Cut one side at a time. Pair the cut ends in boundary order, so a cut
// through a courtyard opens it and a cut across a U can produce two polygons.
function clipSide(rings,axis,edge){
  const inside=p=>edge===0?p[axis]>edge:p[axis]<edge;
  const result=[],arcs=[];
  for(const ring of rings){
    const first=ring.findIndex(p=>!inside(p));
    if(first<0){result.push(ring);continue}
    let arc,prev=ring[first];
    for(let i=1;i<=ring.length;i++){
      const p=ring[(first+i)%ring.length];
      if(inside(p)!==inside(prev)){
        const other=1-axis,t=(edge-prev[axis])/(p[axis]-prev[axis]);
        const v=prev[other]+t*(p[other]-prev[other]),cut=axis?[v,edge]:[edge,v];
        if(inside(p))arc=[cut];
        else{arc.push(cut);arcs.push(arc)}
      }
      if(inside(p))arc.push(p);
      prev=p;
    }
  }
  const order=index=>(a,b)=>a.at(index)[1-axis]-b.at(index)[1-axis];
  const starts=arcs.slice().sort(order(0)),ends=arcs.sort(order(-1));
  const next=new Map(ends.map((arc,i)=>[arc,starts[i]]));
  for(const start of starts){
    if(!next.has(start))continue;
    const ring=[];
    for(let arc=start;next.has(arc);){
      for(const p of arc)ring.push(p);
      const following=next.get(arc);
      next.delete(arc);
      arc=following;
    }
    const clean=ring.filter(([x,y],i)=>x!==ring.at(i-1)[0]||y!==ring.at(i-1)[1]);
    if(clean.length>=3&&area(clean)!==0)result.push(clean);
  }
  return result;
}

function contains(ring,[x,y]){
  let inside=false;
  let [u,v]=ring.at(-1);
  for(const [a,b] of ring){
    if((b>y)!==(v>y)&&x<a+(u-a)*(y-b)/(v-b))inside=!inside;
    u=a;v=b;
  }
  return inside;
}

function polygons(bytes,extent,tx,ty){
  const stream=new Reader(bytes),groups=[];
  let x=0,y=0,edge=false;
  while(stream.more){
    if(stream.uint()!==9)invalid(); // MoveTo(1)
    x+=stream.delta();y+=stream.delta();
    const ring=[[x,y]],line=stream.uint();
    if(line>0xffffffff||(line&7)!==2||(line>>>3)<2)invalid();
    for(let i=0;i<(line>>>3);i++){
      x+=stream.delta();y+=stream.delta();
      ring.push([x,y]);
    }
    if(stream.uint()!==15)invalid(); // ClosePath(1) retains the last cursor
    const size=area(ring);
    if(size>0)groups.push([ring]);
    else if(size<0&&groups.length)groups.at(-1).push(ring);
  }
  const parts=[];
  for(let rings of groups){
    if(rings[0].some(([a,b])=>a<=0||b<=0||a>=extent||b>=extent)){
      edge=true;
      for(const axis of [0,1])for(const limit of [0,extent])rings=clipSide(rings,axis,limit);
    }
    const shells=rings.filter(r=>area(r)>0).map(r=>[r]);
    for(const hole of rings)if(area(hole)<0)shells.find(([r])=>contains(r,hole[0]))?.push(hole);
    for(const polygon of shells)parts.push(polygon.map(ring=>{
      // XYZ y increases southward. Reverse winding for the metric output.
      const points=ring.reverse().map(([a,b])=>fromTile(tx+a/extent,ty+b/extent));
      points.push(points[0]);
      return points;
    }));
  }
  const geometry=parts.length===1?{type:'Polygon',coordinates:parts[0]}:
    {type:'MultiPolygon',coordinates:parts};
  return parts.length?{geometry,edge}:null;
}

export function decodeBuildings(bytes,tx,ty){
  const features=[];
  for(const [field,layer] of new Reader(bytes).fields()){
    if(field!==3)continue;
    let extent=4096,name='';
    const keys=[],values=[],rows=[];
    for(const [tag,value] of new Reader(layer).fields()){
      if(tag===1)name=utf8.decode(value);
      if(tag===1&&name!=='Gebaeudeflaeche')break;
      if(tag===2)rows.push(value);
      if(tag===3)keys.push(utf8.decode(value));
      if(tag===4)values.push(attribute(value));
      if(tag===5)extent=value;
    }
    if(name!=='Gebaeudeflaeche')continue;
    if(!Number.isInteger(extent)||extent<=0||extent>0xffffffff)invalid();
    for(const [index,row] of rows.entries()){
      let type,commands,klasse,hoehe;
      for(const [tag,value] of new Reader(row).fields()){
        if(tag===3)type=value;
        if(tag===4)commands=value;
        if(tag!==2)continue;
        const tags=new Reader(value);
        while(tags.more){
          const key=tags.uint(),v=tags.uint();
          if(key>=keys.length||v>=values.length)invalid();
          if(keys[key]==='klasse')klasse=values[v];
          if(keys[key]==='hoehe')hoehe=values[v];
        }
      }
      if(type!==3)continue;
      const shape=polygons(commands,extent,tx,ty);
      if(!shape)continue;
      // No cadastral IDs are provided. Keep the source index even after clipping.
      const id='BY-VK-'+tx+'-'+ty+'-'+index;
      const properties={id,layer:'gebaeude',kind:'Gebäudefläche',
        name:typeof klasse==='string'&&klasse?klasse:'Gebäudefläche',code:'',
        kachelrand:shape.edge,quelle:'Webkarte Vektor Bayern'};
      if(Number.isFinite(hoehe))properties.hoehe=hoehe;
      features.push({type:'Feature',id,properties,geometry:shape.geometry});
    }
  }
  return features;
}

import {fetchLayer,parseGml,loadRegions,regionAt,mapData} from './gml.mjs';
import {decodeBuildings} from './buildings.mjs';
import {toTile} from './projection.mjs';
import {intersects,measures,parts} from './geometry.mjs';

export const webMap='https://www.geodaten.bayern.de/odd/m/3/html/datenhinweise/datenhinweise_webvektor.html';
export const webMapAttribution='© GeoBasis-DE / BKG 2022 (Daten verändert) dl-de/by-2-0 https://www.govdata.de/dl-de/by-2-0 · Bayerisches Landesamt für Statistik https://www.statistik.bayern.de · Zentrales Haltestellenverzeichnis (zHV) des DELFI e.V.';
const tiles=new Map();
async function buildingTile(x,y,signal){
  const key=x+'/'+y;
  let rows=tiles.get(key);
  if(!rows){
    const url='https://vtod1.bayernwolke.de/tiles/web_vektor_by/15/'+key+'.pbf';
    const response=await remote(url,signal,'Webkarte Vektor Bayern');
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.length>4*1024*1024)throw Error('Die Gebäudekachel ist zu groß.');
    rows=decodeBuildings(bytes,x,y).map(f=>({f,box:measures(f.geometry).box}));
  }
  tiles.delete(key);
  tiles.set(key,rows);
  if(tiles.size>12)tiles.delete(tiles.keys().next().value);
  return rows;
}

// The same tile service is used in static and Python previews. Zoom 15 is
// the finest level available. Look up all four corners because UTM is rotated.
async function buildings(box,signal){
  const [w,s,e,n]=box;
  const corners=[toTile(w,s),toTile(w,n),toTile(e,s),toTile(e,n)];
  const xs=corners.map(p=>Math.floor(p[0])),ys=corners.map(p=>Math.floor(p[1]));
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  if((x1-x0+1)*(y1-y0+1)>16)throw Error('Für Gebäudeflächen bitte weiter hineinzoomen.');
  const jobs=[];
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)jobs.push(buildingTile(x,y,signal));
  const features=[];
  for(const rows of await Promise.all(jobs))for(const row of rows){
    if(!intersects(box,row.box))continue;
    if(features.length===2000)return {features,truncated:true,source:webMap};
    features.push(row.f);
  }
  return {features,truncated:false,source:webMap};
}

export {loadRegions,regionAt};

const imagery={
  NW:['https://www.wms.nrw.de/geobasis/wms_nw_dop','nw_dop_rgb','NRW'],
  BY:['https://geoservices.bayern.de/od/wms/dop/v1/dop20','by_dop20c','Bayern']
};
const gebref='https://ogc-api.nrw.de/gebref/v1/collections/gebref/items';
const bbox=box=>box.map(v=>v.toFixed(3)).join(',');
const upper=text=>text[0].toUpperCase()+text.slice(1);
const same=(a,b)=>typeof a==='string'&&a.toLowerCase()===b.toLowerCase();

export function address(input){
  const value=input.trim().replace(/\s+/g,' ');
  const street=String.raw`([^,]*?[^,\d\s])\s*(\d{1,4})\s*([a-zA-Z]?)`;
  const place=String.raw`(?:\d{5}\s+)?([^,\d]+)`;
  if(value.length>180)throw Error('Bitte eine kürzere Adresse angeben.');
  const normal=value.match(new RegExp('^'+street+'$')) ||
    value.match(new RegExp('^'+street+'(?:,\\s*|\\s+)'+place+'$'));
  const reverse=!normal&&value.match(new RegExp('^'+place+',\\s*'+street+'$'));
  if(!normal&&!reverse) throw Error('Bitte Straße, Hausnummer und Ort eingeben, etwa Schulstraße 1, Düsseldorf.');
  let [,str,hnr,adz,gmd='Düsseldorf']=normal||[null,...reverse.slice(2),reverse[1]];
  str=str.trim().replace(/^(düsseldorf|duesseldorf)\s+/i,'').replace(/([a-zäöü])str(?:asse|\.?)$/i,'$1straße');
  gmd=gmd.trim();
  if(!str||!gmd)throw Error('Bitte Straße und Ort überprüfen.');
  if(/^du(?:e)?sseldorf$/i.test(gmd))gmd='Düsseldorf';
  return {str:upper(str),hnr,adz,gmd:upper(gmd)};
}

async function remote(url,signal,service){
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error(service+' meldet HTTP '+response.status+'.');
  return response;
}
async function request(path,options){
  const r=await fetch(path,options);
  if(!r.ok)throw Error((await r.json()).error||'Daten konnten nicht geladen werden.');
  return r;
}

// BKG GN250, NRW and Bavaria. Resolve places in the browser in both server modes.
const normalizePlace=name=>name.toLowerCase().replaceAll('ß','ss').replace(/([aou])e/g,'$1')
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
export function findPlaces(rows,input){
  const q=normalizePlace(input.replace(/^\d{5}\s+/,'')),hits=[];
  if(q.length<2)return {results:[]};
  for(const [name,city,x,y] of rows){
    const place=normalizePlace(name),parent=normalizePlace(city);
    const full=city?place+' '+parent:place;
    const exact=q===place||q===full||q===parent+' '+place;
    if(!exact&&!full.startsWith(q)&&!(city&&(parent+' '+place).startsWith(q)))continue;
    hits.push({name:city?name+', '+city:name,x,y,span:city?370:550,rank:(exact?0:2)+(city?1:0)});
  }
  hits.sort((a,b)=>a.rank-b.rank);
  const direct=hits.length&&hits[0].rank<=1&&hits[0].rank!==hits[1]?.rank;
  // Some town names occur on both sides, or even twice in one state.
  const results=hits.slice(0,8).map(hit=>{
    const others=hits.filter(other=>other!==hit&&other.name===hit.name);
    if(!others.length)return hit;
    const state=regionAt(hit.x,hit.y);
    const sameState=others.some(other=>regionAt(other.x,other.y)===state);
    const suffix=state?' · '+imagery[state][2]:'';
    return {...hit,name:hit.name+suffix+(sameState?' · '+hit.x+' / '+hit.y:'')};
  });
  return {results,direct:!!direct};
}
let towns;
async function townRows(signal){
  towns??=await mapData('orte.json',signal);
  return towns;
}

// The NRW address service must never receive a known Bavarian address.
// Only an explicit NRW place overrides a Bavarian map for a street search.
function checkAddress(rows,query,{gmd,str},state){
  const city=normalizePlace(gmd),street=normalizePlace(str);
  const implicit=city==='dusseldorf'&&!/(^|[\s,])d(?:ü|ue?)sseldorf([\s,]|$)/i.test(query);
  const candidates=new Set();
  for(const [name,parent,x,y] of rows){
    if(parent)continue;
    const place=normalizePlace(name);
    // Accept short municipality names like Gronau for Gronau (Westf.).
    const match=implicit?street.startsWith(place+' '):place===city||normalizePlace(name.split(/[(/]/)[0])===city;
    if(match)candidates.add(regionAt(x,y));
  }
  // NRW and Bavaria share names such as Münster and Oberhausen. Respect
  // the current state in ambiguous cases unless a postal code distinguishes them.
  const zip=query.match(/\b(\d{5})\b/)?.[1];
  const nrw=implicit?state!=='BY'&&!candidates.has('BY'):
    candidates.has('NW')&&(!candidates.has('BY')||state!=='BY'||!!zip);
  if(!nrw||(zip&&/^[6-9]/.test(zip)))
    throw Error('Die Adresssuche braucht eine Gemeinde in NRW. In Bayern bitte einen Ortsnamen ohne Hausnummer oder UTM-Koordinaten eingeben.');
}

// An ATKIS rail line may also refer to a bridge, or cross a road tunnel.
// Require function 1870 and a shared line segment, in either direction.
function segments(geometry){
  const keys=new Set();
  for(const [line] of parts(geometry))for(let i=1;i<line.length;i++){
    const a=line[i-1].join(','),b=line[i].join(',');
    if(a!==b)keys.add(a<b?a+'|'+b:b+'|'+a);
  }
  return keys;
}
async function tunnelRail(box,signal){
  const [lines,stops,structures]=await Promise.all([
    fetchLayer(box,'bahnstrecke',signal),fetchLayer(box,'bahnhalt',signal),
    fetchLayer(box,'bahnbauwerk',signal,{codes:['1870']})
  ]);
  const tunnels=new Map(structures.features.filter(f=>f.properties.code==='1870'&&f.geometry.type.endsWith('LineString'))
    .map(f=>[f.id,segments(f.geometry)]));
  const features=[],used=new Set();
  for(const line of lines.features){
    if(!line.geometry.type.endsWith('LineString'))continue;
    const refs=line.properties.hatDirektUnten.filter(id=>tunnels.has(id));
    if(!refs.length)continue;
    const edges=segments(line.geometry);
    const ids=refs.filter(id=>[...edges].some(edge=>tunnels.get(id).has(edge)));
    if(!ids.length)continue;
    for(const id of ids)used.add(id);
    line.properties.tunnelIds=ids;
    features.push(line);
  }
  for(const stop of stops.features){
    if(stop.geometry.type!=='Point')continue;
    const ids=stop.properties.hatDirektUnten.filter(id=>used.has(id));
    if(!ids.length)continue;
    stop.properties.tunnelIds=ids;
    features.push(stop);
  }
  return {type:'FeatureCollection',features,truncated:[lines,stops,structures].some(d=>d.truncated)};
}

// The NRW WFS returns complete features, even when only a corner intersects
// the BBOX. Keep one copy per ALKIS ID, never clip polygons at tile edges.
const inNRW=([w,s,e,n])=>regionAt((w+e)/2,(s+n)/2)==='NW';
const area=([w,s,e,n])=>(e-w)*(n-s);
function grid([w,s,e,n],size){
  const boxes=[];
  for(let x=Math.floor(w/size)*size;x<e;x+=size){
    for(let y=Math.floor(s/size)*size;y<n;y+=size){
      const box=[Math.max(w,x),Math.max(s,y),Math.min(e,x+size),Math.min(n,y+size)];
      if(box[2]>box[0]&&box[3]>box[1])boxes.push(box);
    }
  }
  // Start at the map centre. The API determines the state from each box centre.
  const dist=([a,b,c,d])=>Math.hypot(a+c-w-e,b+d-s-n);
  return boxes.sort((a,b)=>dist(a)-dist(b));
}
function halves([w,s,e,n]){
  const x=(w+e)/2,y=(s+n)/2;
  return e-w>=n-s?[[w,s,x,n],[x,s,e,n]]:[[w,s,e,y],[w,y,e,n]];
}

const tiledLayers={gebaeude:'Gebäude',mauern:'Stützmauern',fahrbahn:'Fahrbahnränder'};
async function nrwObjects(box,layer,query,signal,read,cache,progress){
  // Small views and selective WFS filters normally fit into one request.
  // Avoid a grid of empty queries when looking for individual functions.
  const broad=!query?.codes?.length&&!query?.underground;
  const buildings=layer==='gebaeude';
  const size=buildings?800:1600;
  const cells=broad&&area(box)>(buildings?1000000:4000000)?grid(box,size):[box];
  const queue=cells.every(inNRW)?cells:[box];
  const objects=new Map();
  let next=0,covered=0,problem='',lastError;
  const result=()=>({type:'FeatureCollection',features:[...objects.values()],
    truncated:!!problem,returned:objects.size,warning:problem});
  async function worker(){
    while(next<queue.length){
      signal?.throwIfAborted();
      const bounds=queue[next++];
      const key=layer+':'+bbox(bounds);
      const cached=broad&&cache.get(key);
      const fresh=cached&&Date.now()-cached.time<180000;
      let data;
      try{
        data=fresh?cached.data:await read(bounds);
        signal?.throwIfAborted();
      }catch(error){
        signal?.throwIfAborted();
        lastError=error;
        if(queue.length===1)throw error;
        problem=tiledLayers[layer]+' teilweise geladen. Bitte die Karte neu laden.';
        continue;
      }
      if(data.truncated){
        // Dense neighbourhoods can exceed the paging cap even within a tile.
        const children=halves(bounds);
        if(queue.length<127&&Math.max(bounds[2]-bounds[0],bounds[3]-bounds[1])>100&&children.every(inNRW)){
          queue.push(...children);
          continue;
        }
        problem=tiledLayers[layer]+' teilweise geladen. Bitte weiter hineinzoomen.';
      }else if(broad&&queue.length>1&&!fresh){
        cache.set(key,{data,time:Date.now()});
        if(cache.size>64)cache.delete(cache.keys().next().value);
      }
      if(queue.length===1)return problem?{...data,warning:problem}:data;
      for(const f of data.features)objects.set(f.id,f);
      covered+=area(bounds);
      if(covered<area(box))progress?.(result,covered/area(box));
    }
  }
  // Three building requests at most. Each optional road or wall layer
  // uses one sequential worker and the normal WFS page size.
  const workers=Array.from({length:Math.min(queue.length,buildings?3:1)},worker);
  const [single]=await Promise.all(workers);
  if(single)return single;
  if(!covered&&lastError)throw lastError;
  return result();
}

// The unmodified web directory is the static site. Only viewer.py opts into its own API.
export function services(local){
  const cache=new Map();
  return {
    clearObjectCache(){cache.clear()},
    async objects(box,layer,signal,query,progress){
      if(layer==='tunnelbahn')return tunnelRail(box,signal);
      const read=async bounds=>{
        if(!local)return fetchLayer(bounds,layer,signal,query);
        const params=new URLSearchParams({bbox:bbox(bounds),layer});
        if(query?.underground)params.set('ofl','1200');
        if(query?.codes?.length)params.set('codes',query.codes.join(','));
        return (await request('/api/objects?'+params,{signal})).json();
      };
      if(!Object.hasOwn(tiledLayers,layer))return read(box);
      await loadRegions();
      if(layer==='gebaeude'&&regionAt((box[0]+box[2])/2,(box[1]+box[3])/2)==='BY'){
        if(query?.underground||query?.codes?.length)throw Error('Die Webkarte unterstützt keine ALKIS-Filter.');
        return buildings(box,signal);
      }
      if(!inNRW(box)||box[2]-box[0]>5000||box[3]-box[1]>5000)return read(box);
      return nrwObjects(box,layer,query,signal,read,cache,progress);
    },
    async photo(box,width,height,signal){
      await loadRegions();
      const state=regionAt((box[0]+box[2])/2,(box[1]+box[3])/2);
      if(!state)throw Error('Die Kartenmitte liegt außerhalb von NRW und Bayern.');
      const [wms,layer,label]=imagery[state];
      const params=new URLSearchParams({SERVICE:'WMS',VERSION:'1.3.0',REQUEST:'GetMap',
        LAYERS:layer,STYLES:'',CRS:'EPSG:25832',BBOX:bbox(box),WIDTH:width,HEIGHT:height,FORMAT:'image/jpeg'});
      const r=local?await request('/api/dop?bbox='+bbox(box)+'&width='+width+'&height='+height,{signal})
        :await remote(wms+'?'+params,signal,'Orthofotodienst '+label);
      if(!/^image\/(jpeg|png)\b/i.test(r.headers.get('Content-Type')))throw Error('Das Orthofoto für '+label+' fehlt.');
      return createImageBitmap(await r.blob());
    },
    async search(query,signal,state){
      if(query.trim().length>180)throw Error('Bitte eine kürzere Adresse angeben.');
      const [rows]=await Promise.all([townRows(signal),loadRegions()]);
      if(!/\d/.test(query.replace(/^\d{5}\s+/,'')))return findPlaces(rows,query);
      const parsed=address(query);
      checkAddress(rows,query,parsed,state);
      if(local)return (await request('/api/search?q='+encodeURIComponent(query),{signal})).json();
      const {str,hnr,adz,gmd}=parsed;
      const params=new URLSearchParams({f:'json',limit:32,crs:'http://www.opengis.net/def/crs/EPSG/0/25832',gmd,str,hnr});
      const data=await (await remote(gebref+'?'+params,signal,'Die NRW-Adresssuche')).json();
      if(!Array.isArray(data.features)) throw Error('Die NRW-Adresssuche hat keine gültigen Adressen geliefert.');
      const results=[];
      for(const row of data.features){
        const p=row.properties,[x,y]=row.geometry?.coordinates||[];
        if(p?.landschl!=='05'||regionAt(x,y)!=='NW'||!same(p.str,str)||!same(p.gmd,gmd)||
           String(p.hnr)!==hnr||!same(p.adz||'',adz))continue;
        results.push({name:p.str+' '+hnr+(p.adz||'')+', '+p.gmd,x,y});
      }
      return {results:results.slice(0,8)};
    },
    async read(file,layer){
      if(local)return (await request('/api/import?layer='+layer,{method:'POST',body:file})).json();
      return parseGml(await file.text(),layer);
    }
  };
}

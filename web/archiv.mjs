// Düsseldorf, vereinfachte Grundrissdaten 2020. The archive uses the same
// EPSG:25832 as the live map, but separate IDs so both years can be selected.
import {filterFor,matchesFilter} from './gml.mjs';
import {intersects,measures} from './geometry.mjs';

export const archiveUrl='https://www.opengeodata.nrw.de/produkte/geobasis/lk/hist/hist_gru_vereinfacht_gpkg/2020/';
const tiles=new Map();
const layers={'Gebäude':'gebaeude','Bauteil':'bauteil','Vorratsbehälter, Speicherbauwerk':'speicher'};
const locations={'Unter der Erdoberfläche':'1200','Aufgeständert':'1400'};

async function readFile(name,signal){
  const url=new URL('archiv2020/'+name,import.meta.url);
  if(url.protocol==='file:'&&globalThis.process?.versions?.node){
    const {readFile}=await import('node:fs/promises');
    return readFile(url,{signal});
  }
  const response=await fetch(url,{signal,credentials:'omit'});
  if(!response.ok)throw Error('Das Kataster 2020 meldet HTTP '+response.status+'.');
  return new Uint8Array(await response.arrayBuffer());
}

// Each ring starts with an absolute point, followed by differences in
// millimetres. Keep the sums integral to avoid accumulated rounding errors.
function unpack(points,box){
  const ring=[];
  let x=0,y=0;
  if(points.length<6||points.length%2)throw Error('Ungültiger Ring im Kataster 2020.');
  for(let i=0;i<points.length;i+=2){
    x+=points[i];y+=points[i+1];
    if(box){
      box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
      box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
    }else ring.push([x/1000,y/1000]);
  }
  if(!box)ring.push(ring[0]);
  return ring;
}
function bounds(polygons){
  const box=[Infinity,Infinity,-Infinity,-Infinity];
  for(const polygon of polygons)for(const ring of polygon)unpack(ring,box);
  return box.map(n=>n/1000);
}
function feature(row,source,number){
  const [archivId,polygons]=row;
  const oid=archivId.slice(0,-2),id='2020-'+oid;
  const p={id,oid,archivId,jahr:2020,name:'',code:''};
  if(source==='parzellen'){
    const [,,gemarkung,flur,zaehler,nenner,kennzeichen,flaeche,adresse,aktualit]=row;
    const flurstueck=zaehler+(nenner?'/'+nenner:'');
    Object.assign(p,{layer:'flurstueck',kind:'Flurstück',objektart:'Flurstück',gemarkung,flur,
      flurstueck,kennzeichen,flaeche,adresse,aktualit,name:gemarkung+' · Flur '+flur+' · '+flurstueck});
  }else{
    const [,,objektart,funktion,schluessel,lage,name,adresse,aktualit,geschosse]=row;
    Object.assign(p,{layer:layers[objektart]||'bauwerk',objektart,kind:funktion||objektart,
      code:schluessel?.split('_')[1]||'',name:name||'',adresse,aktualit,geschosse});
    if(lage)p.lageZurErdoberflaeche=locations[lage];
    if(number)p.nummer=number;
  }
  const coords=polygons.map(polygon=>polygon.map(ring=>unpack(ring)));
  const geometry=coords.length===1?{type:'Polygon',coordinates:coords[0]}:{type:'MultiPolygon',coordinates:coords};
  return {type:'Feature',id,properties:p,geometry};
}

let indexPromise;
export async function archiveIndex(){
  // Shared between both layers, so a pan cancels only the caller's tile reads.
  indexPromise??=readFile('index.json').then(bytes=>{
    const index=JSON.parse(new TextDecoder().decode(bytes));
    if(index.version!==1||index.year!==2020||index.crs!=='EPSG:25832'||index.bunkers?.length!==8)
      throw Error('Unbekannter Datenstand im Kataster 2020.');
    index.bunkers=index.bunkers.map((row,i)=>feature(row,'archiv',i+1));
    return index;
  }).catch(error=>{indexPromise=null;throw error});
  return indexPromise;
}

async function tile(name,hash,signal){
  let rows=tiles.get(name);
  if(!rows){
    const data=await readFile(name,signal);
    if(globalThis.crypto?.subtle){
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
      if(Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')!==hash)
        throw Error('Die Prüfsumme einer Kachel von 2020 stimmt nicht.');
    }
    const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    const raw=await new Response(stream).json();
    signal?.throwIfAborted();
    // Cache packed rows, not every decoded polygon in a dense city block.
    rows=raw.map(row=>({row,box:bounds(row[1])}));
  }
  tiles.delete(name);tiles.set(name,rows);
  if(tiles.size>12)tiles.delete(tiles.keys().next().value);
  return rows;
}

function accepts(p,filters){
  if(!filters.length)return true;
  // Bauteil has no numeric code in this product. A *building* coded 2100
  // is industrial, while a building *part* called Tiefgarage is a garage.
  const query=filterFor(p.layer,filters);
  if(p.layer==='bauteil'&&p.kind==='Tiefgarage')return matchesFilter({...p,code:'2100'},query);
  return matchesFilter(p,query);
}

export async function loadArchive(box,source,signal,filters=[]){
  if(!['archiv','parzellen'].includes(source))throw Error('Unbekannte Archivebene.');
  if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[0]>=box[2]||box[1]>=box[3])
    throw Error('Ungültiger Kartenausschnitt.');
  signal?.throwIfAborted();
  const index=await archiveIndex();
  signal?.throwIfAborted();
  const result={type:'FeatureCollection',features:[],source:archiveUrl,truncated:false,
    outside:!intersects(index.bounds,box),zoomIn:false};
  if(result.outside)return result;
  const buildings=source==='archiv';
  if(buildings&&filters.includes('3074')&&filters.every(c=>c==='3074'||c==='1200')){
    result.features=index.bunkers.filter(f=>accepts(f.properties,filters)&&intersects(measures(f.geometry).box,box));
    return result;
  }
  const [w,s,e,n]=box;
  if(Math.max(e-w,n-s)>1600){
    result.zoomIn=true;
    return result;
  }
  const jobs=[];
  for(let x=Math.floor(w/1000);x<=Math.floor(e/1000);x++){
    for(let y=Math.floor(s/1000);y<=Math.floor(n/1000);y++){
      const name=(buildings?'g':'f')+'-'+x+'-'+y+'.bin';
      if(Object.hasOwn(index.files,name))jobs.push(tile(name,index.files[name],signal));
    }
  }
  const numbers=new Map(index.bunkers.map(f=>[f.properties.archivId,f.properties.nummer]));
  const seen=new Set();
  for(const rows of await Promise.all(jobs))for(const {row,box:extent} of rows){
    if(!intersects(box,extent)||seen.has(row[0]))continue;
    seen.add(row[0]);
    const f=feature(row,source,numbers.get(row[0]));
    if(!buildings||accepts(f.properties,filters))result.features.push(f);
  }
  signal?.throwIfAborted();
  return result;
}

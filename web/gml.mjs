// Browser counterpart of alkis.py. Coordinates stay in ETRS89 / UTM 32N.
// Only the fixed state endpoints are requested. Never follow links from a document.
// Browser installations use only the native parser, without a package resolver.
let xmlParser;
if(typeof globalThis.DOMParser==='function'){
  xmlParser=new globalThis.DOMParser();
}else if(globalThis.process?.versions?.node){
  const {DOMParser,onWarningStopParsing}=await import('@xmldom/xmldom');
  xmlParser=new DOMParser({onError:onWarningStopParsing});
}

export const endpoint='https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_aaa-modell-basiert';
export const nwAtkisEndpoint='https://www.wfs.nrw.de/geobasis/wfs_nw_atkis-basis-dlm_aaa-modell-basiert';
// Private to the combined map layer. The ALKIS CLI and XML import keep their own types.
const railTypes={bahnstrecke:'AX_Bahnstrecke',bahnhalt:'AX_Bahnverkehrsanlage',bahnbauwerk:'AX_BauwerkImVerkehrsbereich'};
export const byEndpoint='https://geoservices.bayern.de/wfs/v1/ogc_atkis_basisdlm.cgi';
export const byAttribution='Geobasisdaten: Bayerische Vermessungsverwaltung – https://www.geodaten.bayern.de (Daten verändert), Lizenz: CC BY 4.0 – https://creativecommons.org/licenses/by/4.0/';

// Load the same local files in the static site, Python preview and Node CLI.
export async function mapData(name,signal){
  if(name!=='regionen.json'&&name!=='orte.json')throw Error('Unbekannte Kartendatei.');
  const url=new URL(name,import.meta.url);
  if(url.protocol==='file:'&&globalThis.process?.versions?.node){
    const {readFile}=await import('node:fs/promises');
    return JSON.parse(await readFile(url,{encoding:'utf8',signal}));
  }
  const res=await fetch(url,{signal,credentials:'omit'});
  if(!res.ok)throw Error('Die Kartendatei '+name+' konnte nicht geladen werden.');
  return res.json();
}

let regions,loading;
export async function loadRegions(){
  if(regions)return;
  loading??=mapData('regionen.json');
  try{
    const data=await loading;
    regions=['NW','BY'].flatMap(state=>data[state].map(ring=>{
      let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
      for(const [x,y] of ring){
        west=Math.min(west,x);south=Math.min(south,y);
        east=Math.max(east,x);north=Math.max(north,y);
      }
      return {state,ring,west,south,east,north};
    }));
  }finally{loading=null}
}

// Choose the source at the map centre. Bounding rectangles alone also
// include neighbouring states and countries. Points on an edge count as inside.
export function regionAt(x,y){
  if(!Number.isFinite(x)||!Number.isFinite(y))return null;
  let result=null;
  for(const {state,ring,west,south,east,north} of regions||[]){
    if(x<west||x>east||y<south||y>north)continue;
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [a,b]=ring[j],[c,d]=ring[i];
      if((x-a)*(d-b)===(y-b)*(c-a)&&x>=Math.min(a,c)&&x<=Math.max(a,c)&&
          y>=Math.min(b,d)&&y<=Math.max(b,d))return state;
      if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))inside=!inside;
    }
    // A second enclosing ring is a hole (e.g. Jungholz, Austria).
    if(inside)result=result===state?null:state;
  }
  return result;
}

export const types=Object.freeze({
  bauteil:'AX_Bauteil',transport:'AX_Transportanlage',gleis:'AX_Gleis',
  speicher:'AX_VorratsbehaelterSpeicherbauwerk',
  gebaeude:'AX_Gebaeude', verkehr:'AX_BauwerkImVerkehrsbereich',
  mauern:'AX_SonstigesBauwerkOderSonstigeEinrichtung', fahrbahn:'AX_Strassenverkehrsanlage'
});
const traffic={
  1800:'Brücke',1810:'Landebrücke',1820:'Steg',1830:'Hochbahn, Hochstraße',
  1840:'Brückenpfeiler',1845:'Widerlager',1850:'Strompfeiler',1870:'Tunnel',
  1880:'Schutzgalerie, Einhausung',1890:'Schleusenkammer',1900:'Durchfahrt',
  9999:'Sonstiges Verkehrsbauwerk'
};
const buildings={
  1000:'Wohngebäude',2460:'Gebäude zum Parken',2461:'Parkhaus',2462:'Parkdeck',
  2463:'Garage',2464:'Fahrzeughalle',2465:'Tiefgarage',3034:'Museum',
  3070:'Sicherheit und Ordnung',3074:'Schutzbunker',3094:'Gebäude zum U-Bahnhof'
};
// Compare codes only in their actual ALKIS fields. A Bauteil can have
// bauart=1200 without being marked as underground.
const locationFields={
  gebaeude:'lageZurErdoberflaeche',bauteil:'lageZurErdoberflaeche',
  transport:'lageZurErdoberflaeche',speicher:'lageZurErdoberflaeche',gleis:'lageZurOberflaeche'
};
const functionField=layer=>({bahnstrecke:'bahnkategorie',bahnhalt:'bahnhofskategorie',gebaeude:'gebaeudefunktion',bauteil:'bauart',fahrbahn:'art',
  gleis:'art'})[layer]||'bauwerksfunktion';
const functionCodes={gebaeude:['2465','3070','3074','3094'],bauteil:['2100'],verkehr:['1870'],bahnbauwerk:['1870']};
export function filterFor(layer,filters){
  const underground=filters.includes('1200');
  // AX_BauwerkImVerkehrsbereich has no location property. Tunnel selection
  // is an independent branch, including when OFL is required for buildings.
  if(layer==='verkehr'&&filters.includes('1870'))return {underground:false,codes:['1870']};
  if(underground&&!Object.hasOwn(locationFields,layer))return null;
  const wanted=filters.filter(code=>code!=='1200'&&!(underground&&code==='1870'));
  const codes=(functionCodes[layer]||[]).filter(code=>wanted.includes(code==='2100'?'2465':code));
  if(wanted.length&&!codes.length)return null;
  return {underground,codes};
}
export function locationOf(properties){
  return properties[locationFields[properties.layer]]||'';
}
export function matchesFilter(properties,query){
  return !!query&&(!query.underground||locationOf(properties)==='1200')&&
    (!query.codes.length||query.codes.includes(properties.code));
}
const multi={MultiSurface:'Polygon',MultiPolygon:'Polygon',Surface:'Polygon',
  MultiCurve:'LineString',MultiLineString:'LineString',MultiPoint:'Point'};
const pageSize=500, limit=2000, maxPage=8*1024*1024, maxXml=24*1024*1024;
const children=(node,name)=>Array.from(node.children).filter(el=>el.localName===name);
const child=(node,name)=>children(node,name)[0];
const text=(node,name)=>child(node,name)?.textContent.trim() || '';
const same=(a,b)=>a[0]===b[0] && a[1]===b[1];
const oid=row=>Array.from(row.attributes).find(a=>a.localName==='id')?.value ||
  text(row,'identifier').replace(/^urn:adv:oid:/,'');

function typeName(layer){
  if(typeof layer==='string'&&Object.hasOwn(railTypes,layer))return railTypes[layer];
  if(typeof layer!=='string' || !Object.hasOwn(types,layer)) throw Error('Unbekannte ALKIS-Ebene.');
  return types[layer];
}

function coordinates(node,dimension){
  const points=[];
  for(const el of node.getElementsByTagName('*')){
    if(el.localName!=='pos' && el.localName!=='posList') continue;
    const dim=el.getAttribute('srsDimension') ?? dimension;
    if(dim!=='2' && dim!=='3') throw Error('Unbekannte Koordinatendimension.');
    const values=el.textContent.trim().split(/\s+/), step=Number(dim);
    if(!values[0] || values.length%step) throw Error('Unvollständige GML-Koordinaten.');
    for(let i=0;i<values.length;i+=step){
      const x=Number(values[i]),y=Number(values[i+1]);
      if(!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Ungültige GML-Koordinaten.');
      points.push([x,y]);
    }
  }
  if(!points.length) throw Error('Die Geometrie enthält keine Stützpunkte.');
  return points;
}

function geometry(node,dimension='2'){
  const type=node.localName,dim=node.getAttribute('srsDimension') ?? dimension;
  if(type==='Point' || type==='LineString'){
    const points=coordinates(node,dim);
    if(type==='Point' && points.length===1) return {type,coordinates:points[0]};
    if(type==='LineString' && points.length>=2) return {type,coordinates:points};
  }
  if(type==='Curve'){
    const points=[];
    for(const group of children(node,'segments')){
      for(const segment of group.children){
        if(segment.localName!=='LineStringSegment' ||
            (segment.getAttribute('interpolation') || 'linear')!=='linear')
          throw Error('Für diese GML-Kurve werden linearisierte Stützpunkte benötigt.');
        const part=coordinates(segment,segment.getAttribute('srsDimension') ?? dim);
        if(part.length<2 || (points.length && !same(points.at(-1),part[0])))
          throw Error('Die GML-Kurve enthält unverbundene Segmente.');
        for(let i=points.length ? 1 : 0;i<part.length;++i) points.push(part[i]);
      }
    }
    if(points.length) return {type:'LineString',coordinates:points};
  }
  if(type==='Polygon' || type==='PolygonPatch'){
    const rings=children(node,'exterior');
    if(rings.length!==1) throw Error('Dem Polygon fehlt ein eindeutiger Außenring.');
    return {type:'Polygon',coordinates:rings.concat(children(node,'interior')).map(part=>{
      const ring=coordinates(part,dim);
      if(!same(ring[0],ring.at(-1))) ring.push(ring[0]);
      if(ring.length<4) throw Error('Ungültiger Polygonring.');
      return ring;
    })};
  }
  if(Object.hasOwn(multi,type)){
    const part=multi[type],parts=[];
    for(const el of node.getElementsByTagName('*')){
      if(el.localName===part || (part==='Polygon' && el.localName==='PolygonPatch') ||
         (type==='MultiCurve' && el.localName==='Curve')) parts.push(geometry(el,dim).coordinates);
    }
    if(parts.length) return {type:'Multi'+part,coordinates:parts};
  }
  throw Error('Diese GML-Geometrie wird nicht unterstützt.');
}

function feature(row,layer,id){
  // Some metadata records also contain an "art" field. Only inspect the
  // feature's direct children, never arbitrary descendants.
  const key=functionField(layer);
  const code=text(row,key);
  if(layer==='mauern' && code!=='1720') return null;
  let kind;
  if(layer==='verkehr') kind=Object.hasOwn(traffic,code)?traffic[code]:'Verkehrsbauwerk';
  if(layer==='gebaeude') kind=Object.hasOwn(buildings,code)?buildings[code]:'Gebäude';
  if(layer==='fahrbahn') kind=code==='1010'?'Fahrbahnrand':'Straßenanlage';
  if(layer==='mauern') kind='Stützmauer';
  if(layer==='bauteil') kind=code==='2100'?'Tiefgarage (Bauteil)':'Bauteil';
  if(layer==='transport') kind='Transportanlage';
  if(layer==='speicher') kind='Vorratsbehälter, Speicherbauwerk';
  if(layer==='gleis') kind='Gleis';
  if(layer==='bahnstrecke')kind='ATKIS · Bahnstrecke';
  if(layer==='bahnhalt')kind='ATKIS · Haltestelle';
  if(layer==='bahnbauwerk')kind=traffic[code]||'Verkehrsbauwerk';
  const position=child(row,'position');
  if(!id || position?.children.length!==1) throw Error('Objektkennung oder ALKIS-Geometrie fehlt.');
  const properties={id,name:text(row,'name'),code,kind,layer};
  if(layer==='bahnstrecke'||layer==='bahnhalt'){
    // Resolve only against IDs in this viewport. Never fetch an xlink target.
    properties.hatDirektUnten=children(row,'hatDirektUnten')
      .map(e=>e.getAttributeNS('http://www.w3.org/1999/xlink','href')||'')
      .filter(s=>/^urn:adv:oid:DENWAT[0-9A-Za-z]+$/.test(s)).map(s=>s.slice(12));
    if(layer==='bahnstrecke')properties.anzahlDerStreckengleise=text(row,'anzahlDerStreckengleise');
  }
  if(layer==='verkehr'&&text(row,'zustand'))properties.zustand=text(row,'zustand');
  const field=locationFields[layer];
  if(field&&text(row,field)) properties[field]=text(row,field);
  return {type:'Feature',id,properties,geometry:geometry(position.children[0])};
}

function page(xml,layer){
  const name=typeName(layer);
  if(typeof xml!=='string' || xml.length>maxXml || new TextEncoder().encode(xml).length>maxXml)
    throw Error('Die XML-Datei fehlt oder überschreitet 24 MiB.');
  if(/\0|<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml))
    throw Error('Nur WFS-XML ohne Dokumenttyp und Entitäten wird unterstützt.');
  let doc;
  try{
    doc=xmlParser.parseFromString(xml,'application/xml');
  }catch{
    throw Error('Die Datei enthält kein gültiges WFS-XML.');
  }
  const root=doc.documentElement;
  if(!root || doc.getElementsByTagNameNS('*','parsererror').length)
    throw Error('Die Datei enthält kein gültiges WFS-XML.');
  if(root.localName!=='FeatureCollection') throw Error('Eine WFS-FeatureCollection wird benötigt.');
  const rows=[];
  for(const el of doc.getElementsByTagName('*')){
    const crs=el.getAttribute('srsName');
    if(crs && !/[:/]25832$/.test(crs)) throw Error('Erwartet werden Koordinaten in EPSG:25832.');
    if(el.localName===name) rows.push(el);
  }
  if(!rows.length && Array.from(root.children).some(el=>
    ['member','featureMember','featureMembers'].includes(el.localName) && el.children.length))
    throw Error('Die gewählte Ebene fehlt im WFS-Dokument.');
  const count=root.getAttribute('numberMatched') ?? 'unknown',known=count!=='unknown';
  if(known && !/^\d{1,12}$/.test(count)) throw Error('Ungültige WFS-Trefferzahl.');
  const returned=rows.length,matched=known ? Number(count) : returned,ids=rows.map(oid);
  const features=rows.map((row,i)=>feature(row,layer,ids[i])).filter(Boolean);
  const truncated=matched>returned || Boolean(root.getAttribute('next'));
  return {known,ids,result:{type:'FeatureCollection',features,matched,returned,truncated,source:''}};
}

export function parseGml(xmlString,layer){
  return page(xmlString,layer).result;
}

function featureRequest(state,layer){
  if(state!=='NW'&&state!=='BY')throw Error('Die Kartenmitte liegt außerhalb von NRW und Bayern.');
  if(state==='BY'&&layer!=='verkehr'&&layer!=='gleis')
    throw Error('Der bayerische ATKIS-Dienst bietet diese Ebene im Viewer nicht an.');
  const params=new URLSearchParams({SERVICE:'WFS',VERSION:'2.0.0',REQUEST:'GetFeature',
    TYPENAMES:'adv:'+typeName(layer)});
  // Bavaria also needs an explicit namespace for simple BBOX queries.
  if(state==='BY')params.set('NAMESPACES','xmlns(adv,http://www.adv-online.de/namespaces/adv/gid/7.1)');
  return {base:state==='BY'?byEndpoint:Object.hasOwn(railTypes,layer)?nwAtkisEndpoint:endpoint,params};
}

export function featureUrl(state,layer,id){
  const {base,params}=featureRequest(state,layer);
  params.set('RESOURCEID',id);
  return base+'?'+params;
}

async function download(url,signal,service){
  const res=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!res.ok) throw Error(service+' meldet HTTP '+res.status+'.');
  const tooLarge='Die Antwort ist zu groß. Bitte den Kartenausschnitt verkleinern.';
  if(Number(res.headers.get('Content-Length'))>maxPage) throw Error(tooLarge);
  const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,xml='';
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done) return xml+decoder.decode();
      bytes+=value.byteLength;
      if(bytes>maxPage) throw Error(tooLarge);
      xml+=decoder.decode(value,{stream:true});
    }
  }finally{
    reader.cancel().catch(()=>{});
  }
}

// Apply spatial and attribute filters together, before the WFS paging limit.
function spatialQuery(bbox,layer,{underground=false,codes=[]}={}){
  const xy=bbox.map(v=>v.toFixed(3)),crs='urn:ogc:def:crs:EPSG::25832';
  if(!underground&&!codes.length)return {BBOX:xy.join(',')+','+crs};
  if((underground&&!Object.hasOwn(locationFields,layer))||
      codes.some(code=>!functionCodes[layer]?.includes(code)))throw Error('Ungültiger Objektfilter.');
  const eq=(field,value)=>`<fes:PropertyIsEqualTo><fes:ValueReference>adv:${field}</fes:ValueReference><fes:Literal>${value}</fes:Literal></fes:PropertyIsEqualTo>`;
  const functions=codes.map(c=>eq(functionField(layer),c)).join('');
  const box=`<fes:BBOX><fes:ValueReference>adv:position</fes:ValueReference><gml:Envelope srsName="${crs}">`+
    `<gml:lowerCorner>${xy[0]} ${xy[1]}</gml:lowerCorner><gml:upperCorner>${xy[2]} ${xy[3]}</gml:upperCorner></gml:Envelope></fes:BBOX>`;
  return {FILTER:'<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:adv="http://www.adv-online.de/namespaces/adv/gid/7.1"><fes:And>'+
    box+(underground?eq(locationFields[layer],'1200'):'')+
    (codes.length>1?`<fes:Or>${functions}</fes:Or>`:functions)+'</fes:And></fes:Filter>'};
}

export async function fetchLayer(bbox,layer,signal,query){
  if(!Array.isArray(bbox) || bbox.length!==4 || !bbox.every(Number.isFinite))
    throw Error('Der Kartenausschnitt benötigt vier Koordinaten.');
  const [w,s,e,n]=bbox;
  if(!(100000<=w && w<e && e<=900000 && 5000000<=s && s<n && n<=6500000))
    throw Error('Ungültiger Kartenausschnitt in EPSG:25832.');
  await loadRegions();
  const state=regionAt((w+e)/2,(s+n)/2);
  const {base,params}=featureRequest(state,layer);
  const service=state==='BY'?'ATKIS Bayern':base===nwAtkisEndpoint?'ATKIS NRW':'NRW-Katasterdienst';
  if(state==='BY'&&query?.underground)
    throw Error('Der Filter „Unterirdische Objekte“ ist in ATKIS Bayern nicht verfügbar.');
  for(const [key,value] of Object.entries(spatialQuery(bbox,layer,query)))params.set(key,value);
  const features=new Map(),seen=new Set();
  let returned=0,matched=0,truncated=true,source='';
  for(let i=0;i<8 && returned<limit;i++){
    const count=Math.min(pageSize,limit-returned);
    params.set('COUNT',count);
    params.set('STARTINDEX',returned);
    const url=base+'?'+params;
    if(!source) source=url;
    const xml=await download(url,signal,service);
    const {known,ids,result}=page(xml,layer);
    matched=Math.max(matched,result.matched);
    if(!result.returned){truncated=matched>returned;break;}
    if(result.returned>count) throw Error(service+' hat die Seitengröße überschritten.');
    const signature=ids.every(Boolean)?JSON.stringify(ids):xml;
    if(seen.has(signature)) break;
    seen.add(signature);
    for(const f of result.features) features.set(f.id,f);
    // STARTINDEX refers to source objects, including filtered-out walls.
    returned+=result.returned;
    matched=Math.max(matched,returned);
    if((known && returned>=matched) || (!known && result.returned<count && !result.truncated)){
      truncated=false;
      break;
    }
  }
  return {type:'FeatureCollection',features:[...features.values()],source,matched,returned,truncated,
    ...(state==='BY'?{region:state,attribution:byAttribution}:{})};
}

import {parts,measures,frame,distance,intersects} from './geometry.mjs';
import {endpoint,nwAtkisEndpoint,byEndpoint,byAttribution,featureUrl,locationOf,filterFor,matchesFilter} from './gml.mjs';
import {services,regionAt,loadRegions,webMap,webMapAttribution} from './services.mjs';
import {readView,overviewCenter,acceptsCode,crossing} from './views.mjs';
import {loadArchive,archiveUrl} from './archiv.mjs';
import {archivePins,paintPins,district,bunkerGroups,bunkerFrame,loadPlan,drawPlan} from './archivkarte.mjs';
const api=services(document.documentElement.dataset.source==='local');
const $=id=>document.getElementById(id);
const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
const panel=document.querySelector('aside');
const number=(n,d=1)=>n.toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d});
const oid=id=>id?'DENW20AL000'+id:'';
const layers=[
  ['parzellen','Flurstücke','parzellen','#ffe381','#946b10'],
  ['other','Brücken & Verkehr','verkehr','#70bbff','#287fb5'],
  ['tunnel','Tunnel / Unterführungen','verkehr','#c3a0ff','#965ad2'],
  ['build','Gebäude','gebaeude','#70ecc0','#10996d'],
  ['station','U-Bahnhöfe','gebaeude','#45e6ff','#007995'],
  ['part','Bauteile','bauteil','#ffe48e','#9b6b10'],
  ['tank','Speicherbauwerke','speicher','#ffa5b9','#b03a69'],
  ['pipe','Transportanlagen','transport','#76c5ff','#115caa'],
  ['track','Gleise','gleis','#d8b7ff','#7944ab'],
  ['wall','Stützmauern','mauern','#ff956c','#dd6037'],
  ['road','Fahrbahnränder','fahrbahn','#ffdc56','#d5a119'],
  ['archiv','Gebäude und Bauwerke','archiv','#ff946e','#b84920'],
  ['rail','Bahn im Tunnel · ATKIS','tunnelbahn','#ffc44d','#a95300']
].map(([key,title,source,color,ink])=>({key,title,source,color,ink}));
const station=layers.find(l=>l.key==='station'),build=layers.find(l=>l.key==='build');
const rail=layers.find(l=>l.key==='rail');
const archive=layers.find(l=>l.key==='archiv'),parcels=layers.find(l=>l.key==='parzellen');
const historical=l=>l===archive||l===parcels;
const inArchive=()=>!local&&region==='NW'&&(archive.input.checked||parcels.input.checked);
const isWide=()=>Math.max(w,h)/scale>4999;
const closeToCity=(e,n)=>e>=338000&&e<=357000&&n>=5665000&&n<=5692000;
const usePlan=()=>!local&&region==='NW'&&(isWide()||inArchive()&&Math.max(w,h)/scale>1600);
const wantsShelters=()=>enabled(archive)&&filters.includes('3074');
let fitShelters=false;
// These names and the vertical order apply at Heinrich-Heine-Allee only.
// The line coordinates and the two coincident stops come from ATKIS.
const upper='DENWAT01D0007N3B',lower='DENWAT01D0007IbA';
const railNames=new Map([[upper,'Innenstadttunnel'],[lower,'Wehrhahn-Linie']]);
const criteria=Array.from($('criteria').querySelectorAll('input'));
const additional=new Set(['part','tank','pipe','track']);
const byLayers=new Set(['other','tunnel','build','track']);
let region=null,filters=[],queries=new Map();
function defaults(){
  for(const l of layers)l.input.checked=region==='BY'?byLayers.has(l.key):!historical(l)&&l!==rail&&!additional.has(l.key);
}
function setFilters(values){
  const bavaria=!local&&region==='BY';
  $('byInfo').hidden=!bavaria;
  $('query').placeholder=region==='BY'?'Ort oder UTM (E, N)':'Ort, UTM oder Adresse in NRW';
  for(const input of criteria){
    input.disabled=bavaria&&input.value!=='1870';
    input.checked=!input.disabled&&values.includes(input.value);
  }
  if(criteria.some(i=>i.disabled&&values.includes(i.value)))
    message('Nicht verfügbare Filter wurden für Bayern ausgeschaltet.');
  filters=criteria.filter(i=>i.checked).map(i=>i.value);
  const codes=filters.filter(c=>c!=='1200'&&c!=='1870');
  const underground=filters.includes('1200'),tunnels=filters.includes('1870');
  queries=new Map();
  $('archive').hidden=local||region!=='NW';
  for(const l of layers){
    if(historical(l)){
      l.label.hidden=$('archive').hidden;
      // The archive loader filters original 2020 classes, independently of WFS.
      queries.set(l.source,{underground:false,codes:[]});
      continue;
    }
    if(l===rail){
      // This separately switchable overlay has no ALKIS function or location field.
      l.label.hidden=local||region!=='NW'||(filters.length>0&&!(tunnels&&codes.includes('3094')));
      if(!l.label.hidden)queries.set(l.source,{underground:false,codes:[]});
      continue;
    }
    const query=filterFor(l.source,filters);
    // Filter across categories independently of the user's normal layer choices.
    const available=local?!!layersData[l.source]:bavaria?byLayers.has(l.key):!additional.has(l.key);
    const searchable=available||(!local&&!bavaria);
    const included=filters.length?searchable&&query&&
      (!query.codes.length||query.codes.some(code=>acceptsCode(l.key,code))):available;
    l.label.hidden=!included;
    const legend=!!filters.length&&!inArchive();
    l.input.hidden=l.input.disabled=legend;
    l.label.classList.toggle('legend',legend);
    l.label.querySelector('span').textContent=l.title+(inArchive()?' · heute':'');
    if(included)queries.set(l.source,query);
  }
  $('chosen').textContent=(codes.length===1&&codes[0]==='3074'?'Schutzbunker':codes.length>2?codes.length+' gewählt':codes.join(' · '))||(tunnels&&!underground?'Keine':'Alle');
  $('clearCriteria').hidden=!filters.length;
  $('filterHint').hidden=!filters.length||filters.length===1&&codes[0]==='3074';
  const groups=[];
  if(codes.length)groups.push((codes.length===1&&codes[0]==='3094'?'U-Bahnhofsgebäude':codes.length===1&&codes[0]==='3074'?'Schutzbunker':'Gewählte Gebäudefunktionen')+(underground?' mit Lage 1200':''));
  else if(underground)groups.push('Alle Objekte mit Lage 1200');
  if(tunnels)groups.push(groups.length?'Tunnel und Unterführungen (1870)':'Nur Tunnel und Unterführungen (1870)');
  $('filterHint').textContent=(local?'Lokale XML · ':'')+groups.join(' plus ')+'.'+
    (underground&&!tunnels&&!local?' Für Tunnel zusätzlich 1870 auswählen.':'');
}
function enabled(l){
  return !l.label.hidden&&(l.input.hidden||l.input.checked);
}
function changeFilters(values){
  setFilters(values);
  $('filter').value='';highlight='';
  if(!local){
    layersData={};entries=[];errors={};schedule(true);
  }
  refresh();
}
// Map labels for verified, unnamed building footprints. Preserve the WFS name in exports.
const stationNames=new Map([
  [oid('0GHfu'),'Heinrich-Heine-Allee'],[oid('0TDtu'),'Oberbilk S'],
  [oid('0A9XZ'),'Schadowstraße'],[oid('0zaNQ'),'Benrather Straße'],
  [oid('0TbxL'),'Steinstraße/Königsallee'],[oid('0Tf9C'),'Oststraße'],
  [oid('0A9Y0'),'Pempelforter Straße']
]);
const labels={'0yJrg':'KIT · Pavillon','0yJrf':'Notausgang','09TUr':'Tiefgarage','1j5wY':'Fahrbahnrand','1j5xg':'Tunnelgabel','1155j':'Trogwand'};
const landmarks={
  '0NSvR':'Rheinturm','0rPeO':'Landtag','09U3B':'Landeshaus','1j9ZT':'Polizeipräsidium',
  '1155j':'Trogwand · Kavalleriestraße','0TKpG':'Rheinkniebrücke'
};
const kitNotes={
 '0yJrg':'Diese Fläche zeigt den Pavillon am Mannesmannufer. Der unterirdische Saal ist hier kein eigenes ALKIS-Objekt.',
 '0yJrf':'Das zweite Museumsobjekt liegt am nördlichen Notausgang des KIT.',
 '1j5wY':'Die U-förmige Linie begrenzt Fahrbahnen am KIT. Aus ihrer Lage allein ergeben sich weder Wandstärken noch Höhen.',
 '1j5xi':'In diesem Tunnelabschnitt liegen beide KIT-Zugänge. Der Umriss umfasst mehrere Nutzungen in der Draufsicht.',
 '1j5xj':'Dieser Tunnelabschnitt reicht bis ans südliche Ende des KIT.'
};
let x,y,span,w,h,scale,overview=false,selected='',base=null,layersData={},entries=[],visible=[],hitAreas=[];
let local=false,waiting=false,errors={},controller,timer,toast,revision=0,mode=false,points=[],cursor=null;
const view=()=>frame(x,y,scale,w,h);
function el(tag,text,parent,cls){
  const node=document.createElement(tag);
  node.textContent=text;
  if(cls)node.className=cls;
  parent.append(node);return node;
}
function message(text,ms=3800){
  clearTimeout(toast);$('info').textContent=text;$('info').hidden=false;
  toast=setTimeout(()=>$('info').hidden=true,ms);
}
function display(item){
  const {properties:p,id}=item.f;
  if(p.nummer)return 'Nr. '+p.nummer+' · '+district(p);
  if(historical(item.layer))return p.name||p.kind;
  if(item.layer===rail)return p.name||railNames.get(id)||p.kind;
  if(item.layer===station)return p.name||stationNames.get(id)||p.kind;
  if(id===oid('0yJrf'))return 'KIT · Notausgang';
  return p.name||(p.layer==='verkehr'&&p.code==='1870'?'Tunnel / Unterführung':p.kind);
}
// Tiled requests repeatedly add features. Reuse measurements while their
// immutable source objects are alive, including across pans to nearby views.
const shapes=new WeakMap();
function projectData(){
  entries=[];
  for(const [key,data] of Object.entries(layersData)){
    for(const f of data.features){
      if(!shapes.has(f)){
        const layer=layers.find(l=>l.source===key&&acceptsCode(l.key,f.properties.code));
        shapes.set(f,{f,layer,shape:parts(f.geometry),...measures(f.geometry)});
      }
      entries.push(shapes.get(f));
    }
  }
  entries.sort((a,b)=>layers.indexOf(a.layer)-layers.indexOf(b.layer)||b.size-a.size);
}
function refresh(){
  const bounds=view().box;
  const inView=entries.filter(a=>intersects(a.box,bounds)&&matchesFilter(a.f.properties,queries.get(a.layer.source)));
  for(const l of layers){
    const count=inView.filter(item=>item.layer===l).length;
    const data=layersData[l.source];
    const issue=errors[l.key]||errors[l.source];
    const loaded=data&&!data.zoomIn&&!(l===build&&data.stationsOnly);
    l.counter.textContent=issue?'!':loaded?count:enabled(l)&&waiting?'…':'–';
    l.counter.classList.toggle('partial',!!data?.truncated&&!waiting);
    l.counter.title=issue||data?.warning||(l===rail?'ATKIS-Streckenachsen und Haltestellenpunkte mit Tunnelbezug':l===station?'Gebäude mit Funktion 3094. Mehrere Gebäude können zu einem Bahnhof gehören.':'Objekte mit überlappendem Begrenzungsrahmen');
  }
  const wide=usePlan();
  panel.classList.toggle('cityOverview',wide&&wantsShelters());
  $('photoText').textContent=wide?'Orthofoto im Detail':inArchive()?'Neueres Orthofoto':'Orthofoto';
  for(const l of layers)if(!historical(l)&&!l.input.hidden)l.input.disabled=isWide();
  $('layers').title=isWide()?'Für aktuelle Geodaten auf unter 5 km Ausschnitt zoomen.':'';
  $('opacity').disabled=wide;
  const hint=$('archiveHint');
  const inactive=[archive,parcels].filter(l=>enabled(l)&&layersData[l.source]?.zoomIn);
  hint.textContent=!inArchive()?'':layersData.archiv?.outside||layersData.parzellen?.outside?
    'Der Ausschnitt liegt außerhalb des Düsseldorfer Archivs.':inactive.length?
    'Für '+inactive.map(l=>l.title).join(' und ')+' auf höchstens 1,6 km Ausschnitt zoomen.':
    wide&&wantsShelters()?'Einträge je Standort · Stadtplan 2020':'';
  hint.hidden=!hint.textContent;
  visible=inView.filter(a=>enabled(a.layer));
  $('total').textContent=visible.length;
  const incomplete=Object.values(layersData).find(d=>d.truncated);
  const warning=incomplete?.warning||(incomplete?'Unvollständige Auswahl. Bitte weiter hineinzoomen.':'');
  const issue=Object.values(errors)[0];
  const state=inArchive()?(visible.some(a=>!historical(a.layer))?'2020 + heute':'Düsseldorf · 2020'):region==='BY'?'Bayern · ATKIS':enabled(rail)?'NRW · ALKIS + ATKIS':'NRW · ALKIS';
  $('state').textContent=waiting?'Lädt …':issue?'Daten fehlen':incomplete?'Teilauswahl':local?'Lokale XML':state;
  $('status').className=waiting?'busy':issue||incomplete?'warn':'';
  $('state').title=issue||warning;
  if(!waiting&&(issue||incomplete))message(issue||warning);
  details();inventory();draw();
}
function hashchange(){
  const view=readView(location.hash);
  $('townCredit').hidden=true;
  $('filter').value='';$('query').value='';$('results').hidden=true;
  local=false;overview=view.key==='start';fitShelters=view.key==='bunker2020';
  ({x,y,span,selected}=view);
  region=regionAt(x,y);
  $('place').value=view.key;
  for(const l of layers)l.input.checked=view.layers.includes(l.key);
  setFilters(view.filters||[]);
  $('photo').checked=view.photo;
  base?.bitmap.close();layersData={};entries=[];visible=[];base=null;points=[];cursor=null;
  setTab(false);resize(true);panel.classList.remove('open');panel.scrollTop=0;
}
function setScale(){
  const maxSpan=inArchive()||!local&&region==='NW'&&$('place').value==='bunker2020'?32000:4900;
  span=Math.max(8,Math.min(span,maxSpan*Math.min(w,h)/Math.max(w,h)));
  scale=Math.min(w,h)/span;
}
function resize(now=false){
  const r=canvas.getBoundingClientRect();w=Math.round(r.width);h=Math.round(r.height);
  if(!w||!h)return;
  if(overview)[x,y]=overviewCenter(w,h);
  if(fitShelters)[x,y,span]=bunkerFrame(w,h);
  const dpr=Math.min(devicePixelRatio,2);
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);setScale();schedule(now);
}
function schedule(now=false){
  $('mapLoading').hidden=true;
  clearTimeout(timer);controller?.abort();revision++;waiting=true;
  const next=regionAt(x,y);
  if(next!==region){
    region=next;base?.bitmap.close();base=null;
    if(!local){
      selected='';highlight='';layersData={};entries=[];visible=[];
      setFilters(filters);
    }
  }
  if(isWide()&&!local){
    // No citywide WFS requests. Drop previous detail tiles while zooming out.
    for(const key of Object.keys(layersData))if(key!=='archiv'||!wantsShelters())delete layersData[key];
    projectData();
  }
  if(!entries.length)refresh();
  else{$('state').textContent='Lädt …';$('status').className='busy';draw()}
  timer=setTimeout(load,now?0:380);
}
async function load(){
  const ref=revision;
  controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(150000)]);
  const box=view().box;
  const ratio=Math.min(1.5,2048/Math.max(w,h));
  const jobs=[];
  let lastPreview=-Infinity;
  errors={};
  if(!local&&!region)errors.region='Die Kartenmitte liegt außerhalb von NRW und Bayern.';
  if(!local&&region){
    const keys=new Set(layers.filter(l=>enabled(l)&&(!isWide()||historical(l))).map(l=>l.source));
    if(usePlan())jobs.push(loadPlan().catch(e=>{if(revision===ref)errors.plan=e.message}));
    for(const key of Object.keys(layersData))if(!keys.has(key))delete layersData[key];
    for(const key of keys){
      if(key==='archiv'||key==='parzellen'){
        jobs.push(loadArchive(box,key,signal,filters).then(data=>{
          if(revision===ref)layersData[key]=data;
        }).catch(e=>{if(revision===ref){delete layersData[key];errors[key]=e.message}}));
        continue;
      }
      // Skip the general building query when only the station layer is visible.
      const stationsOnly=key==='gebaeude'&&!enabled(build)&&enabled(station);
      const query=stationsOnly&&!filters.length?filterFor(key,['3094']):queries.get(key);
      const preview=(snapshot,ratio)=>{
        if(revision!==ref)return;
        if(key==='gebaeude'){
          $('mapLoading').hidden=false;
          $('mapLoading').textContent='Gebäude laden · '+Math.floor(100*ratio)+' % der Fläche';
        }
        if(performance.now()-lastPreview<1400)return;
        lastPreview=performance.now();
        layersData[key]={...snapshot(),truncated:true,loading:ref,stationsOnly};
        projectData();refresh();
      };
      jobs.push(api.objects(box,key,signal,query,preview).then(async data=>{
        if(revision!==ref)return;
        if(stationsOnly)data.stationsOnly=true;
        // Preserve the station overlay if a building tile failed or hit a limit.
        if(key==='gebaeude'&&data.truncated&&!stationsOnly&&enabled(station)){
          try{
            const extra=await api.objects(box,key,signal,{...query,codes:['3094']});
            const ids=new Set(data.features.map(f=>f.id));
            data.features.push(...extra.features.filter(f=>!ids.has(f.id)));
          }catch(e){
            if(revision===ref)errors.station=e.message;
          }
        }
        if(revision!==ref)return;
        layersData[key]=data;projectData();refresh();
      }).catch(e=>{
        if(revision!==ref)return;
        if(layersData[key]?.loading!==ref)delete layersData[key];
        errors[key]=e.message;
      }).finally(()=>{
        if(key==='gebaeude'&&revision===ref)$('mapLoading').hidden=true;
      }));
    }
  }
  if(region&&!usePlan()&&!isWide()&&$('photo').checked){
    jobs.push((async()=>{
      try{
        const bitmap=await api.photo(box,Math.round(w*ratio),Math.round(h*ratio),signal);
        if(revision!==ref){bitmap.close();return}
        base?.bitmap.close();base={box,bitmap};draw();
      }catch(e){if(revision===ref)errors.dop=e.message}
    })());
  }
  await Promise.all(jobs);
  if(revision!==ref)return;
  waiting=false;projectData();refresh();
}
function showSite(group){
  const [l,b,r,t]=group.box;
  fitShelters=overview=false;
  x=(l+r)/2;y=(b+t)/2;
  span=Math.max(85,(r-l)*2.6,(t-b)*2.6);
  selected=group.items.length===1?group.items[0].f.id:'';
  highlight='';cursor=null;
  setScale();setTab(false);panel.classList.remove('open');schedule(true);
}
function showAll(){
  history.replaceState(null,'','#bunker2020');hashchange();
}
function choose(id){
  selected=id;setTab(false);details();draw();
}
function setTab(list){
  $('list').classList.toggle('active',list);$('pick').classList.toggle('active',!list);
  $('details').hidden=list;$('inventory').hidden=!list;
}
function inventory(){
  const q=$('filter').value.toLowerCase(),items=$('items');items.replaceChildren();
  const found=!q?visible.slice():visible.filter(a=>[a.f.id,a.layer.title,display(a),...Object.values(a.f.properties)].join(' ').toLowerCase().includes(q));
  if(!found.length)el('p',waiting?'Objekte werden geladen …':'Keine passenden Objekte.',items);
  if(wantsShelters())found.sort((a,b)=>(a.f.properties.nummer||Infinity)-(b.f.properties.nummer||Infinity));
  for(const a of found.slice(0,200)){
    const btn=el('button',display(a)+(historical(a.layer)?' · 2020':''),items);
    btn.title=a.f.properties.kind+' · '+a.f.id;
    el('small',(locationOf(a.f.properties)==='1200'?'↓ 1200 · ':'')+a.f.id.slice(-5),btn);
    btn.onmouseenter=()=>{highlight=a.f.id;draw()};
    btn.onmouseleave=()=>{highlight='';draw()};
    btn.onclick=()=>{
      highlight='';
      if(a.f.properties.nummer)showSite({box:a.box,items:[a]});
      else{choose(a.f.id);panel.classList.remove('open')}
    };
  }
  if(found.length>200)el('p','Die ersten 200 von '+found.length+' Treffern. Filtere nach Objektart oder ID.',items);
}
function showCrossing(root){
  if(!visible.some(a=>a.f.id===upper)||!visible.some(a=>a.f.id===lower))return false;
  const [u,v]=view().project(crossing);
  if(u<0||u>w||v<0||v>h||span>560)return false;
  el('h2','Heinrich-Heine-Allee',root);
  el('p','Hier kreuzt die Wehrhahn-Linie unter dem älteren Innenstadttunnel. Jede Linie zeigt die Achse einer Strecke.',root);
  for(const [id,title] of [[upper,'Oben · Innenstadttunnel'],[lower,'Unten · Wehrhahn-Linie']]){
    const button=el('button',title,root,'railChoice');
    button.style.setProperty('--route',id===upper?'#c88000':'#ce493b');
    button.onclick=()=>choose(id);
  }
  return true;
}
function showShelters(root){
  const sites=bunkerGroups(visible);
  if(!sites.length)return false;
  const count=sites.reduce((sum,g)=>sum+g.items.length,0);
  const detail=sites.length===1&&scale>=1.6;
  el('h2',detail?sites[0].name+' · 2020':count===1?'1 Eintrag von 2020':count+' Einträge von 2020',root);
  el('p','Historische Einträge. Keine Auskunft über heute nutzbare Schutzräume.',root,'historical');
  if(detail){
    for(const a of sites[0].items.sort((a,b)=>a.f.properties.nummer-b.f.properties.nummer)){
      const button=el('button','',root,'group');
      el('b',a.f.properties.nummer,button);el('span',a.f.properties.adresse||'Schutzbunker',button);
      el('small',number(a.size,1)+' m²',button);
      button.onclick=()=>choose(a.f.id);
    }
  }else for(const site of sites){
    const button=el('button','',root,'group');
    el('b',site.items.length,button);el('span',site.name,button);
    el('small','Ansehen →',button);
    button.onclick=()=>showSite(site);
  }
  if(count<8)el('button','Alle acht Einträge zeigen',root,'backAll').onclick=showAll;
  return true;
}
function details(){
  const a=visible.find(a=>a.f.id===selected),root=$('details');root.replaceChildren();
  if(!a){
    if(wantsShelters()&&showShelters(root))return;
    if(showCrossing(root))return;
    if(isWide()&&!inArchive()&&!local){
      el('h2','Stadtplan Düsseldorf',root);
      el('p','Für heutige Katasterdaten bitte auf einen Ausschnitt unter 5 km zoomen.',root);
      el('button','Schutzbunker von 2020 anzeigen',root,'backAll').onclick=showAll;
      return;
    }
    if(inArchive()&&[archive,parcels].some(l=>enabled(l)&&layersData[l.source]?.zoomIn)&&!visible.length){
      el('h2','Kataster Düsseldorf 2020',root);
      el('button','Hier ins Kataster zoomen',root,'action').onclick=()=>{
        fitShelters=overview=false;span=400;setScale();schedule(true);panel.classList.remove('open');
      };
      return;
    }
    const filtered=filters.length&&!waiting&&!Object.keys(errors).length;
    el('h2',filtered?(visible.length===1?'1 Treffer':visible.length+' Treffer'):local?'Lokale WFS-Datei':'Objekt auswählen',root);
    el('p',filtered&&!visible.length?'Filter ändern oder einen anderen Kartenausschnitt wählen.':local?'Nur die importierten Konturen sind aktiv.':'Klicke auf eine Kontur oder wähle einen Eintrag in der Objektliste. Bei Überlagerungen wechselt ein weiterer Klick die Auswahl.',root);
    if(local)el('button','Zurück zu Landesdaten',root,'action').onclick=()=>{local=false;defaults();changeFilters(filters)};
    return;
  }
  const {f,layer}=a,p=f.properties,suffix=f.id.slice(-5);
  const webBuilding=!local&&region==='BY'&&p.layer==='gebaeude';
  const r=el('div','',root,'row');
  el('span',(historical(layer)?'2020 · ':inArchive()?'Heute · ':'')+p.kind+(p.code?' · '+p.code:''),r,'badge').style.setProperty('--color',layer.ink);
  const focus=el('button','Einpassen',r);focus.title='Gesamtes Objekt zeigen';focus.onclick=()=>fit(a.box);
  el('h2',display(a),root);
  if(historical(layer)){
    if(p.adresse)el('p',p.adresse,root,'location');
    if(p.nummer){
      el('p','Als Schutzbunker erfasst. Keine Aussage über die heutige Nutzung oder Einsatzbereitschaft.',root,'historical');
      el('button','Alle acht Einträge zeigen',root,'backAll').onclick=showAll;
    }
    if(layer===archive&&p.layer==='gebaeude'){
      const compare=el('button','Mit heutigem Gebäude vergleichen →',root,'compare');
      compare.onclick=()=>{
        for(const l of layers)l.input.checked=l===archive||l===build;
        selected=p.oid;setFilters([]);layersData={};entries=[];visible=[];
        const [left,bottom,right,top]=a.box;
        fit([left-20,bottom-20,right+20,top+20]);panel.classList.remove('open');
      };
    }
  }else if(inArchive()&&p.layer==='gebaeude'){
    const past=visible.find(b=>b.layer===archive&&b.f.properties.oid===f.id);
    if(past)el('button','2020 · '+past.f.properties.kind+' →',root,'compare').onclick=()=>choose(past.f.id);
  }
  if(f.id===oid('0GHfu')&&!local){
    const jump=el('a','Kreuzung beider Strecken →',root);
    jump.href='#kreuzung';
    jump.onclick=()=>{if(location.hash==='#kreuzung')hashchange()};
  }
  if(layer===rail){
    const linkId=p.tunnelIds[0];
    const route=visible.find(b=>b.f.properties.layer==='bahnstrecke'&&b.f.properties.tunnelIds.includes(linkId));
    if(p.layer==='bahnhalt'&&route)el('button',display(route)+' zeigen →',root,'action').onclick=()=>choose(route.f.id);
    if(p.layer==='bahnstrecke')el('p','Die Linie zeigt die Streckenachse. Der Code steht für die Bahnkategorie. Höhen und Einzelgleise fehlen.',root,'location');
    else el('p','ATKIS-Haltestellenpunkt mit Tunnelbezug. Der Code bezeichnet die Bahnhofskategorie.',root,'location');
    const tunnel=el('a','Zugehöriger Tunnel · '+linkId.slice(-5)+' ↗',root);
    tunnel.href=featureUrl('NW','bahnbauwerk',linkId);
    tunnel.target='_blank';tunnel.rel='noopener';
  }
  if(p.layer==='verkehr'&&p.zustand==='2100')el('p','Außer Betrieb, stillgelegt oder verlassen · 2100',root,'location');
  const location=locationOf(p);
  if(location)el('p',location==='1200'?'Unter der Erdoberfläche · 1200':'Lage zur Oberfläche · '+location,root,'location');
  else if(layer===station)el('p','Keine Lage zur Erdoberfläche angegeben.',root,'location');
  if(p.layer==='verkehr'&&p.code==='1870'&&region==='NW')el('p','ALKIS führt für diese Objektart kein Lagefeld.',root,'location');
  const idButton=el('button','',root);idButton.style.paddingLeft='0';idButton.title='Objekt-ID kopieren';
  const identifier=p.archivId||f.id;
  el('code',identifier+'  ⧉',idButton);idButton.onclick=()=>copy(identifier);
  const dl=el('dl','',root);
  function row(k,v){el('dt',k,dl);el('dd',v,dl)}
  if(historical(layer)){
    if(p.geschosse)row('Geschosse',p.geschosse);
    if(p.aktualit)row('Letzte Änderung im Auszug',p.aktualit);
    if(p.flaeche)row('Amtliche Fläche',number(p.flaeche,0)+' m²');
  }
  if(webBuilding){
    el('p',p.kachelrand?'Am Kachelrand geteilt. Die Kennung und der Export gelten nur für diesen Teil der Gebäudefläche.':'Generalisierte Gebäudefläche aus der Webkarte mit lokaler Kennung. Maße sind Näherungswerte.',root,'note');
    if(Number.isFinite(p.hoehe)&&p.hoehe>0)row('Höhe laut Webkarte',number(p.hoehe)+' m');
  }
  if(a.size&&!p.kachelrand)row('Grundfläche',number(a.size,webBuilding?0:2)+' m²');
  if(a.length&&!p.kachelrand)row(a.size?'Umfang':'Länge',number(a.length,webBuilding?0:2)+' m');
  row('Stützpunkte',number(a.count,0));
  if(!historical(layer)&&region==='NW'&&kitNotes[suffix]&&!local&&!filters.length){
    const note=el('p',kitNotes[suffix],root,'note');
    const targets=suffix==='1j5wY'?['0yJrg','1j5xi']:['1j5wY','0yJrf'];
    for(const key of targets)if(key!==suffix&&entries.some(i=>i.f.id===oid(key))){
      el('button',(labels[key]||'Tunnelumriss')+' zeigen →',note).onclick=()=>{
        const item=entries.find(i=>i.f.id===oid(key));item.layer.input.checked=true;selected=item.f.id;refresh();
        if(!visible.includes(item))fit(item.box);
      };
    }
  }
  const actions=el('div','',root,'row');
  if(!local){
    const link=el('a',historical(layer)?'NRW-Archiv 2020 ↗':webBuilding?'Webkarte Bayern ↗':'Original-XML ↗',actions);
    link.href=historical(layer)?archiveUrl:webBuilding?webMap:featureUrl(region,p.layer,f.id);
    link.target='_blank';link.rel='noopener';
  }
  el('button','JSON ↓',actions,'action').onclick=()=>save([a]);
}
function fit([a,b,c,d]){
  fitShelters=overview=false;x=(a+c)/2;y=(b+d)/2;
  span=Math.max(25,1.3*Math.max((c-a)/w,(d-b)/h)*Math.min(w,h));
  setScale();schedule(true);
}
function save(rows){
  const by=!local&&region==='BY';
  const buildings=by&&rows.some(r=>r.f.properties.layer==='gebaeude');
  const sources=[];
  if(buildings)sources.push('Webkarte Vektor Bayern · '+webMap);
  if(by&&rows.some(r=>r.f.properties.layer!=='gebaeude'))sources.push('ATKIS Basis-DLM Bayern · '+byEndpoint);
  if(!by&&!local){
    if(rows.some(r=>historical(r.layer)))sources.push('Geobasis NRW · Düsseldorf · Grundrissdaten 2020 · '+archiveUrl);
    if(rows.some(r=>r.layer!==rail&&!historical(r.layer)))sources.push('Geobasis NRW · ALKIS · '+endpoint);
    if(rows.some(r=>r.layer===rail))sources.push('Geobasis NRW · ATKIS Basis-DLM · '+nwAtkisEndpoint);
  }
  const payload={type:'FeatureCollection',crs:{type:'name',properties:{name:'urn:ogc:def:crs:EPSG::25832'}},
    source:local?'Lokale WFS-Datei':sources.join(' / '),
    ...(by?{attribution:byAttribution+(buildings?' · '+webMapAttribution:'')}:{}),
    truncated:waiting||Object.keys(errors).some(k=>k!=='dop')||Object.values(layersData).some(d=>d.truncated),features:rows.map(r=>r.f)};
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
  link.download=(rows.length===1?rows[0].f.id:local?'WFS-Import':by?'Stadtform-Bayern':'ALKIS-NRW')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
}
let highlight='',tags=[];
function chip(text,u,v,bg='#102b2ce8',ink='#fff'){
  ctx.font='600 12px system-ui';ctx.textBaseline='middle';
  const width=ctx.measureText(text).width+18;
  u=Math.max(6,Math.min(w-width-6,u));
  ctx.beginPath();ctx.roundRect(u,v-12,width,24,6);ctx.fillStyle=bg;ctx.fill();
  ctx.fillStyle=ink;ctx.fillText(text,u+9,v);return [u,v-12,width,24];
}
function draw(){
  if(!w||!h||!scale)return;
  const {project,box}=view(),plan=usePlan(),photo=$('photo').checked&&!plan;
  const active=entries.filter(a=>enabled(a.layer)&&intersects(a.box,box)&&
    matchesFilter(a.f.properties,queries.get(a.layer.source)));
  const pins=!mode&&enabled(archive)?archivePins(ctx,active,project,scale,w,h):[];
  ctx.clearRect(0,0,w,h);ctx.fillStyle=photo?'#1f3336':'#edf2ed';ctx.fillRect(0,0,w,h);
  if(plan)drawPlan(ctx,project,scale,w,h,pins.map(p=>p.rect));
  else if(photo&&base){
    const [a,b,c,d]=base.box,[u,v]=project([a,d]);
    ctx.globalAlpha=Number($('opacity').value)/100;
    ctx.drawImage(base.bitmap,u,v,(c-a)*scale,(d-b)*scale);ctx.globalAlpha=1;
  }else{
    const step=10**Math.ceil(Math.log10(42/scale));ctx.strokeStyle=photo?'#ffffff14':'#264d4820';ctx.lineWidth=1;
    ctx.beginPath();
    for(let i=0;i<2;i++){
      for(let j=Math.ceil(box[i]/step)*step;j<box[i+2];j+=step){
        const p=project(i?[x,j]:[j,y])[i];ctx.moveTo(i?0:p,i?p:0);ctx.lineTo(i?w:p,i?p:h);
      }
    }
    ctx.stroke();
  }
  ctx.lineJoin='round';ctx.lineCap='round';hitAreas=[];tags=[];
  const id=highlight||selected;
  // Keep the crossing legible even when a footprint or the lower route is selected.
  const rank=a=>{
    if(a.layer!==rail)return Number(a.f.id===id);
    if(a.f.properties.layer==='bahnhalt')return a.f.id===id?5:4;
    return a.f.id===upper?3:2;
  };
  const order=active.sort((a,b)=>rank(a)-rank(b));
  const stroke=Math.max(.56,Math.min(1,.48+scale*.23));
  for(const a of order){
    const picked=a.f.id===id;
    const poly=a.f.geometry.type.includes('Polygon');
    const color=a.f.id===lower?(photo?'#ff8377':'#ce493b'):photo?a.layer.color:a.layer.ink;
    const stop=a.f.properties.layer==='bahnhalt';
    const path=new Path2D();
    for(const piece of a.shape)for(const ring of piece){
      if(ring.length===1){
        const [u,v]=project(ring[0]),radius=stop?5:3;
        path.moveTo(u+radius,v);path.arc(u,v,radius,0,Math.PI*2);
      }else path.moveTo(...project(ring[0]));
      for(const p of ring.slice(1))path.lineTo(...project(p));
      if(poly)path.closePath();
    }
    if(poly){ctx.fillStyle=color+(picked?'64':a.layer===parcels?'0d':a.layer.key==='build'?'28':'32');ctx.fill(path,'evenodd')}
    if(a.layer===rail){
      if(stop){ctx.fillStyle=picked?'#ffc44d':'#fff';ctx.fill(path)}
      ctx.lineWidth=stop?4:picked?8:6;ctx.strokeStyle='#182a36';ctx.stroke(path);
      ctx.lineWidth=stop?2:picked?5:3;ctx.strokeStyle=stop?'#162b36':color;ctx.stroke(path);
    }else{
      if(!picked&&a.layer===archive&&enabled(build))ctx.setLineDash([6,4]);
      ctx.lineWidth=picked?5.8:3.3*stroke;ctx.strokeStyle=picked?'#06261eeb':'#1024306a';ctx.stroke(path);
      ctx.lineWidth=picked?3.5:(poly?1.55:1.9)*stroke;ctx.strokeStyle=color;ctx.stroke(path);ctx.setLineDash([]);
    }
    if(picked&&!mode&&a.layer!==rail&&a.count<700){
      let last;
      for(const piece of a.shape)for(const ring of piece)for(const coord of ring){
        const p=project(coord);if(last&&distance(last,p)<7)continue;last=p;
        ctx.beginPath();ctx.arc(...p,2.7,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
        ctx.lineWidth=1.2;ctx.strokeStyle='#16483f';ctx.stroke();
      }
    }
    hitAreas.push({a,path,poly:poly||stop});
  }
  if(!mode&&!local)for(const a of order.slice().reverse()){
    const key=a.f.id.slice(-5);
    if(a.f.id!==oid(key))continue;
    const landmark=scale<2.1&&landmarks[key];
    const stop=a.layer===station&&(a.f.properties.name||stationNames.get(a.f.id));
    const label=stop||landmark||labels[key];
    if(!label||(!stop&&!landmark&&key!=='0yJrg'&&key!=='09TUr'&&!(key==='0yJrf'&&scale>=1.8)&&a.f.id!==id))continue;
    const [l,b,r,t]=a.box;
    let [u,v]=project([(l+r)/2,(b+t)/2]);
    // The box centre of the L-shaped station lies outside the footprint.
    if(stop&&key==='0GHfu')[u,v]=project([344776,5677368]);
    if(key==='0TKpG'&&w<600)[u,v]=project([l+(r-l)*.29,t-(t-b)*.29]);
    if(key==='1j5wY'||key==='1j5xg'||key==='1155j'){
      const ring=a.shape[0][0];[u,v]=project(ring[Math.floor(ring.length*.55)]);
    }
    if(u<0||u>w||v<47||v>h-46)continue;
    ctx.font='600 12px system-ui';
    const width=ctx.measureText(label).width+18;
    const side=(key==='0yJrf'||key==='1j5wY'||key==='09U3B'||u<width+30)?1:-1;
    const end=u+side*Math.min(landmark?46:95,w*.12);
    const left=Math.max(6,Math.min(w-width-6,end+(side<0?-width:0)));
    if(tags.some(({rect:[a,b,c,d]})=>left<a+c+5&&left+width>a-5&&v-32<b+d+4&&v-8>b-4))continue;
    if((landmark||stop)&&((left+width>w-70&&v<205)||(left<270&&v<(w<600?142:98))))continue;
    ctx.beginPath();ctx.moveTo(u,v);ctx.lineTo(end,v-20);
    ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();
    ctx.beginPath();ctx.arc(u,v,4,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
    const rect=chip(label,left,v-20,a.f.id===id?'#fcfffa':'#112b2bed',a.f.id===id?'#113e32':'#fff');
    tags.push({rect,id:a.f.id});
  }
  if(!mode&&span<260&&enabled(rail)){
    const [u,v]=project(crossing);
    if(u>80&&u<w-80&&v>175&&v<h-140){
      for(const [route,title,dx,dy,bg] of [[upper,'Oben · Innenstadttunnel',-174,-85,'#ffcb64'],
          [lower,'Unten · Wehrhahn-Linie',22,7,'#ff998e']]){
        if(!active.some(a=>a.f.id===route))continue;
        const rect=chip(title,u+dx,v+dy,bg,'#182a36');
        tags.push({rect,id:route});
      }
    }
  }
  paintPins(ctx,pins,id);tags.unshift(...pins);
  if(mode)drawMeasure(project);
  const metres=[.1,.2,.5,1,2,5,10,20,50,100,200,500,1000,2000].filter(n=>n*scale<115).at(-1)||.1;
  ctx.fillStyle='#102b2cdf';ctx.beginPath();ctx.roundRect(16,h-80,metres*scale+22,43,6);ctx.fill();
  ctx.fillStyle='white';ctx.font='600 11px system-ui';ctx.textBaseline='middle';ctx.fillText(number(metres,metres<1?1:0)+' m',26,h-66);
  ctx.strokeStyle='white';ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(26,h-55);ctx.lineTo(26,h-49);
  ctx.lineTo(26+metres*scale,h-49);ctx.lineTo(26+metres*scale,h-55);ctx.stroke();
  chip('↑  N',w-65,h-56);
  const source=region==='BY'?'Bayern':region==='NW'?'Geobasis NRW'+(plan||inArchive()?' · 2020':''):'';
  const imagery=photo&&region?(region==='BY'?' · DOP20':inArchive()?' · DOP neuer':' · DOP'):'';
  const licence=region==='BY'&&(!local||imagery)?' · CC BY 4.0':'';
  $('credit').textContent=(local?'XML'+(imagery?' + '+source:''):source||'Quellen')+imagery+licence;
  if(!cursor)coordinates([x,y]);
}
function coordinates([a,b]){$('coords').textContent='E '+a.toFixed(2)+'   N '+b.toFixed(2)}
function hits([u,v]){
  ctx.save();ctx.resetTransform();ctx.lineWidth=11;
  const [e,n]=view().invert([u,v]),gap=11/scale;
  const area=[e-gap,n-gap,e+gap,n+gap];
  const row=hitAreas.filter(({a,path,poly})=>intersects(a.box,area)&&
    (ctx.isPointInStroke(path,u,v)||poly&&ctx.isPointInPath(path,u,v,'evenodd')));
  ctx.restore();
  const priority=({a})=>a.f.properties.layer==='bahnhalt'?-1:a.size;
  return row.sort((a,b)=>priority(a)-priority(b)||a.a.f.id.localeCompare(b.a.f.id)).map(({a})=>a.f.id);
}
function snap(pixel){
  let nearest=view().invert(pixel),d=10;
  const {project}=view();
  for(const {a} of hitAreas)for(const polygon of a.shape)for(const ring of polygon)for(const p of ring){
    const offset=distance(project(p),pixel);
    if(offset<d){nearest=p;d=offset}
  }
  return nearest;
}
function drawMeasure(project){
  const chain=cursor?[...points,cursor]:points;
  let length=0;
  ctx.beginPath();
  chain.forEach((c,i)=>{
    if(i)length+=distance(chain[i-1],c);
    ctx.lineTo(...project(c));
  });
  ctx.strokeStyle='#0c2434';ctx.lineWidth=5;ctx.stroke();
  ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
  for(const p of chain){
    ctx.beginPath();ctx.arc(...project(p),5,0,Math.PI*2);ctx.fillStyle='white';ctx.fill();ctx.strokeStyle='#0e6555';ctx.stroke();
  }
  $('ruler').firstChild.textContent=points.length?number(length,2)+' m':'Startpunkt wählen';
  $('back').disabled=!points.length;
}
function measuring(active){
  mode=active;points=[];cursor=null;$('measure').setAttribute('aria-pressed',mode);
  $('ruler').hidden=!mode;canvas.classList.toggle('measuring',mode);draw();
}
function clickMap(pixel){
  if(mode){points.push(snap(pixel));cursor=null;draw();return}
  const [u,v]=pixel;
  const label=tags.find(({rect:[a,b,c,d]})=>u>=a&&u<=a+c&&v>=b&&v<=b+d);
  const pin=label?.group||tags.find(t=>t.group&&distance(pixel,[t.x,t.y])<12)?.group;
  if(pin){showSite(pin);return}
  const ids=hits(pixel);
  choose(label?.id||ids[(ids.indexOf(selected)+1)%ids.length]||'');
  if(selected&&window.innerWidth<=730){
    panel.classList.add('open');
    if(inArchive())$('details').scrollIntoView({block:'nearest'});
  }
}
function zoom(factor,anchor=[w/2,h/2]){
  fitShelters=overview=false;const [u,v]=view().invert(anchor);span/=factor;setScale();
  x=u-(anchor[0]-w/2)/scale;y=v+(anchor[1]-h/2)/scale;cursor=null;schedule();
}
const pointers=new Map();
let start,dragged=false;
function pixel(e){
  const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];
}
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId);
  const p=pixel(e);pointers.set(e.pointerId,p);
  start=p;dragged=pointers.size>1;
};
canvas.onpointermove=e=>{
  const p=pixel(e),a=pointers.get(e.pointerId);
  if(a){
    if(distance(p,start)>3)dragged=true;
    if(dragged){
      fitShelters=overview=false;
      if(pointers.size===2){
        const other=[...pointers.values()].find(c=>c!==a);
        zoom(Math.max(1,distance(other,p))/Math.max(1,distance(other,a)),other);
      }else{x-=(p[0]-a[0])/scale;y+=(p[1]-a[1])/scale;draw()}
      pointers.set(e.pointerId,p);
    }
  }else if(mode){cursor=snap(p);draw()}
  coordinates(mode&&cursor?cursor:view().invert(p));
};
canvas.onpointerleave=()=>{cursor=null;draw()};
canvas.onpointerup=e=>{
  pointers.delete(e.pointerId);
  if(!dragged)clickMap(pixel(e));else if(!pointers.size)schedule();
};
canvas.onpointercancel=e=>pointers.delete(e.pointerId);
canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(Math.min(.55,Math.max(-.55,-e.deltaY*.002))),pixel(e))};
canvas.onkeydown=e=>{
  const move={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
  if(move){fitShelters=overview=false;e.preventDefault();x+=move[0]*80/scale;y+=move[1]*80/scale;schedule()}
  if(e.key==='+'||e.key==='=')zoom(1.5);
  if(e.key==='-')zoom(1/1.5);
};
async function copy(text){
  try{await navigator.clipboard.writeText(text);message('Kopiert',1600)}
  catch{window.prompt('Zum Kopieren',text)}
}
for(const layer of layers){
  const label=el('label','',$(historical(layer)?'archiveLayers':'layers'),layer.key==='road'||layer===rail?'line':'');
  layer.label=label;
  const input=el('input','',label);input.type='checkbox';input.id=layer.key;layer.input=input;
  el('i','',label).style.setProperty('--color',layer.ink);
  el('span',layer.title,label);
  layer.counter=el('small','',label);
  input.onchange=()=>{
    if(historical(layer)){
      if(!input.checked){
        if(layersData[layer.source]?.features.some(f=>f.id===selected))selected='';
        delete layersData[layer.source];
      }
      setFilters(filters);projectData();refresh();schedule(true);return;
    }
    refresh();
    const data=layersData[layer.source];
    // Changing the active building subset can also invalidate an in-flight request.
    const subset=layer.source==='gebaeude'&&(waiting||data?.truncated||(layer===build&&data?.stationsOnly));
    if(!local&&((input.checked&&!data)||subset))schedule(true);
  };
}
$('shelters').onclick=showAll;
for(const input of criteria)input.onchange=()=>changeFilters(criteria.filter(i=>i.checked).map(i=>i.value));
$('clearCriteria').onclick=()=>changeFilters([]);
$('place').onchange=()=>{
  const key=$('place').value;
  history.replaceState(null,'','#'+key);hashchange();
};
$('center').onclick=hashchange;
$('credit').onclick=()=>$('credits').showModal();
$('refresh').onclick=()=>{api.clearObjectCache();schedule(true)};
$('photo').onchange=()=>{draw();if($('photo').checked)schedule(true)};
$('opacity').oninput=draw;
$('pick').onclick=()=>setTab(false);$('list').onclick=()=>setTab(true);
$('filter').oninput=inventory;
$('plus').onclick=()=>zoom(1.5);$('minus').onclick=()=>zoom(1/1.5);
$('measure').onclick=()=>measuring(!mode);$('done').onclick=()=>measuring(false);
$('back').onclick=()=>{points.pop();draw()};
$('toggle').onclick=()=>panel.classList.add('open');$('close').onclick=()=>panel.classList.remove('open');
$('link').onclick=()=>{
  if(local){message('Die lokale XML-Datei lässt sich über einen Link nicht weitergeben.');return}
  if(fitShelters&&filters.length===1&&wantsShelters()&&$('photo').checked&&
     layers.every(l=>l.input.checked===(l===archive))){
    copy(location.href.split('#')[0]+'#bunker2020');return;
  }
  const activeId=visible.some(a=>a.f.id===selected&&intersects(a.box,view().box))?selected:'';
  const params=new URLSearchParams({x:x.toFixed(3),y:y.toFixed(3),m:span.toFixed(3),show:layers.filter(l=>l.input.checked).map(l=>l.key).join(','),id:activeId,dop:+$('photo').checked});
  if(filters.length)params.set('filter',filters.join(','));
  copy(location.href.split('#')[0]+'#map?'+params);
};
$('search').onsubmit=async e=>{
  e.preventDefault();
  const text=$('query').value.trim(),results=$('results');
  function go(u,v,metres=175){
    const state=regionAt(u,v);
    if(!state){results.hidden=true;message('Bitte einen Ort in NRW oder Bayern wählen.');return}
    const keepArchive=inArchive()&&state==='NW'&&closeToCity(u,v);
    x=u;y=v;span=metres;fitShelters=overview=false;$('place').value='custom';selected='';local=false;$('filter').value='';
    layersData={};entries=[];visible=[];points=[];results.hidden=true;
    base?.bitmap.close();base=null;region=state;
    if(!keepArchive)defaults();
    setFilters(filters);
    setScale();schedule(true);
  }
  $('townCredit').hidden=true;
  const [a,b,...rest]=text.split(/[,;\s]+/).map(Number);
  if(!rest.length&&Number.isFinite(a)&&Number.isFinite(b)){go(a,b);return}
  results.hidden=false;results.textContent='Suche …';
  try{
    const data=await api.search(text,AbortSignal.timeout(20000),region);
    if($('query').value.trim()!==text)return;
    results.replaceChildren();
    if(!data.results.length)results.textContent='Kein Treffer. Ort in NRW oder Bayern oder eine vollständige NRW-Adresse eingeben.';
    function select(r){
      $('query').value=r.name;go(r.x,r.y,r.span);
    }
    $('townCredit').hidden=!data.results[0]?.span;
    if(data.direct){select(data.results[0]);return}
    for(const r of data.results)el('button',r.name,results).onclick=ev=>{
      ev.preventDefault();select(r);
    };
  }catch(error){if($('query').value.trim()===text)results.textContent=error.message}
};
document.addEventListener('keydown',e=>{if(e.key==='Escape'){measuring(false);panel.classList.remove('open');$('results').hidden=true}});
document.addEventListener('pointerdown',e=>{if(!$('search').contains(e.target))$('results').hidden=true});
$('save').onclick=()=>{
  const a=visible.find(a=>a.f.id===selected);
  $('one').disabled=!a;$('one').textContent=a?'Auswahl · '+display(a):'Keine Auswahl';
  $('all').disabled=!visible.length;$('all').textContent='Alle sichtbaren Objekte ('+visible.length+')';
  $('one').onclick=()=>save([a]);$('all').onclick=()=>save(visible);$('export').showModal();
};
$('open').onclick=()=>{$('fileerror').textContent='';$('import').showModal()};
$('read').onclick=async()=>{
  try{
    const file=$('file').files[0],source=$('type').value;
    if(!file||file.size>24*1024*1024)throw new Error('Bitte eine XML-Datei bis 24 MiB auswählen.');
    const data=await api.read(file,source);
    if(!data.features.length)throw new Error('Keine passenden Objekte in der Datei.');
    local=true;layersData={[source]:data};projectData();
    for(const l of layers)l.input.checked=l.source===source;
    setFilters([]);$('townCredit').hidden=true;
    selected=entries[0].f.id;$('place').value='custom';
    const box=[...entries[0].box];
    for(const a of entries)for(let i=0;i<4;i++)box[i]=(i<2?Math.min:Math.max)(box[i],a.box[i]);
    $('import').close();setTab(false);fit(box);refresh();
  }catch(error){$('fileerror').textContent=error.message}
};
try{
  await loadRegions();
  window.onhashchange=hashchange;
  hashchange();
  new ResizeObserver(([{contentRect:r}])=>{if(Math.round(r.width)!==w||Math.round(r.height)!==h)resize()}).observe(canvas);
}catch(error){
  $('state').textContent='Karte nicht verfügbar';$('status').className='warn';
  $('info').textContent=error.message;$('info').hidden=false;
}
